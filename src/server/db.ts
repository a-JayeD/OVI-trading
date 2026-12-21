import "server-only";
import postgres from "postgres";
import { env } from "./env";

/**
 * Database access for the whole application.
 *
 * Every query runs inside a transaction that first switches to the
 * `authenticated` (or `anon`) Postgres role and sets the user's JWT claims —
 * the same mechanism Supabase's Data API uses. Row Level Security therefore
 * applies to every query, even if application code has a bug.
 *
 * `withSystem` runs as the connection owner and bypasses RLS. It is reserved
 * for sign-in, background jobs and operations that have no user, and must
 * never be used to serve user-requested data.
 */

export type Sql = postgres.TransactionSql<Record<string, unknown>>;

declare global {
  var __oviSql: postgres.Sql | undefined;
}

function client(): postgres.Sql {
  if (!globalThis.__oviSql) {
    const e = env();
    globalThis.__oviSql = postgres(e.DATABASE_URL, {
      max: e.DB_POOL_MAX,
      prepare: e.DB_PREPARE === "true",
      idle_timeout: 30,
      connect_timeout: 15,
      onnotice: () => undefined,
      connection: { application_name: "ovi-drive" },
    });
  }
  return globalThis.__oviSql;
}

const TZ = "Asia/Dhaka";

export async function withUser<T>(userId: string, fn: (sql: Sql) => Promise<T>): Promise<T> {
  return client().begin(async (sql) => {
    await sql`
      select set_config('request.jwt.claims', ${JSON.stringify({ sub: userId, role: "authenticated" })}, true),
             set_config('role', 'authenticated', true),
             set_config('timezone', ${TZ}, true)`;
    return fn(sql);
  }) as Promise<T>;
}

export async function withAnon<T>(fn: (sql: Sql) => Promise<T>): Promise<T> {
  return client().begin(async (sql) => {
    await sql`
      select set_config('request.jwt.claims', ${JSON.stringify({ role: "anon" })}, true),
             set_config('role', 'anon', true),
             set_config('timezone', ${TZ}, true)`;
    return fn(sql);
  }) as Promise<T>;
}

export async function withSystem<T>(fn: (sql: Sql) => Promise<T>): Promise<T> {
  return client().begin(async (sql) => {
    await sql`select set_config('timezone', ${TZ}, true)`;
    return fn(sql);
  }) as Promise<T>;
}
