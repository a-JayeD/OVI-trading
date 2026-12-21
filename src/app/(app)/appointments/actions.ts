"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { fromDateTimeLocal } from "@/lib/format";
import { formObject, runAction, zf } from "@/server/actions";
import { requireContext } from "@/server/context";

export async function createAppointment(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async (): Promise<ActionResult> => {
    const ctx = await requireContext();
    const d = z.object({
      appointment_type: z.enum(["showroom_visit", "test_drive", "consultation", "delivery"]),
      customer_id: zf.requiredUuid("Customer"), lead_id: zf.uuid(), vehicle_id: zf.uuid(), employee_id: zf.uuid(),
      starts_at: zf.required("Start time", 30), duration: z.coerce.number().int().min(15).max(480).default(60), notes: zf.text(1000),
    }).parse(formObject(fd));
    const start = fromDateTimeLocal(d.starts_at);
    if (!start) return { ok: false, error: "Choose a valid start time.", fieldErrors: { starts_at: "Invalid" } };
    if (d.appointment_type === "test_drive" && !d.vehicle_id) return { ok: false, error: "Select the vehicle for the test drive.", fieldErrors: { vehicle_id: "Required for test drives" } };
    const end = new Date(new Date(start).getTime() + d.duration * 60_000).toISOString();
    await ctx.db((sql) => sql`
      insert into public.appointments (appointment_type, customer_id, lead_id, vehicle_id, employee_id, starts_at, ends_at, notes)
      values (${d.appointment_type}, ${d.customer_id}, ${d.lead_id ?? null}, ${d.vehicle_id ?? null}, ${d.employee_id ?? ctx.employee.id}, ${start}, ${end}, ${d.notes ?? null})`);
    revalidatePath("/appointments");
    return { ok: true, message: "Appointment scheduled", redirectTo: "/appointments" };
  });
}

export async function setAppointmentStatus(id: string, status: string, _prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async (): Promise<ActionResult> => {
    const ctx = await requireContext();
    const d = z.object({ note: zf.text(1000) }).parse(formObject(fd));
    if (!["confirmed", "arrived", "completed", "cancelled", "no_show"].includes(status)) return { ok: false, error: "Unknown status" };
    if (status === "cancelled" && !d.note) return { ok: false, error: "Give a cancellation reason.", fieldErrors: { note: "Required" } };
    const res = await ctx.db((sql) => sql`
      update public.appointments set status = ${status},
        outcome_notes = case when ${status} in ('completed', 'no_show') then coalesce(${d.note ?? null}, outcome_notes) else outcome_notes end,
        cancellation_reason = case when ${status} = 'cancelled' then ${d.note ?? null} else cancellation_reason end
      where id = ${id}`);
    if (res.count === 0) return { ok: false, error: "You cannot update this appointment." };
    revalidatePath("/appointments");
    return { ok: true, message: "Appointment updated" };
  });
}
