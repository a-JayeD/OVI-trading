"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { formObject, runAction, zf } from "@/server/actions";
import { requireContext } from "@/server/context";
import { discardStaged, IMAGE_TYPES, newKey, putObject, readUploads, sniffMime } from "@/server/storage";

const year = z.coerce.number().int().min(1950).max(2100).optional();

const vehicleSchema = z.object({
  brand_id: zf.requiredUuid("Brand"),
  model_id: z.string().optional(),
  new_model: zf.text(80),
  variant: zf.text(120),
  model_year: year,
  manufacture_year: year,
  chassis_no: zf.text(60),
  vin: zf.text(60),
  engine_no: zf.text(60),
  registration_no: zf.text(40),
  origin_country: zf.text(80),
  import_source: zf.text(120),
  exterior_color: zf.text(60),
  interior_color: zf.text(60),
  engine_cc: zf.int(1, 20000),
  engine_config: zf.text(80),
  fuel_type: zf.text(40),
  transmission: zf.text(40),
  drivetrain: zf.text(40),
  body_type: zf.text(40),
  mileage_km: zf.int(0, 2_000_000),
  seats: zf.int(1, 60),
  condition: zf.text(40),
  auction_grade: zf.text(10),
  mechanical_condition: zf.text(500),
  exterior_condition: zf.text(500),
  interior_condition: zf.text(500),
  inspection_notes: zf.text(4000),
  features: zf.text(2000),
  internal_notes: zf.text(4000),
  status: z.enum(["draft", "sourcing", "ordered"]).default("draft"),
  test_drive_allowed: zf.bool(),
  listed_price: zf.money(),
  // acquisition (optional, procurement roles only)
  supplier_id: zf.uuid(),
  purchase_date: zf.date(),
  purchase_reference: zf.text(80),
  auction_house: zf.text(120),
  auction_lot_no: zf.text(40),
});

function vehicleColumns(d: z.infer<typeof vehicleSchema>) {
  return {
    variant: d.variant ?? null, model_year: d.model_year ?? null, manufacture_year: d.manufacture_year ?? null,
    chassis_no: d.chassis_no ?? null, vin: d.vin ?? null, engine_no: d.engine_no ?? null, registration_no: d.registration_no ?? null,
    origin_country: d.origin_country ?? null, import_source: d.import_source ?? null, exterior_color: d.exterior_color ?? null,
    interior_color: d.interior_color ?? null, engine_cc: d.engine_cc ?? null, engine_config: d.engine_config ?? null,
    fuel_type: d.fuel_type ?? null, transmission: d.transmission ?? null, drivetrain: d.drivetrain ?? null,
    body_type: d.body_type ?? null, mileage_km: d.mileage_km ?? null, seats: d.seats ?? null, condition: d.condition ?? null,
    auction_grade: d.auction_grade ?? null, mechanical_condition: d.mechanical_condition ?? null,
    exterior_condition: d.exterior_condition ?? null, interior_condition: d.interior_condition ?? null,
    inspection_notes: d.inspection_notes ?? null, internal_notes: d.internal_notes ?? null,
    features: (d.features ?? "").split(/\n|,/).map((s) => s.trim()).filter(Boolean).slice(0, 40),
    test_drive_allowed: d.test_drive_allowed,
  };
}

export async function createVehicle(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = vehicleSchema.parse(formObject(fd));
    if (!d.model_id && !d.new_model) return { ok: false, error: "Choose a model or add a new one.", fieldErrors: { model_id: "Model is required" } };
    const id = await ctx.db(async (sql) => {
      let modelId = d.model_id && d.model_id !== "__new" ? d.model_id : null;
      if (!modelId) {
        const [m] = await sql<{ id: string }[]>`
          insert into public.vehicle_models (brand_id, name) values (${d.brand_id}, ${d.new_model!}) returning id`;
        modelId = m!.id;
      }
      const cols = { ...vehicleColumns(d), brand_id: d.brand_id, model_id: modelId, status: d.status,
        ...(ctx.can("inventory.pricing") && d.listed_price !== undefined ? { listed_price: d.listed_price, price_on_request: false } : {}) };
      const [v] = await sql<{ id: string }[]>`insert into public.vehicles ${sql(cols as never)} returning id`;
      if (ctx.can("procurement.manage") && (d.supplier_id || d.purchase_date || d.purchase_reference || d.auction_house)) {
        await sql`insert into public.vehicle_acquisitions ${sql({
          vehicle_id: v!.id, supplier_id: d.supplier_id ?? null, purchase_date: d.purchase_date ?? null,
          purchase_reference: d.purchase_reference ?? null, auction_house: d.auction_house ?? null, auction_lot_no: d.auction_lot_no ?? null,
        } as never)}`;
      }
      return v!.id;
    });
    revalidatePath("/inventory");
    return { ok: true, message: "Vehicle created", redirectTo: `/inventory/${id}` };
  });
}

