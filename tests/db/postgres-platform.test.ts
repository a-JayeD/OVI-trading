/**
 * Plain managed Postgres (AUTH_MODE=password, e.g. Neon): db/postgres/platform.sql
 * must provide everything the migrations and RLS need, for a database owner who
 * is not a superuser, and must be safe to run again.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyMigrations, ROOT } from "../../scripts/lib/migrations";

const platform = readFileSync(path.join(ROOT, "db", "postgres", "platform.sql"), "utf8");
let pg: PGlite;
let ownerId: string;

const asUser = <T>(sub: string, sql: string) =>
  pg.transaction(async (tx) => {
    await tx.query("select set_config('role', 'authenticated', true), set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub, role: "authenticated" }),
    ]);
    return (await tx.query<T>(sql)).rows;
  });

beforeAll(async () => {
  pg = await PGlite.create({ extensions: { btree_gist, pgcrypto } });
  await pg.exec("create role app_owner createrole bypassrls; grant create on database postgres to app_owner; alter schema public owner to app_owner; set role app_owner;");
  await pg.exec(platform);
  await pg.exec(platform); // idempotent
  await applyMigrations(
    { exec: async (s) => void (await pg.exec(s)), query: async (s, p) => (await pg.query(s, p)).rows as never[] },
    () => undefined,
  );
  ownerId = (await pg.query<{ id: string }>(
    "insert into auth.users (email, encrypted_password) values ('owner@example.test', extensions.crypt('Secret12345', extensions.gen_salt('bf', 4))) returning id",
  )).rows[0]!.id;
  await pg.query("insert into public.employees (user_id, employee_code, full_name, email, account_status) values ($1, 'EMP-0001', 'Owner', 'owner@example.test', 'active')", [ownerId]);
  await pg.query("insert into public.employee_roles (employee_id, role_id) select e.id, r.id from public.employees e, public.roles r where r.code = 'owner'");
});
afterAll(() => pg.close());

describe("plain Postgres platform schema", () => {
  it("identifies the signed-in user to RLS", async () => {
    expect(await asUser(ownerId, "select full_name from public.employees")).toEqual([{ full_name: "Owner" }]);
    expect(await asUser("00000000-0000-0000-0000-000000000000", "select full_name from public.employees")).toEqual([]);
  });

  it("never exposes password hashes to application roles", async () => {
    await expect(asUser(ownerId, "select encrypted_password from auth.users")).rejects.toThrow(/permission denied/);
  });

  it("verifies bcrypt passwords", async () => {
    const check = (pw: string) => pg.query<{ n: number }>("select count(*)::int as n from auth.users where encrypted_password = extensions.crypt($1, encrypted_password)", [pw]).then((r) => r.rows[0]!.n);
    expect(await check("Secret12345")).toBe(1);
    expect(await check("secret12345")).toBe(0);
  });
});
