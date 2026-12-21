import { Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FilterInput, FilterSelect, toneFor } from "@/components/ui/list-tools";
import { Badge, buttonClass, Card, EmptyState, PageHeader, Table, Td, Th, Tr } from "@/components/ui/primitives";
import { bdt, fmtDate, humanize } from "@/lib/format";
import { requirePermission } from "@/server/context";
import { listSales } from "@/server/queries/sales";

export const metadata: Metadata = { title: "Sales & Delivery" };

export default async function DealsPage({ searchParams }: { searchParams: Promise<{ status?: string; q?: string }> }) {
  const ctx = await requirePermission("sales.complete", "sales.view_all", "finance.view", "sales.quotations.manage");
  const sp = await searchParams;
  const rows = await ctx.db((sql) => listSales(sql, sp));
  return (
    <div className="animate-fade-up">
      <PageHeader title="Sales & delivery" description="Completed sales with payment status (derived from confirmed payments) and delivery progress." />
      <Card>
        <form method="get" className="flex flex-wrap gap-2 border-b border-line p-3">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-ink-4" />
            <FilterInput name="q" defaultValue={sp.q} placeholder="Sale no., customer, stock no." className="w-full pl-8" />
          </div>
          <FilterSelect name="status" value={sp.status} placeholder="All statuses" options={["pending_delivery", "delivered", "cancelled"].map((s) => ({ value: s, label: humanize(s) }))} />
          <button className={buttonClass("primary", "sm", "h-9")}>Apply</button>
        </form>
        {rows.length === 0 ? <EmptyState title="No sales yet" description="Sales are created from approved quotations." /> : (
          <Table>
            <thead><tr><Th>Sale</Th><Th>Date</Th><Th>Customer</Th><Th>Vehicle</Th><Th align="right">Total</Th><Th align="right">Outstanding</Th><Th>Status</Th><Th>Salesperson</Th></tr></thead>
            <tbody>
              {rows.map((s) => (
                <Tr key={s.id}>
                  <Td className="font-mono text-xs"><Link href={`/sales/deals/${s.id}`} className="font-semibold text-ink hover:underline">{s.sale_no}</Link></Td>
                  <Td className="whitespace-nowrap">{fmtDate(s.sale_date)}</Td>
                  <Td className="font-semibold text-ink">{s.customer}</Td>
                  <Td>{s.vehicle}<span className="block font-mono text-xs text-ink-4">{s.stock_no}</span></Td>
                  <Td align="right" className="font-semibold text-ink">{bdt(s.total_amount)}</Td>
                  <Td align="right">
                    {Number(s.outstanding) > 0 ? (
                      <span className={s.overdue_days > 0 ? "font-semibold text-[var(--tone-danger)]" : "text-ink"}>{bdt(s.outstanding)}
                        {s.overdue_days > 0 && <span className="block text-[11px]">{s.overdue_days} days overdue</span>}
                      </span>
                    ) : <Badge tone="success">Paid</Badge>}
                  </Td>
                  <Td><Badge tone={toneFor(s.status)}>{humanize(s.status)}</Badge></Td>
                  <Td>{s.employee ?? "—"}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
