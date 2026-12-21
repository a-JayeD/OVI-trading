import "server-only";
import type { Sql } from "../db";

/**
 * Dashboard metrics — every figure is computed from persisted records at
 * request time (no static numbers). Calculation rules are documented in
 * docs/REPORTING.md and summarised inline.
 */

export const RANGES = {
  "3m": { label: "Last 3 months", months: 3 },
  "6m": { label: "Last 6 months", months: 6 },
  "12m": { label: "Last 12 months", months: 12 },
  ytd: { label: "Year to date", months: 0 },
} as const;
export type RangeKey = keyof typeof RANGES;

export function parseRange(v: string | undefined): RangeKey {
  return v && v in RANGES ? (v as RangeKey) : "6m";
}

/** First day of the reporting window (company timezone), as SQL. */
function startExpr(sql: Sql, range: RangeKey) {
  if (range === "ytd") return sql`date_trunc('year', app.today())::date`;
  const months = RANGES[range].months - 1;
  return sql`(date_trunc('month', app.today()) - make_interval(months => ${months}))::date`;
}

const n = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

export async function inventorySnapshot(sql: Sql) {
  const [r] = await sql<Record<string, string>[]>`
    select
      count(*) filter (where status_stage in ('stock', 'committed'))                          as in_stock,
      count(*) filter (where is_sellable)                                                       as available,
      count(*) filter (where status = 'reserved')                                               as reserved,
      count(*) filter (where status in ('ordered', 'in_transit', 'arrived'))                    as importing,
      count(*) filter (where status in ('customs_clearance', 'received', 'under_inspection'))   as awaiting,
      count(*) filter (where status_stage = 'pipeline')                                         as pipeline,
      count(*) filter (where status in ('sold', 'delivered'))                                   as sold_total,
      count(*) filter (where status = 'sold')                                                   as awaiting_delivery,
      coalesce(sum(listed_price) filter (where status_stage in ('stock', 'committed')), 0)      as stock_list_value,
      count(*) filter (where status_stage in ('stock', 'committed') and listed_price is null)   as unpriced
    from public.v_inventory`;
  const stages = await sql<{ status: string; label: string; stage: string; tone: string; count: number }[]>`
    select s.code as status, s.label, s.stage, s.tone, count(v.id)::int as count
    from public.vehicle_statuses s left join public.vehicles v on v.status = s.code
    where s.is_active group by s.code order by s.sort_order`;
  return {
    inStock: n(r.in_stock), available: n(r.available), reserved: n(r.reserved), importing: n(r.importing),
    awaiting: n(r.awaiting), pipeline: n(r.pipeline), soldTotal: n(r.sold_total), awaitingDelivery: n(r.awaiting_delivery),
    stockListValue: n(r.stock_list_value), unpriced: n(r.unpriced), stages,
  };
}

/** Landed cost of vehicles currently held (requires costs.view; RLS returns nothing otherwise). */
export async function inventoryCost(sql: Sql) {
  const [r] = await sql<{ projected: string | null; recorded: string | null; estimated: string | null }[]>`
    select sum(lc.projected_cost) as projected, sum(lc.recorded_cost) as recorded, sum(lc.estimated_cost) as estimated
    from public.v_vehicle_landed_cost lc join public.v_inventory v on v.id = lc.vehicle_id
    where v.status_stage in ('stock', 'committed')`;
  return { projected: n(r?.projected), recorded: n(r?.recorded), estimated: n(r?.estimated) };
}

export async function salesSummary(sql: Sql, range: RangeKey) {
  const start = startExpr(sql, range);
  const [r] = await sql<Record<string, string>[]>`
    select count(*) as units, coalesce(sum(total_amount), 0) as revenue, coalesce(avg(total_amount), 0) as avg_value,
           coalesce(sum(discount_amount), 0) as discounts
    from public.sales where status <> 'cancelled' and sale_date >= ${start}`;
  const [p] = await sql<{ profit: string | null; provisional: number }[]>`
    select sum(gross_profit) as profit, count(*) filter (where is_provisional)::int as provisional
    from public.v_vehicle_profitability where sale_date >= ${start}`;
  const [pc] = await sql<{ purchases: string | null }[]>`
    select sum(amount_bdt) as purchases from public.vehicle_costs
    where status = 'active' and not is_estimate and category = 'purchase_price' and incurred_on >= ${start}`;
  return {
    units: n(r.units), revenue: n(r.revenue), avgValue: n(r.avg_value), discounts: n(r.discounts),
    grossProfit: p?.profit === null || p?.profit === undefined ? null : n(p.profit), provisional: p?.provisional ?? 0,
    purchases: pc?.purchases === null || pc?.purchases === undefined ? null : n(pc.purchases),
  };
}

