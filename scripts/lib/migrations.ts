/**
 * Shared migration logic used by the local database server, the remote
 * migration CLI and the test harness.
 *
 * Migrations live in supabase/migrations (Supabase CLI naming) and are
 * applied in filename order, each inside its own transaction. Applied
 * migrations are tracked in ovi_meta.schema_migrations with a checksum so an
 * edited, already-applied migration is detected instead of silently skipped.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

export const ROOT = process.cwd();
export const MIGRATIONS_DIR = path.join(ROOT, "supabase", "migrations");
export const SHIM_FILE = path.join(ROOT, "db", "local", "supabase-shim.sql");

export interface Migration {
  name: string;
  sql: string;
  checksum: string;
}

/** Minimal executor so the same logic works with PGlite and postgres.js. */
export interface SqlExecutor {
  /** Execute one or more statements without parameters. */
  exec(sql: string): Promise<void>;
  /** Run a parameterised query and return rows. */
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
}

export function loadMigrations(): Migration[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((name) => {
      const sql = readFileSync(path.join(MIGRATIONS_DIR, name), "utf8");
      return { name, sql, checksum: createHash("sha256").update(sql).digest("hex") };
    });
}

export function loadShim(): string {
  return readFileSync(SHIM_FILE, "utf8");
}

const BOOKKEEPING = `
  create schema if not exists ovi_meta;
  create table if not exists ovi_meta.schema_migrations (
    name        text primary key,
    checksum    text not null,
    applied_at  timestamptz not null default now()
  );
  revoke all on schema ovi_meta from public;
`;

export async function applyMigrations(
  db: SqlExecutor,
  log: (msg: string) => void = console.log,
): Promise<string[]> {
  await db.exec(BOOKKEEPING);
  const applied = new Map(
    (await db.query<{ name: string; checksum: string }>(
      "select name, checksum from ovi_meta.schema_migrations",
    )).map((r) => [r.name, r.checksum]),
  );

  const newlyApplied: string[] = [];
  for (const m of loadMigrations()) {
    const previous = applied.get(m.name);
    if (previous) {
      if (previous !== m.checksum) {
        throw new Error(
          `Migration ${m.name} was modified after it was applied. ` +
            "Create a new migration instead of editing an applied one.",
        );
      }
      continue;
    }
    log(`  applying ${m.name}`);
    try {
      await db.exec(
        `begin;\n${m.sql}\n;insert into ovi_meta.schema_migrations (name, checksum) values ('${m.name}', '${m.checksum}');\ncommit;`,
      );
    } catch (error) {
      await db.exec("rollback").catch(() => undefined);
      throw new Error(`Migration ${m.name} failed: ${(error as Error).message}`);
    }
    newlyApplied.push(m.name);
  }
  return newlyApplied;
}
