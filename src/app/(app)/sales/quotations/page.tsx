import { Plus, Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FilterInput, FilterSelect, toneFor } from "@/components/ui/list-tools";
import { Badge, buttonClass, Card, EmptyState, LinkButton, PageHeader, Table, Td, Th, Tr } from "@/components/ui/primitives";
import { bdt, fmtDate, humanize } from "@/lib/format";
import { requirePermission } from "@/server/context";
import { listQuotations } from "@/server/queries/sales";

export const metadata: Metadata = { title: "Quotations" };
const STATUSES = ["draft", "pending_approval", "approved", "sent", "accepted", "rejected", "expired", "superseded", "cancelled"];

export default async function QuotationsPage({ searchParams }: { searchParams: Promise<{ status?: string; q?: string }> }) {
  const ctx = await requirePermission("sales.quotations.manage", "sales.view_all", "finance.view");
  const sp = await searchParams;
  const rows = await ctx.db((sql) => listQuotations(sql, sp));
  return (
    <div className="animate-fade-up">
      <PageHeader title="Quotations" description="Every revision is kept. Commercial terms are frozen once submitted; changes create a new revision."
        actions={ctx.can("sales.quotations.manage") && <LinkButton href="/sales/quotations/new" variant="primary"><Plus className="h-4 w-4" /> New quotation</LinkButton>} />
      <Card>
        <form method="get" className="flex flex-wrap gap-2 border-b border-line p-3">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-ink-4" />
            <FilterInput name="q" defaultValue={sp.q} placeholder="Quotation no., customer, stock no." className="w-full pl-8" />
          </div>
          <FilterSelect name="status" value={sp.status} placeholder="Current revisions" options={STATUSES.map((s) => ({ value: s, label: humanize(s) }))} />
          <button className={buttonClass("primary", "sm", "h-9")}>Apply</button>
        </form>
        {rows.length === 0 ? <EmptyState title="No quotations" /> : (
          <Table>
            <thead><tr><Th>Quotation</Th><Th>Customer</Th><Th>Vehicle</Th><Th align="right">Total</Th><Th align="right">Discount</Th><Th>Status</Th><Th>Valid until</Th><Th>Sales rep</Th></tr></thead>
            <tbody>
              {rows.map((q) => (
                <Tr key={q.id}>
                  <Td className="whitespace-nowrap font-mono text-xs"><Link href={`/sales/quotations/${q.id}`} className="font-semibold text-ink hover:underline">{q.quotation_no}</Link> <span className="text-ink-4">r{q.revision}</span></Td>
                  <Td className="font-semibold text-ink">{q.customer}</Td>
                  <Td>{q.vehicle}<span className="block font-mono text-xs text-ink-4">{q.stock_no}</span></Td>
                  <Td align="right" className="font-semibold text-ink">{bdt(q.total_amount)}</Td>
                  <Td align="right">{Number(q.discount_pct) > 0 ? `${Number(q.discount_pct).toFixed(2)}%` : "—"}</Td>
                  <Td><Badge tone={toneFor(q.status)}>{humanize(q.status)}</Badge></Td>
                  <Td className="whitespace-nowrap">{fmtDate(q.valid_until)}</Td>
                  <Td>{q.employee ?? "—"}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
