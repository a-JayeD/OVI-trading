import "server-only";
import type { Sql } from "../db";

export interface InventoryFilters {
  q?: string;
  status?: string;
  stage?: string;
  brand?: string;
  body?: string;
  fuel?: string;
  transmission?: string;
  condition?: string;
  yearMin?: number;
  yearMax?: number;
  priceMax?: number;
  priceMin?: number;
  mileageMax?: number;
  attention?: string;
  docs?: string;
  publicOnly?: boolean;
  sort?: string;
  page?: number;
}

export const PAGE_SIZE = 24;

export function parseInventoryFilters(sp: Record<string, string | string[] | undefined>): InventoryFilters {
  const s = (k: string) => (typeof sp[k] === "string" && sp[k] !== "" ? (sp[k] as string) : undefined);
  const i = (k: string) => (s(k) && Number.isFinite(Number(s(k))) ? Number(s(k)) : undefined);
  return {
    q: s("q")?.slice(0, 80), status: s("status"), stage: s("stage"), brand: s("brand"), body: s("body"), fuel: s("fuel"),
    transmission: s("transmission"), condition: s("condition"), yearMin: i("yearMin"), yearMax: i("yearMax"),
    priceMin: i("priceMin"), priceMax: i("priceMax"), mileageMax: i("mileageMax"), attention: s("attention"), docs: s("docs"),
    publicOnly: s("public") === "1", sort: s("sort"), page: Math.max(1, i("page") ?? 1),
  };
}

export type InventoryRow = {
  id: string; stock_no: string; brand_name: string; model_name: string; variant: string | null; model_year: number | null;
  status: string; status_label: string; status_stage: string; status_tone: string; is_sellable: boolean;
  listed_price: string | null; price_on_request: boolean; mileage_km: number | null; fuel_type: string | null;
  transmission: string | null; body_type: string | null; condition: string | null; exterior_color: string | null;
  engine_cc: number | null; chassis_no: string | null; days_in_stock: number | null; is_public: boolean;
  primary_image_id: string | null; auction_grade: string | null; total: number; created_at: Date;
};

export async function listVehicles(sql: Sql, f: InventoryFilters) {
  const like = f.q ? `%${f.q.replace(/[%_\\]/g, (c) => "\\" + c)}%` : null;
  const [policy] = await sql<{ attention: number }[]>`select inventory_attention_days as attention from public.business_policies where id`;
  const conds = [
    like ? sql`and (v.stock_no ilike ${like} or v.chassis_no ilike ${like} or v.vin ilike ${like} or v.registration_no ilike ${like}
                    or concat_ws(' ', v.brand_name, v.model_name, v.variant, v.model_year, v.exterior_color) ilike ${like})` : sql``,
    f.status ? sql`and v.status = ${f.status}` : sql``,
    f.stage === "stock" ? sql`and v.status_stage in ('stock', 'committed')`
      : f.stage === "pipeline" ? sql`and v.status in ('ordered', 'in_transit', 'arrived')`
      : f.stage === "awaiting" ? sql`and v.status in ('customs_clearance', 'received', 'under_inspection')`
      : f.stage === "sold" ? sql`and v.status in ('sold', 'delivered')`
      : f.stage === "active" ? sql`and v.status_stage <> 'closed'` : sql``,
    f.brand ? sql`and v.brand_id = ${f.brand}` : sql``,
    f.body ? sql`and v.body_type = ${f.body}` : sql``,
    f.fuel ? sql`and v.fuel_type = ${f.fuel}` : sql``,
    f.transmission ? sql`and v.transmission = ${f.transmission}` : sql``,
    f.condition ? sql`and v.condition = ${f.condition}` : sql``,
    f.yearMin ? sql`and v.model_year >= ${f.yearMin}` : sql``,
    f.yearMax ? sql`and v.model_year <= ${f.yearMax}` : sql``,
    f.priceMin ? sql`and v.listed_price >= ${f.priceMin}` : sql``,
    f.priceMax ? sql`and v.listed_price <= ${f.priceMax}` : sql``,
    f.mileageMax !== undefined ? sql`and v.mileage_km <= ${f.mileageMax}` : sql``,
    f.publicOnly ? sql`and v.is_public` : sql``,
    f.attention === "stale" ? sql`and v.is_sellable and v.last_activity_at < now() - make_interval(days => ${policy?.attention ?? 14})` : sql``,
    f.docs === "missing" ? sql`and v.status_stage in ('stock', 'committed') and not exists (
        select 1 from public.documents d where d.vehicle_id = v.id and d.removed_at is null and d.category in ('import', 'customs'))` : sql``,
  ];
  const order =
    f.sort === "price_desc" ? sql`v.listed_price desc nulls last`
    : f.sort === "price_asc" ? sql`v.listed_price asc nulls last`
    : f.sort === "year_desc" ? sql`v.model_year desc nulls last, v.created_at desc`
    : f.sort === "age_desc" ? sql`v.days_in_stock desc nulls last`
    : f.sort === "mileage_asc" ? sql`v.mileage_km asc nulls last`
    : sql`(v.status_stage = 'closed'), v.created_at desc`;
  const offset = ((f.page ?? 1) - 1) * PAGE_SIZE;
  return sql<InventoryRow[]>`
    select v.id, v.stock_no, v.brand_name, v.model_name, v.variant, v.model_year, v.status, v.status_label, v.status_stage,
           v.status_tone, v.is_sellable, v.listed_price, v.price_on_request, v.mileage_km, v.fuel_type, v.transmission,
           v.body_type, v.condition, v.exterior_color, v.engine_cc, v.chassis_no, v.days_in_stock, v.is_public,
           v.primary_image_id, v.auction_grade, v.created_at, count(*) over ()::int as total
    from public.v_inventory v
    where true ${conds}
    order by ${order}
    limit ${PAGE_SIZE} offset ${offset}`;
}

