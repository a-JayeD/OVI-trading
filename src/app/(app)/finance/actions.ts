"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { formObject, runAction, zf } from "@/server/actions";
import { requireContext } from "@/server/context";

const paymentSchema = z.object({
  payment_type: z.enum(["reservation_deposit", "customer_payment", "supplier_payment", "expense_payment", "refund"]),
  amount: zf.requiredMoney("Amount"),
  currency: zf.currency(),
  exchange_rate: z.coerce.number().positive().max(100000).default(1),
  method: zf.required("Payment method", 40),
  reference_no: zf.text(120),
  account_id: zf.requiredUuid("Account"),
  paid_on: zf.requiredDate("Payment date"),
  customer_id: zf.uuid(),
  reservation_id: zf.uuid(),
  sale_id: zf.uuid(),
  supplier_bill_id: zf.uuid(),
  expense_id: zf.uuid(),
  refund_id: zf.uuid(),
  notes: zf.text(1000),
  back: zf.text(200),
});

/** Records a payment as "pending verification"; confirmation is a separate, permissioned step. */
export async function recordPayment(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = paymentSchema.parse(formObject(fd));
    const direction = ["reservation_deposit", "customer_payment"].includes(d.payment_type) ? "in" : "out";
    const rate = d.currency === "BDT" ? 1 : d.exchange_rate;
    await ctx.db((sql) => sql`insert into public.payments ${sql({
      direction, payment_type: d.payment_type, amount: d.amount, currency: d.currency, exchange_rate: rate, method: d.method,
      reference_no: d.reference_no ?? null, account_id: d.account_id, paid_on: d.paid_on, customer_id: d.customer_id ?? null,
      reservation_id: d.reservation_id ?? null, sale_id: d.sale_id ?? null, supplier_bill_id: d.supplier_bill_id ?? null,
      expense_id: d.expense_id ?? null, refund_id: d.refund_id ?? null, notes: d.notes ?? null,
    } as never)}`);
    if (d.back?.startsWith("/")) revalidatePath(d.back);
    revalidatePath("/finance");
    return { ok: true, message: "Payment recorded — awaiting verification" };
  });
}

export async function confirmPayment(paymentId: string, back: string, _prev: ActionResult, _fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    await ctx.db((sql) => sql`select app.confirm_payment(${paymentId})`);
    if (back.startsWith("/")) revalidatePath(back);
    revalidatePath("/finance");
    return { ok: true, message: "Payment confirmed" };
  });
}

export async function voidPayment(paymentId: string, back: string, _prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = z.object({ reason: zf.required("Reason", 500) }).parse(formObject(fd));
    const [{ r }] = await ctx.db((sql) => sql<{ r: string }[]>`select app.void_payment(${paymentId}, ${d.reason}) as r`);
    if (back.startsWith("/")) revalidatePath(back);
    revalidatePath("/finance");
    return { ok: true, message: r === "void" ? "Payment voided" : "Void request sent for approval" };
  });
}

export async function submitExpense(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = z.object({
      category: zf.required("Category", 40), description: zf.required("Description", 500), amount: zf.requiredMoney("Amount"),
      currency: zf.currency(), exchange_rate: z.coerce.number().positive().max(100000).default(1), expense_date: zf.requiredDate("Date"),
      vehicle_id: zf.uuid(), cost_category: zf.text(40), partner_id: zf.uuid(),
    }).parse(formObject(fd));
    if (d.vehicle_id && !d.cost_category) return { ok: false, error: "Choose the vehicle cost category for a vehicle-related expense.", fieldErrors: { cost_category: "Required with a vehicle" } };
    const [row] = await ctx.db((sql) => sql<{ status: string }[]>`insert into public.expenses ${sql({
      category: d.category, description: d.description, amount: d.amount, currency: d.currency,
      exchange_rate: d.currency === "BDT" ? 1 : d.exchange_rate, expense_date: d.expense_date, vehicle_id: d.vehicle_id ?? null,
      cost_category: d.vehicle_id ? d.cost_category : null, partner_id: d.partner_id ?? null,
    } as never)} returning status`);
    revalidatePath("/finance/expenses");
    return { ok: true, message: row?.status === "approved" ? "Expense recorded (within auto-approval limit)" : "Expense submitted for approval" };
  });
}

export async function createAccount(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = z.object({
      name: zf.required("Name", 120), account_type: z.enum(["cash", "bank", "mobile_financial", "other"]), institution: zf.text(120),
      account_ref: zf.text(20), opening_balance: z.coerce.number().default(0), opened_on: zf.date(),
    }).parse(formObject(fd));
    await ctx.db((sql) => sql`insert into public.financial_accounts ${sql({ ...d, institution: d.institution ?? null, account_ref: d.account_ref ?? null, opened_on: d.opened_on ?? null } as never)}`);
    revalidatePath("/finance");
    return { ok: true, message: "Account created" };
  });
}

export async function createSupplierBill(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = z.object({
      supplier_id: zf.requiredUuid("Supplier"), supplier_invoice_no: zf.text(80), purchase_order_id: zf.uuid(), vehicle_id: zf.uuid(),
      description: zf.required("Description", 300), bill_date: zf.requiredDate("Bill date"), due_date: zf.date(),
      currency: zf.currency(), exchange_rate: z.coerce.number().positive().max(100000).default(1), amount: zf.requiredMoney("Amount"),
    }).parse(formObject(fd));
    await ctx.db((sql) => sql`insert into public.supplier_bills ${sql({
      ...d, exchange_rate: d.currency === "BDT" ? 1 : d.exchange_rate, supplier_invoice_no: d.supplier_invoice_no ?? null,
      purchase_order_id: d.purchase_order_id ?? null, vehicle_id: d.vehicle_id ?? null, due_date: d.due_date ?? null,
    } as never)}`);
    revalidatePath("/finance/receivables");
    return { ok: true, message: "Supplier bill recorded" };
  });
}
