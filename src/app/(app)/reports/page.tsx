import { ArrowLeft, Download, FileBarChart } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FilterInput } from "@/components/ui/list-tools";
import { buttonClass, Card, CardBody, CardHeader, EmptyState, Notice, PageHeader, Table, Td, Th, Tr } from "@/components/ui/primitives";
import { bdt, fmtDate, num } from "@/lib/format";
import { requirePermission } from "@/server/context";
import { findReport, parseRange, REPORTS, type ColType } from "@/server/reports";

export const metadata: Metadata = { title: "Reports" };

function cell(v: unknown, type: ColType | undefined) {
  if (v === null || v === undefined || v === "") return "—";
  if (type === "bdt") return bdt(v as string);
  if (type === "number") return num(v as number);
  if (type === "pct") return `${Number(v).toFixed(1)}%`;
  if (type === "date") return fmtDate(v as string);
  return String(v);
}

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ report?: string; from?: string; to?: string }> }) {
  const ctx = await requirePermission("reports.inventory", "reports.sales", "reports.finance", "reports.profitability", "reports.team");
  const sp = await searchParams;
  const available = REPORTS.filter((r) => ctx.can(r.permission));

  if (!sp.report) {
    const groups = ["Inventory", "Sales & CRM", "Finance"] as const;
    return (
      <div className="animate-fade-up">
        <PageHeader title="Reports" description="Every report is calculated from recorded transactions and shows its calculation rule. Exports match the on-screen figures exactly." />
        <div className="space-y-8">
          {groups.map((g) => {
            const items = available.filter((r) => r.group === g);
            if (items.length === 0) return null;
            return (
              <section key={g}>
                <h2 className="mb-3 text-[13px] font-bold uppercase tracking-[0.12em] text-ink-3">{g}</h2>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {items.map((r) => (
                    <Link key={r.key} href={`/reports?report=${r.key}`} className="group rounded-xl border border-line bg-surface p-4 shadow-[var(--shadow-card)] transition-colors hover:border-line-strong">
                      <FileBarChart className="h-5 w-5 text-gold-ink" />
                      <p className="mt-2 font-semibold text-ink">{r.title}</p>
                      <p className="mt-0.5 text-[13px] text-ink-3">{r.description}</p>
                    </Link>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    );
  }

  const report = findReport(sp.report);
  if (!report) notFound();
  if (!ctx.can(report.permission)) {
    return <Notice tone="danger" title="Restricted report">This report requires the “{report.permission}” permission.</Notice>;
  }
  const range = parseRange(sp);
  const rows = await ctx.db((sql) => report.run(sql, range));
  const totals = Object.fromEntries((report.totals ?? []).map((k) => [k, rows.reduce((s, r) => s + Number(r[k] ?? 0), 0)]));
  const qs = new URLSearchParams(report.dated ? { from: range.from, to: range.to } : {}).toString();

  return (
    <div className="animate-fade-up">
      <Link href="/reports" className="mb-4 inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink-3 hover:text-ink"><ArrowLeft className="h-4 w-4" /> All reports</Link>
      <PageHeader eyebrow={report.group} title={report.title} description={report.description}
        actions={<a href={`/api/export/report/${report.key}${qs ? `?${qs}` : ""}`} className={buttonClass("secondary")}><Download className="h-4 w-4" /> Export CSV (Excel)</a>} />
      <Card className="mb-4">
        <CardBody className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <p className="text-[13px] text-ink-3"><span className="font-semibold text-ink-2">Calculation rule:</span> {report.rule}</p>
          {report.dated && (
            <form method="get" className="flex shrink-0 items-center gap-2">
              <input type="hidden" name="report" value={report.key} />
              <FilterInput type="date" name="from" defaultValue={range.from} aria-label="From" />
              <span className="text-ink-4">–</span>
              <FilterInput type="date" name="to" defaultValue={range.to} aria-label="To" />
              <button className={buttonClass("primary", "sm", "h-9")}>Apply</button>
            </form>
          )}
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={`${rows.length} row${rows.length === 1 ? "" : "s"}`} description={report.dated ? `${fmtDate(range.from)} – ${fmtDate(range.to)}` : "Current position"} />
        {rows.length === 0 ? <EmptyState title="No data for this selection" /> : (
          <Table>
            <thead><tr>{report.columns.map((c) => <Th key={c.key} align={c.type && c.type !== "text" && c.type !== "date" ? "right" : "left"}>{c.label}</Th>)}</tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <Tr key={i}>
                  {report.columns.map((c) => (
                    <Td key={c.key} align={c.type && c.type !== "text" && c.type !== "date" ? "right" : "left"} className={c.type === "date" ? "whitespace-nowrap" : undefined}>{cell(r[c.key], c.type)}</Td>
                  ))}
                </Tr>
              ))}
            </tbody>
            {report.totals && (
              <tfoot>
                <tr className="bg-surface-2 font-bold text-ink">
                  {report.columns.map((c, i) => (
                    <td key={c.key} className={`tabular px-4 py-3 ${c.type && c.type !== "text" && c.type !== "date" ? "text-right" : ""}`}>
                      {i === 0 ? "Total" : c.key in totals ? cell(totals[c.key], c.type) : ""}
                    </td>
                  ))}
                </tr>
              </tfoot>
            )}
          </Table>
        )}
      </Card>
    </div>
  );
}
