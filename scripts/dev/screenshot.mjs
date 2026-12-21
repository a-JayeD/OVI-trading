// Dev helper: screenshot pages as a demo user.
//   node --env-file=.env.local scripts/dev/screenshot.mjs <email> <outDir> <path> [path...] [--mobile] [--dark]
import { mkdirSync } from "node:fs";
import path from "node:path";
import { SignJWT } from "jose";
import postgres from "postgres";
import { chromium } from "playwright";

const args = process.argv.slice(2);
const mobile = args.includes("--mobile");
const dark = args.includes("--dark");
const [email, outDir, ...paths] = args.filter((a) => !a.startsWith("--"));
mkdirSync(outDir, { recursive: true });

const sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false });
const [u] = await sql`select id from auth.users where email = ${email}`;
await sql.end();
const token = await new SignJWT({ role: "authenticated" }).setProtectedHeader({ alg: "HS256" }).setSubject(u.id)
  .setIssuer("ovi-drive").setIssuedAt().setExpirationTime("1h").sign(new TextEncoder().encode(process.env.LOCAL_AUTH_SECRET));

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
  deviceScaleFactor: mobile ? 2 : 1,
});
await context.addCookies([{ name: "ovi_session", value: token, domain: "localhost", path: "/" }]);
if (dark) await context.addInitScript(() => localStorage.setItem("ovi-theme", "dark"));
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
for (const p of paths) {
  await page.goto(`http://localhost:3000${p}`, { waitUntil: "networkidle", timeout: 180000 });
  const file = path.join(outDir, (p.replace(/[^a-z0-9]+/gi, "_") || "root") + (mobile ? "_m" : "") + (dark ? "_d" : "") + ".png");
  await page.screenshot({ path: file, fullPage: true });
  console.log("saved", file);
}
if (errors.length) console.log("BROWSER ERRORS:\n" + errors.join("\n"));
await browser.close();
