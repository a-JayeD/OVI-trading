import "server-only";
import type { Permission } from "@/lib/permissions";
import type { Sql } from "./db";

/**
 * Report registry. Each report declares the permission it needs, its
 * calculation rule (shown to users and in docs/REPORTING.md), its columns and
 * its query. The same definition drives the on-screen table and CSV export,
 * so exported totals always match what is displayed.
 */
export type ColType = "text" | "bdt" | "number" | "date" | "pct";
export interface ReportColumn { key: string; label: string; type?: ColType }
export interface ReportDef {
  key: string;
  title: string;
  group: "Inventory" | "Sales & CRM" | "Finance";
  permission: Permission;
  description: string;
  rule: string;
  dated: boolean;
  columns: ReportColumn[];
  totals?: string[];
  run: (sql: Sql, range: { from: string; to: string }) => Promise<Record<string, unknown>[]>;
}

export const REPORTS: ReportDef[] = [
  {
    key: "inventory", title: "Current inventory", group: "Inventory", permission: "reports.inventory", dated: false,
    description: "All vehicles physically held or in the import pipeline.",
    rule: "Vehicles whose status stage is pipeline, stock or committed (excludes draft, sold, delivered, archived). Listed price is the planned selling price.",
    columns: [{ key: "stock_no", label: "Stock no." }, { key: "vehicle", label: "Vehicle" }, { key: "status", label: "Status" }, { key: "chassis_no", label: "Chassis" },
      { key: "listed_price", label: "Listed price", type: "bdt" }, { key: "days_in_stock", label: "Days in stock", type: "number" }],
    totals: ["listed_price"],
    run: (sql) => sql`select stock_no, concat_ws(' ', model_year, brand_name, model_name, variant) as vehicle, status_label as status, chassis_no,
      listed_price, days_in_stock from public.v_inventory where status_stage in ('pipeline', 'stock', 'committed') and status <> 'draft' order by status_stage, brand_name`,
  },
  {
    key: "acquisitions", title: "Vehicle acquisitions", group: "Inventory", permission: "costs.view", dated: true,
    description: "Vehicles purchased in the period with supplier and purchase cost.",
    rule: "Vehicles with an acquisition purchase date in the period. Purchase cost = active, non-estimate cost lines of category Purchase price, converted at each line's stored exchange rate.",
    columns: [{ key: "purchase_date", label: "Purchased", type: "date" }, { key: "stock_no", label: "Stock no." }, { key: "vehicle", label: "Vehicle" },
      { key: "supplier", label: "Supplier" }, { key: "purchase_cost", label: "Purchase cost (BDT)", type: "bdt" }],
    totals: ["purchase_cost"],
    run: (sql, r) => sql`select a.purchase_date::text, v.stock_no, concat_ws(' ', v.model_year, v.brand_name, v.model_name) as vehicle, p.name as supplier,
      (select sum(c.amount_bdt) from public.vehicle_costs c where c.vehicle_id = v.id and c.status = 'active' and not c.is_estimate and c.category = 'purchase_price') as purchase_cost
      from public.vehicle_acquisitions a join public.v_inventory v on v.id = a.vehicle_id left join public.partners p on p.id = a.supplier_id
      where a.purchase_date between ${r.from} and ${r.to} order by a.purchase_date`,
  },
  {
    key: "imports", title: "Import progress", group: "Inventory", permission: "reports.inventory", dated: false,
    description: "Vehicles currently being imported with shipment and clearance status.",
    rule: "Vehicles in Ordered, In Transit, Arrived or Customs Clearance. Delay = days past the shipment's expected arrival with no actual arrival recorded.",
    columns: [{ key: "stock_no", label: "Stock no." }, { key: "vehicle", label: "Vehicle" }, { key: "status", label: "Status" }, { key: "shipment_no", label: "Shipment" },
      { key: "eta", label: "ETA", type: "date" }, { key: "clearance", label: "Clearance" }, { key: "delay_days", label: "Days late", type: "number" }],
    run: (sql) => sql`select v.stock_no, concat_ws(' ', v.model_year, v.brand_name, v.model_name) as vehicle, v.status_label as status, s.shipment_no,
      s.expected_arrival_date::text as eta, s.clearance_status as clearance,
      case when s.actual_arrival_date is null and s.expected_arrival_date < app.today() then app.today() - s.expected_arrival_date else 0 end as delay_days
      from public.v_inventory v left join public.shipment_vehicles sv on sv.vehicle_id = v.id left join public.shipments s on s.id = sv.shipment_id
      where v.status in ('ordered', 'in_transit', 'arrived', 'customs_clearance') order by s.expected_arrival_date nulls last`,
  },
  {
    key: "landed_cost", title: "Landed cost", group: "Inventory", permission: "costs.view", dated: false,
    description: "Recorded and estimated landed cost per vehicle held.",
    rule: "Recorded = active non-estimate cost lines; estimated = active estimate lines; projected = recorded + estimated. All amounts in BDT at each line's transaction exchange rate.",
    columns: [{ key: "stock_no", label: "Stock no." }, { key: "vehicle", label: "Vehicle" }, { key: "status", label: "Status" },
      { key: "recorded_cost", label: "Recorded", type: "bdt" }, { key: "estimated_cost", label: "Estimated", type: "bdt" }, { key: "projected_cost", label: "Projected", type: "bdt" },
      { key: "listed_price", label: "Listed price", type: "bdt" }],
    totals: ["recorded_cost", "estimated_cost", "projected_cost", "listed_price"],
    run: (sql) => sql`select v.stock_no, concat_ws(' ', v.model_year, v.brand_name, v.model_name) as vehicle, v.status_label as status,
      lc.recorded_cost, lc.estimated_cost, lc.projected_cost, v.listed_price
      from public.v_inventory v join public.v_vehicle_landed_cost lc on lc.vehicle_id = v.id
      where v.status_stage <> 'closed' order by lc.projected_cost desc nulls last`,
  },
  {
    key: "ageing", title: "Inventory ageing", group: "Inventory", permission: "reports.inventory", dated: false,
    description: "How long each vehicle has been in stock.",
    rule: "Days since the vehicle first entered a stock-stage status (Received or later), for vehicles currently in stock or reserved. Vehicles beyond the configured ageing threshold are flagged.",
    columns: [{ key: "stock_no", label: "Stock no." }, { key: "vehicle", label: "Vehicle" }, { key: "status", label: "Status" },
      { key: "received", label: "Received", type: "date" }, { key: "days_in_stock", label: "Days in stock", type: "number" }, { key: "listed_price", label: "Listed price", type: "bdt" }],
    run: (sql) => sql`select stock_no, concat_ws(' ', model_year, brand_name, model_name) as vehicle, status_label as status,
      (received_at at time zone app.tz())::date::text as received, days_in_stock, listed_price
      from public.v_inventory where status_stage in ('stock', 'committed') order by days_in_stock desc nulls last`,
  },
  {
    key: "profitability", title: "Vehicle profitability", group: "Finance", permission: "reports.profitability", dated: true,
    description: "Estimated gross profit per vehicle sold in the period.",
    rule: "Gross profit = vehicle price − approved discount − (recorded + estimated vehicle costs). Fees are excluded. Marked provisional while estimates remain. Not a statutory accounting figure.",
    columns: [{ key: "sale_date", label: "Sold", type: "date" }, { key: "sale_no", label: "Sale" }, { key: "stock_no", label: "Stock no." }, { key: "vehicle", label: "Vehicle" },
      { key: "net_price", label: "Net vehicle price", type: "bdt" }, { key: "cost", label: "Landed cost", type: "bdt" }, { key: "gross_profit", label: "Gross profit", type: "bdt" },
      { key: "margin_pct", label: "Margin", type: "pct" }, { key: "provisional", label: "Provisional" }],
    totals: ["net_price", "cost", "gross_profit"],
    run: (sql, r) => sql`select sale_date::text, sale_no, stock_no, concat_ws(' ', model_year, brand_name, model_name) as vehicle,
      vehicle_price - discount_amount as net_price, recorded_cost + estimated_cost as cost, gross_profit, margin_pct,
      case when is_provisional then 'Yes' else 'No' end as provisional
      from public.v_vehicle_profitability where sale_date between ${r.from} and ${r.to} order by sale_date`,
  },
  {
    key: "sales", title: "Sales performance", group: "Sales & CRM", permission: "reports.sales", dated: true,
    description: "Every sale in the period.",
    rule: "Non-cancelled sales by sale date. Total = vehicle price − discount + fees. Outstanding = total − confirmed customer payments (including reservation deposits) + confirmed refunds.",
    columns: [{ key: "sale_date", label: "Date", type: "date" }, { key: "sale_no", label: "Sale" }, { key: "customer", label: "Customer" }, { key: "vehicle", label: "Vehicle" },
      { key: "salesperson", label: "Salesperson" }, { key: "discount_amount", label: "Discount", type: "bdt" }, { key: "total_amount", label: "Total", type: "bdt" }, { key: "outstanding", label: "Outstanding", type: "bdt" }],
    totals: ["discount_amount", "total_amount", "outstanding"],
    run: (sql, r) => sql`select s.sale_date::text, s.sale_no, c.full_name as customer, concat_ws(' ', v.model_year, b.name, m.name) as vehicle, e.full_name as salesperson,
      s.discount_amount, s.total_amount, app.sale_outstanding(s.id) as outstanding
      from public.sales s join public.customers c on c.id = s.customer_id join public.vehicles v on v.id = s.vehicle_id
      join public.vehicle_brands b on b.id = v.brand_id join public.vehicle_models m on m.id = v.model_id left join public.employees e on e.id = s.employee_id
      where s.status <> 'cancelled' and s.sale_date between ${r.from} and ${r.to} order by s.sale_date`,
  },
  {
    key: "conversion", title: "Lead conversion by source", group: "Sales & CRM", permission: "reports.sales", dated: true,
    description: "How enquiries from each source convert.",
    rule: "Leads created in the period grouped by source. Won = lead stage Won (set only when a sale is completed). Conversion = won ÷ total leads in the cohort.",
    columns: [{ key: "source", label: "Source" }, { key: "leads", label: "Leads", type: "number" }, { key: "open", label: "Open", type: "number" },
      { key: "won", label: "Won", type: "number" }, { key: "lost", label: "Lost", type: "number" }, { key: "conversion", label: "Conversion", type: "pct" }],
    totals: ["leads", "open", "won", "lost"],
    run: (sql, r) => sql`select coalesce(lk.label, l.source) as source, count(*)::int as leads,
      count(*) filter (where s.outcome = 'open')::int as open, count(*) filter (where s.outcome = 'won')::int as won,
      count(*) filter (where s.outcome = 'lost')::int as lost, round(count(*) filter (where s.outcome = 'won') * 100.0 / count(*), 1) as conversion
      from public.leads l join public.lead_stages s on s.code = l.stage left join public.lookups lk on lk.category = 'lead_source' and lk.code = l.source
      where (l.created_at at time zone app.tz())::date between ${r.from} and ${r.to} group by 1 order by leads desc`,
  },
  {
    key: "salespeople", title: "Salesperson performance", group: "Sales & CRM", permission: "reports.team", dated: true,
    description: "Leads, follow-up discipline, sales and revenue per salesperson.",
    rule: "Leads assigned and created in the period; sales by sale date in the period; overdue follow-ups are open follow-ups past due right now.",
    columns: [{ key: "salesperson", label: "Salesperson" }, { key: "leads", label: "Leads", type: "number" }, { key: "won", label: "Won", type: "number" },
      { key: "overdue_follow_ups", label: "Overdue follow-ups", type: "number" }, { key: "units", label: "Vehicles sold", type: "number" }, { key: "revenue", label: "Revenue", type: "bdt" }],
    totals: ["leads", "won", "units", "revenue"],
    run: (sql, r) => sql`select e.full_name as salesperson,
      (select count(*)::int from public.leads l where l.assigned_employee_id = e.id and (l.created_at at time zone app.tz())::date between ${r.from} and ${r.to}) as leads,
      (select count(*)::int from public.leads l where l.assigned_employee_id = e.id and l.stage = 'won' and (l.closed_at at time zone app.tz())::date between ${r.from} and ${r.to}) as won,
      (select count(*)::int from public.lead_activities a where a.employee_id = e.id and a.activity_type = 'follow_up' and a.completed_at is null and a.due_at < now()) as overdue_follow_ups,
      (select count(*)::int from public.sales s where s.employee_id = e.id and s.status <> 'cancelled' and s.sale_date between ${r.from} and ${r.to}) as units,
      (select coalesce(sum(total_amount), 0) from public.sales s where s.employee_id = e.id and s.status <> 'cancelled' and s.sale_date between ${r.from} and ${r.to}) as revenue
      from public.employees e where e.account_status = 'active'
        and exists (select 1 from public.employee_roles er join public.role_permissions rp on rp.role_id = er.role_id
                    where er.employee_id = e.id and rp.permission_code in ('crm.manage', 'sales.quotations.manage'))
      order by revenue desc`,
  },
  {
    key: "receivables", title: "Customer receivables", group: "Finance", permission: "reports.finance", dated: false,
    description: "Outstanding customer balances and ageing.",
    rule: "Per sale: outstanding = total − confirmed payments in (incl. reservation deposits) + confirmed refunds out. Overdue days counted from the payment due date.",
    columns: [{ key: "sale_no", label: "Sale" }, { key: "customer_name", label: "Customer" }, { key: "total_amount", label: "Total", type: "bdt" },
      { key: "amount_received", label: "Received", type: "bdt" }, { key: "outstanding", label: "Outstanding", type: "bdt" }, { key: "payment_due_date", label: "Due", type: "date" },
      { key: "overdue_days", label: "Days overdue", type: "number" }],
    totals: ["total_amount", "amount_received", "outstanding"],
    run: (sql) => sql`select sale_no, customer_name, total_amount, amount_received, outstanding, payment_due_date::text, overdue_days
      from public.v_customer_receivables where outstanding > 0 order by overdue_days desc`,
  },
  {
    key: "payables", title: "Supplier payables", group: "Finance", permission: "reports.finance", dated: false,
    description: "Open supplier bills.",
    rule: "Open supplier bills: outstanding = bill amount (BDT at the bill's rate) − confirmed supplier payments (BDT at each payment's rate).",
    columns: [{ key: "bill_no", label: "Bill" }, { key: "supplier_name", label: "Supplier" }, { key: "description", label: "Description" },
      { key: "amount_bdt", label: "Amount", type: "bdt" }, { key: "paid_bdt", label: "Paid", type: "bdt" }, { key: "outstanding_bdt", label: "Outstanding", type: "bdt" },
      { key: "due_date", label: "Due", type: "date" }],
    totals: ["amount_bdt", "paid_bdt", "outstanding_bdt"],
    run: (sql) => sql`select bill_no, supplier_name, description, amount_bdt, paid_bdt, outstanding_bdt, due_date::text from public.v_supplier_payables order by due_date nulls last`,
  },
  {
    key: "expenses", title: "Expenses", group: "Finance", permission: "reports.finance", dated: true,
    description: "Approved expenses by category.",
    rule: "Approved expenses by expense date, in BDT at each expense's exchange rate. Vehicle-related expenses also appear in that vehicle's landed cost.",
    columns: [{ key: "category", label: "Category" }, { key: "count", label: "Entries", type: "number" }, { key: "amount", label: "Amount", type: "bdt" }],
    totals: ["count", "amount"],
    run: (sql, r) => sql`select l.label as category, count(*)::int as count, sum(e.amount_bdt) as amount from public.expenses e
      join public.lookups l on l.category = 'expense_category' and l.code = e.category
      where e.status = 'approved' and e.expense_date between ${r.from} and ${r.to} group by l.label order by amount desc`,
  },
  {
    key: "cash", title: "Cash & bank transactions", group: "Finance", permission: "reports.finance", dated: true,
    description: "Every confirmed money movement by account.",
    rule: "Confirmed payments by payment date. In = customer deposits and payments; out = supplier, expense and refund payments. Voided and unverified payments are excluded.",
    columns: [{ key: "paid_on", label: "Date", type: "date" }, { key: "payment_no", label: "Payment" }, { key: "account", label: "Account" }, { key: "type", label: "Type" },
      { key: "party", label: "Party" }, { key: "money_in", label: "In", type: "bdt" }, { key: "money_out", label: "Out", type: "bdt" }],
    totals: ["money_in", "money_out"],
    run: (sql, r) => sql`select p.paid_on::text, p.payment_no, a.name as account, replace(p.payment_type, '_', ' ') as type, coalesce(c.full_name, pt.name) as party,
      case when p.direction = 'in' then p.amount_bdt end as money_in, case when p.direction = 'out' then p.amount_bdt end as money_out
      from public.payments p join public.financial_accounts a on a.id = p.account_id
      left join public.customers c on c.id = p.customer_id left join public.partners pt on pt.id = p.partner_id
      where p.status = 'confirmed' and p.paid_on between ${r.from} and ${r.to} order by p.paid_on, p.payment_no`,
  },
  {
    key: "reservations", title: "Reservations", group: "Sales & CRM", permission: "reports.sales", dated: true,
    description: "Reservations made in the period and their outcomes.",
    rule: "Reservations by reservation date. Deposit received = confirmed deposit payments.",
    columns: [{ key: "reserved", label: "Reserved", type: "date" }, { key: "reservation_no", label: "Reservation" }, { key: "customer", label: "Customer" },
      { key: "stock_no", label: "Stock no." }, { key: "status", label: "Status" }, { key: "deposit", label: "Deposit received", type: "bdt" }],
    totals: ["deposit"],
    run: (sql, r) => sql`select (r.reserved_at at time zone app.tz())::date::text as reserved, r.reservation_no, c.full_name as customer, v.stock_no, r.status,
      (select coalesce(sum(p.amount_bdt), 0) from public.payments p where p.reservation_id = r.id and p.status = 'confirmed' and p.direction = 'in') as deposit
      from public.reservations r join public.customers c on c.id = r.customer_id join public.vehicles v on v.id = r.vehicle_id
      where (r.reserved_at at time zone app.tz())::date between ${r.from} and ${r.to} order by r.reserved_at`,
  },
  {
    key: "deliveries", title: "Deliveries", group: "Sales & CRM", permission: "reports.sales", dated: true,
    description: "Vehicles handed over in the period.",
    rule: "Deliveries by delivery date, with any balance outstanding at handover.",
    columns: [{ key: "delivered", label: "Delivered", type: "date" }, { key: "delivery_no", label: "Delivery" }, { key: "sale_no", label: "Sale" }, { key: "customer", label: "Customer" },
      { key: "stock_no", label: "Stock no." }, { key: "delivered_by", label: "Handed over by" }, { key: "balance", label: "Balance at delivery", type: "bdt" }],
    run: (sql, r) => sql`select (d.delivered_at at time zone app.tz())::date::text as delivered, d.delivery_no, s.sale_no, c.full_name as customer, v.stock_no,
      e.full_name as delivered_by, d.outstanding_at_delivery as balance
      from public.deliveries d join public.sales s on s.id = d.sale_id join public.customers c on c.id = s.customer_id
      join public.vehicles v on v.id = s.vehicle_id left join public.employees e on e.id = d.delivered_by
      where (d.delivered_at at time zone app.tz())::date between ${r.from} and ${r.to} order by d.delivered_at`,
  },
];

export function findReport(key: string | undefined) {
  return REPORTS.find((r) => r.key === key);
}

export function parseRange(sp: { from?: string; to?: string }) {
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());
  const yearStart = `${today.slice(0, 4)}-01-01`;
  const from = sp.from && iso.test(sp.from) ? sp.from : yearStart;
  const to = sp.to && iso.test(sp.to) ? sp.to : today;
  return from <= to ? { from, to } : { from: to, to: from };
}
