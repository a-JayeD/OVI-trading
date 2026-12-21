import { Printer } from "lucide-react";
import { confirmPayment, voidPayment } from "@/app/(app)/finance/actions";
import { ReasonButton, StepButton } from "@/app/(app)/sales/sales-client";
import { bdt, fmtDate, humanize, money } from "@/lib/format";
import type { PaymentRow } from "@/server/queries/sales";
import { toneFor } from "../ui/list-tools";
import { Badge, EmptyState, Table, Td, Th, Tr } from "../ui/primitives";

export function PaymentsTable({ rows, back, canConfirm, canRecord }: { rows: PaymentRow[]; back: string; canConfirm: boolean; canRecord: boolean }) {
  if (rows.length === 0) return <EmptyState title="No payments recorded" description="Payments count toward the balance only after verification." />;
  return (
    <Table>
      <thead><tr><Th>Payment</Th><Th>Type</Th><Th>Method</Th><Th>Date</Th><Th align="right">Amount</Th><Th>Status</Th><Th /></tr></thead>
      <tbody>
        {rows.map((p) => (
          <Tr key={p.id} className={p.status === "void" ? "opacity-55" : undefined}>
            <Td className="whitespace-nowrap font-mono text-xs">{p.payment_no}<span className="block font-sans text-[11px] text-ink-4">{p.account}</span></Td>
            <Td>{humanize(p.payment_type)}{p.direction === "out" && <span className="ml-1 text-xs text-[var(--tone-danger)]">(out)</span>}</Td>
            <Td>{p.method_label}{p.reference_no && <span className="block text-xs text-ink-4">{p.reference_no}</span>}</Td>
            <Td className="whitespace-nowrap">{fmtDate(p.paid_on)}</Td>
            <Td align="right" className="font-semibold text-ink">
              {money(p.amount, p.currency)}{p.currency !== "BDT" && <span className="block text-xs font-normal text-ink-4">{bdt(p.amount_bdt)}</span>}
            </Td>
            <Td>
              <Badge tone={toneFor(p.status)}>{humanize(p.status)}</Badge>
              {p.status === "void" && p.void_reason && <span className="mt-0.5 block max-w-[180px] truncate text-[11px] text-ink-4">{p.void_reason}</span>}
              {p.confirmed_by && p.status === "confirmed" && <span className="mt-0.5 block text-[11px] text-ink-4">by {p.confirmed_by}</span>}
            </Td>
            <Td>
              <div className="flex justify-end gap-1">
                {p.status === "confirmed" && p.direction === "in" && (
                  <a href={`/print/receipts/${p.id}`} target="_blank" rel="noopener" className="rounded-md p-1.5 text-ink-3 hover:bg-surface-3" aria-label="Print receipt"><Printer className="h-4 w-4" /></a>
                )}
                {canConfirm && p.status === "pending_verification" && (
                  <StepButton action={confirmPayment.bind(null, p.id, back)} label="Confirm" title={`Confirm ${p.payment_no}`}
                    description={`Confirm that ${money(p.amount, p.currency)} was actually received/paid. Only confirmed payments affect balances.`} variant="secondary" />
                )}
                {p.status !== "void" && (canConfirm || canRecord) && (
                  <ReasonButton action={voidPayment.bind(null, p.id, back)} label="Void" variant="ghost" danger title={`Void ${p.payment_no}`} submitLabel="Void payment"
                    description={p.status === "confirmed" ? "Confirmed payments are voided only after approval by an authorised manager." : "Rejects this unverified entry."} />
                )}
              </div>
            </Td>
          </Tr>
        ))}
      </tbody>
    </Table>
  );
}