export async function updateVehicle(vehicleId: string, _prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = vehicleSchema.parse(formObject(fd));
    await ctx.db(async (sql) => {
      let modelId = d.model_id && d.model_id !== "__new" ? d.model_id : null;
      if (!modelId && d.new_model) {
        const [m] = await sql<{ id: string }[]>`insert into public.vehicle_models (brand_id, name) values (${d.brand_id}, ${d.new_model}) returning id`;
        modelId = m!.id;
      }
      const cols = { ...vehicleColumns(d), brand_id: d.brand_id, ...(modelId ? { model_id: modelId } : {}) };
      const res = await sql`update public.vehicles set ${sql(cols as never)} where id = ${vehicleId}`;
      if (res.count === 0) throw Object.assign(new Error("not permitted"), { code: "42501" });
      if (ctx.can("procurement.manage")) {
        await sql`
          insert into public.vehicle_acquisitions (vehicle_id, supplier_id, purchase_date, purchase_reference, auction_house, auction_lot_no)
          values (${vehicleId}, ${d.supplier_id ?? null}, ${d.purchase_date ?? null}, ${d.purchase_reference ?? null},
                  ${d.auction_house ?? null}, ${d.auction_lot_no ?? null})
          on conflict (vehicle_id) do update set supplier_id = excluded.supplier_id, purchase_date = excluded.purchase_date,
            purchase_reference = excluded.purchase_reference, auction_house = excluded.auction_house, auction_lot_no = excluded.auction_lot_no`;
      }
    });
    revalidatePath(`/inventory/${vehicleId}`);
    return { ok: true, message: "Vehicle updated", redirectTo: `/inventory/${vehicleId}` };
  });
}

export async function changeVehicleStatus(vehicleId: string, _prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = z.object({ to_status: zf.required("New status", 40), remarks: zf.text(500) }).parse(formObject(fd));
    await ctx.db((sql) => sql`select app.change_vehicle_status(${vehicleId}, ${d.to_status}, ${d.remarks ?? null})`);
    revalidatePath(`/inventory/${vehicleId}`);
    revalidatePath("/inventory");
    return { ok: true, message: "Status updated" };
  });
}

export async function updateListing(vehicleId: string, _prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = z.object({
      listed_price: zf.money(),
      price_on_request: zf.bool(),
      is_public: zf.bool(),
      public_title: zf.text(160),
      public_description: zf.text(3000),
    }).parse(formObject(fd));
    const cols: Record<string, unknown> = {};
    if (ctx.can("inventory.pricing")) Object.assign(cols, { listed_price: d.listed_price ?? null, price_on_request: d.price_on_request });
    if (ctx.can("inventory.publish")) Object.assign(cols, { is_public: d.is_public, public_title: d.public_title ?? null, public_description: d.public_description ?? null });
    if (Object.keys(cols).length === 0) return { ok: false, error: "You do not have permission to change pricing or the website listing." };
    await ctx.db((sql) => sql`update public.vehicles set ${sql(cols as never)} where id = ${vehicleId}`);
    revalidatePath(`/inventory/${vehicleId}`);
    return { ok: true, message: "Pricing & listing saved" };
  });
}

const costSchema = z.object({
  category: zf.required("Category", 40),
  description: zf.text(300),
  partner_id: zf.uuid(),
  currency: zf.currency(),
  exchange_rate: z.coerce.number().positive("Exchange rate must be positive").max(100000).default(1),
  amount: z.coerce.number({ error: "Amount is required" }).refine((v) => v !== 0, "Amount cannot be zero").refine((v) => Math.abs(v) < 1e12, "Amount is too large"),
  is_estimate: zf.bool(),
  incurred_on: zf.date(),
  replaces_cost_id: zf.uuid(),
});

