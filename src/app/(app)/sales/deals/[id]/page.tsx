import { ArrowLeft, Printer } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DocumentPanel } from "@/components/documents/document-panel";
import { PaymentsTable } from "@/components/finance/payments-table";
import { toneFor } from "@/components/ui/list-tools";
import { Badge, buttonClass, Card, CardBody, CardHeader, DataList, Notice } from "@/components/ui/primitives";
import { bdt, bdtCompact, fmtDate, fmtDateTime, humanize, pct } from "@/lib/format";
import { requirePermission } from "@/server/context";
import { recordDocuments } from "@/server/queries/inventory";
import { businessPolicies, financialAccounts, lookups } from "@/server/queries/reference";
import { approvalFor, deliveryFor, getSale, paymentsFor, profitFor } from "@/server/queries/sales";
import { recordPayment } from "../../../finance/actions";
import { recordDelivery, requestRefund, requestSaleCancellation } from "../../actions";
import { DeliveryForm, PaymentButton, ReasonButton, RefundButton } from "../../sales-client";

export const metadata: Metadata = { title: "Sale" };

export default async function DealPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission("sales.complete", "sales.view_all", "finance.view", "sales.quotations.manage");
  const { id } = await params;
  const data = await ctx.db(async (sql) => {
    const s = await getSale(sql, id);
    if (!s) return null;
    return {
      s,
      payments: await paymentsFor(sql, { saleId: id, reservationOfSale: (s.reservation_id as string | null) ?? null }),
      delivery: await deliveryFor(sql, id),
      profit: ctx.can("reports.profitability") ? await profitFor(sql, id) : null,
      approvals: await approvalFor(sql, "sales", id),
      docs: await recordDocuments(sql, "sale_id", id),
      accounts: ctx.can("finance.payments.record") ? await financialAccounts(sql) : [],
      lk: await lookups(sql, ["payment_method", "document_category"]),
      policy: await businessPolicies(sql),
    };
  });
  if (!data) notFound();
  const s = data.s as Record<string, unknown> & { status: string; customer_id: string; vehicle_id: string; sale_no: string; total_amount: string; outstanding: string };
  const outstanding = Number(s.outstanding);
  const received = Number(s.total_amount) - outstanding;
  const overdue = outstanding > 0 && s.payment_due_date && new Date(`${String(s.payment_due_date).slice(0, 10)}T23:59:59+06:00`) < new Date();
  const back = `/sales/deals/${id}`;
  const d = data.delivery;
  const confirmedIn = data.payments.filter((p) => p.status === "confirmed" && p.direction === "in").reduce((a, p) => a + Number(p.amount_bdt), 0);
  const confirmedOut = data.payments.filter((p) => p.status === "confirmed" && p.direction === "out").reduce((a, p) => a + Number(p.amount_bdt), 0);
  const paidPct = Number(s.total_amount) > 0 ? Math.min(100, (received / Number(s.total_amount)) * 100) : 0;

  return (
    <div className="animate-fade-up">
      <Link href="/sales/deals" className="mb-4 inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink-3 hover:text-ink"><ArrowLeft className="h-4 w-4" /> Sales & delivery</Link>
      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Badge tone={toneFor(s.status)} dot>{humanize(s.status)}</Badge>
            {outstanding <= 0 ? <Badge tone="success">Fully paid</Badge> : <Badge tone={overdue ? "danger" : "warning"}>{overdue ? "Payment overdue" : "Balance due"}</Badge>}
          </div>
          <h1 className="mt-2 text-[26px] font-bold tracking-tight text-ink">{s.sale_no}</h1>
          <p className="text-sm text-ink-3">
            <Link href={`/inventory/${s.vehicle_id}`} className="font-semibold text-ink hover:underline">{String(s.vehicle_title)}</Link> to{" "}
            <Link href={`/crm/customers/${s.customer_id}`} className="font-semibold text-ink hover:underline">{String(s.customer_name)}</Link> · {fmtDate(s.sale_date as string)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {s.status !== "cancelled" && outstanding > 0 && ctx.can("finance.payments.record") && (
            <PaymentButton action={recordPayment} label="Record payment" title="Record customer payment"
              hidden={{ payment_type: "customer_payment", sale_id: id, customer_id: s.customer_id, back }}
              accounts={data.accounts.map((a) => ({ value: a.id, label: a.name }))} methods={data.lk.payment_method!}
              maxHint={`Outstanding ${bdt(outstanding)}`} />
          )}
          {d && <a href={`/print/deliveries/${id}`} target="_blank" rel="noopener" className={buttonClass("secondary", "sm")}><Printer className="h-4 w-4" /> Delivery receipt</a>}
          {s.status === "pending_delivery" && ctx.can("sales.complete") && (
            <ReasonButton action={requestSaleCancellation.bind(null, id)} label="Request cancellation" variant="ghost" danger title="Request sale cancellation"
              description="Requires approval. If approved, the vehicle returns to available stock; payments must be refunded separately." submitLabel="Send request" />
          )}
          {s.status === "cancelled" && confirmedIn - confirmedOut > 0 && ctx.can("finance.refunds.request") && (
            <RefundButton action={requestRefund} hidden={{ sale_id: id, back }} max={confirmedIn - confirmedOut} />
          )}
        </div>
      </div>
      {s.status === "cancelled" && <Notice tone="danger" className="mb-4" title="Sale cancelled">{String(s.cancellation_reason ?? "")} {s.cancelled_by_name ? `— approved by ${s.cancelled_by_name}` : ""}</Notice>}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader title="Payments" description="Includes the reservation deposit. Balances use confirmed payments only." />
            <CardBody className="border-b border-line">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div><p className="text-xs text-ink-3">Received</p><p className="text-xl font-bold text-ink">{bdt(received)}</p></div>
                <div className="text-right"><p className="text-xs text-ink-3">Outstanding</p>
                  <p className="text-xl font-bold" style={{ color: outstanding > 0 ? (overdue ? "var(--tone-danger)" : "var(--ink)") : "var(--tone-success)" }}>{bdt(Math.max(outstanding, 0))}</p></div>
              </div>
              <div className="mt-3 h-2 rounded-full bg-surface-3"><div className="h-2 rounded-full bg-[var(--series-1)]" style={{ width: `${paidPct}%` }} /></div>
              <p className="mt-1.5 text-xs text-ink-3">{pct(paidPct, 0)} of {bdt(s.total_amount)} · due by {fmtDate(s.payment_due_date as string)}</p>
            </CardBody>
            <PaymentsTable rows={data.payments} back={back} canConfirm={ctx.can("finance.payments.confirm")} canRecord={ctx.can("finance.payments.record")} />
          </Card>

          <Card>
            <CardHeader title="Delivery" description={d ? `Delivered ${fmtDateTime(d.delivered_at as Date)} by ${d.delivered_by_name ?? "—"}` : "Complete the checklist when handing over the vehicle"} />
            <CardBody>
              {d ? (
                <DataList columns={2} items={[
                  ["Inspection", d.inspection_done ? "Completed" : "Not recorded"], ["Cleaned", d.vehicle_cleaned ? "Yes" : "No"],
                  ["Keys handed", String(d.keys_handed)], ["Accessories", String(d.accessories ?? "—")],
                  ["Documents", ((d.documents_handed as string[]) ?? []).join(", ") || "—"],
                  ["Received by", String(d.acknowledged_by_name ?? "—")],
                  ...(Number(d.outstanding_at_delivery) > 0 ? [["Balance at delivery", `${bdt(d.outstanding_at_delivery as string)} — ${d.balance_override_reason}`] as [string, string]] : []),
                ]} />
              ) : s.status === "pending_delivery" && ctx.can("sales.deliver") ? (
                <DeliveryForm action={recordDelivery.bind(null, id)} outstanding={outstanding} allowWithBalance={Boolean(data.policy.allow_delivery_with_balance)} canOverride={ctx.can("sales.deliver_with_balance")} />
              ) : (
                <p className="text-[13px] text-ink-3">{s.status === "cancelled" ? "Sale cancelled." : "Awaiting delivery by an authorised employee."}</p>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Documents" description="Sales agreement, invoices, receipts and delivery photographs" />
            <CardBody>
              <DocumentPanel docs={data.docs} canUpload={ctx.can("documents.upload")} linkColumn="sale_id" linkId={id}
                categories={data.lk.document_category!} revalidate={back} canConfidential={ctx.can("documents.confidential")} />
            </CardBody>
          </Card>
        </div>

        <aside className="space-y-4">
          <Card>
            <CardHeader title="Deal summary" />
            <CardBody>
              <DataList columns={1} items={[
                ["Vehicle price", bdt(s.vehicle_price as string)],
                ["Approved discount", Number(s.discount_amount) > 0 ? `− ${bdt(s.discount_amount as string)}` : "—"],
                ["Fees", bdt(s.fees_total as string)],
                ["Total", <span key="t" className="text-lg font-bold">{bdt(s.total_amount)}</span>],
                ["Salesperson", String(s.employee_name ?? "—")],
                ["Quotation", <Link key="q" href={`/sales/quotations/${s.quotation_id}`} className="text-gold-ink hover:underline">{`${s.quotation_no} rev ${s.quotation_revision}`}</Link>],
                ["Reservation", s.reservation_id ? <Link key="r" href={`/sales/reservations/${s.reservation_id}`} className="text-gold-ink hover:underline">{String(s.reservation_no)}</Link> : "—"],
                ["Lead", s.lead_id ? <Link key="l" href={`/crm/leads/${s.lead_id}`} className="text-gold-ink hover:underline">{String(s.lead_no)}</Link> : "—"],
                ["Chassis", <span key="c" className="font-mono">{String(s.chassis_no ?? "—")}</span>],
              ]} />
            </CardBody>
          </Card>
          {data.profit && (
            <Card>
              <CardHeader title="Estimated gross profit" description={data.profit.is_provisional ? "Provisional — includes estimated costs" : "Based on recorded costs"} />
              <CardBody>
                <p className="text-2xl font-bold" style={{ color: Number(data.profit.gross_profit) < 0 ? "var(--tone-danger)" : "var(--ink)" }}>{bdtCompact(data.profit.gross_profit)}</p>
                <p className="text-xs text-ink-3">{data.profit.margin_pct ? `${Number(data.profit.margin_pct).toFixed(1)}% margin` : ""} · landed cost {bdt(Number(data.profit.recorded_cost) + Number(data.profit.estimated_cost))}</p>
                <p className="mt-2 text-[11px] text-ink-4">Vehicle price after discount minus recorded and estimated vehicle costs. Not a statutory accounting figure.</p>
              </CardBody>
            </Card>
          )}
          {data.approvals.length > 0 && (
            <Card>
              <CardHeader title="Approvals" />
              <CardBody className="space-y-2">
                {data.approvals.map((a) => (
                  <div key={a.id} className="text-[13px]"><div className="flex justify-between"><span>{humanize(a.request_type)}</span><Badge tone={toneFor(a.status)}>{humanize(a.status)}</Badge></div>
                    <p className="text-xs text-ink-3">{a.requested_by} · {fmtDateTime(a.requested_at)}</p></div>
                ))}
              </CardBody>
            </Card>
          )}
        </aside>
      </div>
    </div>
  );
}