export async function financeSnapshot(sql: Sql) {
  const [r] = await sql<Record<string, string>[]>`
    select
      (select coalesce(sum(outstanding), 0) from public.v_customer_receivables) as receivables,
      (select coalesce(sum(outstanding), 0) from public.v_customer_receivables where overdue_days > 0) as overdue_receivables,
      (select coalesce(sum(outstanding_bdt), 0) from public.v_supplier_payables) as payables,
      (select coalesce(sum(amount_bdt), 0) from public.expenses
        where status = 'approved' and expense_date >= date_trunc('month', app.today())) as month_expenses`;
  return {
    receivables: n(r.receivables), overdueReceivables: n(r.overdue_receivables), payables: n(r.payables),
    monthExpenses: n(r.month_expenses),
  };
}

export async function monthlySeries(sql: Sql, range: RangeKey) {
  const start = startExpr(sql, range);
  return sql<{ month: Date; revenue: string; units: number; expenses: string; cash_in: string; cash_out: string; leads: number }[]>`
    with months as (
      select generate_series(date_trunc('month', ${start}::date), date_trunc('month', app.today()), interval '1 month')::date as m
    )
    select m as month,
      (select coalesce(sum(total_amount), 0) from public.sales s
        where s.status <> 'cancelled' and date_trunc('month', s.sale_date) = m) as revenue,
      (select count(*)::int from public.sales s where s.status <> 'cancelled' and date_trunc('month', s.sale_date) = m) as units,
      (select coalesce(sum(amount_bdt), 0) from public.expenses e
        where e.status = 'approved' and date_trunc('month', e.expense_date) = m) as expenses,
      (select coalesce(sum(amount_bdt), 0) from public.payments p
        where p.status = 'confirmed' and p.direction = 'in' and date_trunc('month', p.paid_on) = m) as cash_in,
      (select coalesce(sum(amount_bdt), 0) from public.payments p
        where p.status = 'confirmed' and p.direction = 'out' and date_trunc('month', p.paid_on) = m) as cash_out,
      (select count(*)::int from public.leads l where date_trunc('month', (l.created_at at time zone app.tz())::date) = m) as leads
    from months order by m`;
}

export async function leadFunnel(sql: Sql, range: RangeKey) {
  const start = startExpr(sql, range);
  const [totals] = await sql<{ total: number; won: number; lost: number }[]>`
    select count(*)::int as total,
           count(*) filter (where s.outcome = 'won')::int as won,
           count(*) filter (where s.outcome = 'lost')::int as lost
    from public.leads l join public.lead_stages s on s.code = l.stage
    where (l.created_at at time zone app.tz())::date >= ${start}`;
  // "Reached stage X" = current stage at or beyond X (open or won). Lost leads count at the first step only.
  const steps = await sql<{ label: string; reached: number }[]>`
    select st.label,
      (select count(*)::int from public.leads l join public.lead_stages ls on ls.code = l.stage
        where (l.created_at at time zone app.tz())::date >= ${start}
          and ls.outcome <> 'lost' and ls.sort_order >= st.sort_order) as reached
    from public.lead_stages st
    where st.is_active and st.outcome <> 'lost' and st.code in ('contacted', 'qualified', 'showroom_visit', 'quotation_sent', 'reserved', 'won')
    order by st.sort_order`;
  return { total: totals.total, won: totals.won, lost: totals.lost, steps };
}

export async function inventoryByBrand(sql: Sql) {
  return sql<{ brand: string; count: number; value: string }[]>`
    select brand_name as brand, count(*)::int as count, coalesce(sum(listed_price), 0) as value
    from public.v_inventory where status_stage in ('stock', 'committed', 'pipeline') and status not in ('draft')
    group by brand_name order by count desc, value desc limit 8`;
}

export async function inventoryAgeing(sql: Sql) {
  const [policy] = await sql<{ alert: number }[]>`select inventory_ageing_alert_days as alert from public.business_policies where id`;
  const alert = policy?.alert ?? 90;
  const rows = await sql<{ bucket: number; count: number }[]>`
    select case when days_in_stock <= 30 then 1 when days_in_stock <= 60 then 2 when days_in_stock <= ${alert} then 3 else 4 end as bucket,
           count(*)::int as count
    from public.v_inventory where status_stage in ('stock', 'committed') and days_in_stock is not null
    group by 1 order by 1`;
  const get = (b: number) => rows.find((r) => r.bucket === b)?.count ?? 0;
  return {
    alert,
    buckets: [
      { label: "0–30 days", value: get(1) },
      { label: "31–60 days", value: get(2) },
      { label: `61–${alert} days`, value: get(3) },
      { label: `Over ${alert} days`, value: get(4), highlight: true },
    ],
  };
}

