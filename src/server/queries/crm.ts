import "server-only";
import type { Sql } from "../db";

export interface LeadFilters {
  q?: string; stage?: string; source?: string; priority?: string; assigned?: string; mine?: boolean;
  followup?: string; outcome?: string; page?: number;
}

export function parseLeadFilters(sp: Record<string, string | string[] | undefined>): LeadFilters {
  const s = (k: string) => (typeof sp[k] === "string" && sp[k] !== "" ? (sp[k] as string) : undefined);
  return {
    q: s("q")?.slice(0, 80), stage: s("stage"), source: s("source"), priority: s("priority"), assigned: s("assigned"),
    mine: s("mine") === "1", followup: s("followup"), outcome: s("outcome"), page: Math.max(1, Number(s("page") ?? 1) || 1),
  };
}

export type LeadRow = {
  id: string; lead_no: string; customer_id: string; customer_name: string; customer_phone: string; company_name: string | null;
  stage: string; stage_label: string; outcome: string; priority: string; source: string; source_label: string;
  assigned_id: string | null; assigned_name: string | null; vehicle_id: string | null; vehicle_title: string | null;
  interest: string | null; budget_min: string | null; budget_max: string | null; next_follow_up_at: Date | null;
  last_contacted_at: Date | null; created_at: Date; total: number;
};

export async function listLeads(sql: Sql, f: LeadFilters, limit = 50) {
  const like = f.q ? `%${f.q.replace(/[%_\\]/g, (c) => "\\" + c)}%` : null;
  const conds = [
    like ? sql`and (l.lead_no ilike ${like} or c.full_name ilike ${like} or c.phone ilike ${like} or c.company_name ilike ${like})` : sql``,
    f.stage ? sql`and l.stage = ${f.stage}` : sql``,
    f.outcome ? sql`and st.outcome = ${f.outcome}` : sql``,
    f.source ? sql`and l.source = ${f.source}` : sql``,
    f.priority ? sql`and l.priority = ${f.priority}` : sql``,
    f.assigned === "none" ? sql`and l.assigned_employee_id is null` : f.assigned ? sql`and l.assigned_employee_id = ${f.assigned}` : sql``,
    f.mine ? sql`and l.assigned_employee_id = app.me()` : sql``,
    f.followup === "overdue" ? sql`and l.next_follow_up_at < now()` : f.followup === "today"
      ? sql`and l.next_follow_up_at < (app.today() + 1)::timestamp at time zone app.tz()` : sql``,
  ];
  const offset = ((f.page ?? 1) - 1) * limit;
  return sql<LeadRow[]>`
    select l.id, l.lead_no, c.id as customer_id, c.full_name as customer_name, c.phone as customer_phone, c.company_name,
           l.stage, st.label as stage_label, st.outcome, l.priority, l.source, src.label as source_label,
           e.id as assigned_id, e.full_name as assigned_name, l.vehicle_id,
           case when v.id is not null then concat_ws(' ', v.model_year, b.name, m.name) end as vehicle_title,
           coalesce(concat_ws(' ', ib.name, im.name), l.preferred_specs) as interest,
           l.budget_min, l.budget_max, l.next_follow_up_at, l.last_contacted_at, l.created_at, count(*) over ()::int as total
    from public.leads l
    join public.customers c on c.id = l.customer_id
    join public.lead_stages st on st.code = l.stage
    left join public.lookups src on src.category = 'lead_source' and src.code = l.source
    left join public.employees e on e.id = l.assigned_employee_id
    left join public.vehicles v on v.id = l.vehicle_id
    left join public.vehicle_brands b on b.id = v.brand_id
    left join public.vehicle_models m on m.id = v.model_id
    left join public.vehicle_brands ib on ib.id = l.interest_brand_id
    left join public.vehicle_models im on im.id = l.interest_model_id
    where true ${conds}
    order by (st.outcome = 'open') desc,
             case l.priority when 'urgent' then 0 when 'high' then 1 when 'medium' then 2 else 3 end,
             l.next_follow_up_at asc nulls last, l.created_at desc
    limit ${limit} offset ${offset}`;
}

