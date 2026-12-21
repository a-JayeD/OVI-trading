"use client";

/**
 * Lightweight SVG/HTML charts following the dataviz method:
 * thin marks (≤24px columns, 4px rounded data ends, square at the baseline),
 * 2px surface gaps, hairline solid grid, a legend for ≥2 series, selective
 * direct labels, per-mark hover/focus tooltips, and a table view twin.
 * Colours come from validated tokens (--series-1, --series-2).
 */
import { Table2, BarChart3 } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { bdt, bdtCompact, num } from "@/lib/format";
import { cn } from "../ui/primitives";

type Fmt = (v: number) => string;
/** Formats are named (not functions) so Server Components can pass them. */
export type FormatKey = "bdt" | "bdtCompact" | "count";
const FMT: Record<FormatKey, Fmt> = { bdt: (v) => bdt(v), bdtCompact: (v) => bdtCompact(v), count: (v) => num(v) };

export interface Series {
  key: string;
  label: string;
  color: string; // CSS colour or var()
  values: number[];
}

function niceMax(max: number): number {
  if (max <= 0) return 1;
  const exp = Math.pow(10, Math.floor(Math.log10(max)));
  const f = max / exp;
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nice * exp;
}

function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-2">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: i.color }} />
          {i.label}
        </span>
      ))}
    </div>
  );
}

function ViewToggle({ table, onChange }: { table: boolean; onChange: (t: boolean) => void }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!table)}
      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-ink-3 hover:bg-surface-3 hover:text-ink"
      aria-pressed={table}
    >
      {table ? <BarChart3 className="h-3.5 w-3.5" /> : <Table2 className="h-3.5 w-3.5" />}
      {table ? "Chart" : "Table"}
    </button>
  );
}