export async function salesByEmployee(sql: Sql, range: RangeKey) {
  const start = startExpr(sql, range);
  return sql<{ name: string; units: number; revenue: string }[]>`
    select coalesce(e.full_name, 'Unassigned') as name, count(*)::int as units, sum(s.total_amount) as revenue
    from public.sales s left join public.employees e on e.id = s.employee_id
    where s.status <> 'cancelled' and s.sale_date >= ${start}
    group by e.full_name order by sum(s.total_amount) desc limit 8`;
}

export async function salesByCategory(sql: Sql, range: RangeKey) {
  const start = startExpr(sql, range);
  return sql<{ category: string; units: number; revenue: string }[]>`
    select coalesce(lk.label, 'Unspecified') as category, count(*)::int as units, sum(s.total_amount) as revenue
    from public.sales s join public.vehicles v on v.id = s.vehicle_id
    left join public.lookups lk on lk.category = 'body_type' and lk.code = v.body_type
    where s.status <> 'cancelled' and s.sale_date >= ${start}
    group by lk.label order by sum(s.total_amount) desc limit 6`;
}

export interface Alert {
  key: string;
  tone: "danger" | "warning" | "info";
  title: string;
  detail: string;
  href: string;
}

/** Actionable alerts, each computed from current records and filtered by RLS. */
export async function businessAlerts(sql: Sql, can: (p: string) => boolean): Promise<Alert[]> {
  const alerts: Alert[] = [];
  const [policy] = await sql<{ attention: number }[]>`select inventory_attention_days as attention from public.business_policies where id`;

  const expiring = await sql<{ id: string; reservation_no: string; stock_no: string; expires_at: Date }[]>`
    select r.id, r.reservation_no, v.stock_no, r.expires_at from public.reservations r join public.vehicles v on v.id = r.vehicle_id
    where r.status = 'active' and r.expires_at < now() + interval '48 hours' order by r.expires_at limit 5`;
  for (const r of expiring) {
    alerts.push({ key: `res-${r.id}`, tone: "warning", title: `Reservation ${r.reservation_no} expires soon`,
      detail: `Vehicle ${r.stock_no} — expires ${r.expires_at.toLocaleString("en-GB", { timeZone: "Asia/Dhaka", dateStyle: "medium", timeStyle: "short" })}`,
      href: `/sales/reservations/${r.id}` });
  }

  const overdue = await sql<{ sale_id: string; sale_no: string; customer_name: string; outstanding: string; overdue_days: number }[]>`
    select sale_id, sale_no, customer_name, outstanding, overdue_days from public.v_customer_receivables
    where overdue_days > 0 order by overdue_days desc limit 5`;
  for (const r of overdue) {
    alerts.push({ key: `od-${r.sale_id}`, tone: "danger", title: `Customer payment overdue — ${r.sale_no}`,
      detail: `${r.customer_name}: ৳ ${Number(r.outstanding).toLocaleString("en-IN")} outstanding, ${r.overdue_days} days late`,
      href: `/sales/deals/${r.sale_id}` });
  }

  if (can("finance.view")) {
    const due = await sql<{ bill_id: string; bill_no: string; supplier_name: string; outstanding_bdt: string; due_date: string; overdue_days: number }[]>`
      select bill_id, bill_no, supplier_name, outstanding_bdt, due_date::text, overdue_days from public.v_supplier_payables
      where outstanding_bdt > 0 and due_date <= app.today() + 7 order by due_date limit 4`;
    for (const b of due) {
      alerts.push({ key: `bill-${b.bill_id}`, tone: b.overdue_days > 0 ? "danger" : "warning",
        title: b.overdue_days > 0 ? `Supplier payment overdue — ${b.bill_no}` : `Supplier payment due — ${b.bill_no}`,
        detail: `${b.supplier_name}: ৳ ${Number(b.outstanding_bdt).toLocaleString("en-IN")} due ${b.due_date}`, href: "/finance/receivables" });
    }
  }

  if (can("procurement.view") || can("inventory.view")) {
    const delayed = await sql<{ id: string; shipment_no: string; vessel_name: string | null; days: number }[]>`
      select id, shipment_no, vessel_name, (app.today() - expected_arrival_date) as days from public.shipments
      where actual_arrival_date is null and expected_arrival_date < app.today() and status not in ('cancelled', 'delivered')
      order by expected_arrival_date limit 4`;
    for (const s of delayed) {
      alerts.push({ key: `ship-${s.id}`, tone: "warning", title: `Shipment ${s.shipment_no} delayed`,
        detail: `${s.vessel_name ?? "Vessel"} is ${s.days} day${s.days === 1 ? "" : "s"} past its expected arrival`, href: "/procurement" });
    }
  }

  if (can("inventory.view")) {
    const [stale] = await sql<{ n: number }[]>`
      select count(*)::int as n from public.vehicles v join public.vehicle_statuses s on s.code = v.status
      where s.is_sellable and v.last_activity_at < now() - make_interval(days => ${policy?.attention ?? 14})`;
    if (stale.n > 0) {
      alerts.push({ key: "stale", tone: "info", title: `${stale.n} available vehicle${stale.n === 1 ? "" : "s"} without recent attention`,
        detail: `No enquiry, quotation or appointment in the last ${policy?.attention ?? 14} days`, href: "/inventory?attention=stale" });
    }
    const [docs] = await sql<{ n: number }[]>`
      select count(*)::int as n from public.v_inventory v
      where v.status_stage in ('stock', 'committed')
        and not exists (select 1 from public.documents d where d.vehicle_id = v.id and d.removed_at is null and d.category in ('import', 'customs'))`;
    if (docs.n > 0 && can("documents.view")) {
      alerts.push({ key: "docs", tone: "info", title: `${docs.n} vehicle${docs.n === 1 ? "" : "s"} in stock missing import/customs documents`,
        detail: "Upload the bill of entry or import documents to each vehicle record", href: "/inventory?docs=missing" });
    }
  }

  const [hot] = await sql<{ n: number }[]>`
    select count(*)::int as n from public.leads
    where priority in ('high', 'urgent') and stage = 'new' and created_at > now() - interval '3 days'`;
  if (hot.n > 0) {
    alerts.push({ key: "hot", tone: "warning", title: `${hot.n} new high-priority enquir${hot.n === 1 ? "y" : "ies"}`,
      detail: "Created in the last 3 days and not yet contacted", href: "/crm/leads?stage=new" });
  }
  const [missed] = await sql<{ n: number }[]>`
    select count(*)::int as n from public.lead_activities
    where activity_type = 'follow_up' and completed_at is null and due_at < now()
      and (employee_id = app.me() or app.has_perm('crm.view_all'))`;
  if (missed.n > 0) {
    alerts.push({ key: "missed", tone: "danger", title: `${missed.n} missed follow-up${missed.n === 1 ? "" : "s"}`,
      detail: "Follow-ups past their due time", href: "/crm/leads?followup=overdue" });
  }
  return alerts;
}

