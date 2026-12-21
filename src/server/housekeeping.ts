import "server-only";
import { withSystem } from "./db";

/**
 * Time-based workflow rules (reservation expiry, reminders) run from the
 * /api/cron/daily endpoint in production. As a safety net — and so a local
 * demo behaves correctly without a scheduler — authenticated page loads also
 * trigger reservation expiry at most once every 10 minutes per instance.
 */
let lastRun = 0;
const INTERVAL_MS = 10 * 60 * 1000;

export async function maybeRunHousekeeping(): Promise<void> {
  const now = Date.now();
  if (now - lastRun < INTERVAL_MS) return;
  lastRun = now;
  try {
    await withSystem((sql) => sql`select app.expire_reservations()`);
  } catch (error) {
    console.error("housekeeping failed", error);
  }
}

export async function runDailyJobs(): Promise<unknown> {
  const [row] = await withSystem((sql) => sql<{ result: unknown; purged: number }[]>`
    select app.run_daily_jobs() as result, app.purge_rate_limits() as purged`);
  lastRun = Date.now();
  return row ? { ...(row.result as object), rateLimitBucketsPurged: row.purged } : null;
}
