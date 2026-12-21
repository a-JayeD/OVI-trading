import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui/primitives";
import { requirePermission } from "@/server/context";
import { getVehicle, vehicleAcquisition } from "@/server/queries/inventory";
import { brandsWithModels, lookups, partnerOptions } from "@/server/queries/reference";
import { updateVehicle } from "../../actions";
import { VehicleForm } from "../../vehicle-form";

export const metadata: Metadata = { title: "Edit vehicle" };

export default async function EditVehiclePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission("inventory.edit");
  const { id } = await params;
  const data = await ctx.db(async (sql) => {
    const v = (await getVehicle(sql, id)) as Record<string, unknown> | null;
    if (!v) return null;
    const acq = ctx.can("procurement.view") ? (await vehicleAcquisition(sql, id)).acquisition : null;
    return {
      v: { ...v, ...(acq ? { supplier_id: acq.supplier_id, purchase_date: acq.purchase_date, purchase_reference: acq.purchase_reference,
        auction_house: acq.auction_house, auction_lot_no: acq.auction_lot_no } : {}) } as Record<string, unknown>,
      brands: await brandsWithModels(sql),
      lk: await lookups(sql, ["body_type", "fuel_type", "transmission", "drivetrain", "vehicle_condition"]),
      partners: ctx.can("partners.view") ? await partnerOptions(sql, "vehicle_supplier") : [],
    };
  });
  if (!data) notFound();
  const purchaseDate = data.v.purchase_date instanceof Date ? data.v.purchase_date.toISOString().slice(0, 10) : data.v.purchase_date;
  return (
    <div className="mx-auto max-w-5xl animate-fade-up">
      <PageHeader eyebrow={String(data.v.stock_no)} title="Edit vehicle" description="Changes are recorded in the audit history. Status, price and website listing are managed from the vehicle page." />
      <VehicleForm
        action={updateVehicle.bind(null, id)}
        brands={data.brands}
        lookups={data.lk}
        partners={data.partners.map((p) => ({ value: p.id, label: p.name }))}
        canPrice={ctx.can("inventory.pricing")}
        canAcquire={ctx.can("procurement.manage")}
        isNew={false}
        cancelHref={`/inventory/${id}`}
        initial={{ ...data.v, purchase_date: purchaseDate }}
      />
    </div>
  );
}
