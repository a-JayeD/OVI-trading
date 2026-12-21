import { timingSafeEqual } from "node:crypto";
import { env } from "@/server/env";
import { runDailyJobs } from "@/server/housekeeping";

/**
 * Scheduled housekeeping: expires reservations and raises follow-up and
 * overdue-payment reminders. Call hourly or daily from a scheduler (e.g. a
 * Render Cron Job) with: Authorization: Bearer <CRON_SECRET>
 */
function authorized(req: Request) {
  const secret = env().CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function handle(req: Request) {
  if (!authorized(req)) return new Response("Unauthorized", { status: 401 });
  const result = await runDailyJobs();
  return Response.json({ ok: true, result, ranAt: new Date().toISOString() });
}

export const GET = handle;
export const POST = handle;
