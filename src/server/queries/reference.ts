import "server-only";
import type { Sql } from "../db";

export type Option = { value: string; label: string };

export async function lookups(sql: Sql, categories: string[]): Promise<Record<string, Option[]>> {
  const rows = await sql<{ category: string; code: string; label: string }[]>`
    select category, code, label from public.lookups
    where category = any(${categories}) and is_active order by category, sort_order, label`;
  const out: Record<string, Option[]> = Object.fromEntries(categories.map((c) => [c, []]));
  for (const r of rows) out[r.category]!.push({ value: r.code, label: r.label });
  return out;
}

export async function lookupLabels(sql: Sql): Promise<Record<string, string>> {
  const rows = await sql<{ category: string; code: string; label: string }[]>`select category, code, label from public.lookups`;
  return Object.fromEntries(rows.map((r) => [`${r.category}:${r.code}`, r.label]));
}

export async function brandsWithModels(sql: Sql) {
  const rows = await sql<{ brand_id: string; brand: string; model_id: string | null; model: string | null }[]>`
    select b.id as brand_id, b.name as brand, m.id as model_id, m.name as model
    from public.vehicle_brands b left join public.vehicle_models m on m.brand_id = b.id and m.is_active
    where b.is_active order by b.name, m.name`;
  const brands = new Map<string, { id: string; name: string; models: Option[] }>();
  for (const r of rows) {
    if (!brands.has(r.brand_id)) brands.set(r.brand_id, { id: r.brand_id, name: r.brand, models: [] });
    if (r.model_id) brands.get(r.brand_id)!.models.push({ value: r.model_id, label: r.model! });
  }
  return [...brands.values()];
}

export async function vehicleStatuses(sql: Sql) {
  return sql<{ code: string; label: string; stage: string; tone: string; is_sellable: boolean; workflow_only: boolean }[]>`
    select code, label, stage, tone, is_sellable, workflow_only from public.vehicle_statuses where is_active order by sort_order`;
}

export async function employeesList(sql: Sql) {
  return sql<{ id: string; full_name: string; position: string | null }[]>`
    select id, full_name, position from public.employees where account_status = 'active' order by full_name`;
}

export async function leadStages(sql: Sql) {
  return sql<{ code: string; label: string; outcome: string; sort_order: number; probability: number }[]>`
    select code, label, outcome, sort_order, probability from public.lead_stages where is_active order by sort_order`;
}

export async function financialAccounts(sql: Sql) {
  return sql<{ id: string; name: string; account_type: string }[]>`
    select id, name, account_type from public.financial_accounts where is_active order by name`;
}

export async function partnerOptions(sql: Sql, type?: string) {
  return sql<{ id: string; name: string }[]>`
    select id, name from public.partners where is_active ${type ? sql`and ${type} = any(partner_types)` : sql``} order by name`;
}

export async function businessPolicies(sql: Sql) {
  const [p] = await sql<Record<string, unknown>[]>`select * from public.business_policies where id`;
  return p!;
}
