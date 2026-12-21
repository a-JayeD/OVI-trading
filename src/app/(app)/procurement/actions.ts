"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { formObject, runAction, zf } from "@/server/actions";
import { requireContext } from "@/server/context";

export async function createPurchaseOrder(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = z.object({
      supplier_id: zf.requiredUuid("Supplier"), currency: zf.currency(), exchange_rate: z.coerce.number().positive().max(100000).default(1),
      payment_terms: zf.text(500), expected_delivery_date: zf.date(), responsible_employee_id: zf.uuid(), notes: zf.text(2000),
    }).parse(formObject(fd));
    const [po] = await ctx.db((sql) => sql<{ id: string }[]>`insert into public.purchase_orders ${sql({
      supplier_id: d.supplier_id, currency: d.currency, exchange_rate: d.currency === "BDT" ? 1 : d.exchange_rate,
      payment_terms: d.payment_terms ?? null, expected_delivery_date: d.expected_delivery_date ?? null,
      responsible_employee_id: d.responsible_employee_id ?? ctx.employee.id, notes: d.notes ?? null,
    } as never)} returning id`);
    revalidatePath("/procurement");
    return { ok: true, message: "Purchase order created — add vehicles, then submit for approval", redirectTo: `/procurement/purchase-orders/${po!.id}` };
  });
}

export async function addPurchaseOrderItem(poId: string, _prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = z.object({ vehicle_id: zf.requiredUuid("Vehicle"), unit_price: zf.requiredMoney("Unit price"), description: zf.text(300) }).parse(formObject(fd));
    await ctx.db((sql) => sql`insert into public.purchase_order_items (purchase_order_id, vehicle_id, unit_price, description)
      values (${poId}, ${d.vehicle_id}, ${d.unit_price}, ${d.description ?? null})`);
    revalidatePath(`/procurement/purchase-orders/${poId}`);
    return { ok: true, message: "Vehicle added" };
  });
}

export async function removePurchaseOrderItem(poId: string, itemId: string, _fd: FormData): Promise<void> {
  const ctx = await requireContext();
  await ctx.db((sql) => sql`delete from public.purchase_order_items where id = ${itemId} and purchase_order_id = ${poId}`).catch(() => undefined);
  revalidatePath(`/procurement/purchase-orders/${poId}`);
}

export async function submitPurchaseOrder(poId: string, _prev: ActionResult, _fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    await ctx.db((sql) => sql`select app.submit_purchase_order(${poId})`);
    revalidatePath(`/procurement/purchase-orders/${poId}`);
    return { ok: true, message: "Submitted for approval" };
  });
}

export async function setPurchaseOrderStatus(poId: string, _prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = z.object({ status: z.enum(["ordered", "partially_received", "received", "cancelled"]), cancelled_reason: zf.text(500) }).parse(formObject(fd));
    const res = await ctx.db((sql) => sql`
      update public.purchase_orders set status = ${d.status}, cancelled_reason = ${d.cancelled_reason ?? null} where id = ${poId}`);
    if (res.count === 0) return { ok: false, error: "You do not have permission to update this purchase order." };
    revalidatePath(`/procurement/purchase-orders/${poId}`);
    return { ok: true, message: "Purchase order updated" };
  });
}

const shipmentSchema = z.object({
  reference: zf.text(80), shipping_line: zf.text(120), vessel_name: zf.text(120), voyage_no: zf.text(40), container_no: zf.text(40),
  forwarder_partner_id: zf.uuid(), clearing_agent_id: zf.uuid(), departure_port: zf.text(80), destination_port: zf.text(80),
  departure_date: zf.date(), expected_arrival_date: zf.date(), actual_arrival_date: zf.date(),
  status: z.enum(["planned", "in_transit", "arrived", "clearing", "cleared", "delivered", "cancelled"]).default("planned"),
  documents_status: z.enum(["pending", "partial", "complete"]).default("pending"),
  clearance_status: z.enum(["not_started", "in_progress", "on_hold", "cleared"]).default("not_started"),
  notes: zf.text(2000),
});

function shipmentCols(d: z.infer<typeof shipmentSchema>) {
  return Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v ?? null]));
}