export async function addVehicleCost(vehicleId: string, _prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = costSchema.parse(formObject(fd));
    const rate = d.currency === "BDT" ? 1 : d.exchange_rate;
    await ctx.db((sql) => sql`
      insert into public.vehicle_costs (vehicle_id, category, description, partner_id, currency, exchange_rate, amount,
        is_estimate, incurred_on, source_type, replaces_cost_id)
      values (${vehicleId}, ${d.category}, ${d.description ?? null}, ${d.partner_id ?? null}, ${d.currency}, ${rate}, ${d.amount},
        ${d.is_estimate}, ${d.incurred_on ?? null}, ${d.replaces_cost_id ? "correction" : "manual"}, ${d.replaces_cost_id ?? null})`);
    revalidatePath(`/inventory/${vehicleId}`);
    return { ok: true, message: "Cost recorded" };
  });
}

export async function voidVehicleCost(vehicleId: string, costId: string, _prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = z.object({ reason: zf.required("Reason", 300) }).parse(formObject(fd));
    await ctx.db((sql) => sql`select app.void_vehicle_cost(${costId}, ${d.reason})`);
    revalidatePath(`/inventory/${vehicleId}`);
    return { ok: true, message: "Cost line voided" };
  });
}

const MAX_IMAGE = 15 * 1024 * 1024;

export async function uploadVehicleImages(vehicleId: string, _prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    if (!ctx.can("inventory.images")) return { ok: false, error: "You do not have permission to manage images." };
    const files = readUploads(fd, "images", ctx.userId);
    if (files.length === 0) return { ok: false, error: "Choose one or more images to upload." };
    if (files.length > 20) return { ok: false, error: "Upload at most 20 images at a time." };
    const prepared: { key: string; bytes: Uint8Array; mime: string; name: string; size: number }[] = [];
    for (const file of files) {
      if (file.size > MAX_IMAGE) return { ok: false, error: `${file.name} is larger than 15 MB.` };
      const bytes = await file.bytes();
      const mime = sniffMime(bytes, file.type);
      if (!mime || !IMAGE_TYPES[mime]) return { ok: false, error: `${file.name} is not a JPEG, PNG, WebP or AVIF image.` };
      prepared.push({ key: newKey(`vehicles/${vehicleId}`, IMAGE_TYPES[mime]!), bytes, mime, name: file.name.slice(0, 200), size: file.size });
    }
    await ctx.db(async (sql) => {
      const [{ n }] = await sql<{ n: number }[]>`
        select count(*)::int as n from public.vehicle_images where vehicle_id = ${vehicleId} and removed_at is null`;
      let order = n;
      for (const p of prepared) {
        await putObject(p.key, p.bytes, p.mime);
        await sql`insert into public.vehicle_images (vehicle_id, storage_path, file_name, mime_type, size_bytes, sort_order, is_primary)
                  values (${vehicleId}, ${p.key}, ${p.name}, ${p.mime}, ${p.size}, ${order}, ${order === 0})`;
        order++;
      }
    });
    await discardStaged(fd, "images", ctx.userId);
    revalidatePath(`/inventory/${vehicleId}`);
    return { ok: true, message: `${prepared.length} image${prepared.length === 1 ? "" : "s"} uploaded` };
  });
}

export async function imageAction(vehicleId: string, imageId: string, action: "primary" | "remove" | "toggle_public"): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    await ctx.db(async (sql) => {
      if (action === "primary") {
        await sql`update public.vehicle_images set is_primary = false where vehicle_id = ${vehicleId} and is_primary`;
        await sql`update public.vehicle_images set is_primary = true where id = ${imageId}`;
      } else if (action === "remove") {
        await sql`update public.vehicle_images set removed_at = now(), removed_by = app.me(), is_primary = false where id = ${imageId}`;
      } else {
        await sql`update public.vehicle_images set is_public = not is_public where id = ${imageId}`;
      }
    });
    revalidatePath(`/inventory/${vehicleId}`);
    return { ok: true };
  });
}

/** Form-action wrapper for gallery buttons (bound server-side). */
export async function imageFormAction(
  vehicleId: string, imageId: string, action: "primary" | "remove" | "toggle_public", _fd: FormData,
): Promise<void> {
  await imageAction(vehicleId, imageId, action);
}
