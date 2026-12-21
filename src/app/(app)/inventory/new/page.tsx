import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/primitives";
import { requirePermission } from "@/server/context";
import { brandsWithModels, lookups, partnerOptions } from "@/server/queries/reference";
import { createVehicle } from "../actions";
import { VehicleForm } from "../vehicle-form";

export const metadata: Metadata = { title: "Add vehicle" };

export default async function NewVehiclePage() {
  const ctx = await requirePermission("inventory.create");
  const data = await ctx.db(async (sql) => ({
    brands: await brandsWithModels(sql),
    lk: await lookups(sql, ["body_type", "fuel_type", "transmission", "drivetrain", "vehicle_condition"]),
    partners: ctx.can("partners.view") ? await partnerOptions(sql, "vehicle_supplier") : [],
  }));
  return (
    <div className="mx-auto max-w-5xl animate-fade-up">
      <PageHeader title="Add vehicle" description="Create the vehicle record. Costs, documents and photographs can be added after saving." />
      <VehicleForm
        action={createVehicle}
        brands={data.brands}
        lookups={data.lk}
        partners={data.partners.map((p) => ({ value: p.id, label: p.name }))}
        canPrice={ctx.can("inventory.pricing")}
        canAcquire={ctx.can("procurement.manage")}
        isNew
        cancelHref="/inventory"
      />
    </div>
  );
}
