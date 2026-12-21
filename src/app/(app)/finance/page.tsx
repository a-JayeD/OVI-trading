import { Download, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PaymentsTable } from "@/components/finance/payments-table";
import { SelectField, TextField } from "@/components/ui/fields";
import { ActionModal } from "@/components/ui/interactive";
import { LinkTabs, toneFor } from "@/components/ui/list-tools";
import { Badge, Button, buttonClass, Card, CardHeader, EmptyState, PageHeader, Table, Td, Th, Tr } from "@/components/ui/primitives";
import { bdt, fmtDate, humanize } from "@/lib/format";
import { requirePermission } from "@/server/context";
import { financialAccounts, lookups } from "@/server/queries/reference";
import type { PaymentRow } from "@/server/queries/sales";
import { PaymentButton } from "../sales/sales-client";
import { createAccount, recordPayment } from "./actions";

export const metadata: Metadata = { title: "Payments" };

export default async function FinancePage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const ctx = await requirePermission("finance.view", "finance.payments.record");
  const tab = (await searchParams).tab ?? "pending";
  const data = await ctx.db(async (sql) => ({
    balances: await sql<{ id: string; name: string; account_type: string; institution: string | null; balance: string; pending_amount: string }[]>`
      select id, name, account_type, institution, balance, pending_amount from public.v_account_balances where is_active order by account_type, name`,
    payments: await sql<(PaymentRow & { party: string | null; link: string | null })[]>`
      select p.id, p.payment_no, p.direction, p.payment_type, p.amount, p.currency, p.amount_bdt, lk.label as method_label, p.reference_no,
             a.name as account, p.paid_on::text, p.status, rb.full_name as recorded_by, cb.full_name as confirmed_by, p.void_reason, p.notes,
             coalesce(c.full_name, pt.name) as party,
             case when p.sale_id is not null then '/sales/deals/' || p.sale_id when p.reservation_id is not null then '/sales/reservations/' || p.reservation_id end as link
      from public.payments p
      join public.financial_accounts a on a.id = p.account_id
      left join public.lookups lk on lk.category = 'payment_method' and lk.code = p.method
      left join public.employees rb on rb.id = p.recorded_by
      left join public.employees cb on cb.id = p.confirmed_by
      left join public.customers c on c.id = p.customer_id
      left join public.partners pt on pt.id = p.partner_id
      where ${tab === "pending" ? sql`p.status = 'pending_verification'` : sql`true`}
      order by p.paid_on desc, p.created_at desc limit 200`,
    refunds: await sql<{ id: string; refund_no: string; customer_id: string; customer: string; amount: string; reason: string; status: string; requested_by: string | null; requested_at: Date; paid: string }[]>`
      select r.id, r.refund_no, r.customer_id, c.full_name as customer, r.amount, r.reason, r.status, e.full_name as requested_by, r.requested_at,
             coalesce((select sum(p.amount_bdt) from public.payments p where p.refund_id = r.id and p.status <> 'void'), 0) as paid
      from public.refunds r join public.customers c on c.id = r.customer_id left join public.employees e on e.id = r.requested_by
      order by r.requested_at desc limit 100`,
    accounts: await financialAccounts(sql),
    lk: await lookups(sql, ["payment_method"]),
  }));
  const pendingCount = data.payments.filter((p) => p.status === "pending_verification").length;
  const accountOpts = data.accounts.map((a) => ({ value: a.id, label: a.name }));

  return (
    <div className="animate-fade-up">
      <PageHeader title="Payments" description="Every movement of money, linked to the record it settles. Amounts are immutable — mistakes are voided with approval and re-recorded."
        actions={<>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- file download from a route handler */}
          {ctx.can("reports.finance") && <a href="/api/export/report/cash" className={buttonClass("secondary")}><Download className="h-4 w-4" /> Export CSV</a>}
          {ctx.can("finance.accounts") && (
            <ActionModal trigger={<Button variant="secondary"><Plus className="h-4 w-4" /> Account</Button>} title="New financial account" action={createAccount} submitLabel="Create account">
              <TextField label="Account name" name="name" required placeholder="e.g. Current account — Sample Bank" />
              <SelectField label="Type" name="account_type" required options={[{ value: "cash", label: "Cash" }, { value: "bank", label: "Bank" }, { value: "mobile_financial", label: "Mobile financial service" }, { value: "other", label: "Other" }]} />
              <TextField label="Institution" name="institution" />
              <TextField label="Reference (last 4 digits only)" name="account_ref" maxLength={12} />
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField label="Opening balance (BDT)" name="opening_balance" type="number" step="0.01" defaultValue="0" />
                <TextField label="Opened on" name="opened_on" type="date" />
              </div>
            </ActionModal>
          )}
        </>} />

      {ctx.can("finance.view") && (
        <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {data.balances.map((a) => (
            <Card key={a.id} className="px-4 py-3.5">
              <p className="truncate text-[12px] font-semibold text-ink-3">{a.name}</p>
              <p className="mt-1 text-xl font-bold text-ink">{bdt(a.balance)}</p>
              <p className="text-xs text-ink-4">{humanize(a.account_type)}{Number(a.pending_amount) > 0 ? ` · ${bdt(a.pending_amount)} unverified` : ""}</p>
            </Card>
          ))}
        </div>
      )}

      <LinkTabs active={tab} tabs={[
        { key: "pending", label: "Awaiting verification", href: "/finance", count: tab === "pending" ? pendingCount : undefined },
        { key: "all", label: "All payments", href: "/finance?tab=all" },
        { key: "refunds", label: "Refunds", href: "/finance?tab=refunds", count: data.refunds.filter((r) => r.status === "approved").length || undefined },
      ]} />
      <div className="pt-5">
        {tab === "refunds" ? (
          <Card>
            {data.refunds.length === 0 ? <EmptyState title="No refunds" /> : (
              <Table>
                <thead><tr><Th>Refund</Th><Th>Customer</Th><Th>Reason</Th><Th align="right">Amount</Th><Th>Status</Th><Th>Requested</Th><Th /></tr></thead>
                <tbody>
                  {data.refunds.map((r) => (
                    <Tr key={r.id}>
                      <Td className="font-mono text-xs">{r.refund_no}</Td>
                      <Td><Link href={`/crm/customers/${r.customer_id}`} className="font-semibold text-ink hover:underline">{r.customer}</Link></Td>
                      <Td className="max-w-[280px] truncate">{r.reason}</Td>
                      <Td align="right" className="font-semibold text-ink">{bdt(r.amount)}</Td>
                      <Td><Badge tone={toneFor(r.status)}>{humanize(r.status)}</Badge></Td>
                      <Td className="whitespace-nowrap text-xs">{fmtDate(r.requested_at)} · {r.requested_by}</Td>
                      <Td>
                        {r.status === "approved" && Number(r.paid) < Number(r.amount) && ctx.can("finance.payments.record") && (
                          <PaymentButton action={recordPayment} label="Pay refund" title={`Pay refund ${r.refund_no}`} variant="secondary"
                            hidden={{ payment_type: "refund", refund_id: r.id, customer_id: r.customer_id, back: "/finance" }}
                            accounts={accountOpts} methods={data.lk.payment_method!} defaultAmount={Number(r.amount) - Number(r.paid)} />
                        )}
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        ) : (
          <Card>
            <CardHeader title={tab === "pending" ? "Payments awaiting verification" : "All payments"}
              description={tab === "pending" ? "Confirm only after the money is verifiably received (bank statement, cleared cheque, cash count)." : "Most recent 200 payments"} />
            <PaymentsTable rows={data.payments} back="/finance" canConfirm={ctx.can("finance.payments.confirm")} canRecord={ctx.can("finance.payments.record")} />
          </Card>
        )}
      </div>
    </div>
  );
}
