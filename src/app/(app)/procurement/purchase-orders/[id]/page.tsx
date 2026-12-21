import { ArrowLeft, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SelectField, TextareaField, TextField } from "@/components/ui/fields";
import { ActionModal } from "@/components/ui/interactive";
import { toneFor } from "@/components/ui/list-tools";
import { Badge, Button, Card, CardBody, CardHeader, DataList, EmptyState, Notice, Table, Td, Th, Tr } from "@/components/ui/primitives";
import { bdt, fmtDate, fmtDateTime, humanize, money } from "@/lib/format";
import { requirePermission } from "@/server/context";
import { approvalFor } from "@/server/queries/sales";
import { addPurchaseOrderItem, removePurchaseOrderItem, setPurchaseOrderStatus, submitPurchaseOrder } from "../../actions";
import { StepButton } from "../../../sales/sales-client";

export const metadata: Metadata = { title: "Purchase order" };

export default async function PurchaseOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission("procurement.view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const data = await ctx.db(async (sql) => {
    const [po] = await sql<Record<string, unknown>[]>`
      select po.*, p.name as supplier_name, p.country as supplier_country, e.full_name as responsible_name, a.full_name as approved_by_name
      from public.purchase_orders po join public.partners p on p.id = po.supplier_id
      left join public.employees e on e.id = po.responsible_employee_id left join public.employees a on a.id = po.approved_by
      where po.id = ${id}`;
    if (!po) return null;
    return {
      po,
      items: await sql<{ id: string; vehicle_id: string; stock_no: string; title: string; status_label: string; unit_price: string; description: string | null }[]>`
        select i.id, i.vehicle_id, v.stock_no, concat_ws(' ', v.model_year, b.name, m.name, v.variant) as title, vs.label as status_label, i.unit_price, i.description
        from public.purchase_order_items i join public.vehicles v on v.id = i.vehicle_id
        join public.vehicle_brands b on b.id = v.brand_id join public.vehicle_models m on m.id = v.model_id
        join public.vehicle_statuses vs on vs.code = v.status where i.purchase_order_id = ${id} order by i.created_at`,
      candidates: await sql<{ id: string; stock_no: string; title: string }[]>`
        select v.id, v.stock_no, concat_ws(' ', v.model_year, v.brand_name, v.model_name, v.variant) as title from public.v_inventory v
        where v.status in ('draft', 'sourcing', 'ordered') and not exists (select 1 from public.purchase_order_items i where i.vehicle_id = v.id)
        order by v.created_at desc`,
      bills: await sql<{ bill_id: string; bill_no: string; amount_bdt: string; paid_bdt: string; outstanding_bdt: string; due_date: string | null }[]>`
        select bill_id, bill_no, amount_bdt, paid_bdt, outstanding_bdt, due_date::text from public.v_supplier_payables where purchase_order_id = ${id}`,
      approvals: await approvalFor(sql, "purchase_orders", id),
    };
  });
  if (!data) notFound();
  const po = data.po as Record<string, unknown> & { status: string; currency: string; exchange_rate: string; po_no: string };
  const total = data.items.reduce((s, i) => s + Number(i.unit_price), 0);
  const editable = ["draft", "rejected"].includes(po.status) && ctx.can("procurement.manage");
  const canManage = ctx.can("procurement.manage");
  const nextStatuses: Record<string, string[]> = { approved: ["ordered", "cancelled"], ordered: ["partially_received", "received"], partially_received: ["received"], draft: ["cancelled"], rejected: ["cancelled"] };

  return (
    <div className="animate-fade-up">
      <Link href="/procurement" className="mb-4 inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink-3 hover:text-ink"><ArrowLeft className="h-4 w-4" /> Procurement</Link>
      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <Badge tone={toneFor(po.status)} dot>{humanize(po.status)}</Badge>
          <h1 className="mt-2 text-[26px] font-bold tracking-tight text-ink">{po.po_no}</h1>
          <p className="text-sm text-ink-3">{String(po.supplier_name)} · {String(po.supplier_country ?? "")} · {po.currency} at {Number(po.exchange_rate)} BDT</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {editable && data.items.length > 0 && (
            <StepButton action={submitPurchaseOrder.bind(null, id)} label="Submit for approval" title="Submit purchase order"
              description="An authorised approver (not you) must approve it. On approval the purchase price is added to each vehicle's cost ledger at this PO's exchange rate." />
          )}
          {canManage && (nextStatuses[po.status] ?? []).length > 0 && (
            <ActionModal trigger={<Button>Update status</Button>} title="Update purchase order status" action={setPurchaseOrderStatus.bind(null, id)} size="sm">
              <SelectField label="New status" name="status" required options={(nextStatuses[po.status] ?? []).map((s) => ({ value: s, label: humanize(s) }))} placeholder="Select…" />
              <TextareaField label="Cancellation reason (if cancelling)" name="cancelled_reason" rows={2} />
            </ActionModal>
          )}
        </div>
      </div>
      {po.status === "rejected" && <Notice tone="danger" className="mb-4" title="Rejected">{String(po.rejection_reason ?? "")} — amend and resubmit.</Notice>}
      {po.status === "pending_approval" && <Notice tone="warning" className="mb-4" title="Awaiting approval">Approvers have been notified.</Notice>}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Vehicles on this order" actions={editable && (
              <ActionModal trigger={<Button size="sm" variant="primary">Add vehicle</Button>} title="Add vehicle to PO" action={addPurchaseOrderItem.bind(null, id)}
                description="Create the vehicle record first (Vehicles → Add vehicle, status Sourcing or Ordered).">
                <SelectField label="Vehicle" name="vehicle_id" required options={data.candidates.map((c) => ({ value: c.id, label: `${c.stock_no} · ${c.title}` }))} placeholder="Select…" />
                <TextField label={`Unit price (${po.currency})`} name="unit_price" type="number" step="0.01" min={0} required />
                <TextField label="Description" name="description" />
              </ActionModal>
            )} />
            {data.items.length === 0 ? <EmptyState title="No vehicles yet" /> : (
              <Table>
                <thead><tr><Th>Vehicle</Th><Th>Status</Th><Th align="right">Unit price</Th><Th align="right">BDT at PO rate</Th><Th /></tr></thead>
                <tbody>
                  {data.items.map((i) => (
                    <Tr key={i.id}>
                      <Td><Link href={`/inventory/${i.vehicle_id}`} className="font-semibold text-ink hover:underline">{i.title}</Link><span className="block font-mono text-xs text-ink-4">{i.stock_no}</span></Td>
                      <Td>{i.status_label}</Td>
                      <Td align="right">{money(i.unit_price, po.currency)}</Td>
                      <Td align="right">{bdt(Number(i.unit_price) * Number(po.exchange_rate))}</Td>
                      <Td>{editable && <form action={removePurchaseOrderItem.bind(null, id, i.id)}><button className="rounded-md p-1.5 text-ink-3 hover:bg-surface-3" aria-label="Remove"><Trash2 className="h-4 w-4" /></button></form>}</Td>
                    </Tr>
                  ))}
                </tbody>
                <tfoot><tr className="bg-surface-2"><td colSpan={2} className="px-4 py-3 font-semibold">Total</td>
                  <td className="tabular px-4 py-3 text-right font-bold">{money(total, po.currency)}</td><td className="tabular px-4 py-3 text-right font-bold">{bdt(total * Number(po.exchange_rate))}</td><td /></tr></tfoot>
              </Table>
            )}
          </Card>
          <Card>
            <CardHeader title="Supplier bills & payments" description="Recorded under Finance → Receivables & Payables" />
            {data.bills.length === 0 ? <EmptyState title="No bills recorded" /> : (
              <Table>
                <thead><tr><Th>Bill</Th><Th align="right">Amount</Th><Th align="right">Paid</Th><Th align="right">Outstanding</Th><Th>Due</Th></tr></thead>
                <tbody>{data.bills.map((b) => (
                  <Tr key={b.bill_id}><Td className="font-mono text-xs">{b.bill_no}</Td><Td align="right">{bdt(b.amount_bdt)}</Td><Td align="right">{bdt(b.paid_bdt)}</Td>
                    <Td align="right" className="font-semibold text-ink">{bdt(b.outstanding_bdt)}</Td><Td>{fmtDate(b.due_date)}</Td></Tr>
                ))}</tbody>
              </Table>
            )}
          </Card>
        </div>
        <aside className="space-y-4">
          <Card>
            <CardBody>
              <DataList columns={1} items={[
                ["Payment terms", String(po.payment_terms ?? "—")], ["Expected delivery", fmtDate(po.expected_delivery_date as string)],
                ["Responsible", String(po.responsible_name ?? "—")], ["Submitted", po.submitted_at ? fmtDateTime(po.submitted_at as Date) : "—"],
                ["Approved", po.approved_by_name ? `${po.approved_by_name} · ${fmtDateTime(po.approved_at as Date)}` : "—"],
                ["Notes", String(po.notes ?? "—")],
              ]} />
            </CardBody>
          </Card>
          {data.approvals.length > 0 && (
            <Card>
              <CardHeader title="Approval history" />
              <CardBody className="space-y-2">
                {data.approvals.map((a) => (
                  <div key={a.id} className="text-[13px]"><div className="flex justify-between"><span>{a.requested_by}</span><Badge tone={toneFor(a.status)}>{humanize(a.status)}</Badge></div>
                    {a.decided_by && <p className="text-xs text-ink-3">{a.decided_by} · {fmtDateTime(a.decided_at)}{a.decision_notes ? ` — “${a.decision_notes}”` : ""}</p>}</div>
                ))}
              </CardBody>
            </Card>
          )}
        </aside>
      </div>
    </div>
  );
}