/* ----------------------------------------------------------- ColumnChart */
export function ColumnChart({
  categories,
  series,
  format: formatKey,
  axisFormat: axisKey,
  height = 220,
  ariaLabel,
  diverging = false,
}: {
  categories: string[];
  series: Series[];
  format: FormatKey;
  axisFormat?: FormatKey;
  height?: number;
  ariaLabel: string;
  /** Values may be negative; bars grow up/down from a zero baseline. */
  diverging?: boolean;
}) {
  const [table, setTable] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const id = useId();
  // Measure the container so text renders at its true size (no SVG scaling).
  const wrapRef = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(640);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(300, Math.round(e!.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [table]);
  const format = FMT[formatKey];
  const af = FMT[axisKey ?? formatKey];

  const { maxV, minV } = useMemo(() => {
    const all = series.flatMap((s) => s.values);
    const max = Math.max(0, ...all);
    const min = diverging ? Math.min(0, ...all) : 0;
    const span = niceMax(Math.max(max, -min));
    return { maxV: max > 0 ? niceMax(max) : diverging ? 0 : 1, minV: min < 0 ? -niceMax(-min) : 0, span };
  }, [series, diverging]);

  const padL = W < 420 ? 52 : 64;
  const padR = 8;
  const padT = 12;
  const axisBand = 26;
  const plotH = height - padT - axisBand;
  const plotW = W - padL - padR;
  const range = maxV - minV || 1;
  const y = (v: number) => padT + ((maxV - v) / range) * plotH;
  const band = plotW / Math.max(categories.length, 1);
  const barW = Math.min(24, (band * 0.62) / series.length);
  const gap = 2;
  const groupW = barW * series.length + gap * (series.length - 1);
  const ticks = diverging
    ? [maxV, maxV / 2, 0, minV / 2, minV].filter((v, i, a) => a.indexOf(v) === i)
    : [0, 0.25, 0.5, 0.75, 1].map((t) => maxV * t);

  const roundedBar = (x: number, v: number) => {
    const y0 = y(0);
    const y1 = y(v);
    const h = Math.abs(y1 - y0);
    if (h < 0.5) return "";
    const r = Math.min(4, h, barW / 2);
    if (v >= 0) {
      return `M${x},${y0} V${y1 + r} Q${x},${y1} ${x + r},${y1} H${x + barW - r} Q${x + barW},${y1} ${x + barW},${y1 + r} V${y0} Z`;
    }
    return `M${x},${y0} V${y1 - r} Q${x},${y1} ${x + r},${y1} H${x + barW - r} Q${x + barW},${y1} ${x + barW},${y1 - r} V${y0} Z`;
  };

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-3">
        {series.length > 1 ? <Legend items={series.map((s) => ({ label: s.label, color: s.color }))} /> : <span />}
        <ViewToggle table={table} onChange={setTable} />
      </div>
      {table ? (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-[11px] uppercase tracking-wider text-ink-3">
                <th className="py-1.5 pr-3 font-semibold">Period</th>
                {series.map((s) => (
                  <th key={s.key} className="py-1.5 pr-3 text-right font-semibold">{s.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {categories.map((c, i) => (
                <tr key={c} className="border-b border-line last:border-0">
                  <td className="py-1.5 pr-3 text-ink-2">{c}</td>
                  {series.map((s) => (
                    <td key={s.key} className="tabular py-1.5 pr-3 text-right text-ink">{format(s.values[i] ?? 0)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="relative" ref={wrapRef}>
          <svg width={W} height={height} viewBox={`0 0 ${W} ${height}`} className="block max-w-full overflow-visible" role="img" aria-label={ariaLabel}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke={t === 0 ? "var(--chart-axis)" : "var(--chart-grid)"} strokeWidth={1} />
                <text x={padL - 10} y={y(t)} dy="0.32em" textAnchor="end" className="tabular fill-[var(--ink-3)] text-[11px]">
                  {af(t)}
                </text>
              </g>
            ))}
            {categories.map((c, i) => {
              const x0 = padL + band * i + (band - groupW) / 2;
              const active = hover === i;
              return (
                <g
                  key={c}
                  tabIndex={0}
                  role="button"
                  aria-label={`${c}: ${series.map((s) => `${s.label} ${format(s.values[i] ?? 0)}`).join(", ")}`}
                  onPointerEnter={() => setHover(i)}
                  onPointerLeave={() => setHover(null)}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(null)}
                  className="cursor-default outline-none"
                >
                  <rect x={padL + band * i} y={padT} width={band} height={plotH} fill={active ? "var(--surface-3)" : "transparent"} opacity={0.6} />
                  {series.map((s, si) => {
                    const v = s.values[i] ?? 0;
                    const color = diverging && v < 0 && series.length === 1 ? "var(--series-2)" : s.color;
                    return (
                      <path key={s.key} d={roundedBar(x0 + si * (barW + gap), v)} fill={color} opacity={hover === null || active ? 1 : 0.55} />
                    );
                  })}
                  <text x={padL + band * i + band / 2} y={height - 8} textAnchor="middle" className="fill-[var(--ink-3)] text-[11px]">
                    {c}
                  </text>
                </g>
              );
            })}
          </svg>
          {hover !== null && (
            <div
              id={id}
              role="tooltip"
              className="pointer-events-none absolute top-1 z-10 min-w-[160px] rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-[var(--shadow-pop)]"
              style={{
                left: `${((padL + band * hover + band / 2) / W) * 100}%`,
                transform: hover > categories.length / 2 ? "translateX(calc(-100% - 12px))" : "translateX(12px)",
              }}
            >
              <p className="mb-1 font-semibold text-ink-3">{categories[hover]}</p>
              {series.map((s) => (
                <p key={s.key} className="flex items-center justify-between gap-4">
                  <span className="flex items-center gap-1.5 text-ink-3">
                    <span className="h-0.5 w-3 rounded" style={{ background: s.color }} />
                    {s.label}
                  </span>
                  <span className="tabular font-bold text-ink">{format(s.values[hover] ?? 0)}</span>
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------- BarList */
/** Ranked horizontal bars, one hue. Every value is printed, so no table view is needed. */
export function BarList({
  rows,
  format: formatKey,
  color = "var(--series-1)",
  emptyText = "No data for this period.",
}: {
  rows: { label: ReactNode; value: number; sub?: ReactNode; highlight?: boolean; href?: string }[];
  format: FormatKey;
  color?: string;
  emptyText?: string;
}) {
  const format = FMT[formatKey];
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (rows.length === 0) return <p className="py-6 text-center text-[13px] text-ink-3">{emptyText}</p>;
  return (
    <ul className="space-y-3">
      {rows.map((r, i) => (
        <li key={i} className="group">
          <div className="mb-1 flex items-baseline justify-between gap-3 text-[13px]">
            <span className="min-w-0 truncate font-medium text-ink">{r.label}</span>
            <span className="shrink-0 text-right">
              <span className="tabular font-semibold text-ink">{format(r.value)}</span>
              {r.sub && <span className="ml-2 text-xs text-ink-3">{r.sub}</span>}
            </span>
          </div>
          <div className="h-2 rounded-full bg-surface-3">
            <div
              className="h-2 rounded-full transition-[width] duration-500"
              style={{ width: `${Math.max((r.value / max) * 100, r.value > 0 ? 1.5 : 0)}%`, background: r.highlight ? "var(--series-2)" : color }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

/* --------------------------------------------------------------- Funnel */
export function Funnel({ steps }: { steps: { label: string; value: number }[] }) {
  const top = Math.max(1, steps[0]?.value ?? 1);
  return (
    <ol className="space-y-2">
      {steps.map((s, i) => {
        const prev = i > 0 ? steps[i - 1]!.value : null;
        const conv = prev ? Math.round((s.value / Math.max(prev, 1)) * 100) : null;
        return (
          <li key={s.label} className="grid grid-cols-[120px_1fr_auto] items-center gap-3 text-[13px] sm:grid-cols-[140px_1fr_auto]">
            <span className="truncate text-ink-2">{s.label}</span>
            <div className="h-6 rounded-md bg-surface-3">
              <div className="h-6 rounded-md" style={{ width: `${Math.max((s.value / top) * 100, s.value > 0 ? 2 : 0)}%`, background: "var(--series-1)", opacity: 1 - i * 0.07 }} />
            </div>
            <span className="w-24 text-right">
              <span className="tabular font-semibold text-ink">{s.value}</span>
              {conv !== null && <span className="ml-1.5 text-xs text-ink-3">{conv}%</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/* --------------------------------------------------------- SegmentedBar */
/** Tall segmented bar (one whole, ≤6 parts) with a legend; parts in a fixed order. */
export function SegmentedBar({
  parts,
  format: formatKey = "count",
}: {
  parts: { label: string; value: number; color: string; ink?: string }[];
  format?: FormatKey;
}) {
  const format = FMT[formatKey];
  const total = parts.reduce((s, p) => s + p.value, 0);
  const visible = parts.filter((p) => p.value > 0);
  return (
    <div>
      <div
        className="flex h-7 w-full gap-[2px] overflow-hidden rounded-[4px]"
        role="img"
        aria-label={parts.map((p) => `${p.label}: ${format(p.value)}`).join(", ")}
      >
        {total === 0 ? (
          <div className="h-full w-full rounded-[4px] bg-surface-3" />
        ) : (
          visible.map((p) => {
            const share = p.value / total;
            return (
              <div
                key={p.label}
                title={`${p.label}: ${format(p.value)} (${Math.round(share * 100)}%)`}
                className="flex h-full items-center rounded-[4px] px-2 text-[11px] font-bold"
                style={{ width: `${share * 100}%`, background: p.color, color: p.ink ?? "#ffffff" }}
              >
                {share > 0.09 ? format(p.value) : ""}
              </div>
            );
          })
        )}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-ink-2">
        {parts.map((p) => (
          <span key={p.label} className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: p.color }} />
            {p.label}
            <span className="tabular font-semibold text-ink">{format(p.value)}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------- StatTile */
export function StatTile({
  label,
  value,
  hint,
  tone,
  href,
  icon,
  restricted,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: "warning" | "danger" | "success";
  href?: string;
  icon?: ReactNode;
  restricted?: boolean;
}) {
  const body = (
    <div
      className={cn(
        "group h-full rounded-[var(--radius-card)] border border-line bg-surface px-4 py-3.5 shadow-[var(--shadow-card)] transition-colors",
        href && "hover:border-line-strong",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="truncate text-[12px] font-semibold text-ink-3">{label}</p>
        {icon && <span className="text-ink-4">{icon}</span>}
      </div>
      <p
        className="mt-1.5 truncate text-[22px] font-bold tracking-tight"
        style={{ color: tone ? `var(--tone-${tone})` : "var(--ink)" }}
      >
        {restricted ? <span className="text-sm font-semibold text-ink-4">Restricted</span> : value}
      </p>
      {hint && <p className="mt-0.5 truncate text-xs text-ink-3">{hint}</p>}
    </div>
  );
  return href ? (
    <a href={href} className="block h-full">
      {body}
    </a>
  ) : (
    body
  );
}
