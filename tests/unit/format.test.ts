import { describe, expect, it } from "vitest";
import { csvCell, toCsv } from "../../src/lib/csv";
import { bdt, bdtCompact, fromDateTimeLocal, humanize, money, toDateTimeLocal } from "../../src/lib/format";

describe("BDT formatting", () => {
  it("uses South-Asian digit grouping", () => {
    expect(bdt(21500000)).toBe("৳ 2,15,00,000");
    expect(bdt("1234567.89", { decimals: true })).toBe("৳ 12,34,567.89");
    expect(bdt(-50000)).toBe("−৳ 50,000");
    expect(bdt(null)).toBe("—");
  });

  it("compacts to lakh and crore", () => {
    expect(bdtCompact(21500000)).toBe("৳ 2.15 Cr");
    expect(bdtCompact(3850000)).toBe("৳ 38.5 L");
    expect(bdtCompact(85000)).toBe("৳ 85,000");
    expect(bdtCompact(100000000)).toBe("৳ 10 Cr");
  });

  it("formats foreign currencies with their code", () => {
    expect(money(9800000, "JPY")).toBe("JPY 9,800,000");
    expect(money(1500, "BDT")).toBe("৳ 1,500");
  });
});

describe("Dhaka datetime helpers", () => {
  it("round-trips datetime-local values in Asia/Dhaka (UTC+6)", () => {
    expect(fromDateTimeLocal("2026-12-01T15:30")).toBe("2026-12-01T15:30:00+06:00");
    expect(toDateTimeLocal("2026-12-01T09:30:00Z")).toBe("2026-12-01T15:30");
    expect(fromDateTimeLocal("not a date")).toBeNull();
  });

  it("humanizes codes", () => {
    expect(humanize("pending_approval")).toBe("Pending Approval");
  });
});

describe("CSV export", () => {
  it("neutralises spreadsheet formula injection", () => {
    expect(csvCell("=HYPERLINK(\"http://x\")")).toBe("\"'=HYPERLINK(\"\"http://x\"\")\"");
    expect(csvCell("+cmd")).toBe("'+cmd");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvCell("-12.5")).toBe("-12.5"); // negative numbers are kept
  });

  it("quotes commas, quotes and newlines and prefixes a BOM", () => {
    const out = toCsv(["a", "b"], [["x,y", "say \"hi\""], [null, 5]]);
    expect(out.startsWith("﻿")).toBe(true);
    expect(out).toContain("\"x,y\",\"say \"\"hi\"\"\"");
    expect(out).toContain(",5\r\n");
  });
});