/** All matching rows (no paging) for CSV export. */
export async function exportVehicles(sql: Sql, f: InventoryFilters) {
  const rows: InventoryRow[] = [];
  for (let page = 1; page < 200; page++) {
    const batch = await listVehicles(sql, { ...f, page });
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
  }
  return rows;
}

export async function getVehicle(sql: Sql, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [v] = await sql<Record<string, unknown>[]>`
    select v.*, iv.brand_name, iv.model_name, iv.status_label, iv.status_stage, iv.status_tone, iv.is_sellable,
           iv.days_in_stock, iv.received_at, iv.primary_image_id, b.name as branch_name,
           ce.full_name as created_by_name, ue.full_name as updated_by_name
    from public.vehicles v
    join public.v_inventory iv on iv.id = v.id
    left join public.branches b on b.id = v.branch_id
    left join public.employees ce on ce.id = v.created_by
    left join public.employees ue on ue.id = v.updated_by
    where v.id = ${id}`;
  return v ?? null;
}

export async function vehicleHistory(sql: Sql, id: string) {
  return sql<{ id: number; from_label: string | null; to_label: string; to_tone: string; changed_at: Date; changed_by: string | null; source: string; remarks: string | null }[]>`
    select h.id, fs.label as from_label, ts.label as to_label, ts.tone as to_tone, h.changed_at, e.full_name as changed_by, h.source, h.remarks
    from public.vehicle_status_history h
    join public.vehicle_statuses ts on ts.code = h.to_status
    left join public.vehicle_statuses fs on fs.code = h.from_status
    left join public.employees e on e.id = h.changed_by
    where h.vehicle_id = ${id} order by h.changed_at desc, h.id desc`;
}

export async function vehicleTransitions(sql: Sql, status: string) {
  return sql<{ code: string; label: string }[]>`
    select s.code, s.label from public.vehicle_status_transitions t join public.vehicle_statuses s on s.code = t.to_status
    where t.from_status = ${status} and s.is_active and not s.workflow_only order by s.sort_order`;
}

