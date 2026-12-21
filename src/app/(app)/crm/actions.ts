"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { fromDateTimeLocal } from "@/lib/format";
import { formObject, runAction, zf } from "@/server/actions";
import { requireContext } from "@/server/context";

const customerFields = {
  customer_type: z.enum(["individual", "corporate"]).default("individual"),
  full_name: zf.required("Full name", 160),
  company_name: zf.text(160),
  designation: zf.text(120),
  phone: zf.required("Phone number", 30).refine((v) => v.replace(/\D/g, "").length >= 8, "Enter a valid phone number"),
  alt_phone: zf.text(30),
  email: z.string().trim().email("Enter a valid email").max(200).optional(),
  address: zf.text(500),
  city: zf.text(80),
  preferred_channel: zf.text(40),
  source: zf.text(40),
  interests: zf.text(1000),
  notes: zf.text(4000),
};
const customerSchema = z.object({ ...customerFields, assigned_employee_id: zf.uuid() }).refine(
  (d) => d.customer_type === "individual" || !!d.company_name,
  { message: "Company name is required for corporate customers", path: ["company_name"] },
);

function customerCols(d: z.infer<typeof customerSchema>) {
  return {
    customer_type: d.customer_type, full_name: d.full_name, company_name: d.company_name ?? null, designation: d.designation ?? null,
    phone: d.phone, alt_phone: d.alt_phone ?? null, email: d.email ?? null, address: d.address ?? null, city: d.city ?? null,
    preferred_channel: d.preferred_channel ?? null, source: d.source ?? null, interests: d.interests ?? null, notes: d.notes ?? null,
  };
}

export async function createCustomer(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = customerSchema.parse(formObject(fd));
    const id = await ctx.db(async (sql) => {
      const [c] = await sql<{ id: string }[]>`insert into public.customers ${sql({
        ...customerCols(d), assigned_employee_id: d.assigned_employee_id ?? ctx.employee.id,
      } as never)} returning id`;
      return c!.id;
    });
    revalidatePath("/crm/customers");
    return { ok: true, message: "Customer created", redirectTo: `/crm/customers/${id}` };
  });
}

export async function updateCustomer(customerId: string, _prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = customerSchema.parse(formObject(fd));
    const res = await ctx.db((sql) => sql`
      update public.customers set ${sql({ ...customerCols(d), ...(d.assigned_employee_id ? { assigned_employee_id: d.assigned_employee_id } : {}) } as never)}
      where id = ${customerId}`);
    if (res.count === 0) return { ok: false, error: "You do not have permission to edit this customer." };
    revalidatePath(`/crm/customers/${customerId}`);
    return { ok: true, message: "Customer updated" };
  });
}

const leadSchema = z.object({
  customer_id: zf.uuid(),
  vehicle_id: zf.uuid(),
  interest_brand_id: zf.uuid(),
  preferred_specs: zf.text(1000),
  budget_min: zf.money(),
  budget_max: zf.money(),
  purchase_timeline: z.enum(["immediate", "within_1_month", "1_3_months", "3_6_months", "exploring"]).optional(),
  source: zf.required("Lead source", 40),
  source_detail: zf.text(200),
  priority: z.enum(["low", "medium", "high", "urgent"]).default("medium"),
  assigned_employee_id: zf.uuid(),
  notes: zf.text(4000),
  follow_up_at: zf.text(30),
  follow_up_summary: zf.text(300),
});

export async function createLead(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const raw = formObject(fd);
    const d = leadSchema.parse(raw);
    if (d.budget_min && d.budget_max && d.budget_min > d.budget_max) {
      return { ok: false, error: "Minimum budget cannot exceed maximum budget.", fieldErrors: { budget_min: "Check the budget range" } };
    }
    const id = await ctx.db(async (sql) => {
      let customerId = d.customer_id;
      if (!customerId) {
        const c = customerSchema.parse({ ...raw, source: d.source });
        const [row] = await sql<{ id: string }[]>`insert into public.customers ${sql({
          ...customerCols(c), assigned_employee_id: d.assigned_employee_id ?? ctx.employee.id,
        } as never)} returning id`;
        customerId = row!.id;
      }
      const [lead] = await sql<{ id: string }[]>`insert into public.leads ${sql({
        customer_id: customerId, vehicle_id: d.vehicle_id ?? null, interest_brand_id: d.interest_brand_id ?? null,
        preferred_specs: d.preferred_specs ?? null, budget_min: d.budget_min ?? null, budget_max: d.budget_max ?? null,
        purchase_timeline: d.purchase_timeline ?? null, source: d.source, source_detail: d.source_detail ?? null,
        priority: d.priority, assigned_employee_id: d.assigned_employee_id ?? ctx.employee.id, notes: d.notes ?? null,
      } as never)} returning id`;
      const due = fromDateTimeLocal(d.follow_up_at);
      if (due) {
        await sql`insert into public.lead_activities (lead_id, customer_id, activity_type, summary, due_at, employee_id)
                  values (${lead!.id}, ${customerId}, 'follow_up', ${d.follow_up_summary ?? "Follow up with customer"}, ${due},
                          ${d.assigned_employee_id ?? ctx.employee.id})`;
      }
      return lead!.id;
    });
    revalidatePath("/crm/leads");
    return { ok: true, message: "Lead created", redirectTo: `/crm/leads/${id}` };
  });
}

