"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { fromDateTimeLocal } from "@/lib/format";
import { formObject, runAction, zf } from "@/server/actions";
import { requireContext } from "@/server/context";

/** Fee lines arrive as fee_label[] / fee_amount[] pairs. */
function parseFees(fd: FormData) {
  const labels = fd.getAll("fee_label").map(String);
  const amounts = fd.getAll("fee_amount").map(String);
  const fees: { label: string; amount: number }[] = [];
  labels.forEach((label, i) => {
    const l = label.trim();
    const a = Number(amounts[i] ?? "");
    if (!l && !amounts[i]) return;
    if (!l || !Number.isFinite(a) || a < 0) throw new z.ZodError([{ code: "custom", path: ["fees"], message: "Each fee needs a label and a non-negative amount", input: label }]);
    fees.push({ label: l.slice(0, 120), amount: Math.round(a * 100) / 100 });
  });
  return fees.slice(0, 10);
}

const quoteSchema = z.object({
  customer_id: zf.requiredUuid("Customer"),
  vehicle_id: zf.requiredUuid("Vehicle"),
  lead_id: zf.uuid(),
  quoted_price: zf.requiredMoney("Quoted price"),
  discount_amount: zf.money(),
  valid_until: zf.date(),
  terms: zf.text(6000),
  notes: zf.text(2000),
  intent: z.enum(["draft", "submit"]).default("draft"),
});

export async function createQuotation(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = quoteSchema.parse(formObject(fd));
    const fees = parseFees(fd);
    if ((d.discount_amount ?? 0) >= d.quoted_price) return { ok: false, error: "Discount must be less than the quoted price.", fieldErrors: { discount_amount: "Too large" } };
    const result = await ctx.db(async (sql) => {
      const [{ id }] = await sql<{ id: string }[]>`
        select app.create_quotation(${d.customer_id}, ${d.vehicle_id}, ${d.lead_id ?? null}, ${d.quoted_price}, ${d.discount_amount ?? 0},
          ${sql.json(fees)}, ${d.valid_until ?? null}, ${d.terms ?? null}, ${d.notes ?? null}) as id`;
      let status = "draft";
      if (d.intent === "submit") {
        [{ status }] = await sql<{ status: string }[]>`select app.submit_quotation(${id}) as status`;
      }
      return { id, status };
    });
    revalidatePath("/sales/quotations");
    const msg = result.status === "pending_approval" ? "Quotation submitted — the discount needs approval"
      : result.status === "approved" ? "Quotation approved and ready to send" : "Draft quotation saved";
    return { ok: true, message: msg, redirectTo: `/sales/quotations/${result.id}` };
  });
}

export async function updateDraftQuotation(id: string, _prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = z.object({ quoted_price: zf.requiredMoney("Quoted price"), discount_amount: zf.money(), valid_until: zf.date(), terms: zf.text(6000), notes: zf.text(2000) })
      .parse(formObject(fd));
    const fees = parseFees(fd);
    const res = await ctx.db((sql) => sql`
      update public.quotations set quoted_price = ${d.quoted_price}, discount_amount = ${d.discount_amount ?? 0}, fees = ${sql.json(fees)},
        valid_until = coalesce(${d.valid_until ?? null}::date, valid_until), terms = ${d.terms ?? null}, notes = ${d.notes ?? null}
      where id = ${id}`);
    if (res.count === 0) return { ok: false, error: "You cannot edit this quotation." };
    revalidatePath(`/sales/quotations/${id}`);
    return { ok: true, message: "Draft updated" };
  });
}

export async function quotationStep(id: string, step: "submit" | "sent" | "revise", _prev: ActionResult, _fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const out = await ctx.db(async (sql) => {
      if (step === "submit") {
        const [{ status }] = await sql<{ status: string }[]>`select app.submit_quotation(${id}) as status`;
        return { message: status === "pending_approval" ? "Submitted for discount approval" : "Quotation approved", to: id };
      }
      if (step === "sent") {
        await sql`select app.mark_quotation_sent(${id})`;
        return { message: "Marked as sent to customer", to: id };
      }
      const [{ id: rev }] = await sql<{ id: string }[]>`select app.revise_quotation(${id}) as id`;
      return { message: "New revision created", to: rev };
    });
    revalidatePath(`/sales/quotations/${id}`);
    return { ok: true, message: out.message, redirectTo: out.to !== id ? `/sales/quotations/${out.to}` : undefined };
  });
}