export async function saveShipment(shipmentId: string | null, _prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = shipmentSchema.parse(formObject(fd));
    const vehicleIds = fd.getAll("vehicle_ids").map(String).filter((v) => /^[0-9a-f-]{36}$/i.test(v));
    await ctx.db(async (sql) => {
      let id = shipmentId;
      if (id) {
        const res = await sql`update public.shipments set ${sql(shipmentCols(d) as never)} where id = ${id}`;
        if (res.count === 0) throw Object.assign(new Error("denied"), { code: "42501" });
      } else {
        const [s] = await sql<{ id: string }[]>`insert into public.shipments ${sql(shipmentCols(d) as never)} returning id`;
        id = s!.id;
      }
      for (const v of vehicleIds) {
        await sql`insert into public.shipment_vehicles (shipment_id, vehicle_id) values (${id}, ${v}) on conflict do nothing`;
      }
    });
    revalidatePath("/procurement");
    return { ok: true, message: shipmentId ? "Shipment updated" : "Shipment created" };
  });
}

const allocationSchema = z.object({
  method: z.enum(["equal", "by_purchase_price"], { error: "Choose how to split the cost" }),
  category: zf.required("Category", 40),
  description: zf.text(300),
  partner_id: zf.uuid(),
  currency: zf.currency(),
  exchange_rate: z.coerce.number().positive("Exchange rate must be positive").max(100000).default(1),
  amount: zf.requiredMoney("Amount"),
  incurred_on: zf.date(),
  is_estimate: zf.bool(),
});

/** Split one bill (e.g. a container's freight) across several vehicles' cost ledgers. */
export async function allocateSharedCost(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = allocationSchema.parse(formObject(fd));
    const vehicleIds = [...new Set(fd.getAll("vehicle_ids").map(String).filter((v) => z.string().uuid().safeParse(v).success))];
    if (vehicleIds.length < 2) {
      return { ok: false, error: "Select at least two vehicles to share this cost.", fieldErrors: { vehicle_ids: "Select at least two vehicles" } };
    }
    const rate = d.currency === "BDT" ? 1 : d.exchange_rate;
    await ctx.db((sql) => sql`
      select app.allocate_shared_cost(${vehicleIds}::uuid[], ${d.method}, ${d.category}, ${d.description ?? null}, ${d.partner_id ?? null},
                                      ${d.currency}, ${rate}, ${d.amount}, ${d.incurred_on ?? null}, ${d.is_estimate})`);
    revalidatePath("/procurement");
    for (const id of vehicleIds) revalidatePath(`/inventory/${id}`);
    return { ok: true, message: `Cost shared across ${vehicleIds.length} vehicles` };
  });
}

export async function voidCostAllocation(groupId: string, _prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = z.object({ reason: zf.required("Reason", 300) }).parse(formObject(fd));
    const [row] = await ctx.db((sql) => sql<{ n: number }[]>`select app.void_cost_allocation(${groupId}, ${d.reason}) as n`);
    revalidatePath("/procurement");
    return { ok: true, message: `Allocation voided (${row?.n ?? 0} cost lines)` };
  });
}

const partnerSchema = z.object({
  name: zf.required("Name", 160), company_name: zf.text(160), country: zf.text(80), contact_person: zf.text(120),
  email: z.string().trim().email("Enter a valid email").max(200).optional(), phone: zf.text(40), address: zf.text(500), website: zf.text(200),
  agreement_summary: zf.text(2000), relationship_status: z.enum(["prospective", "active", "inactive", "verified"]).default("prospective"),
  notes: zf.text(2000),
});

export async function savePartner(partnerId: string | null, _prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = partnerSchema.parse(formObject(fd));
    const types = fd.getAll("partner_types").map(String).filter(Boolean);
    if (types.length === 0) return { ok: false, error: "Choose at least one partner type." };
    const cols = { ...Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v ?? null])), partner_types: types,
      // Verification stamps are only set when an existing partner is marked verified.
      ...(partnerId && d.relationship_status === "verified" ? { verified_at: new Date().toISOString(), verified_by: ctx.employee.id } : {}) };
    const id = await ctx.db(async (sql) => {
      if (partnerId) {
        const res = await sql`update public.partners set ${sql(cols as never)} where id = ${partnerId}`;
        if (res.count === 0) throw Object.assign(new Error("denied"), { code: "42501" });
        return partnerId;
      }
      const [p] = await sql<{ id: string }[]>`insert into public.partners ${sql(cols as never)} returning id`;
      return p!.id;
    });
    revalidatePath("/partners");
    return { ok: true, message: partnerId ? "Partner updated" : "Partner created", redirectTo: `/partners/${id}` };
  });
}