export async function updateLead(leadId: string, _prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = z.object({
      vehicle_id: zf.uuid(), interest_brand_id: zf.uuid(), preferred_specs: zf.text(1000), budget_min: zf.money(), budget_max: zf.money(),
      purchase_timeline: z.enum(["immediate", "within_1_month", "1_3_months", "3_6_months", "exploring"]).optional(),
      priority: z.enum(["low", "medium", "high", "urgent"]), notes: zf.text(4000),
    }).parse(formObject(fd));
    const res = await ctx.db((sql) => sql`update public.leads set ${sql({
      vehicle_id: d.vehicle_id ?? null, interest_brand_id: d.interest_brand_id ?? null, preferred_specs: d.preferred_specs ?? null,
      budget_min: d.budget_min ?? null, budget_max: d.budget_max ?? null, purchase_timeline: d.purchase_timeline ?? null,
      priority: d.priority, notes: d.notes ?? null,
    } as never)} where id = ${leadId}`);
    if (res.count === 0) return { ok: false, error: "You do not have permission to edit this lead." };
    revalidatePath(`/crm/leads/${leadId}`);
    return { ok: true, message: "Lead updated" };
  });
}

export async function moveLeadStage(leadId: string, _prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = z.object({ stage: zf.required("Stage", 40), lost_reason: zf.text(40), lost_notes: zf.text(1000) }).parse(formObject(fd));
    const res = await ctx.db((sql) => sql`
      update public.leads set stage = ${d.stage}, lost_reason = ${d.lost_reason ?? null}, lost_notes = ${d.lost_notes ?? null}
      where id = ${leadId}`);
    if (res.count === 0) return { ok: false, error: "You do not have permission to update this lead." };
    revalidatePath(`/crm/leads/${leadId}`);
    revalidatePath("/crm/leads");
    return { ok: true, message: "Stage updated" };
  });
}

/** Quick stage move from the pipeline board (form action with a select). */
export async function quickMoveStage(leadId: string, fd: FormData): Promise<void> {
  const ctx = await requireContext();
  const stage = String(fd.get("stage") ?? "");
  if (!stage || stage === "lost" || stage === "won") return;
  await ctx.db((sql) => sql`update public.leads set stage = ${stage} where id = ${leadId}`).catch(() => undefined);
  revalidatePath("/crm/leads");
}

export async function assignLead(leadId: string, _prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = z.object({ assigned_employee_id: zf.requiredUuid("Salesperson") }).parse(formObject(fd));
    const res = await ctx.db((sql) => sql`update public.leads set assigned_employee_id = ${d.assigned_employee_id} where id = ${leadId}`);
    if (res.count === 0) return { ok: false, error: "You do not have permission to reassign this lead." };
    revalidatePath(`/crm/leads/${leadId}`);
    return { ok: true, message: "Lead reassigned — the salesperson has been notified" };
  });
}

export async function logActivity(customerId: string, leadId: string | null, _prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = z.object({
      activity_type: z.enum(["call", "whatsapp", "email", "sms", "meeting", "showroom_visit", "test_drive", "note"]),
      direction: z.enum(["inbound", "outbound"]).optional(),
      summary: zf.required("Summary", 1000),
      outcome: zf.text(300),
      occurred_at: zf.text(30),
    }).parse(formObject(fd));
    await ctx.db((sql) => sql`
      insert into public.lead_activities (lead_id, customer_id, activity_type, direction, summary, outcome, occurred_at, employee_id)
      values (${leadId}, ${customerId}, ${d.activity_type}, ${d.direction ?? null}, ${d.summary}, ${d.outcome ?? null},
              ${fromDateTimeLocal(d.occurred_at) ?? new Date().toISOString()}, app.me())`);
    if (leadId) revalidatePath(`/crm/leads/${leadId}`);
    revalidatePath(`/crm/customers/${customerId}`);
    return { ok: true, message: "Activity recorded" };
  });
}

export async function scheduleFollowUp(customerId: string, leadId: string, _prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = z.object({ due_at: zf.required("Due date & time", 30), summary: zf.required("Next action", 300), employee_id: zf.uuid() }).parse(formObject(fd));
    const due = fromDateTimeLocal(d.due_at);
    if (!due) return { ok: false, error: "Choose a valid date and time.", fieldErrors: { due_at: "Invalid date" } };
    await ctx.db((sql) => sql`
      insert into public.lead_activities (lead_id, customer_id, activity_type, summary, due_at, employee_id)
      values (${leadId}, ${customerId}, 'follow_up', ${d.summary}, ${due}, ${d.employee_id ?? ctx.employee.id})`);
    revalidatePath(`/crm/leads/${leadId}`);
    return { ok: true, message: "Follow-up scheduled" };
  });
}

export async function completeFollowUp(activityId: string, path: string, _prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = z.object({ outcome: zf.required("Outcome", 300) }).parse(formObject(fd));
    const res = await ctx.db((sql) => sql`
      update public.lead_activities set completed_at = now(), outcome = ${d.outcome} where id = ${activityId} and completed_at is null`);
    if (res.count === 0) return { ok: false, error: "This follow-up could not be updated." };
    if (path.startsWith("/")) revalidatePath(path);
    return { ok: true, message: "Follow-up completed" };
  });
}

export async function mergeCustomer(sourceId: string, _prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = z.object({ target_no: zf.required("Customer number", 40) }).parse(formObject(fd));
    const target = await ctx.db(async (sql) => {
      const [t] = await sql<{ id: string }[]>`select id from public.customers where customer_no = ${d.target_no.toUpperCase()} and merged_into_id is null`;
      if (!t) return null;
      await sql`select app.merge_customers(${sourceId}, ${t.id})`;
      return t.id;
    });
    if (!target) return { ok: false, error: "No active customer with that number.", fieldErrors: { target_no: "Not found" } };
    revalidatePath("/crm/customers");
    return { ok: true, message: "Customers merged", redirectTo: `/crm/customers/${target}` };
  });
}
