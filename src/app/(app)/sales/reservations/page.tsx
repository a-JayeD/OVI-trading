import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FilterSelect, toneFor } from "@/components/ui/list-tools";
import { Badge, buttonClass, Card, cn, EmptyState, LinkButton, PageHeader, Table, Td, Th, Tr } from "@/components/ui/primitives";
import { bdt, fmtDateTime, humanize, relative } from "@/lib/format";
import { requirePermission } from "@/server/context";
import { listReservations } from "@/server/queries/sales";

export const metadata: Metadata = { title: "Reservations" };

export default async function ReservationsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const ctx = await requirePermission("sales.reservations.manage", "sales.view_all", "finance.view");
  const sp = await searchParams;
  const rows = await ctx.db((sql) => listReservations(sql, sp));
  // eslint-disable-next-line react-hooks/purity -- server component: rendered per request
  const now = Date.now();
  return (
    <div className="animate-fade-up">
      <PageHeader title="Reservations" description="One live reservation per vehicle, enforced by the database. Expired reservations release the vehicle automatically."
        actions={ctx.can("sales.reservations.manage") && <LinkButton href="/sales/reservations/new" variant="primary"><Plus className="h-4 w-4" /> New reservation</LinkButton>} />
      <Card>
        <form method="get" className="flex gap-2 border-b border-line p-3">
          <FilterSelect name="status" value={sp.status} placeholder="All statuses"
            options={["pending_approval", "active", "converted", "expired", "cancelled", "rejected"].map((s) => ({ value: s, label: humanize(s) }))} />
          <button className={buttonClass("primary", "sm", "h-9")}>Apply</button>
        </form>
        {rows.length === 0 ? <EmptyState title="No reservations" /> : (
          <Table>
            <thead><tr><Th>Reservation</Th><Th>Customer</Th><Th>Vehicle</Th><Th>Status</Th><Th>Expires</Th><Th align="right">Booking amount</Th><Th align="right">Received</Th><Th>Sales rep</Th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const live = r.status === "active" || r.status === "pending_approval";
                const soon = live && new Date(r.expires_at).getTime() - now < 48 * 3600_000;
                return (
                  <Tr key={r.id}>
                    <Td className="font-mono text-xs"><Link href={`/sales/reservations/${r.id}`} className="font-semibold text-ink hover:underline">{r.reservation_no}</Link></Td>
                    <Td className="font-semibold text-ink">{r.customer}</Td>
                    <Td><Link href={`/inventory/${r.vehicle_id}`} className="hover:underline">{r.vehicle}</Link><span className="block font-mono text-xs text-ink-4">{r.stock_no}</span></Td>
                    <Td><Badge tone={toneFor(r.status)}>{humanize(r.status)}</Badge></Td>
                    <Td className={cn("whitespace-nowrap text-xs", soon && "font-semibold text-[var(--tone-warning)]")}>{live ? relative(r.expires_at) : fmtDateTime(r.expires_at)}</Td>
                    <Td align="right">{bdt(r.deposit_amount)}<span className="block text-[11px] text-ink-4">{r.deposit_refundable ? "Refundable" : "Non-refundable"}</span></Td>
                    <Td align="right" className="font-semibold text-ink">{bdt(r.deposit_received)}</Td>
                    <Td>{r.employee ?? "—"}</Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
