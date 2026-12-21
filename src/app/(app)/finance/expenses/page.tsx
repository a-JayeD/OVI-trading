import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { SelectField, TextareaField, TextField } from "@/components/ui/fields";
import { ActionModal } from "@/components/ui/interactive";
import { FilterSelect, toneFor } from "@/components/ui/list-tools";
import { Badge, Button, buttonClass, Card, EmptyState, PageHeader, Table, Td, Th, Tr } from "@/components/ui/primitives";
import { bdt, fmtDate, humanize, money, todayISO } from "@/lib/format";
import { requirePermission } from "@/server/context";
import { vehicleOptions } from "@/server/queries/crm";
import { businessPolicies, financialAccounts, lookups, partnerOptions } from "@/server/queries/reference";
import { PaymentButton } from "../../sales/sales-client";
import { recordPayment, submitExpense } from "../actions";

export const metadata: Metadata = { title: "Expenses" };

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<{ status?: string; category?: string }> }) {
  const ctx = await requirePermission("finance.view", "finance.expenses.submit");
  const sp = await searchParams;
  const data = await ctx.db(async (sql) => ({
    rows: await sql<{ id: string; expense_no: string; category_label: string; description: string; currency: string; amount: string; amount_bdt: string;
      expense_date: string; status: string; vehicle_id: string | null; stock_no: string | null; employee: string | null; approved_by: string | null; paid: string; rejection_reason: string | null }[]>`
      select e.id, e.expense_no, l.label as category_label, e.description, e.currency, e.amount, e.amount_bdt, e.expense_date::text, e.status,
             e.vehicle_id, v.stock_no, emp.full_name as employee, ap.full_name as approved_by, e.rejection_reason,
             coalesce((select sum(p.amount_bdt) from public.payments p where p.expense_id = e.id and p.status <> 'void'), 0) as paid
      from public.expenses e
      join public.lookups l on l.category = 'expense_category' and l.code = e.category
      left join public.vehicles v on v.id = e.vehicle_id
      left join public.employees emp on emp.id = e.employee_id
      left join public.employees ap on ap.id = e.approved_by
      where true ${sp.status ? sql`and e.status = ${sp.status}` : sql``} ${sp.category ? sql`and e.category = ${sp.category}` : sql``}
      order by e.expense_date desc, e.created_at desc limit 200`,
    lk: await lookups(sql, ["expense_category", "cost_category", "payment_method"]),
    vehicles: await vehicleOptions(sql),
    partners: ctx.can("partners.view") ? await partnerOptions(sql) : [],
    accounts: ctx.can("finance.payments.record") ? await financialAccounts(sql) : [],
    policy: await businessPolicies(sql),
  }));
  const threshold = Number(data.policy.expense_approval_threshold);

  return (
    <div className="animate-fade-up">
      <PageHeader title="Expenses"
        description={threshold > 0 ? `Expenses up to ${bdt(threshold)} are approved automatically; larger amounts need approval. Vehicle-related expenses are added to that vehicle's landed cost once approved.` : "Every expense requires approval. Vehicle-related expenses are added to that vehicle's landed cost once approved."}
        actions={ctx.can("finance.expenses.submit") && (
          <ActionModal trigger={<Button variant="primary"><Plus className="h-4 w-4" /> Submit expense</Button>} title="Submit expense" action={submitExpense} size="lg" submitLabel="Submit">
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField label="Category" name="category" required options={data.lk.expense_category!} placeholder="Select…" />
              <TextField label="Date" name="expense_date" type="date" required defaultValue={todayISO()} />
              <TextField label="Amount" name="amount" type="number" step="0.01" min={0.01} required />
              <TextField label="Currency" name="currency" defaultValue="BDT" maxLength={3} />
              <TextField label="Exchange rate to BDT" name="exchange_rate" type="number" step="0.000001" defaultValue="1" hint="Ignored for BDT" />
              <SelectField label="Paid to (partner)" name="partner_id" options={data.partners.map((p) => ({ value: p.id, label: p.name }))} placeholder="—" />
              <SelectField label="Related vehicle" name="vehicle_id" options={data.vehicles.map((v) => ({ value: v.id, label: `${v.stock_no} · ${v.title}` }))} placeholder="Not vehicle-related" />
              <SelectField label="Vehicle cost category" name="cost_category" options={data.lk.cost_category!} placeholder="Required with a vehicle" />
            </div>
            <TextareaField label="Description" name="description" required rows={2} />
          </ActionModal>
        )} />
      <Card>
        <form method="get" className="flex flex-wrap gap-2 border-b border-line p-3">
          <FilterSelect name="status" value={sp.status} placeholder="All statuses" options={["pending_approval", "approved", "rejected", "void"].map((s) => ({ value: s, label: humanize(s) }))} />
          <FilterSelect name="category" value={sp.category} placeholder="All categories" options={data.lk.expense_category!} />
          <button className={buttonClass("primary", "sm", "h-9")}>Apply</button>
        </form>
        {data.rows.length === 0 ? <EmptyState title="No expenses" /> : (
          <Table>
            <thead><tr><Th>Expense</Th><Th>Date</Th><Th>Category</Th><Th>Description</Th><Th align="right">Amount</Th><Th>Status</Th><Th>Submitted by</Th><Th /></tr></thead>
            <tbody>
              {data.rows.map((e) => (
                <Tr key={e.id}>
                  <Td className="font-mono text-xs">{e.expense_no}</Td>
                  <Td className="whitespace-nowrap">{fmtDate(e.expense_date)}</Td>
                  <Td>{e.category_label}</Td>
                  <Td className="max-w-[300px]">
                    <span className="block truncate">{e.description}</span>
                    {e.vehicle_id && <Link href={`/inventory/${e.vehicle_id}?tab=costs`} className="text-xs text-gold-ink hover:underline">{e.stock_no}</Link>}
                    {e.rejection_reason && <span className="block text-xs text-[var(--tone-danger)]">Rejected: {e.rejection_reason}</span>}
                  </Td>
                  <Td align="right" className="font-semibold text-ink">{money(e.amount, e.currency)}</Td>
                  <Td>
                    <Badge tone={toneFor(e.status)}>{humanize(e.status)}</Badge>
                    {e.status === "approved" && <span className="mt-0.5 block text-[11px] text-ink-4">{e.approved_by ? `by ${e.approved_by}` : "auto-approved"}</span>}
                  </Td>
                  <Td>{e.employee ?? "—"}</Td>
                  <Td>
                    {e.status === "approved" && Number(e.paid) < Number(e.amount_bdt) && ctx.can("finance.payments.record") && (
                      <PaymentButton action={recordPayment} label="Pay" title={`Pay ${e.expense_no}`} variant="secondary"
                        hidden={{ payment_type: "expense_payment", expense_id: e.id, back: "/finance/expenses" }}
                        accounts={data.accounts.map((a) => ({ value: a.id, label: a.name }))} methods={data.lk.payment_method!} defaultAmount={Number(e.amount)} />
                    )}
                    {Number(e.paid) >= Number(e.amount_bdt) && e.status === "approved" && <Badge tone="success">Paid</Badge>}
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