export async function getLead(sql: Sql, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [l] = await sql<Record<string, unknown>[]>`
    select l.*, st.label as stage_label, st.outcome, src.label as source_label, lr.label as lost_reason_label,
           c.full_name as customer_name, c.phone as customer_phone, c.alt_phone, c.email as customer_email, c.customer_no,
           c.company_name, c.customer_type, c.preferred_channel, c.address,
           e.full_name as assigned_name,
           case when v.id is not null then concat_ws(' ', v.model_year, b.name, m.name, v.variant) end as vehicle_title,
           v.stock_no as vehicle_stock_no, v.status as vehicle_status, vs.label as vehicle_status_label, vs.is_sellable as vehicle_sellable,
           v.listed_price as vehicle_price,
           ib.name as interest_brand, im.name as interest_model, ce.full_name as created_by_name
    from public.leads l
    join public.customers c on c.id = l.customer_id
    join public.lead_stages st on st.code = l.stage
    left join public.lookups src on src.category = 'lead_source' and src.code = l.source
    left join public.lookups lr on lr.category = 'lead_loss_reason' and lr.code = l.lost_reason
    left join public.employees e on e.id = l.assigned_employee_id
    left join public.employees ce on ce.id = l.created_by
    left join public.vehicles v on v.id = l.vehicle_id
    left join public.vehicle_statuses vs on vs.code = v.status
    left join public.vehicle_brands b on b.id = v.brand_id
    left join public.vehicle_models m on m.id = v.model_id
    left join public.vehicle_brands ib on ib.id = l.interest_brand_id
    left join public.vehicle_models im on im.id = l.interest_model_id
    where l.id = ${id}`;
  return l ?? null;
}

export type ActivityRow = {
  id: string; activity_type: string; direction: string | null; summary: string; outcome: string | null; occurred_at: Date;
  due_at: Date | null; completed_at: Date | null; employee_name: string | null; lead_no: string | null;
};

export async function activities(sql: Sql, where: { leadId?: string; customerId?: string }) {
  return sql<ActivityRow[]>`
    select a.id, a.activity_type, a.direction, a.summary, a.outcome, a.occurred_at, a.due_at, a.completed_at,
           e.full_name as employee_name, l.lead_no
    from public.lead_activities a
    left join public.employees e on e.id = a.employee_id
    left join public.leads l on l.id = a.lead_id
    where ${where.leadId ? sql`a.lead_id = ${where.leadId}` : sql`a.customer_id = ${where.customerId!}`}
    order by coalesce(a.completed_at, a.due_at, a.occurred_at) desc, a.created_at desc
    limit 100`;
}

export async function assignmentHistory(sql: Sql, leadId: string) {
  return sql<{ id: number; from_name: string | null; to_name: string | null; by_name: string | null; assigned_at: Date }[]>`
    select a.id, f.full_name as from_name, t.full_name as to_name, b.full_name as by_name, a.assigned_at
    from public.lead_assignments a
    left join public.employees f on f.id = a.from_employee
    left join public.employees t on t.id = a.to_employee
    left join public.employees b on b.id = a.assigned_by
    where a.lead_id = ${leadId} order by a.assigned_at desc`;
}

export async function customerDeals(sql: Sql, where: { leadId?: string; customerId?: string }) {
  const cond = (alias: string) =>
    where.leadId ? sql`${sql(alias)}.lead_id = ${where.leadId}` : sql`${sql(alias)}.customer_id = ${where.customerId!}`;
  const quotes = await sql<{ id: string; quotation_no: string; revision: number; status: string; total_amount: string; vehicle: string; created_at: Date }[]>`
    select q.id, q.quotation_no, q.revision, q.status, q.total_amount, concat_ws(' ', v.model_year, b.name, m.name) as vehicle, q.created_at
    from public.quotations q join public.vehicles v on v.id = q.vehicle_id
    join public.vehicle_brands b on b.id = v.brand_id join public.vehicle_models m on m.id = v.model_id
    where ${cond("q")} order by q.created_at desc`;
  const reservations = await sql<{ id: string; reservation_no: string; status: string; expires_at: Date; vehicle: string; deposit_amount: string }[]>`
    select r.id, r.reservation_no, r.status, r.expires_at, r.deposit_amount, concat_ws(' ', v.model_year, b.name, m.name) as vehicle
    from public.reservations r join public.vehicles v on v.id = r.vehicle_id
    join public.vehicle_brands b on b.id = v.brand_id join public.vehicle_models m on m.id = v.model_id
    where ${cond("r")} order by r.created_at desc`;
  const sales = await sql<{ id: string; sale_no: string; status: string; total_amount: string; sale_date: string; vehicle: string }[]>`
    select s.id, s.sale_no, s.status, s.total_amount, s.sale_date::text, concat_ws(' ', v.model_year, b.name, m.name) as vehicle
    from public.sales s join public.vehicles v on v.id = s.vehicle_id
    join public.vehicle_brands b on b.id = v.brand_id join public.vehicle_models m on m.id = v.model_id
    where ${cond("s")} order by s.created_at desc`;
  return { quotes, reservations, sales };
}

