import { ArrowLeft, Printer } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { toneFor } from "@/components/ui/list-tools";
import { ActionModal } from "@/components/ui/interactive";
import { TextareaField, TextField } from "@/components/ui/fields";
import { Badge, Button, buttonClass, Card, CardBody, CardHeader, DataList, Notice, Table, Td, Tr } from "@/components/ui/primitives";
import { bdt, fmtDate, fmtDateTime, humanize, num } from "@/lib/format";
import { requirePermission } from "@/server/context";
import { approvalFor, getQuotation, quotationRevisions } from "@/server/queries/sales";
import { businessPolicies } from "@/server/queries/reference";
import { completeSale, quotationStep, updateDraftQuotation } from "../../actions";
import { CompleteSaleButton, FeeRows, StepButton } from "../../sales-client";

export const metadata: Metadata = { title: "Quotation" };

type Q = Record<string, unknown> & {
  id: string; quotation_no: string; revision: number; status: string; customer_id: string; vehicle_id: string; lead_id: string | null;
  quoted_price: string; discount_amount: string; discount_pct: string; fees: { label: string; amount: number }[]; fees_total: string;
  total_amount: string; valid_until: string; vehicle_snapshot: Record<string, unknown>; employee_id: string | null;
};

export default async function QuotationPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission("sales.quotations.manage", "sales.view_all", "finance.view");
  const { id } = await params;
  const data = await ctx.db(async (sql) => {
    const q = (await getQuotation(sql, id)) as Q | null;
    if (!q) return null;
    return { q, revisions: await quotationRevisions(sql, q.quotation_no), approvals: await approvalFor(sql, "quotations", id), policy: await businessPolicies(sql) };
  });
  if (!data) notFound();
  const { q } = data;
  const snap = q.vehicle_snapshot ?? {};
  const expired = new Date(`${String(q.valid_until).slice(0, 10)}T23:59:59+06:00`) < new Date();
  const canManage = ctx.can("sales.quotations.manage");
  const step = (s: "submit" | "sent" | "revise") => quotationStep.bind(null, id, s);
  const canSell = ctx.can("sales.complete") && ["approved", "sent", "accepted"].includes(q.status) && q.status !== "accepted" && (q.vehicle_sellable === true || q.vehicle_status === "reserved");

  return (
    <div className="animate-fade-up">
      <Link href="/sales/quotations" className="mb-4 inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink-3 hover:text-ink"><ArrowLeft className="h-4 w-4" /> Quotations</Link>
      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Badge tone={toneFor(q.status)} dot>{humanize(q.status)}</Badge>
            {expired && !["accepted", "superseded", "cancelled"].includes(q.status) && <Badge tone="danger">Validity passed</Badge>}
          </div>
          <h1 className="mt-2 text-[26px] font-bold tracking-tight text-ink">{q.quotation_no} <span className="text-ink-4">· Revision {q.revision}</span></h1>
          <p className="text-sm text-ink-3">
            For <Link href={`/crm/customers/${q.customer_id}`} className="font-semibold text-ink hover:underline">{String(q.customer_name)}</Link>
            {q.lead_no ? <> · Lead <Link href={`/crm/leads/${q.lead_id}`} className="hover:underline">{String(q.lead_no)}</Link></> : null}
            {" · "}Prepared by {String(q.employee_name ?? "—")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={`/print/quotations/${id}`} target="_blank" rel="noopener" className={buttonClass("secondary")}><Printer className="h-4 w-4" /> Print / PDF</a>
          {canManage && q.status === "draft" && (
            <ActionModal trigger={<Button>Edit draft</Button>} title="Edit draft quotation" action={updateDraftQuotation.bind(null, id)} size="lg">
              <div className="grid gap-4 sm:grid-cols-3">
                <TextField label="Quoted price (BDT)" name="quoted_price" type="number" min={1} required defaultValue={q.quoted_price} />
                <TextField label="Discount (BDT)" name="discount_amount" type="number" min={0} defaultValue={q.discount_amount} />
                <TextField label="Valid until" name="valid_until" type="date" defaultValue={String(q.valid_until).slice(0, 10)} />
              </div>
              <FeeRows initial={q.fees} />
              <TextareaField label="Terms" name="terms" defaultValue={String(q.terms ?? "")} rows={4} />
              <TextareaField label="Internal notes" name="notes" defaultValue={String(q.notes ?? "")} rows={2} />
            </ActionModal>
          )}
          {canManage && q.status === "draft" && <StepButton action={step("submit")} label="Submit" title="Submit quotation" description="Approved immediately if the discount is within the auto-approval limit; otherwise sent for approval." />}
          {canManage && q.status === "approved" && <StepButton action={step("sent")} label="Mark as sent" title="Mark as sent to customer" description="Records that the customer has received this quotation." variant="secondary" />}
          {canManage && ["pending_approval", "approved", "sent", "rejected", "expired"].includes(q.status) && (
            <StepButton action={step("revise")} label="Create revision" title="Revise quotation" description="Creates a new draft revision; this one becomes superseded (kept for history)." variant="secondary" />
          )}
          {canSell && <CompleteSaleButton action={completeSale.bind(null, id)} dueDays={Number(data.policy.payment_due_days_default)} />}
        </div>
      </div>

      {q.status === "pending_approval" && <Notice tone="warning" className="mb-4" title="Awaiting discount approval">A discount of {Number(q.discount_pct).toFixed(2)}% exceeds the auto-approval limit. Approvers have been notified.</Notice>}
      {q.status === "rejected" && <Notice tone="danger" className="mb-4" title="Discount rejected">Create a revision with revised terms to continue.</Notice>}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Vehicle (as quoted)" description="Specification snapshot captured when the quotation was created" />
            <CardBody>
              <DataList columns={3} items={[
                ["Vehicle", <Link key="v" href={`/inventory/${q.vehicle_id}`} className="font-semibold text-gold-ink hover:underline">{`${snap.model_year ?? ""} ${snap.brand ?? ""} ${snap.model ?? ""}`}</Link>],
                ["Variant", String(snap.variant ?? "—")], ["Stock no.", String(snap.stock_no ?? q.stock_no)],
                ["Chassis", String(snap.chassis_no ?? "—")], ["Colour", String(snap.exterior_color ?? "—")],
                ["Mileage", snap.mileage_km ? `${num(snap.mileage_km as number)} km` : "—"],
                ["Current vehicle status", String(q.vehicle_status_label)],
              ]} />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Pricing" />
            <Table>
              <tbody>
                <Tr><Td>Vehicle price</Td><Td align="right" className="text-ink">{bdt(q.quoted_price)}</Td></Tr>
                {Number(q.discount_amount) > 0 && (
                  <Tr><Td>Discount ({Number(q.discount_pct).toFixed(2)}%){q.discount_approved_by_name ? <span className="block text-xs text-ink-4">Approved by {String(q.discount_approved_by_name)}</span> : null}</Td>
                    <Td align="right" className="text-[var(--tone-danger)]">− {bdt(q.discount_amount)}</Td></Tr>
                )}
                {q.fees.map((f, i) => <Tr key={i}><Td>{f.label}</Td><Td align="right">{bdt(f.amount)}</Td></Tr>)}
                <tr className="bg-surface-2"><td className="px-4 py-3 font-bold text-ink">Total</td><td className="tabular px-4 py-3 text-right text-lg font-bold text-ink">{bdt(q.total_amount)}</td></tr>
              </tbody>
            </Table>
          </Card>
          {Boolean(q.terms) && (
            <Card><CardHeader title="Terms & conditions" /><CardBody><p className="whitespace-pre-line text-[13px] text-ink-2">{String(q.terms)}</p></CardBody></Card>
          )}
        </div>
        <aside className="space-y-4">
          <Card>
            <CardBody>
              <DataList columns={1} items={[
                ["Valid until", fmtDate(q.valid_until)], ["Created", fmtDateTime(q.created_at as Date)],
                ["Sent to customer", q.sent_at ? fmtDateTime(q.sent_at as Date) : "—"], ["Accepted", q.accepted_at ? fmtDateTime(q.accepted_at as Date) : "—"],
                ["Internal notes", String(q.notes ?? "—")],
              ]} />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Revisions" />
            <CardBody className="space-y-1">
              {data.revisions.map((r) => (
                <Link key={r.id} href={`/sales/quotations/${r.id}`} className={`flex items-center justify-between rounded-md px-2 py-1.5 text-[13px] hover:bg-surface-2 ${r.id === id ? "bg-surface-2 font-semibold" : ""}`}>
                  <span>Revision {r.revision} · {bdt(r.total_amount)}</span><Badge tone={toneFor(r.status)}>{humanize(r.status)}</Badge>
                </Link>
              ))}
            </CardBody>
          </Card>
          {data.approvals.length > 0 && (
            <Card>
              <CardHeader title="Approval history" />
              <CardBody className="space-y-3">
                {data.approvals.map((a) => (
                  <div key={a.id} className="text-[13px]">
                    <div className="flex items-center justify-between"><span className="font-semibold text-ink">{humanize(a.request_type)}</span><Badge tone={toneFor(a.status)}>{humanize(a.status)}</Badge></div>
                    <p className="text-xs text-ink-3">Requested by {a.requested_by ?? "—"} · {fmtDateTime(a.requested_at)}</p>
                    {a.decided_by && <p className="text-xs text-ink-3">Decided by {a.decided_by} · {fmtDateTime(a.decided_at)}</p>}
                    {a.decision_notes && <p className="mt-1 text-xs text-ink-2">“{a.decision_notes}”</p>}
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
