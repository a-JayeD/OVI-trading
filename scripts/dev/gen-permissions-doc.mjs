// Generates docs/PERMISSIONS.md from the database (roles × permissions as actually configured).
//   node --env-file=.env.local scripts/dev/gen-permissions-doc.mjs
import { writeFileSync } from "node:fs";
import postgres from "postgres";

const sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false });
const perms = await sql`select code, module, label, description, is_sensitive from public.permissions order by sort_order`;
const roles = await sql`select id, code, name, is_superuser from public.roles where is_active order by is_superuser desc, is_system desc, name`;
const grants = new Set((await sql`select role_id, permission_code from public.role_permissions`).map((r) => `${r.role_id}:${r.permission_code}`));
await sql.end();

const abbr = { owner: "OWN", general_manager: "GM", operations_manager: "OPS", sales_manager: "SM", sales_representative: "REP",
  inventory_manager: "INV", procurement_officer: "PRC", finance_officer: "FIN", document_manager: "DOC", marketing_officer: "MKT", auditor: "AUD" };
let md = `# Permissions & default roles

Generated from the database by \`scripts/dev/gen-permissions-doc.mjs\` — this is what is actually enforced.
Roles and their permissions are configurable in **Team & roles**; the matrix below is the initial configuration.

**Enforcement:** permission codes are checked by \`app.has_perm()\` inside RLS policies, workflow functions and column guards.
The interface hides what a user cannot do, but the database refuses it regardless. Only an Owner can grant the Owner role,
the last active Owner cannot be removed, and suspended employees lose all access immediately.

| Abbr. | Role |
|---|---|
${roles.map((r) => `| ${abbr[r.code] ?? r.code} | ${r.name}${r.is_superuser ? " — holds every permission" : ""} |`).join("\n")}

`;
let currentModule = "";
for (const p of perms) {
  if (p.module !== currentModule) {
    currentModule = p.module;
    md += `\n### ${currentModule}\n\n| Permission | ${roles.map((r) => abbr[r.code] ?? r.code).join(" | ")} |\n|---|${roles.map(() => ":-:").join("|")}|\n`;
  }
  md += `| **${p.label}**${p.is_sensitive ? " ⚠" : ""}<br/><sub>\`${p.code}\` — ${p.description ?? ""}</sub> | ${roles
    .map((r) => (r.is_superuser || grants.has(`${r.id}:${p.code}`) ? "●" : "")).join(" | ")} |\n`;
}
md += `\n⚠ = sensitive (financial margins, costs, approvals, security). ● = granted.

## Key separations of duty

- Salespeople **propose** discounts; managers approve up to the configured limit; larger discounts need *Approve any discount*.
- Nobody can decide their own approval request (enforced by a database constraint).
- Finance **records** and **confirms** payments; voiding a confirmed payment needs a separate approver (*Approve payment voids*).
- Refunds are requested by one person and approved by another (*Approve refunds*).
- Inventory managers edit vehicles but cannot see purchase prices or margins (*View vehicle costs* is separate).
- Pricing (*Set selling prices*) and website publication (*Publish to website*) are distinct from editing vehicle details.
- The Auditor can read records, reports and the audit log but cannot change anything.
`;
writeFileSync("docs/PERMISSIONS.md", md);
console.log(`docs/PERMISSIONS.md written (${perms.length} permissions × ${roles.length} roles)`);
