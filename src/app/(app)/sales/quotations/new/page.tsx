import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/primitives";
import { requirePermission } from "@/server/context";
import { customerOptions, vehicleOptions } from "@/server/queries/crm";
import { businessPolicies } from "@/server/queries/reference";
import { createQuotation } from "../../actions";
import { QuotationForm } from "../../sales-client";

export const metadata: Metadata = { title: "New quotation" };

export default async function NewQuotationPage({ searchParams }: { searchParams: Promise<{ customer?: string; vehicle?: string; lead?: string }> }) {
  const ctx = await requirePermission("sales.quotations.manage");
  const sp = await searchParams;
  const data = await ctx.db(async (sql) => ({
    customers: await customerOptions(sql),
    vehicles: await vehicleOptions(sql),
    leads: await sql<{ id: string; lead_no: string; customer_id: string; stage: string }[]>`
      select l.id, l.lead_no, l.customer_id, s.label as stage from public.leads l join public.lead_stages s on s.code = l.stage
      where s.outcome = 'open' order by l.created_at desc`,
    policy: await businessPolicies(sql),
    terms: (await sql<{ quotation_terms: string | null }[]>`select quotation_terms from public.company_settings where id`)[0]?.quotation_terms ?? "",
  }));
  return (
    <div className="mx-auto max-w-4xl animate-fade-up">
      <PageHeader title="New quotation" description="A unique quotation number is assigned automatically. The vehicle's specifications are captured with the quotation." />
      <QuotationForm
        action={createQuotation}
        customers={data.customers.map((c) => ({ value: c.id, label: `${c.full_name} · ${c.phone}` }))}
        vehicles={data.vehicles.map((v) => ({ value: v.id, label: `${v.title} · ${v.stock_no} (${v.status_label})`, price: v.listed_price ? Number(v.listed_price) : null, sellable: v.is_sellable }))}
        leads={data.leads.map((l) => ({ value: l.id, label: `${l.lead_no} · ${l.stage}`, customer: l.customer_id }))}
        defaults={{ customer: sp.customer, vehicle: sp.vehicle, lead: sp.lead, terms: data.terms }}
        policy={{ autoPct: Number(data.policy.discount_auto_approve_pct), managerPct: data.policy.discount_manager_limit_pct === null ? null : Number(data.policy.discount_manager_limit_pct) }}
        validityDays={Number(data.policy.quotation_validity_days)}
      />
    </div>
  );
}
