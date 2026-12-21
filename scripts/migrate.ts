/**
 * Apply pending migrations to the database in DATABASE_URL (e.g. Supabase).
 *
 *   DATABASE_URL=postgres://… npm run db:migrate
 *
 * Use the direct or session-pooler connection string (port 5432) as the
 * `postgres` role. Never apply db/local/supabase-shim.sql to Supabase.
 */
import postgres from "postgres";
import { applyMigrations } from "./lib/migrations";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const sql = postgres(url, { max: 1, prepare: false, onnotice: () => undefined });
  try {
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
