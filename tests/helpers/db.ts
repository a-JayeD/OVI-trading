/**
 * Test harness: a fresh embedded Postgres (PGlite) with the Supabase shim and
 * every migration applied. Tests act as real users by switching to the
 * `authenticated` role with JWT claims, exactly like the application does, so
 * RLS policies, column privileges and triggers are all exercised.
 */
import { PGlite, type Transaction } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { applyMigrations, loadShim } from "../../scripts/lib/migrations";

export type Tx = Transaction;

export interface TestDb {
  pg: PGlite;
  /** Run SQL as the database owner (bypasses RLS) — for setup only. */
  sys<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Run a callback inside a transaction as the given auth user. */
  as<T>(userId: string, fn: (q: Query) => Promise<T>): Promise<T>;
  /** Run a callback as an anonymous (public website) visitor. */
  anon<T>(fn: (q: Query) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export type Query = <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<T[]>;

let snapshot: Blob | File | null = null;

async function freshPg(): Promise<PGlite> {
  const extensions = { btree_gist, pgcrypto };
  if (snapshot) {
    return PGlite.create({ loadDataDir: snapshot, extensions });
  }
  const pg = await PGlite.create({ extensions });
  await pg.exec(loadShim());
  await applyMigrations(
    {
      exec: async (sql) => {
        await pg.exec(sql);
      },
      query: async (sql, params) => (await pg.query(sql, params)).rows as never[],
    },
    () => undefined,
  );
  snapshot = await pg.dumpDataDir("none");
  return pg;
}

export async function createTestDb(): Promise<TestDb> {
  const pg = await freshPg();

  const run = (tx: Tx | PGlite): Query =>
    async (sql, params) => (await tx.query(sql, params as unknown[])).rows as never[];

  return {
    pg,
    sys: (sql, params) => run(pg)(sql, params),
    as: (userId, fn) =>
      pg.transaction(async (tx) => {
        await tx.query(
          "select set_config('request.jwt.claims', $1, true), set_config('role', 'authenticated', true)",
          [JSON.stringify({ sub: userId, role: "authenticated" })],
        );
        return fn(run(tx));
      }),
    anon: (fn) =>
      pg.transaction(async (tx) => {
        await tx.query(
          "select set_config('request.jwt.claims', $1, true), set_config('role', 'anon', true)",
          [JSON.stringify({ role: "anon" })],
        );
        return fn(run(tx));
      }),
    close: () => pg.close(),
  };
}

let counter = 0;

/** Create an auth user + active employee with the given role codes. */
export async function createEmployee(
  db: TestDb,
  name: string,
  roleCodes: string[],
): Promise<{ userId: string; employeeId: string }> {
  counter += 1;
  const email = `${name.toLowerCase().replace(/\W+/g, ".")}.${counter}@test.local`;
  const [user] = await db.sys<{ id: string }>(
    "insert into auth.users (email, encrypted_password) values ($1, extensions.crypt('Passw0rd!', extensions.gen_salt('bf', 4))) returning id",
    [email],
  );
  const [emp] = await db.sys<{ id: string }>(
    `insert into public.employees (user_id, employee_code, full_name, email, account_status)
     values ($1, $2, $3, $4, 'active') returning id`,
    [user.id, `T-${counter}`, name, email],
  );
  for (const code of roleCodes) {
    await db.sys(
      "insert into public.employee_roles (employee_id, role_id) select $1, id from public.roles where code = $2",
      [emp.id, code],
    );
  }
  return { userId: user.id, employeeId: emp.id };
}

/** Expect a promise to reject with a message matching the pattern. */
export async function rejects(promise: Promise<unknown>, pattern: RegExp): Promise<void> {
  try {
    await promise;
  } catch (error) {
    const message = (error as Error).message;
    if (!pattern.test(message)) {
      throw new Error(`Expected error matching ${pattern} but got: ${message}`);
    }
    return;
  }
  throw new Error(`Expected rejection matching ${pattern}, but the operation succeeded`);
}
