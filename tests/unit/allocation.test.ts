import { describe, expect, it } from "vitest";
import { splitSharedCost } from "../../src/lib/allocation";

describe("shared-cost split preview", () => {
  it("matches the database's by-purchase-price split", () => {
    // Same figures as tests/db/finance-procurement.test.ts: 14M and 16M purchase prices.
    expect(splitSharedCost(3000, [14_000_000, 16_000_000], "by_purchase_price")).toEqual([1400, 1600]);
  });

  it("rounds each share to the cent and lets the last vehicle absorb the difference", () => {
    const shares = splitSharedCost(100, [1, 1, 1], "equal")!;
    expect(shares).toEqual([33.33, 33.33, 33.34]);
    expect(splitSharedCost(90001, [5, 9], "equal")).toEqual([45000.5, 45000.5]);
  });

  it("always adds up to the bill", () => {
    const shares = splitSharedCost(123456.78, [3_100_000, 2_750_000, 4_020_500, 1_999_999], "by_purchase_price")!;
    expect(Math.round(shares.reduce((s, x) => s + x, 0) * 100)).toBe(12345678);
  });

  it("returns nothing when it cannot split", () => {
    expect(splitSharedCost(0, [1, 2], "equal")).toBeNull();
    expect(splitSharedCost(500, [], "equal")).toBeNull();
    expect(splitSharedCost(500, [0, 0], "by_purchase_price")).toBeNull();
    expect(splitSharedCost(Number.NaN, [1, 2], "equal")).toBeNull();
  });
});
