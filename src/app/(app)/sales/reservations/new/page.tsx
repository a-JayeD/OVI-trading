import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/primitives";
import { requirePermission } from "@/server/context";
import { customerOptions, vehicleOptions } from "@/server/queries/crm";
import { businessPolicies } from "@/server/queries/reference";
import { createReservation } from "../../actions";
import { ReservationForm } from "../../sales-client";

export const metadata: Metadata = { title: "New reservation" };

export default async function NewReservationPage({ searchParams }: { searchParams: Promise<{ customer?: string; vehicle?: string; lead?: string }> }) {
  const ctx = await requirePermission("sales.reservations.manage");
  const sp = await searchParams;
  const data = await ctx.db(async (sql) => ({
    customers: await customerOptions(sql),
    vehicles: await vehicleOptions(sql, true),
    quotes: await sql<{ id: string; quotation_no: string; revision: number; customer_id: string; vehicle_id: string; status: string }[]>`
      select id, quotation_no, revision, customer_id, vehicle_id, status from public.quotations where status in ('approved', 'sent', 'accepted')`,
    policy: await businessPolicies(sql),
  }));
  return (
    <div className="mx-auto max-w-3xl animate-fade-up">
      <PageHeader title="Reserve a vehicle" description="Only vehicles that are Ready for Sale can be reserved." />
      <ReservationForm
        action={createReservation}
        customers={data.customers.map((c) => ({ value: c.id, label: `${c.full_name} · ${c.phone}` }))}
        vehicles={data.vehicles.map((v) => ({ value: v.id, label: `${v.title} · ${v.stock_no}`, price: v.listed_price ? Number(v.listed_price) : null, sellable: v.is_sellable }))}
        quotes={data.quotes.map((q) => ({ value: q.id, label: `${q.quotation_no} rev ${q.revision} (${q.status})`, customer: q.customer_id, vehicle: q.vehicle_id }))}
        defaults={sp}
        policy={{
          days: Number(data.policy.reservation_default_days), requiresApproval: Boolean(data.policy.reservation_requires_approval),
          minDepositPct: data.policy.reservation_min_deposit_pct === null ? null : Number(data.policy.reservation_min_deposit_pct),
          canApprove: ctx.can("sales.reservations.approve"),
        }}
      />
    </div>
  );
}
