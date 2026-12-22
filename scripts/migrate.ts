/**
 * Apply pending migrations to the database in DATABASE_URL.
 *
 *   DATABASE_URL=postgres://… npm run db:migrate
 *
 * Supabase: use the direct or session-pooler connection string (port 5432) as
 * the `postgres` role. Never apply db/local/supabase-shim.sql to Supabase.
 *
 * Plain Postgres such as Neon (AUTH_MODE=password): db/postgres/platform.sql is
 * applied first if the database has no auth.users table yet.
 *
 * `--vercel` (used by the Vercel build) migrates only for production
 * deployments, so a preview build never changes the production database.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { applyMigrations, ROOT } from "./lib/migrations";

const LOCK_KEY = 8_314_202_612; // any constant: serialises concurrent deployments

/** Migrations hold a session-level lock, so bypass Neon's transaction pooler. */
function directUrl(url: string): string {
  const u = new URL(url);
  if (u.hostname.endsWith(".neon.tech")) u.hostname = u.hostname.replace(/^([^.]+)-pooler\./, "$1.");
  return u.toString();
}

async function main() {
  if (process.argv.includes("--vercel") && process.env.VERCEL_ENV !== "production") {
    console.log(`Skipping migrations (VERCEL_ENV=${process.env.VERCEL_ENV ?? "unset"}).`);
    return;
  }
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const sql = postgres(directUrl(url), { max: 1, prepare: false, onnotice: () => undefined });
  try {
    await sql`select pg_advisory_lock(${LOCK_KEY}::bigint)`;
    if (process.env.AUTH_MODE === "password") {
      const [{ ready }] = await sql<{ ready: boolean }[]>`select to_regclass('auth.users') is not null as ready`;
      if (!ready) {
        console.log("  creating the auth platform schema");
        await sql.begin(async (tx) => {
          await tx.unsafe(readFileSync(path.join(ROOT, "db", "postgres", "platform.sql"), "utf8"));
        });
      }
    }
    const applied = await applyMigrations({
      exec: async (text) => {
        await sql.unsafe(text);
      },
      query: async (text, params) => (await sql.unsafe(text, (params ?? []) as never[])) as never[],
    });
    console.log(applied.length ? `Applied ${applied.length} migration(s).` : "Database schema is up to date.");
  } finally {
    await sql.end();
  }
}

main().catch((error) => {
  console.error(error.message ?? error);
  process.exit(1);
});