/** Personal workload for non-executive roles. */
export async function myWork(sql: Sql) {
  const [r] = await sql<Record<string, number>[]>`
    select
      (select count(*)::int from public.leads l join public.lead_stages s on s.code = l.stage
        where l.assigned_employee_id = app.me() and s.outcome = 'open') as open_leads,
      (select count(*)::int from public.lead_activities where employee_id = app.me() and activity_type = 'follow_up'
        and completed_at is null and due_at < (app.today() + 1)::timestamp at time zone app.tz()) as due_follow_ups,
      (select count(*)::int from public.appointments where employee_id = app.me()
        and status in ('scheduled', 'confirmed') and starts_at >= now() and starts_at < now() + interval '7 days') as upcoming_appointments,
      (select count(*)::int from public.quotations where employee_id = app.me() and status in ('pending_approval', 'approved', 'sent')) as open_quotes,
      (select count(*)::int from public.sales where employee_id = app.me() and status <> 'cancelled'
        and sale_date >= date_trunc('month', app.today())) as my_month_sales`;
  const followUps = await sql<{ id: string; summary: string; due_at: Date; lead_id: string; lead_no: string; customer: string }[]>`
    select a.id, a.summary, a.due_at, l.id as lead_id, l.lead_no, c.full_name as customer
    from public.lead_activities a join public.leads l on l.id = a.lead_id join public.customers c on c.id = a.customer_id
    where a.employee_id = app.me() and a.activity_type = 'follow_up' and a.completed_at is null
    order by a.due_at limit 6`;
  const appointments = await sql<{ id: string; starts_at: Date; appointment_type: string; customer: string; status: string }[]>`
    select a.id, a.starts_at, a.appointment_type, c.full_name as customer, a.status
    from public.appointments a join public.customers c on c.id = a.customer_id
    where a.employee_id = app.me() and a.status in ('scheduled', 'confirmed') and a.starts_at >= now() - interval '2 hours'
    order by a.starts_at limit 5`;
  return { counts: r, followUps, appointments };
}
