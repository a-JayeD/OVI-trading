// End-to-end browser test of the core demo workflow (real sign-in, real forms).
//   node --env-file=.env.local scripts/e2e.mjs [screenshotDir]
import postgres from "postgres";
import { chromium } from "playwright";

const BASE = process.env.SMOKE_BASE ?? "http://localhost:3000";
const PASSWORD = "Demo@2026!";
const shots = process.argv[2];
const sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false });
const browser = await chromium.launch();
let step = 0;
const ok = (msg) => console.log(`  ✔ ${++step}. ${msg}`);

async function login(email) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.log("    [browser error]", e.message));
  await page.goto(`${BASE}/login`);
  await page.fill("#email", email);
  await page.fill("#password", PASSWORD);
  await page.click("button[type=submit]");
  await page.waitForURL("**/dashboard", { timeout: 120000 });
  return page;
}
async function toast(page, text) {
  await page.locator("[aria-live=polite]").getByText(text, { exact: false }).first().waitFor({ timeout: 60000 });
}
async function shot(page, name) {
  if (shots) await page.screenshot({ path: `${shots}/e2e_${name}.png`, fullPage: true });
}

try {
  // 1–2. Sales manager approves the pending discount and the pending reservation
  const sm = await login("sales.manager@demo.ovidrive.local");
  ok("Sales manager signed in through the login form");
  await sm.goto(`${BASE}/approvals`);
  await shot(sm, "approvals");
  const discountCard = sm.locator("div").filter({ hasText: /^Discount/ }).filter({ has: sm.getByRole("button", { name: "Approve" }) }).last();
  await sm.locator("text=Discount of").first().waitFor();
  const cards = sm.locator("[class*='rounded-'][class*='border']").filter({ hasText: "Discount of" }).filter({ has: sm.getByRole("button", { name: "Approve" }) });
  await (await cards.count() ? cards.last() : discountCard).getByRole("button", { name: "Approve" }).click();
  await sm.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  await toast(sm, "Approved");
  ok("Discount approved by the sales manager (requester ≠ approver)");
  await sm.goto(`${BASE}/approvals`);
  const resCards = sm.locator("[class*='rounded-'][class*='border']").filter({ hasText: "Reservation of" }).filter({ has: sm.getByRole("button", { name: "Approve" }) });
  await resCards.last().getByRole("button", { name: "Approve" }).click();
  await sm.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  await toast(sm, "Approved");
  ok("Reservation approved");

  // 3–4. Sales rep creates a lead with a new customer and logs a call
  const rep = await login("sales.rep@demo.ovidrive.local");
  await rep.goto(`${BASE}/crm/leads/new`);
  await rep.getByRole("tab", { name: "New customer" }).click();
  const phone = "0185" + String(Date.now()).slice(-7);
  await rep.fill("input[name=full_name]", "E2E Test Customer");
  await rep.fill("input[name=phone]", phone);
  await rep.selectOption("select[name=source]", "facebook");
  await rep.selectOption("select[name=priority]", "high");
  await rep.getByRole("button", { name: "Create lead" }).click();
  await rep.waitForURL(/\/crm\/leads\/[0-9a-f-]{36}$/, { timeout: 60000 });
  ok(`Lead created for a new customer (${phone})`);
  await rep.fill("textarea[name=summary]", "Called customer; interested in an Alphard, will visit Saturday");
  await rep.getByRole("button", { name: "Log activity" }).click();
  await toast(rep, "Activity recorded");
  ok("Call logged on the lead timeline");
  await shot(rep, "lead");

  // 5. Finance records and confirms a deposit on the newly approved reservation
  const [res] = await sql`select r.id from public.reservations r join public.employees e on e.id = r.employee_id
    where r.status = 'active' and e.email = 'sales.rep@demo.ovidrive.local' order by r.created_at desc limit 1`;
  const fin = await login("finance@demo.ovidrive.local");
  await fin.goto(`${BASE}/sales/reservations/${res.id}`);
  await fin.getByRole("button", { name: "Record deposit" }).click();
  const dlg = fin.getByRole("dialog");
  await dlg.locator("input[name=amount]").fill("2500000");
  await dlg.locator("select[name=method]").selectOption("bank_transfer");
  await dlg.locator("select[name=account_id]").selectOption({ index: 1 });
  await dlg.getByRole("button", { name: "Record payment" }).click();
  await toast(fin, "awaiting verification");
  ok("Deposit recorded as pending verification");
  await fin.getByRole("button", { name: "Confirm" }).first().click();
  await fin.getByRole("dialog").getByRole("button", { name: "Confirm" }).click();
  await toast(fin, "Payment confirmed");
  ok("Deposit confirmed by finance");
  await shot(fin, "reservation");

  // 6. Sales manager completes the sale from the reserved vehicle's sent quotation
  const [q] = await sql`select q.id, q.vehicle_id from public.quotations q join public.reservations r on r.quotation_id = q.id
    where q.status = 'sent' and r.status = 'active' limit 1`;
  await sm.goto(`${BASE}/sales/quotations/${q.id}`);
  await sm.getByRole("button", { name: "Complete sale" }).click();
  await sm.getByRole("dialog").getByRole("button", { name: "Record sale" }).click();
  await sm.waitForURL(/\/sales\/deals\/[0-9a-f-]{36}$/, { timeout: 60000 });
  ok("Sale completed from the approved quotation");
  await shot(sm, "deal");

  // 7. Verify the connected records in the database
  const [v] = await sql`select status from public.vehicles where id = ${q.vehicle_id}`;
  const [r2] = await sql`select status from public.reservations where quotation_id = ${q.id}`;
  const [audit] = await sql`select count(*)::int as n from audit.audit_logs where occurred_at > now() - interval '10 minutes' and actor_employee_id is not null`;
  if (v.status !== "sold" || r2.status !== "converted") throw new Error(`Unexpected state: vehicle ${v.status}, reservation ${r2.status}`);
  ok(`Vehicle is now "sold", reservation "converted"; ${audit.n} audit entries recorded with named actors`);
  console.log("\nE2E PASSED");
} catch (error) {
  console.error("\nE2E FAILED:", error.message);
  process.exitCode = 1;
} finally {
  await browser.close();
  await sql.end();
}
