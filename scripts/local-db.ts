/**
 * Local embedded Postgres for demos and development — no Docker required.
 *
 *   npm run db:local          start the server (applies pending migrations)
 *   npm run db:local -- --reset   wipe .data/pglite (and local uploads) first
 *
 * Data is persisted in .data/pglite. The server speaks the Postgres wire
 * protocol on 127.0.0.1 (default port 54329), so the application connects
 * with an ordinary DATABASE_URL. Use DB_POOL_MAX=1 and DB_PREPARE=false with
 * this server (PGlite is a single-session database behind a multiplexer).
 *
 * This is NOT a production database. Production uses Supabase Postgres.
 */
import { existsSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { applyMigrations, loadShim, ROOT } from "./lib/migrations";

const DATA_DIR = path.join(ROOT, ".data", "pglite");
const PORT = Number(process.env.LOCAL_DB_PORT ?? 54329);

async function main() {
  if (process.argv.includes("--reset")) {
    rmSync(DATA_DIR, { recursive: true, force: true });
    // Uploaded files belong to the wiped records, so remove them too.
    rmSync(path.join(ROOT, ".data", "storage"), { recursive: true, force: true });
    console.log("• Local database and uploaded files wiped");
  }
  const fresh = !existsSync(path.join(DATA_DIR, "PG_VERSION"));
  mkdirSync(DATA_DIR, { recursive: true });

  const db = await PGlite.create({ dataDir: DATA_DIR, extensions: { btree_gist, pgcrypto } });
  if (fresh) {
    console.log("• Creating local database (Supabase compatibility shim)");
    await db.exec(loadShim());
  }
  const applied = await applyMigrations({
    exec: async (sql) => {
      await db.exec(sql);
    },
    query: async (sql, params) => (await db.query(sql, params)).rows as never[],
  });
  console.log(applied.length ? `• Applied ${applied.length} migration(s)` : "• Schema is up to date");

  const server = new PGLiteSocketServer({ db, port: PORT, host: "127.0.0.1", maxConnections: 4 });
  await server.start();
  console.log(`\n  OVI DRIVE local database ready → postgres://postgres:postgres@127.0.0.1:${PORT}/postgres\n`);

  const shutdown = async () => {
    console.log("\n• Stopping local database…");
    await server.stop();
    await db.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