export async function listCustomers(sql: Sql, f: { q?: string; type?: string; assigned?: string; page?: number }, limit = 30) {
  const like = f.q ? `%${f.q.replace(/[%_\\]/g, (c) => "\\" + c)}%` : null;
  const digits = (f.q ?? "").replace(/\D/g, "");
  const offset = ((f.page ?? 1) - 1) * limit;
  return sql<{
    id: string; customer_no: string; full_name: string; company_name: string | null; customer_type: string; phone: string;
    email: string | null; source_label: string | null; assigned_name: string | null; open_leads: number; purchases: number;
    last_activity: Date | null; total: number;
  }[]>`
    select c.id, c.customer_no, c.full_name, c.company_name, c.customer_type, c.phone, c.email, src.label as source_label,
           e.full_name as assigned_name,
           (select count(*)::int from public.leads l join public.lead_stages s on s.code = l.stage where l.customer_id = c.id and s.outcome = 'open') as open_leads,
           (select count(*)::int from public.sales s where s.customer_id = c.id and s.status <> 'cancelled') as purchases,
           (select max(a.occurred_at) from public.lead_activities a where a.customer_id = c.id) as last_activity,
           count(*) over ()::int as total
    from public.customers c
    left join public.lookups src on src.category = 'lead_source' and src.code = c.source
    left join public.employees e on e.id = c.assigned_employee_id
    where c.merged_into_id is null
      ${like ? sql`and (c.full_name ilike ${like} or c.company_name ilike ${like} or c.customer_no ilike ${like} or c.email ilike ${like}
                   ${digits.length >= 4 ? sql`or c.phone_key like ${"%" + digits.replace(/^880/, "0") + "%"}` : sql``})` : sql``}
      ${f.type ? sql`and c.customer_type = ${f.type}` : sql``}
      ${f.assigned ? sql`and c.assigned_employee_id = ${f.assigned}` : sql``}
    order by c.updated_at desc
    limit ${limit} offset ${offset}`;
}

export async function getCustomer(sql: Sql, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [c] = await sql<Record<string, unknown>[]>`
    select c.*, src.label as source_label, ch.label as channel_label, e.full_name as assigned_name, ce.full_name as created_by_name,
           mt.full_name as merged_into_name
    from public.customers c
    left join public.lookups src on src.category = 'lead_source' and src.code = c.source
    left join public.lookups ch on ch.category = 'communication_channel' and ch.code = c.preferred_channel
    left join public.employees e on e.id = c.assigned_employee_id
    left join public.employees ce on ce.id = c.created_by
    left join public.customers mt on mt.id = c.merged_into_id
    where c.id = ${id}`;
  return c ?? null;
}

export async function customerLeads(sql: Sql, customerId: string) {
  return sql<{ id: string; lead_no: string; stage_label: string; outcome: string; priority: string; assigned_name: string | null; created_at: Date; interest: string | null }[]>`
    select l.id, l.lead_no, st.label as stage_label, st.outcome, l.priority, e.full_name as assigned_name, l.created_at,
           coalesce(concat_ws(' ', v.model_year, b.name, m.name), l.preferred_specs) as interest
    from public.leads l join public.lead_stages st on st.code = l.stage
    left join public.employees e on e.id = l.assigned_employee_id
    left join public.vehicles v on v.id = l.vehicle_id
    left join public.vehicle_brands b on b.id = v.brand_id left join public.vehicle_models m on m.id = v.model_id
    where l.customer_id = ${customerId} order by l.created_at desc`;
}

/** Customers the user may pick (RLS-limited), for selects. */
export async function customerOptions(sql: Sql) {
  return sql<{ id: string; full_name: string; phone: string; customer_no: string }[]>`
    select id, full_name, phone, customer_no from public.customers where merged_into_id is null order by full_name limit 500`;
}

/** Vehicles that can be offered (not closed). */
export async function vehicleOptions(sql: Sql, sellableOnly = false) {
  return sql<{ id: string; title: string; stock_no: string; listed_price: string | null; status_label: string; is_sellable: boolean }[]>`
    select id, concat_ws(' ', model_year, brand_name, model_name, variant) as title, stock_no, listed_price, status_label, is_sellable
    from public.v_inventory
    where status_stage <> 'closed' ${sellableOnly ? sql`and is_sellable` : sql``}
    order by is_sellable desc, brand_name, model_name`;
}
