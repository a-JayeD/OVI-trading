/**
 * Platform services: the shared (database-backed) rate limiter used by
 * sign-in and the public enquiry form, and the public showroom functions.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, rejects, type TestDb } from "../helpers/db";
import { createTeam, readyVehicle, type Team } from "../helpers/fixtures";

let db: TestDb;
let team: Team;
let stockNo: string;

beforeAll(async () => {
  db = await createTestDb();
  team = await createTeam(db);
  const vehicleId = await readyVehicle(db, team, { price: 21_000_000 });
  await db.sys(
    `update public.vehicles set is_public = true, public_description = 'One owner', internal_notes = 'SECRET-NOTE',
       features = '{"Sunroof","360 camera"}' where id = $1`,
    [vehicleId],
  );
  stockNo = (await db.sys<{ stock_no: string }>("select stock_no from public.vehicles where id = $1", [vehicleId]))[0]!.stock_no;
});
afterAll(() => db.close());

describe("shared rate limiter", () => {
  const hit = (key: string, limit = 3, windowSec = 60) =>
    db.sys<{ retry: number }>("select app.rate_limit_hit($1, $2, $3) as retry", [key, limit, windowSec]).then((r) => r[0]!.retry);

  it("allows up to the limit in a window, then reports seconds to wait", async () => {
    expect(await hit("login:a@example.com")).toBe(0);
    expect(await hit("login:a@example.com")).toBe(0);
    expect(await hit("login:a@example.com")).toBe(0);
    const retry = await hit("login:a@example.com");
    expect(retry).toBeGreaterThan(0);
    expect(retry).toBeLessThanOrEqual(60);
    expect(await hit("login:b@example.com")).toBe(0); // keys are independent
  });

  it("opens a new window once the old one has passed", async () => {
    await db.sys("update app.rate_limit_buckets set window_start = now() - interval '2 minutes' where key = 'login:a@example.com'");
    expect(await hit("login:a@example.com")).toBe(0);
  });

  it("purges expired buckets", async () => {
    await db.sys("update app.rate_limit_buckets set window_start = now() - interval '2 days' where key = 'login:b@example.com'");
    await db.sys("select app.purge_rate_limits()");
    const rows = await db.sys("select key from app.rate_limit_buckets where key = 'login:b@example.com'");
    expect(rows).toHaveLength(0);
  });

  it("is not callable by website visitors or employees", async () => {
    await rejects(db.anon((q) => q("select app.rate_limit_hit('x', 1, 60)")), /permission denied/);
    await rejects(db.as(team.owner, (q) => q("select app.rate_limit_hit('x', 1, 60)")), /permission denied/);
    await rejects(db.anon((q) => q("select * from app.rate_limit_buckets")), /permission denied/);
  });
});

describe("public showroom", () => {
  it("returns one published vehicle by stock number, without internal fields", async () => {
    const rows = await db.anon((q) => q("select * from app.public_vehicle($1)", [stockNo]));
    expect(rows).toHaveLength(1);
    const v = rows[0]!;
    expect(v.stock_no).toBe(stockNo);
    expect(Number(v.price)).toBe(21_000_000);
    expect(v.features).toEqual(["Sunroof", "360 camera"]);
    expect(JSON.stringify(v)).not.toContain("SECRET-NOTE");
    expect(Object.keys(v)).not.toEqual(expect.arrayContaining(["id", "chassis_no", "internal_notes", "total_count"]));
  });

  it("returns nothing for unpublished or unknown vehicles", async () => {
    await db.sys("update public.vehicles set is_public = false where stock_no = $1", [stockNo]);
    expect(await db.anon((q) => q("select * from app.public_vehicle($1)", [stockNo]))).toHaveLength(0);
    await db.sys("update public.vehicles set is_public = true where stock_no = $1", [stockNo]);
    expect(await db.anon((q) => q("select * from app.public_vehicle('VH-0000-99999')"))).toHaveLength(0);
  });

  it("exposes the company's public contact details only", async () => {
    await db.sys("update public.company_settings set phone = '+880 1700-000000', quotation_terms = 'INTERNAL-TERMS' where id");
    const rows = await db.anon((q) => q("select * from app.public_company_profile()"));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.phone).toBe("+880 1700-000000");
    expect(JSON.stringify(rows[0])).not.toContain("INTERNAL-TERMS");
  });

  it("lists the brands and body types that have published vehicles", async () => {
    const rows = await db.anon((q) => q<{ kind: string; value: string; label: string }>("select * from app.public_catalogue_facets()"));
    expect(rows.some((r) => r.kind === "brand" && r.value === "Toyota")).toBe(true);
    expect(rows.some((r) => r.kind === "body_type" && r.value === "mpv")).toBe(true);
  });
});
