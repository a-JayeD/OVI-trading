/**
 * Preview of app.allocate_shared_cost(): each vehicle's share is rounded to
 * the cent and the last vehicle absorbs the rounding difference, so the
 * shares always add up to the bill. The database computes the binding
 * figures; this mirrors it for the on-screen preview.
 */
export type AllocationMethod = "equal" | "by_purchase_price";

export function splitSharedCost(amount: number, weights: number[], method: AllocationMethod): number[] | null {
  const n = weights.length;
  if (n === 0 || !Number.isFinite(amount) || amount <= 0) return null;
  const w = method === "equal" ? weights.map(() => 1) : weights.map((x) => (Number.isFinite(x) && x > 0 ? x : 0));
  const total = w.reduce((s, x) => s + x, 0);
  if (total <= 0) return null;
  const cents = Math.round(amount * 100);
  const shares: number[] = [];
  let running = 0;
  for (let i = 0; i < n; i += 1) {
    const c = i < n - 1 ? Math.round((cents * w[i]!) / total) : cents - running;
    running += c;
    shares.push(c / 100);
  }
  return shares;
}
