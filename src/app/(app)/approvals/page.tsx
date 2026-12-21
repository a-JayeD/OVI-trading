import { CheckCircle2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { TextareaField } from "@/components/ui/fields";
import { ActionModal } from "@/components/ui/interactive";
import { LinkTabs, toneFor } from "@/components/ui/list-tools";
import { Badge, Button, Card, EmptyState, PageHeader } from "@/components/ui/primitives";
import { bdt, fmtDateTime, humanize, relative } from "@/lib/format";
import { requireContext } from "@/server/context";
import { decideApproval } from "./actions";

export const metadata: Metadata = { title: "Approvals" };

const LINKS: Record<string, (id: string) => string> = {
  quotations: (id) => `/sales/quotations/${id}`,
  reservations: (id) => `/sales/reservations/${id}`,
  sales: (id) => `/sales/deals/${id}`,
  purchase_orders: (id) => `/procurement/purchase-orders/${id}`,
  expenses: () => "/finance/expenses",
  refunds: () => "/finance",
  payments: () => "/finance",
};

type Row = {
  id: string; request_type: string; entity_table: string; entity_id: string; summary: string; amount: string | null;
  details: Record<string, unknown>; status: string; requested_by: string | null; requested_at: Date; decided_by: string | null;
  decided_at: Date | null; decision_notes: string | null; can_decide: boolean; mine: boolean;
};

export default async function ApprovalsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const ctx = await requireContext();
  const tab = (await searchParams).tab ?? "pending";
  const rows = await ctx.db((sql) => sql<Row[]>`
    select a.id, a.request_type, a.entity_table, a.entity_id, a.summary, a.amount, a.details, a.status,
           r.full_name as requested_by, a.requested_at, d.full_name as decided_by, a.decided_at, a.decision_notes,
           (a.status = 'pending' and a.requested_by is distinct from app.me()
             and (app.has_perm(a.required_permission) or (a.request_type = 'discount' and app.has_perm('sales.discount.approve_any')))) as can_decide,
           (a.requested_by = app.me()) as mine
    from public.approval_requests a
    left join public.employees r on r.id = a.requested_by
    left join public.employees d on d.id = a.decided_by
    order by a.requested_at desc limit 200`);
  const pending = rows.filter((r) => r.can_decide);
  const mine = rows.filter((r) => r.mine);
  const decided = rows.filter((r) => r.status !== "pending");
  const list = tab === "mine" ? mine : tab === "decided" ? decided : pending;

  return (
    <div className="animate-fade-up">
      <PageHeader title="Approvals" description="Discounts, reservations, refunds, expenses, purchase orders, payment voids and sale cancellations. You can never approve your own request." />
      <LinkTabs active={tab} tabs={[
        { key: "pending", label: "Awaiting my decision", href: "/approvals", count: pending.length },
        { key: "mine", label: "My requests", href: "/approvals?tab=mine", count: mine.length },
        { key: "decided", label: "Decided", href: "/approvals?tab=decided" },
      ]} />
      <div className="pt-5">
        {list.length === 0 ? (
          <Card><EmptyState icon={<CheckCircle2 className="h-5 w-5" />} title={tab === "pending" ? "Nothing waiting for you" : "No requests"} /></Card>
        ) : (
          <div className="space-y-3">
            {list.map((a) => (
              <Card key={a.id} className="p-4 sm:p-5">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="accent">{humanize(a.request_type)}</Badge>
                      <Badge tone={toneFor(a.status)}>{humanize(a.status)}</Badge>
                      <span className="text-xs text-ink-4">{relative(a.requested_at)}</span>
                    </div>
                    <p className="mt-2 text-[15px] font-semibold text-ink">{a.summary}</p>
                    <p className="mt-0.5 text-[13px] text-ink-3">
                      Requested by {a.requested_by ?? "System"} · {fmtDateTime(a.requested_at)}
                      {a.amount ? <> · <span className="font-semibold text-ink-2">{bdt(a.amount)}</span></> : null}
                    </p>
                    {typeof a.details?.reason === "string" && <p className="mt-1 text-[13px] text-ink-2">Reason: “{a.details.reason}”</p>}
                    {a.request_type === "discount" && a.details?.discount_pct !== undefined && (
                      <p className="mt-1 text-[13px] text-ink-2">Discount {Number(a.details.discount_pct).toFixed(2)}% of {bdt(a.details.quoted_price as string)}</p>
                    )}
                    {a.decided_by && <p className="mt-1 text-xs text-ink-3">Decided by {a.decided_by} · {fmtDateTime(a.decided_at)}{a.decision_notes ? ` — “${a.decision_notes}”` : ""}</p>}
                    {LINKS[a.entity_table] && <Link href={LINKS[a.entity_table]!(a.entity_id)} className="mt-2 inline-block text-[13px] font-semibold text-gold-ink hover:underline">Open record →</Link>}
                  </div>
                  {a.can_decide && (
                    <div className="flex shrink-0 gap-2">
                      <ActionModal trigger={<Button variant="secondary">Reject</Button>} title="Reject request" action={decideApproval.bind(null, a.id, false)}
                        submitLabel="Reject" submitVariant="danger" size="sm" description={a.summary}>
                        <TextareaField label="Reason" name="notes" required rows={3} />
                      </ActionModal>
                      <ActionModal trigger={<Button variant="primary">Approve</Button>} title="Approve request" action={decideApproval.bind(null, a.id, true)}
                        submitLabel="Approve" size="sm" description={a.summary}>
                        <TextareaField label="Notes (optional)" name="notes" rows={2} />
                      </ActionModal>
                    </div>
                  )}
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