export async function createReservation(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = z.object({
      vehicle_id: zf.requiredUuid("Vehicle"), customer_id: zf.requiredUuid("Customer"), lead_id: zf.uuid(), quotation_id: zf.uuid(),
      expires_at: zf.text(30), deposit_amount: zf.money(), deposit_refundable: z.enum(["yes", "no"], { error: "Choose whether the booking amount is refundable" }),
      conditions: zf.text(2000),
    }).parse(formObject(fd));
    const id = await ctx.db(async (sql) => {
      const [{ id }] = await sql<{ id: string }[]>`
        select app.create_reservation(${d.vehicle_id}, ${d.customer_id}, ${d.lead_id ?? null}, ${d.quotation_id ?? null},
          ${fromDateTimeLocal(d.expires_at)}, ${d.deposit_amount ?? 0}, ${d.deposit_refundable === "yes"}, ${d.conditions ?? null}) as id`;
      return id;
    });
    revalidatePath("/sales/reservations");
    revalidatePath(`/inventory/${d.vehicle_id}`);
    return { ok: true, message: "Vehicle reserved", redirectTo: `/sales/reservations/${id}` };
  });
}

export async function cancelReservation(id: string, _prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = z.object({ reason: zf.required("Reason", 500) }).parse(formObject(fd));
    await ctx.db((sql) => sql`select app.cancel_reservation(${id}, ${d.reason})`);
    revalidatePath(`/sales/reservations/${id}`);
    return { ok: true, message: "Reservation cancelled — vehicle released to stock" };
  });
}

export async function completeSale(quotationId: string, _prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = z.object({ sale_date: zf.date(), payment_due_date: zf.date(), notes: zf.text(2000) }).parse(formObject(fd));
    const id = await ctx.db(async (sql) => {
      const [{ id }] = await sql<{ id: string }[]>`
        select app.complete_sale(${quotationId}, ${d.sale_date ?? null}, ${d.payment_due_date ?? null}, ${d.notes ?? null}) as id`;
      return id;
    });
    revalidatePath("/sales/deals");
    return { ok: true, message: "Sale recorded — vehicle marked as sold", redirectTo: `/sales/deals/${id}` };
  });
}

export async function recordDelivery(saleId: string, _prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = z.object({
      inspection_done: zf.bool(), vehicle_cleaned: zf.bool(), keys_handed: zf.int(0, 10), accessories: zf.text(500),
      customer_acknowledged: zf.bool(), acknowledged_by_name: zf.text(160), override_reason: zf.text(500), notes: zf.text(2000),
    }).parse(formObject(fd));
    const docs = fd.getAll("documents_handed").map(String).filter(Boolean).slice(0, 20);
    await ctx.db((sql) => sql`
      select app.record_delivery(${saleId}, ${d.inspection_done}, ${d.vehicle_cleaned}, ${d.keys_handed ?? 0}, ${d.accessories ?? null},
        ${docs}, ${d.customer_acknowledged}, ${d.acknowledged_by_name ?? null}, ${d.override_reason ?? null}, ${d.notes ?? null})`);
    revalidatePath(`/sales/deals/${saleId}`);
    return { ok: true, message: "Delivery recorded — vehicle marked as delivered" };
  });
}

export async function requestSaleCancellation(saleId: string, _prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = z.object({ reason: zf.required("Reason", 500) }).parse(formObject(fd));
    await ctx.db((sql) => sql`select app.request_sale_cancellation(${saleId}, ${d.reason})`);
    revalidatePath(`/sales/deals/${saleId}`);
    return { ok: true, message: "Cancellation request sent for approval" };
  });
}

export async function requestRefund(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = z.object({ reservation_id: zf.uuid(), sale_id: zf.uuid(), amount: zf.requiredMoney("Amount"), reason: zf.required("Reason", 500), back: zf.text(200) })
      .parse(formObject(fd));
    await ctx.db((sql) => sql`select app.request_refund(${d.reservation_id ?? null}, ${d.sale_id ?? null}, ${d.amount}, ${d.reason})`);
    if (d.back?.startsWith("/")) revalidatePath(d.back);
    return { ok: true, message: "Refund requested — awaiting approval" };
  });
}
