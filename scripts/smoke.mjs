// Dev helper: HTTP smoke test of every page for several roles against the running dev server.
//   node --env-file=.env.local scripts/smoke.mjs
import { SignJWT } from "jose";
import postgres from "postgres";

const BASE = process.env.SMOKE_BASE ?? "http://localhost:3000";
const sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false });
const one = async (q) => (await sql.unsafe(q))[0]?.id;
const ids = {
  vehicle: await one("select id from public.vehicles where status = 'ready_for_sale' limit 1"),
  soldVehicle: await one("select id from public.vehicles where status = 'sold' limit 1"),
  lead: await one("select id from public.leads where stage = 'negotiation' limit 1"),
  customer: await one("select id from public.customers limit 1"),
  quotation: await one("select id from public.quotations where status = 'pending_approval' limit 1"),
  reservation: await one("select id from public.reservations where status = 'active' limit 1"),
  sale: await one("select id from public.sales where status = 'pending_delivery' limit 1"),
  delivered: await one("select id from public.sales where status = 'delivered' limit 1"),
  po: await one("select id from public.purchase_orders limit 1"),
  partner: await one("select id from public.partners limit 1"),
  payment: await one("select id from public.payments where status = 'confirmed' and direction = 'in' limit 1"),
  document: await one("select id from public.documents where removed_at is null and superseded_at is null and not is_confidential limit 1"),
};
const [published] = await sql`
  select v.stock_no, v.chassis_no from public.vehicles v
  where v.is_public and app.public_listing_status(v.status) <> 'hidden' and v.chassis_no is not null limit 1`;
const users = Object.fromEntries((await sql`select email, id from auth.users`).map((r) => [r.email, r.id]));
await sql.end();

const token = (email) => new SignJWT({ role: "authenticated" }).setProtectedHeader({ alg: "HS256" }).setSubject(users[email])
  .setIssuer("ovi-drive").setIssuedAt().setExpirationTime("1h").sign(new TextEncoder().encode(process.env.AUTH_SECRET ?? process.env.LOCAL_AUTH_SECRET));

const pages = [
  "/dashboard", "/dashboard?range=12m", "/inventory", "/inventory?view=table", "/inventory/new", `/inventory/${ids.vehicle}`,
  `/inventory/${ids.vehicle}?tab=costs`, `/inventory/${ids.vehicle}?tab=acquisition`, `/inventory/${ids.vehicle}?tab=deals`,
  `/inventory/${ids.vehicle}?tab=documents`, `/inventory/${ids.vehicle}?tab=history`, `/inventory/${ids.vehicle}/edit`,
  `/inventory/compare?ids=${ids.vehicle},${ids.soldVehicle}`, "/procurement", "/procurement?tab=shipments", "/procurement?tab=costs", `/procurement/purchase-orders/${ids.po}`,
  ...(ids.document ? [`/documents/${ids.document}`] : []),
  "/partners", `/partners/${ids.partner}`, "/crm/leads", "/crm/leads?view=list", "/crm/leads/new", `/crm/leads/${ids.lead}`,
  "/crm/customers", `/crm/customers/${ids.customer}`, "/appointments", "/appointments?new=1", "/appointments?tab=past",
  "/sales/quotations", "/sales/quotations/new", `/sales/quotations/${ids.quotation}`, "/sales/reservations", "/sales/reservations/new",
  `/sales/reservations/${ids.reservation}`, "/sales/deals", `/sales/deals/${ids.sale}`, `/sales/deals/${ids.delivered}`,
  "/finance", "/finance?tab=all", "/finance?tab=refunds", "/finance/receivables", "/finance/expenses", "/approvals", "/approvals?tab=decided",
  "/reports", "/reports?report=profitability", "/reports?report=salespeople", "/reports?report=cash", "/reports?report=inventory", "/documents",
  "/audit", "/settings", "/settings?tab=policies", "/settings?tab=lists", "/settings?tab=lifecycle", "/settings/team", "/settings/team?tab=roles",
  `/print/quotations/${ids.quotation}`, `/print/deliveries/${ids.delivered}`, `/print/receipts/${ids.payment}`,
  "/api/export/inventory", "/api/export/report/sales", "/api/export/report/profitability",
];

const roles = ["owner@demo.ovidrive.local", "sales.rep@demo.ovidrive.local", "finance@demo.ovidrive.local", "inventory@demo.ovidrive.local", "auditor@demo.ovidrive.local"];
const summary = {};
let failures = 0;
for (const email of roles) {
  const cookie = `ovi_session=${await token(email)}`;
  const result = { ok: 0, forbidden: [], errors: [] };
  for (const p of pages) {
    const res = await fetch(BASE + p, { headers: { cookie }, redirect: "manual" });
    const loc = res.headers.get("location") ?? "";
    if (res.status === 200) result.ok++;
    else if ((res.status === 307 || res.status === 303) && loc.includes("/forbidden")) result.forbidden.push(p);
    // RLS hides other people's records (404) and exports outside the role are refused (403).
    else if (email !== roles[0] && (res.status === 404 || (res.status === 403 && p.startsWith("/api/export")))) result.forbidden.push(`${res.status} ${p}`);
    else { result.errors.push(`${res.status} ${p} ${loc}`); failures++; }
  }
  summary[email.split("@")[0]] = result;
}
for (const [role, r] of Object.entries(summary)) {
  console.log(`\n${role}: ${r.ok} OK, ${r.forbidden.length} restricted (expected for role), ${r.errors.length} errors`);
  if (r.forbidden.length) console.log("  forbidden:", r.forbidden.join("  "));
  for (const e of r.errors) console.log("  ERROR", e);
}

// Public API (no auth)
const pub = await fetch(`${BASE}/api/public/vehicles?limit=3`);
const body = await pub.json();
const leaked = ["internal_notes", "chassis_no", "vin", "supplier", "cost", "purchase", "id"].filter((k) => body.vehicles?.some((v) => k in v));
console.log(`\npublic catalogue: ${pub.status}, total ${body.total}, fields: ${Object.keys(body.vehicles?.[0] ?? {}).join(", ")}`);
console.log(leaked.length ? `  LEAKED FIELDS: ${leaked}` : "  no internal fields exposed");
const unauth = await fetch(`${BASE}/api/export/inventory`, { redirect: "manual" });
console.log(`export without session: ${unauth.status} (expected 403)`);
const cron = await fetch(`${BASE}/api/cron/daily`);
console.log(`cron without secret: ${cron.status} (expected 401)`);

// Public showroom (no auth): pages load and never contain internal identifiers.
let showroomFailures = 0;
const showroomPages = ["/showroom", "/showroom?body=suv", ...(published ? [`/showroom/${encodeURIComponent(published.stock_no)}`] : [])];
for (const p of showroomPages) {
  const res = await fetch(BASE + p, { redirect: "manual" });
  const html = await res.text();
  const leak = published && html.includes(published.chassis_no);
  if (res.status !== 200 || leak) showroomFailures++;
  console.log(`showroom ${p}: ${res.status}${leak ? "  LEAKED CHASSIS NUMBER" : ""}`);
}
const missing = await fetch(`${BASE}/showroom/VH-0000-00000`, { redirect: "manual" });
console.log(`showroom unknown vehicle: ${missing.status} (expected 404)`);
if (missing.status !== 404) showroomFailures++;

process.exit(failures || leaked.length || unauth.status !== 403 || cron.status !== 401 || showroomFailures ? 1 : 0);
