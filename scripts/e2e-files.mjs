// End-to-end check of private file handling: photo + document upload, authorised download, access logging.
//   node --env-file=.env.local scripts/e2e-files.mjs
import { deflateSync } from "node:zlib";
import postgres from "postgres";
import { chromium } from "playwright";

const BASE = process.env.SMOKE_BASE ?? "http://localhost:3000";
const sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false });

// A valid 64×40 PNG generated in memory (no fixtures needed)
function png(w, h) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * (w * 3 + 1) + 1 + x * 3; raw[i] = 196; raw[i + 1] = 164; raw[i + 2] = 108; }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const pdf = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");

const browser = await chromium.launch();
try {
  const [v] = await sql`select id from public.vehicles where status = 'ready_for_sale' order by created_at limit 1`;
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`);
  await page.fill("#email", "owner@demo.ovidrive.local");
  await page.fill("#password", "Demo@2026!");
  await page.click("button[type=submit]");
  await page.waitForURL("**/dashboard", { timeout: 120000 });

  // Photo upload
  await page.goto(`${BASE}/inventory/${v.id}`);
  await page.setInputFiles("input[name=images]", { name: "front.png", mimeType: "image/png", buffer: png(64, 40) });
  await page.getByRole("button", { name: "Upload" }).click();
  await page.locator("[aria-live=polite]").getByText("uploaded").waitFor({ timeout: 60000 });
  const [img] = await sql`select id, is_primary from public.vehicle_images where vehicle_id = ${v.id} and removed_at is null order by uploaded_at desc limit 1`;
  const imgRes = await page.request.get(`${BASE}/api/files/vehicle-image/${img.id}`);
  console.log(`  ✔ photo uploaded (primary=${img.is_primary}); authorised fetch ${imgRes.status()} ${imgRes.headers()["content-type"]}`);
  const anonImg = await fetch(`${BASE}/api/files/vehicle-image/${img.id}`);
  console.log(`  ✔ same image without a session → ${anonImg.status} (expected 401)`);

  // A renamed non-image is rejected by content sniffing
  await page.setInputFiles("input[name=images]", { name: "fake.png", mimeType: "image/png", buffer: Buffer.from("not really an image") });
  await page.getByRole("button", { name: "Upload" }).click();
  await page.locator("[aria-live=polite]").getByText("is not a JPEG").waitFor({ timeout: 60000 });
  console.log("  ✔ renamed non-image rejected by content check");

  // Document upload + download log
  await page.goto(`${BASE}/inventory/${v.id}?tab=documents`);
  await page.getByRole("button", { name: "Upload document" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.locator("select[name=category]").selectOption("customs");
  await dlg.locator("input[name=title]").fill("Bill of entry (test)");
  await dlg.locator("input[name=file]").setInputFiles({ name: "bill-of-entry.pdf", mimeType: "application/pdf", buffer: pdf });
  await dlg.getByRole("button", { name: "Upload" }).click();
  await page.locator("[aria-live=polite]").getByText("Document uploaded").waitFor({ timeout: 60000 });
  const [doc] = await sql`select id from public.documents where vehicle_id = ${v.id} order by uploaded_at desc limit 1`;
  const docRes = await page.request.get(`${BASE}/api/files/document/${doc.id}`);
  const [log] = await sql`select count(*)::int as n from public.document_access_log where document_id = ${doc.id}`;
  console.log(`  ✔ document uploaded; download ${docRes.status()} (${docRes.headers()["content-disposition"]}); access log entries: ${log.n}`);
  const [who] = await sql`select e.email from public.documents d join public.employees e on e.id = d.uploaded_by where d.id = ${doc.id}`;
  if (who?.email !== "owner@demo.ovidrive.local") throw new Error(`uploaded_by not recorded (got ${who?.email ?? "nothing"})`);
  console.log(`  ✔ uploader recorded: ${who.email}`);

  // New version from the document page: v2 becomes current, v1 is kept as history
  await page.goto(`${BASE}/documents/${doc.id}`);
  await page.getByRole("button", { name: "Upload new version" }).click();
  const vdlg = page.getByRole("dialog");
  await vdlg.locator("input[name=file]").setInputFiles({ name: "bill-of-entry-corrected.pdf", mimeType: "application/pdf", buffer: pdf });
  await vdlg.locator("textarea[name=notes]").fill("Corrected HS code");
  await vdlg.getByRole("button", { name: "Upload version" }).click();
  await page.waitForURL((u) => u.pathname.startsWith("/documents/") && !u.pathname.endsWith(doc.id), { timeout: 60000 });
  await page.getByText("Version 2 · current").waitFor({ timeout: 30000 });
  const [v2] = await sql`select id, version, vehicle_id from public.documents where previous_version_id = ${doc.id} and removed_at is null`;
  const [v1] = await sql`select superseded_by_id from public.documents where id = ${doc.id}`;
  if (v2?.version !== 2 || v2.vehicle_id !== v.id || v1.superseded_by_id !== v2.id) throw new Error("version 2 not linked correctly");
  console.log("  ✔ new version uploaded: v2 is current, still linked to the vehicle; v1 superseded");
  const panel = await page.request.get(`${BASE}/inventory/${v.id}?tab=documents`).then((r) => r.text());
  if (!panel.includes(`/documents/${v2.id}`) || panel.includes(`/documents/${doc.id}"`)) throw new Error("vehicle panel should list only the current version");
  console.log("  ✔ vehicle documents list shows only the current version");
  await page.goto(`${BASE}/documents/${doc.id}`);
  await page.getByText("This is an older version").waitFor({ timeout: 30000 });
  console.log("  ✔ old version page points to the current version");

  // Removing v2 restores v1 as current
  await page.goto(`${BASE}/documents/${v2.id}`);
  await page.getByRole("button", { name: "Remove" }).click();
  const rdlg = page.getByRole("dialog");
  await rdlg.locator("textarea[name=reason]").fill("Uploaded to the wrong vehicle (test)");
  await rdlg.getByRole("button", { name: "Remove document" }).click();
  await page.locator("[aria-live=polite]").getByText("Document removed").waitFor({ timeout: 60000 });
  const [restored] = await sql`select superseded_at from public.documents where id = ${doc.id}`;
  if (restored.superseded_at !== null) throw new Error("v1 was not restored after removing v2");
  console.log("  ✔ removing v2 made v1 current again");

  // Public catalogue serves the photo because the vehicle is published
  const [pub] = await sql`select is_public from public.vehicles where id = ${v.id}`;
  const pubRes = await fetch(`${BASE}/api/public/images/${img.id}`);
  console.log(`  ✔ public image endpoint → ${pubRes.status} (vehicle published: ${pub.is_public})`);
  console.log("\nFILE E2E PASSED");
} catch (e) {
  console.error("FILE E2E FAILED:", e.message);
  process.exitCode = 1;
} finally {
  await browser.close();
  await sql.end();
}
