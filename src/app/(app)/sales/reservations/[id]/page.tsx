import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PaymentsTable } from "@/components/finance/payments-table";
import { toneFor } from "@/components/ui/list-tools";
import { Badge, Card, CardBody, CardHeader, DataList, LinkButton, Notice } from "@/components/ui/primitives";
import { bdt, fmtDateTime, humanize, relative } from "@/lib/format";
import { requirePermission } from "@/server/context";
import { financialAccounts, lookups } from "@/server/queries/reference";
import { approvalFor, getReservation, paymentsFor } from "@/server/queries/sales";
import { recordPayment } from "../../../finance/actions";
import { cancelReservation, requestRefund } from "../../actions";
import { PaymentButton, ReasonButton, RefundButton } from "../../sales-client";

export const metadata: Metadata = { title: "Reservation" };

export default async function ReservationPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission("sales.reservations.manage", "sales.view_all", "finance.view");
  const { id } = await params;
  const data = await ctx.db(async (sql) => {
    const r = await getReservation(sql, id);
    if (!r) return null;
    return {
      r, payments: await paymentsFor(sql, { reservationId: id }), approvals: await approvalFor(sql, "reservations", id),
      accounts: ctx.can("finance.payments.record") ? await financialAccounts(sql) : [], lk: await lookups(sql, ["payment_method"]),
    };
  });
  if (!data) notFound();
  const r = data.r as Record<string, unknown> & { status: string; customer_id: string; vehicle_id: string; reservation_no: string; expires_at: Date };
  const live = r.status === "active" || r.status === "pending_approval";
  const received = data.payments.filter((p) => p.status === "confirmed" && p.direction === "in").reduce((s, p) => s + Number(p.amount_bdt), 0);
  const refunded = data.payments.filter((p) => p.status === "confirmed" && p.direction === "out").reduce((s, p) => s + Number(p.amount_bdt), 0);
  const back = `/sales/reservations/${id}`;

  return (
    <div className="animate-fade-up">
      <Link href="/sales/reservations" className="mb-4 inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink-3 hover:text-ink"><ArrowLeft className="h-4 w-4" /> Reservations</Link>
      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <Badge tone={toneFor(r.status)} dot>{humanize(r.status)}</Badge>
          <h1 className="mt-2 text-[26px] font-bold tracking-tight text-ink">{r.reservation_no}</h1>
          <p className="text-sm text-ink-3">
            <Link href={`/inventory/${r.vehicle_id}`} className="font-semibold text-ink hover:underline">{String(r.vehicle_title)}</Link> ({String(r.stock_no)}) for{" "}
            <Link href={`/crm/customers/${r.customer_id}`} className="font-semibold text-ink hover:underline">{String(r.customer_name)}</Link>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {live && ctx.can("finance.payments.record") && (
            <PaymentButton action={recordPayment} label="Record deposit" title="Record booking deposit"
              hidden={{ payment_type: "reservation_deposit", reservation_id: id, customer_id: r.customer_id, back }}
              accounts={data.accounts.map((a) => ({ value: a.id, label: a.name }))} methods={data.lk.payment_method!} defaultAmount={Number(r.deposit_amount) - received || undefined} />
          )}
          {live && ctx.can("sales.reservations.manage") && (
            <ReasonButton action={cancelReservation.bind(null, id)} label="Cancel reservation" title="Cancel reservation" danger
              description="The vehicle returns to available stock. Any refund must be requested separately." submitLabel="Cancel reservation" />
          )}
          {!live && received - refunded > 0 && ctx.can("finance.refunds.request") && (
            <RefundButton action={requestRefund} hidden={{ reservation_id: id, back }} max={received - refunded} />
          )}
          {Boolean(r.sale_id) && <LinkButton href={`/sales/deals/${r.sale_id}`} variant="primary">View sale</LinkButton>}
          {live && r.status === "active" && Boolean(r.quotation_id) && ctx.can("sales.complete") && (
            <LinkButton href={`/sales/quotations/${r.quotation_id}`} variant="gold">Complete sale from quotation</LinkButton>
          )}
        </div>
      </div>
      {r.status === "pending_approval" && <Notice tone="warning" className="mb-4" title="Awaiting manager approval">The vehicle is already held for this customer. Approvers have been notified.</Notice>}
      {live && <Notice tone="info" className="mb-4" title={`Expires ${relative(r.expires_at)}`}>{fmtDateTime(r.expires_at)}. If not converted or extended, the vehicle is released automatically.</Notice>}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card>
          <CardHeader title="Deposits & refunds" description="Received amounts count only once confirmed by finance" />
          <PaymentsTable rows={data.payments} back={back} canConfirm={ctx.can("finance.payments.confirm")} canRecord={ctx.can("finance.payments.record")} />
        </Card>
        <aside className="space-y-4">
          <Card>
            <CardBody>
              <DataList columns={1} items={[
                ["Agreed booking amount", `${bdt(r.deposit_amount as string)} · ${r.deposit_refundable ? "refundable" : "non-refundable"}`],
                ["Confirmed received", bdt(received)],
                ...(refunded > 0 ? [["Refunded", bdt(refunded)] as [string, string]] : []),
                ["Reserved", fmtDateTime(r.reserved_at as Date)],
                ["Expires", fmtDateTime(r.expires_at)],
                ["Sales rep", String(r.employee_name ?? "—")],
                ["Approved by", r.approved_by_name ? `${r.approved_by_name} · ${fmtDateTime(r.approved_at as Date)}` : "—"],
                ["Quotation", r.quotation_no ? <Link key="q" href={`/sales/quotations/${r.quotation_id}`} className="text-gold-ink hover:underline">{`${r.quotation_no} rev ${r.quotation_revision}`}</Link> : "—"],
                ["Conditions", String(r.conditions ?? "—")],
                ...(r.closed_at ? [["Closed", `${fmtDateTime(r.closed_at as Date)}${r.closed_by_name ? ` by ${r.closed_by_name}` : ""} — ${r.close_reason ?? ""}`] as [string, string]] : []),
              ]} />
            </CardBody>
          </Card>
          {data.approvals.length > 0 && (
            <Card>
              <CardHeader title="Approvals" />
              <CardBody className="space-y-2">
                {data.approvals.map((a) => (
                  <div key={a.id} className="text-[13px]">
                    <div className="flex justify-between"><span>{a.requested_by ?? "—"}</span><Badge tone={toneFor(a.status)}>{humanize(a.status)}</Badge></div>
                    {a.decided_by && <p className="text-xs text-ink-3">{a.decided_by} · {fmtDateTime(a.decided_at)}{a.decision_notes ? ` — “${a.decision_notes}”` : ""}</p>}
                  </div>
                ))}
              </CardBody>
            </Card>
          )}
        </aside>
      </div>
    </div>
  );
}