export async function vehicleCosts(sql: Sql, id: string) {
  const lines = await sql<{
    id: string; category: string; category_label: string; description: string | null; partner: string | null; currency: string;
    exchange_rate: string; amount: string; amount_bdt: string; is_estimate: boolean; incurred_on: string | null; source_type: string;
    status: string; void_reason: string | null; created_at: Date; created_by: string | null;
  }[]>`
    select c.id, c.category, l.label as category_label, c.description, p.name as partner, c.currency, c.exchange_rate, c.amount,
           c.amount_bdt, c.is_estimate, c.incurred_on::text, c.source_type, c.status, c.void_reason, c.created_at, e.full_name as created_by
    from public.vehicle_costs c
    join public.lookups l on l.category = 'cost_category' and l.code = c.category
    left join public.partners p on p.id = c.partner_id
    left join public.employees e on e.id = c.created_by
    where c.vehicle_id = ${id} order by c.status, l.sort_order, c.created_at`;
  const [sum] = await sql<{ recorded_cost: string | null; estimated_cost: string | null; projected_cost: string | null; purchase_cost: string | null }[]>`
    select recorded_cost, estimated_cost, projected_cost, purchase_cost from public.v_vehicle_landed_cost where vehicle_id = ${id}`;
  return { lines, summary: sum ?? null };
}

export async function vehicleAcquisition(sql: Sql, id: string) {
  const [a] = await sql<Record<string, unknown>[]>`
    select a.*, p.name as supplier_name, po.po_no, po.id as po_id, po.status as po_status
    from public.vehicle_acquisitions a
    left join public.partners p on p.id = a.supplier_id
    left join public.purchase_orders po on po.id = a.purchase_order_id
    where a.vehicle_id = ${id}`;
  const [shipment] = await sql<Record<string, unknown>[]>`
    select s.* from public.shipments s join public.shipment_vehicles sv on sv.shipment_id = s.id where sv.vehicle_id = ${id}`;
  return { acquisition: a ?? null, shipment: shipment ?? null };
}

export async function vehicleImages(sql: Sql, id: string) {
  return sql<{ id: string; caption: string | null; is_primary: boolean; is_public: boolean; sort_order: number }[]>`
    select id, caption, is_primary, is_public, sort_order from public.vehicle_images
    where vehicle_id = ${id} and removed_at is null order by is_primary desc, sort_order, uploaded_at`;
}

export async function recordDocuments(sql: Sql, column: "vehicle_id" | "customer_id" | "sale_id" | "partner_id" | "reservation_id", id: string) {
  return sql<{ id: string; title: string; category_label: string; file_name: string; size_bytes: string; is_confidential: boolean;
    expires_on: string | null; uploaded_at: Date; uploaded_by: string | null; version: number }[]>`
    select d.id, d.title, l.label as category_label, d.file_name, d.size_bytes, d.is_confidential, d.expires_on::text,
           d.uploaded_at, e.full_name as uploaded_by, d.version
    from public.documents d
    join public.lookups l on l.category = 'document_category' and l.code = d.category
    left join public.employees e on e.id = d.uploaded_by
    where d.${sql(column)} = ${id} and d.removed_at is null and d.superseded_at is null order by d.uploaded_at desc`;
}

export async function vehicleDeals(sql: Sql, id: string) {
  const leads = await sql<{ id: string; lead_no: string; customer: string; stage: string; assigned: string | null; created_at: Date }[]>`
    select l.id, l.lead_no, c.full_name as customer, s.label as stage, e.full_name as assigned, l.created_at
    from public.leads l join public.customers c on c.id = l.customer_id join public.lead_stages s on s.code = l.stage
    left join public.employees e on e.id = l.assigned_employee_id
    where l.vehicle_id = ${id} order by l.created_at desc limit 20`;
  const quotes = await sql<{ id: string; quotation_no: string; revision: number; customer: string; status: string; total_amount: string; created_at: Date }[]>`
    select q.id, q.quotation_no, q.revision, c.full_name as customer, q.status, q.total_amount, q.created_at
    from public.quotations q join public.customers c on c.id = q.customer_id
    where q.vehicle_id = ${id} order by q.created_at desc limit 20`;
  const reservations = await sql<{ id: string; reservation_no: string; customer: string; status: string; expires_at: Date }[]>`
    select r.id, r.reservation_no, c.full_name as customer, r.status, r.expires_at
    from public.reservations r join public.customers c on c.id = r.customer_id
    where r.vehicle_id = ${id} order by r.created_at desc limit 10`;
  const sales = await sql<{ id: string; sale_no: string; customer: string; status: string; total_amount: string; sale_date: string }[]>`
    select s.id, s.sale_no, c.full_name as customer, s.status, s.total_amount, s.sale_date::text
    from public.sales s join public.customers c on c.id = s.customer_id where s.vehicle_id = ${id} order by s.created_at desc`;
  return { leads, quotes, reservations, sales };
}
