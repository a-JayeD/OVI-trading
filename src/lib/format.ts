/**
 * Formatting helpers (safe on server and client).
 * BDT uses South-Asian digit grouping (1,23,45,678) and lakh/crore compact
 * notation; dates are shown in the company timezone (Asia/Dhaka).
 */
export const TIMEZONE = "Asia/Dhaka";

type Num = number | string | null | undefined;

export function toNumber(v: Num): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

const groupedBDT = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const groupedBDT2 = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** ৳ 1,23,45,678 — whole taka by default. */
export function bdt(v: Num, opts: { decimals?: boolean; empty?: string } = {}): string {
  const n = toNumber(v);
  if (n === null) return opts.empty ?? "—";
  const s = (opts.decimals ? groupedBDT2 : groupedBDT).format(Math.abs(n));
  return `${n < 0 ? "−" : ""}৳ ${s}`;
}

/** Compact: ৳ 2.45 Cr, ৳ 38.5 L, ৳ 85,000 */
export function bdtCompact(v: Num): string {
  const n = toNumber(v);
  if (n === null) return "—";
  const abs = Math.abs(n);
  const sign = n < 0 ? "−" : "";
  const trim = (x: number, d: number) => x.toFixed(d).replace(/\.?0+$/, "");
  if (abs >= 1e7) return `${sign}৳ ${trim(abs / 1e7, 2)} Cr`;
  if (abs >= 1e5) return `${sign}৳ ${trim(abs / 1e5, 1)} L`;
  return `${sign}৳ ${groupedBDT.format(abs)}`;
}

/** Foreign currency amount, e.g. "JPY 12,000,000". */
export function money(v: Num, currency: string): string {
  if (currency === "BDT") return bdt(v, { decimals: false });
  const n = toNumber(v);
  if (n === null) return "—";
  return `${currency} ${new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(n)}`;
}

export function num(v: Num, digits = 0): string {
  const n = toNumber(v);
  if (n === null) return "—";
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: digits }).format(n);
}

export function pct(v: Num, digits = 1): string {
  const n = toNumber(v);
  if (n === null) return "—";
  return `${n.toFixed(digits)}%`;
}

function asDate(v: Date | string | null | undefined): Date | null {
  if (!v) return null;
  if (v instanceof Date) return v;
  // Plain dates (YYYY-MM-DD) are calendar dates: anchor at Dhaka midday.
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return new Date(`${v}T12:00:00+06:00`);
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

const dateFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TIMEZONE, day: "2-digit", month: "short", year: "numeric" });
const dateTimeFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIMEZONE, day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true,
});
const timeFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TIMEZONE, hour: "2-digit", minute: "2-digit", hour12: true });
const monthFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TIMEZONE, month: "short", year: "2-digit" });

export const fmtDate = (v: Date | string | null | undefined) => (asDate(v) ? dateFmt.format(asDate(v)!) : "—");
export const fmtDateTime = (v: Date | string | null | undefined) => (asDate(v) ? dateTimeFmt.format(asDate(v)!) : "—");
export const fmtTime = (v: Date | string | null | undefined) => (asDate(v) ? timeFmt.format(asDate(v)!) : "—");
export const fmtMonth = (v: Date | string | null | undefined) => (asDate(v) ? monthFmt.format(asDate(v)!) : "—");

/** "3 days ago", "in 2 hours" */
export function relative(v: Date | string | null | undefined, now = new Date()): string {
  const d = asDate(v);
  if (!d) return "—";
  const diff = (d.getTime() - now.getTime()) / 1000;
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  const abs = Math.abs(diff);
  if (abs < 60) return rtf.format(Math.round(diff), "second");
  if (abs < 3600) return rtf.format(Math.round(diff / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), "hour");
  if (abs < 86400 * 30) return rtf.format(Math.round(diff / 86400), "day");
  if (abs < 86400 * 365) return rtf.format(Math.round(diff / (86400 * 30)), "month");
  return rtf.format(Math.round(diff / (86400 * 365)), "year");
}

/** Today's date in Dhaka as YYYY-MM-DD (for date inputs). */
export function todayISO(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/** datetime-local value in Dhaka time. */
export function toDateTimeLocal(v: Date | string | null | undefined): string {
  const d = asDate(v);
  if (!d) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour") === "24" ? "00" : get("hour")}:${get("minute")}`;
}

/** Interpret a datetime-local value as Dhaka time → ISO string with offset. */
export function fromDateTimeLocal(v: string | undefined | null): string | null {
  if (!v || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) return null;
  return `${v.slice(0, 16)}:00+06:00`;
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

export function humanize(code: string | null | undefined): string {
  if (!code) return "—";
  return code.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
