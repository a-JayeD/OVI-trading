// End-to-end browser test of shared-cost allocation (procurement) and the public showroom enquiry.
//   node --env-file=.env.local scripts/e2e-operations.mjs [screenshotDir]
import postgres from "postgres";
import { chromium } from "playwright";

const BASE = process.env.SMOKE_BASE ?? "http://localhost:3000";
const shots = process.argv[2];
const sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false });
const browser = await chromium.launch();
let step = 0;
const ok = (msg) => console.log(`  ✔ ${++step}. ${msg}`);
const toast = (page, text) => page.locator("[aria-live=polite]").getByText(text, { exact: false }).first().waitFor({ timeout: 60000 });
const shot = async (page, name) => { if (shots) await page.screenshot({ path: `${shots}/e2e_${name}.png`, fullPage: true }); };

try {
  // --- Shared-cost allocation -------------------------------------------------
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.log("    [browser error]", e.message));
  await page.goto(`${BASE}/login`);
  await page.fill("#email", "owner@demo.ovidrive.local");
  await page.fill("#password", "Demo@2026!");
  await page.click("button[type=submit]");
  await page.waitForURL("**/dashboard", { timeout: 120000 });

  const vehicles = await sql`
    select v.id, v.stock_no from public.vehicles v join public.vehicle_statuses s on s.code = v.status
    where s.stage in ('pipeline', 'stock', 'committed') order by v.stock_no limit 2`;
  if (vehicles.length < 2) throw new Error("need two active vehicles in the demo data");

  await page.goto(`${BASE}/procurement?tab=costs`);
  await page.getByRole("button", { name: "Share a cost" }).first().click();
  const dlg = page.getByRole("dialog");
  await dlg.locator("select[name=category]").selectOption("port_handling");
  await dlg.locator("input[name=amount]").fill("50000.01");
  for (const v of vehicles) await dlg.getByRole("checkbox", { name: new RegExp(v.stock_no) }).check();
  await dlg.getByText("৳ 25,000.00").first().waitFor({ timeout: 10000 }); // live preview of the split
  await dlg.locator("textarea[name=description]").fill("Port handling, e2e test");
  await shot(page, "allocation_dialog");
  await dlg.getByRole("button", { name: "Allocate to 2 vehicles" }).click();
  await toast(page, "Cost shared across 2 vehicles");
  const lines = await sql`
    select allocation_group_id, amount from public.vehicle_costs
    where source_type = 'allocation' and description like 'Port handling, e2e test%' and status = 'active' order by created_at desc, amount limit 2`;
  const total = lines.reduce((s, l) => s + Number(l.amount), 0);
  if (lines.length !== 2 || Math.round(total * 100) !== 5000001 || lines[0].allocation_group_id !== lines[1].allocation_group_id) {
    throw new Error(`unexpected allocation lines: ${JSON.stringify(lines)}`);
  }
  ok(`Shared cost allocated through the dialog: ${lines.map((l) => l.amount).join(" + ")} = 50,000.01`);

  await page.goto(`${BASE}/procurement?tab=costs`);
  await page.getByRole("button", { name: "Void" }).first().click();
  const vdlg = page.getByRole("dialog");
  await vdlg.locator("textarea[name=reason]").fill("Entered twice (e2e test)");
  await vdlg.getByRole("button", { name: "Void allocation" }).click();
  await toast(page, "Allocation voided");
  const [after] = await sql`select count(*) filter (where status = 'active')::int as active from public.vehicle_costs where allocation_group_id = ${lines[0].allocation_group_id}`;
  if (after.active !== 0) throw new Error("allocation lines still active after void");
  ok("Allocation voided as a whole; lines kept in history");
  await context.close();

  // --- Public showroom enquiry ----------------------------------------------
  // Start from a clean enquiry window so repeated runs are not rate limited.
  await sql`delete from app.rate_limit_buckets where key like 'enquiry:%'`;
  const [pub] = await sql`
    select v.stock_no from public.vehicles v
    where v.is_public and app.public_listing_status(v.status) = 'available' order by v.stock_no limit 1`;
  const visitor = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  visitor.on("pageerror", (e) => console.log("    [browser error]", e.message));
  await visitor.goto(`${BASE}/showroom`);
  await visitor.locator(`a[href="/showroom/${pub.stock_no}"]`).first().click();
  await visitor.waitForURL(`**/showroom/${pub.stock_no}`, { timeout: 60000 });
  await shot(visitor, "showroom_vehicle");
  const phone = `0171${String(Date.now()).slice(-7)}`;
  await visitor.fill("input[name=name]", "Showroom Visitor (test)");
  await visitor.fill("input[name=phone]", phone);
  await visitor.selectOption("select[name=type]", "test_drive");
  await visitor.locator("input[name=preferredDate]").waitFor();
  await visitor.fill("textarea[name=message]", "Is it available this weekend?");
  await visitor.getByRole("button", { name: "Send enquiry" }).click();
  await visitor.getByText("We have your enquiry").waitFor({ timeout: 60000 });
  const reference = (await visitor.locator("span.font-mono").first().textContent())?.trim();
  const [lead] = await sql`
    select l.lead_no, v.stock_no from public.leads l join public.customers c on c.id = l.customer_id
    left join public.vehicles v on v.id = l.vehicle_id where c.phone_key = app.normalize_phone(${phone}) order by l.created_at desc limit 1`;
  if (!lead || lead.lead_no !== reference || lead.stock_no !== pub.stock_no) throw new Error(`lead not created as expected: ${JSON.stringify(lead)} vs ${reference}`);
  ok(`Showroom enquiry created lead ${lead.lead_no} for ${lead.stock_no}`);

  console.log("\nOPERATIONS E2E PASSED");
} catch (e) {
  console.error("OPERATIONS E2E FAILED:", e.message);
  process.exitCode = 1;
} finally {
  await browser.close();
  await sql.end();
}
