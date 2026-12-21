import { Download, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { SelectField, TextareaField, TextField } from "@/components/ui/fields";
import { ActionModal } from "@/components/ui/interactive";
import { Badge, Button, buttonClass, Card, CardHeader, EmptyState, PageHeader, Table, Td, Th, Tr } from "@/components/ui/primitives";
import { bdt, fmtDate, money, todayISO } from "@/lib/format";
import { requirePermission } from "@/server/context";
import { financialAccounts, lookups, partnerOptions } from "@/server/queries/reference";
import { PaymentButton } from "../../sales/sales-client";
import { createSupplierBill, recordPayment } from "../actions";

export const metadata: Metadata = { title: "Receivables & Payables" };

export default async function ReceivablesPage() {
  const ctx = await requirePermission("finance.view");
  const data = await ctx.db(async (sql) => ({
    receivables: await sql<{ sale_id: string; sale_no: string; sale_date: string; customer_id: string; customer_name: string; stock_no: string;
      total_amount: string; amount_received: string; outstanding: string; payment_due_date: string | null; overdue_days: number; employee: string | null }[]>`
      select r.sale_id, r.sale_no, r.sale_date::text, r.customer_id, r.customer_name, r.stock_no, r.total_amount, r.amount_received, r.outstanding,
             r.payment_due_date::text, r.overdue_days, e.full_name as employee
      from public.v_customer_receivables r left join public.employees e on e.id = r.employee_id
      where r.outstanding > 0 order by r.overdue_days desc, r.payment_due_date`,
    payables: await sql<{ bill_id: string; bill_no: string; supplier_invoice_no: string | null; supplier_id: string; supplier_name: string; description: string;
      bill_date: string; due_date: string | null; currency: string; amount: string; amount_bdt: string; paid_bdt: string; outstanding_bdt: string; overdue_days: number }[]>`
      select bill_id, bill_no, supplier_invoice_no, supplier_id, supplier_name, description, bill_date::text, due_date::text, currency, amount,
             amount_bdt, paid_bdt, outstanding_bdt, overdue_days
      from public.v_supplier_payables where outstanding_bdt > 0 order by due_date nulls last`,
    commitments: await sql<{ id: string; po_no: string; supplier: string; currency: string; total: string; total_bdt: string; billed_bdt: string }[]>`
      select po.id, po.po_no, p.name as supplier, po.currency, sum(i.unit_price) as total, round(sum(i.unit_price) * po.exchange_rate, 2) as total_bdt,
             coalesce((select sum(b.amount_bdt) from public.supplier_bills b where b.purchase_order_id = po.id and b.status = 'open'), 0) as billed_bdt
      from public.purchase_orders po join public.partners p on p.id = po.supplier_id join public.purchase_order_items i on i.purchase_order_id = po.id
      where po.status in ('approved', 'ordered', 'partially_received')
      group by po.id, p.name`,
    accounts: await financialAccounts(sql),
    lk: await lookups(sql, ["payment_method"]),
    suppliers: ctx.can("finance.bills") ? await partnerOptions(sql) : [],
  }));
  const totalRec = data.receivables.reduce((s, r) => s + Number(r.outstanding), 0);
  const overdueRec = data.receivables.filter((r) => r.overdue_days > 0).reduce((s, r) => s + Number(r.outstanding), 0);
  const totalPay = data.payables.reduce((s, r) => s + Number(r.outstanding_bdt), 0);
  const unbilled = data.commitments.reduce((s, c) => s + Math.max(Number(c.total_bdt) - Number(c.billed_bdt), 0), 0);

  return (
    <div className="animate-fade-up">
      <PageHeader title="Receivables & payables" description="Outstanding balances are calculated from confirmed payments — never from a status field."
        actions={<>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- file download from a route handler */}
          {ctx.can("reports.finance") && <a href="/api/export/report/receivables" className={buttonClass("secondary")}><Download className="h-4 w-4" /> Export receivables</a>}
          {ctx.can("finance.bills") && (
            <ActionModal trigger={<Button variant="primary"><Plus className="h-4 w-4" /> Supplier bill</Button>} title="Record supplier bill" action={createSupplierBill} size="lg" submitLabel="Record bill">
              <div className="grid gap-4 sm:grid-cols-2">
                <SelectField label="Supplier" name="supplier_id" required options={data.suppliers.map((s) => ({ value: s.id, label: s.name }))} placeholder="Select…" />
                <TextField label="Supplier invoice no." name="supplier_invoice_no" />
                <TextField label="Bill date" name="bill_date" type="date" required defaultValue={todayISO()} />
                <TextField label="Due date" name="due_date" type="date" />
                <TextField label="Currency" name="currency" defaultValue="BDT" maxLength={3} />
                <TextField label="Exchange rate to BDT" name="exchange_rate" type="number" step="0.000001" defaultValue="1" hint="Ignored for BDT" />
                <TextField label="Amount" name="amount" type="number" step="0.01" required />
              </div>
              <TextareaField label="Description" name="description" required rows={2} />
            </ActionModal>
          )}
        </>} />
      <div className="mb-6 grid gap-3 sm:grid-cols-4">
        {[["Customer receivables", bdt(totalRec)], ["Overdue receivables", bdt(overdueRec)], ["Supplier payables", bdt(totalPay)], ["Unbilled PO commitments", bdt(unbilled)]].map(([k, v], i) => (
          <Card key={k} className="px-4 py-3.5"><p className="text-[12px] font-semibold text-ink-3">{k}</p>
            <p className="mt-1 text-xl font-bold" style={{ color: i === 1 && overdueRec > 0 ? "var(--tone-danger)" : "var(--ink)" }}>{v}</p></Card>
        ))}
      </div>
      <Card className="mb-6">
        <CardHeader title="Customer receivables" description="Sales with an outstanding balance" />
        {data.receivables.length === 0 ? <EmptyState title="No outstanding customer balances" /> : (
          <Table>
            <thead><tr><Th>Sale</Th><Th>Customer</Th><Th align="right">Total</Th><Th align="right">Received</Th><Th align="right">Outstanding</Th><Th>Due</Th><Th>Salesperson</Th></tr></thead>
            <tbody>
              {data.receivables.map((r) => (
                <Tr key={r.sale_id}>
                  <Td className="font-mono text-xs"><Link href={`/sales/deals/${r.sale_id}`} className="font-semibold text-ink hover:underline">{r.sale_no}</Link><span className="block font-sans text-ink-4">{r.stock_no}</span></Td>
                  <Td><Link href={`/crm/customers/${r.customer_id}`} className="font-semibold text-ink hover:underline">{r.customer_name}</Link></Td>
                  <Td align="right">{bdt(r.total_amount)}</Td>
                  <Td align="right">{bdt(r.amount_received)}</Td>
                  <Td align="right" className="font-bold text-ink">{bdt(r.outstanding)}</Td>
                  <Td className="whitespace-nowrap">{fmtDate(r.payment_due_date)} {r.overdue_days > 0 && <Badge tone="danger">{r.overdue_days}d overdue</Badge>}</Td>
                  <Td>{r.employee ?? "—"}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      <Card>
        <CardHeader title="Supplier payables" description="Open supplier bills (converted at the bill's exchange rate)" />
        {data.payables.length === 0 ? <EmptyState title="No open supplier bills" /> : (
          <Table>
            <thead><tr><Th>Bill</Th><Th>Supplier</Th><Th>Description</Th><Th align="right">Amount</Th><Th align="right">Paid</Th><Th align="right">Outstanding</Th><Th>Due</Th><Th /></tr></thead>
            <tbody>
              {data.payables.map((b) => (
                <Tr key={b.bill_id}>
                  <Td className="font-mono text-xs">{b.bill_no}<span className="block font-sans text-ink-4">{b.supplier_invoice_no ?? ""}</span></Td>
                  <Td className="font-semibold text-ink">{b.supplier_name}</Td>
                  <Td className="max-w-[220px] truncate">{b.description}</Td>
                  <Td align="right">{money(b.amount, b.currency)}{b.currency !== "BDT" && <span className="block text-xs text-ink-4">{bdt(b.amount_bdt)}</span>}</Td>
                  <Td align="right">{bdt(b.paid_bdt)}</Td>
                  <Td align="right" className="font-bold text-ink">{bdt(b.outstanding_bdt)}</Td>
                  <Td className="whitespace-nowrap">{fmtDate(b.due_date)} {b.overdue_days > 0 && <Badge tone="danger">{b.overdue_days}d overdue</Badge>}</Td>
                  <Td>
                    {ctx.can("finance.payments.record") && (
                      <PaymentButton action={recordPayment} label="Pay" title={`Pay ${b.bill_no}`} variant="secondary"
                        hidden={{ payment_type: "supplier_payment", supplier_bill_id: b.bill_id, back: "/finance/receivables" }}
                        accounts={data.accounts.map((a) => ({ value: a.id, label: a.name }))} methods={data.lk.payment_method!}
                        maxHint={`Outstanding ${bdt(b.outstanding_bdt)} (enter the amount in the bill currency: ${b.currency})`} />
                    )}
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
