import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "./primitives";

/** Build a URL preserving current search params with overrides. */
export function withParams(base: string, current: Record<string, string | string[] | undefined>, overrides: Record<string, string | undefined>) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(current)) if (typeof v === "string" && v !== "") p.set(k, v);
  for (const [k, v] of Object.entries(overrides)) {
    if (v === undefined || v === "") p.delete(k);
    else p.set(k, v);
  }
  const s = p.toString();
  return s ? `${base}?${s}` : base;
}

export function Pagination({
  base, params, page, total, pageSize,
}: { base: string; params: Record<string, string | string[] | undefined>; page: number; total: number; pageSize: number }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  return (
    <div className="flex items-center justify-between gap-3 border-t border-line px-5 py-3 text-[13px] text-ink-3">
      <span className="tabular">{from}–{to} of {total}</span>
      <div className="flex items-center gap-1">
        <Link
          aria-disabled={page <= 1}
          href={withParams(base, params, { page: String(page - 1) })}
          className={cn("rounded-md p-1.5 hover:bg-surface-3", page <= 1 && "pointer-events-none opacity-40")}
          aria-label="Previous page"
        >
          <ChevronLeft className="h-4 w-4" />
        </Link>
        <span className="tabular px-2">Page {page} of {pages}</span>
        <Link
          aria-disabled={page >= pages}
          href={withParams(base, params, { page: String(page + 1) })}
          className={cn("rounded-md p-1.5 hover:bg-surface-3", page >= pages && "pointer-events-none opacity-40")}
          aria-label="Next page"
        >
          <ChevronRight className="h-4 w-4" />
        </Link>
      </div>
    </div>
  );
}

/** Tabs implemented as links (server-rendered, shareable URLs). */
export function LinkTabs({ tabs, active }: { tabs: { key: string; label: ReactNode; href: string; count?: number }[]; active: string }) {
  return (
    <nav className="scrollbar-thin -mb-px flex gap-1 overflow-x-auto border-b border-line" aria-label="Tabs">
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={t.key === active ? "page" : undefined}
          className={cn(
            "flex items-center gap-2 whitespace-nowrap border-b-2 px-3 py-2.5 text-[13.5px] font-semibold transition-colors",
            t.key === active ? "border-gold text-ink" : "border-transparent text-ink-3 hover:text-ink",
          )}
        >
          {t.label}
          {t.count !== undefined && (
            <span className={cn("rounded-full px-1.5 text-[11px]", t.key === active ? "bg-gold-soft text-gold-ink" : "bg-surface-3 text-ink-3")}>
              {t.count}
            </span>
          )}
        </Link>
      ))}
    </nav>
  );
}

const filterControl =
  "h-9 rounded-lg border border-line-strong bg-surface px-2.5 text-[13px] text-ink focus:border-gold focus:outline-none focus:ring-2 focus:ring-gold/25";

export function FilterSelect({
  name, value, options, placeholder, className,
}: { name: string; value?: string; options: { value: string; label: string }[]; placeholder: string; className?: string }) {
  return (
    <select name={name} defaultValue={value ?? ""} className={cn(filterControl, "pr-7", className)} aria-label={placeholder}>
      <option value="">{placeholder}</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </select>
  );
}

export function FilterInput({ className, ...props }: React.ComponentProps<"input">) {
  return <input className={cn(filterControl, className)} {...props} />;
}

export function toneFor(status: string): string {
  const map: Record<string, string> = {
    draft: "muted", pending_approval: "warning", pending_verification: "warning", approved: "info", sent: "progress",
    accepted: "success", rejected: "danger", expired: "muted", superseded: "muted", cancelled: "muted", void: "muted",
    active: "accent", converted: "success", confirmed: "success", pending_delivery: "warning", delivered: "success",
    requested: "warning", paid: "success", open: "info", ordered: "progress", received: "success", partially_received: "progress",
    planned: "muted", in_transit: "progress", arrived: "info", clearing: "warning", cleared: "success",
    scheduled: "info", arrived_appt: "progress", completed: "success", no_show: "danger", won: "success", lost: "danger",
    invited: "warning", suspended: "danger", deactivated: "muted", prospective: "muted", inactive: "muted", verified: "success",
  };
  return map[status] ?? "neutral";
}
