"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { formObject, runAction, zf } from "@/server/actions";
import { requireContext } from "@/server/context";

export async function updateCompany(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = z.object({
      company_name: zf.required("Company name", 160), legal_name: zf.text(200), parent_company: zf.text(200), product_name: zf.required("Product name", 60),
      product_tagline: zf.text(160), company_slogan: zf.text(160), address: zf.text(400), phone: zf.text(40), whatsapp_number: zf.text(40),
      email: zf.text(200), website: zf.text(200), opening_hours: zf.text(300), quotation_terms: zf.text(6000), details_verified: zf.bool(),
    }).parse(formObject(fd));
    const res = await ctx.db((sql) => sql`update public.company_settings set ${sql({
      ...Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v ?? null])),
      details_verified: d.details_verified, details_verified_at: d.details_verified ? new Date().toISOString() : null,
    } as never)} where id`);
    if (res.count === 0) return { ok: false, error: "You do not have permission to change company settings." };
    revalidatePath("/", "layout");
    return { ok: true, message: "Company profile saved" };
  });
}

export async function updatePolicies(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const pct = z.coerce.number().min(0).max(100);
    const d = z.object({
      reservation_default_days: z.coerce.number().int().min(1).max(365), reservation_requires_approval: zf.bool(),
      reservation_min_deposit_pct: pct.optional(), quotation_validity_days: z.coerce.number().int().min(1).max(365),
      discount_auto_approve_pct: pct, discount_manager_limit_pct: pct.optional(), expense_approval_threshold: z.coerce.number().min(0),
      inventory_ageing_alert_days: z.coerce.number().int().min(1).max(3650), inventory_attention_days: z.coerce.number().int().min(1).max(365),
      payment_due_days_default: z.coerce.number().int().min(0).max(365), allow_delivery_with_balance: zf.bool(),
      website_show_reserved: zf.bool(), website_show_sold: zf.bool(), mark_reviewed: zf.bool(),
    }).parse(formObject(fd));
    if (d.discount_manager_limit_pct !== undefined && d.discount_manager_limit_pct < d.discount_auto_approve_pct) {
      return { ok: false, error: "The manager limit must be at least the auto-approve limit.", fieldErrors: { discount_manager_limit_pct: "Too low" } };
    }
    const { mark_reviewed, ...cols } = d;
    const res = await ctx.db((sql) => sql`update public.business_policies set ${sql({
      ...cols, reservation_min_deposit_pct: d.reservation_min_deposit_pct ?? null, discount_manager_limit_pct: d.discount_manager_limit_pct ?? null,
      ...(mark_reviewed ? { reviewed_at: new Date().toISOString(), reviewed_by: ctx.employee.id } : {}),
    } as never)} where id`);
    if (res.count === 0) return { ok: false, error: "You do not have permission to change policies." };
    revalidatePath("/settings");
    return { ok: true, message: "Policies saved" };
  });
}

export async function addLookup(category: string, _prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = z.object({ label: zf.required("Label", 80), sort_order: zf.int(0, 10000) }).parse(formObject(fd));
    const code = d.label.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40) || "value";
    await ctx.db((sql) => sql`insert into public.lookups (category, code, label, sort_order) values (${category}, ${code}, ${d.label}, ${d.sort_order ?? 500})`);
    revalidatePath("/settings");
    return { ok: true, message: "Value added" };
  });
}

export async function toggleLookup(category: string, code: string, _fd: FormData): Promise<void> {
  const ctx = await requireContext();
  await ctx.db((sql) => sql`update public.lookups set is_active = not is_active where category = ${category} and code = ${code}`).catch(() => undefined);
  revalidatePath("/settings");
}

export async function renameItem(kind: "lookup" | "status" | "stage", key: string, category: string | null, _prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = z.object({ label: zf.required("Label", 80), sort_order: zf.int(0, 10000) }).parse(formObject(fd));
    const res = await ctx.db((sql) =>
      kind === "lookup"
        ? sql`update public.lookups set label = ${d.label}, sort_order = coalesce(${d.sort_order ?? null}, sort_order) where category = ${category!} and code = ${key}`
        : kind === "status"
          ? sql`update public.vehicle_statuses set label = ${d.label}, sort_order = coalesce(${d.sort_order ?? null}, sort_order) where code = ${key}`
          : sql`update public.lead_stages set label = ${d.label}, sort_order = coalesce(${d.sort_order ?? null}, sort_order) where code = ${key}`);
    if (res.count === 0) return { ok: false, error: "You do not have permission to change this." };
    revalidatePath("/settings");
    return { ok: true, message: "Saved" };
  });
}
