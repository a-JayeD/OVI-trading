import "server-only";
import { withSystem } from "../db";

/**
 * Fixed-window rate limiter for sensitive endpoints (sign-in, public enquiry
 * form). Counters live in the database (app.rate_limit_buckets), so limits
 * hold across every application instance and survive restarts. If the
 * database cannot be reached, a per-instance in-memory window is used so the
 * limit still applies. Supabase Auth applies its own server-side limits too.
 */
export interface RateLimitResult {
  allowed: boolean;
  retryAfterSec: number;
}

export async function rateLimit(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
  const windowSec = Math.max(1, Math.ceil(windowMs / 1000));
  try {
    const [row] = await withSystem((sql) => sql<{ retry: number }[]>`
      select app.rate_limit_hit(${key.slice(0, 300)}, ${limit}, ${windowSec}) as retry`);
    const retry = Number(row?.retry ?? 0);
    return { allowed: retry === 0, retryAfterSec: retry };
  } catch (error) {
    console.error("shared rate limiter unavailable; using in-memory fallback", error);
    return memoryRateLimit(key, limit, windowMs);
  }
}

type Bucket = { count: number; resetAt: number };
const buckets = new Map<string, Bucket>();

export function memoryRateLimit(key: string, limit: number, windowMs: number, now = Date.now()): RateLimitResult {
  if (buckets.size > 10_000) {
    for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
  }
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }
  bucket.count += 1;
  if (bucket.count > limit) {
    return { allowed: false, retryAfterSec: Math.ceil((bucket.resetAt - now) / 1000) };
  }
  return { allowed: true, retryAfterSec: 0 };
}
