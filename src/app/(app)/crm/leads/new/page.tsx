import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/primitives";
import { requirePermission } from "@/server/context";
import { customerOptions, vehicleOptions } from "@/server/queries/crm";
import { brandsWithModels, employeesList, lookups } from "@/server/queries/reference";
import { createLead } from "../../actions";
import { LeadForm } from "./lead-form";

export const metadata: Metadata = { title: "New lead" };

export default async function NewLeadPage({ searchParams }: { searchParams: Promise<{ customer?: string; vehicle?: string }> }) {
  const ctx = await requirePermission("crm.manage");
  const sp = await searchParams;
  const data = await ctx.db(async (sql) => ({
    customers: await customerOptions(sql),
    vehicles: await vehicleOptions(sql),
    brands: await brandsWithModels(sql),
    lk: await lookups(sql, ["lead_source", "communication_channel"]),
    employees: ctx.can("crm.assign") ? await employeesList(sql) : [],
  }));
  return (
    <div className="mx-auto max-w-4xl animate-fade-up">
      <PageHeader title="New lead" description="Record an enquiry so it is assigned, followed up and never forgotten." />
      <LeadForm
        action={createLead}
        customers={data.customers.map((c) => ({ value: c.id, label: `${c.full_name} · ${c.phone} · ${c.customer_no}` }))}
        vehicles={data.vehicles.map((v) => ({ value: v.id, label: `${v.title} · ${v.stock_no} (${v.status_label})` }))}
        brands={data.brands.map((b) => ({ value: b.id, label: b.name }))}
        sources={data.lk.lead_source!}
        channels={data.lk.communication_channel!}
        employees={data.employees.map((e) => ({ value: e.id, label: e.full_name }))}
        defaults={{ customer: sp.customer, vehicle: sp.vehicle }}
      />
    </div>
  );
}
