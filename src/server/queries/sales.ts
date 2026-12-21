import "server-only";
import type { Sql } from "../db";

const isId = (id: string) => /^[0-9a-f-]{36}$/i.test(id);

export async function listQuotations(sql: Sql, f: { status?: string; q?: string }) {
  const like = f.q ? `%${f.q.replace(/[%_\\]/g, (c) => "\\" + c)}%` : null;
  return sql<{
    id: string; quotation_no: string; revision: number; status: string; customer: string; vehicle: string; stock_no: string;
    total_amount: string; discount_pct: string; valid_until: string; employee: string | null; created_at: Date;
  }[]>`
    select q.id, q.quotation_no, q.revision, q.status, c.full_name as customer,
           concat_ws(' ', v.model_year, b.name, m.name) as vehicle, v.stock_no, q.total_amount, q.discount_pct,
           q.valid_until::text, e.full_name as employee, q.created_at
    from public.quotations q
    join public.customers c on c.id = q.customer_id
    join public.vehicles v on v.id = q.vehicle_id
    join public.vehicle_brands b on b.id = v.brand_id join public.vehicle_models m on m.id = v.model_id
    left join public.employees e on e.id = q.employee_id
    where ${f.status ? sql`q.status = ${f.status}` : sql`q.status <> 'superseded'`}
      ${like ? sql`and (q.quotation_no ilike ${like} or c.full_name ilike ${like} or v.stock_no ilike ${like})` : sql``}
    order by q.created_at desc limit 100`;
}

export async function getQuotation(sql: Sql, id: string) {
  if (!isId(id)) return null;
  const [q] = await sql<Record<string, unknown>[]>`
    select q.*, c.full_name as customer_name, c.phone as customer_phone, c.email as customer_email, c.address as customer_address,
           c.company_name, c.customer_no, e.full_name as employee_name, e.phone as employee_phone, e.email as employee_email,
           da.full_name as discount_approved_by_name, v.stock_no, v.status as vehicle_status, vs.label as vehicle_status_label,
           vs.is_sellable as vehicle_sellable, l.lead_no
    from public.quotations q
    join public.customers c on c.id = q.customer_id
    join public.vehicles v on v.id = q.vehicle_id
    join public.vehicle_statuses vs on vs.code = v.status
    left join public.employees e on e.id = q.employee_id
    left join public.employees da on da.id = q.discount_approved_by
    left join public.leads l on l.id = q.lead_id
    where q.id = ${id}`;
  return q ?? null;
}

export async function quotationRevisions(sql: Sql, quotationNo: string) {
  return sql<{ id: string; revision: number; status: string; total_amount: string; created_at: Date }[]>`
    select id, revision, status, total_amount, created_at from public.quotations where quotation_no = ${quotationNo} order by revision`;
}

export async function approvalFor(sql: Sql, table: string, entityId: string) {
  return sql<{ id: string; request_type: string; status: string; summary: string; requested_by: string | null; requested_at: Date;
    decided_by: string | null; decided_at: Date | null; decision_notes: string | null }[]>`
    select a.id, a.request_type, a.status, a.summary, r.full_name as requested_by, a.requested_at, d.full_name as decided_by,
           a.decided_at, a.decision_notes
    from public.approval_requests a
    left join public.employees r on r.id = a.requested_by
    left join public.employees d on d.id = a.decided_by
    where a.entity_table = ${table} and a.entity_id = ${entityId} order by a.requested_at desc`;
}

export async function listReservations(sql: Sql, f: { status?: string }) {
  return sql<{
    id: string; reservation_no: string; status: string; customer: string; vehicle: string; stock_no: string; vehicle_id: string;
    expires_at: Date; deposit_amount: string; deposit_received: string; deposit_refundable: boolean; employee: string | null; reserved_at: Date;
  }[]>`
    select r.id, r.reservation_no, r.status, c.full_name as customer, concat_ws(' ', v.model_year, b.name, m.name) as vehicle,
           v.stock_no, v.id as vehicle_id, r.expires_at, r.deposit_amount,
           coalesce((select sum(p.amount_bdt) from public.payments p where p.reservation_id = r.id and p.status = 'confirmed' and p.direction = 'in'), 0) as deposit_received,
           r.deposit_refundable, e.full_name as employee, r.reserved_at
    from public.reservations r
    join public.customers c on c.id = r.customer_id
    join public.vehicles v on v.id = r.vehicle_id
    join public.vehicle_brands b on b.id = v.brand_id join public.vehicle_models m on m.id = v.model_id
    left join public.employees e on e.id = r.employee_id
    where ${f.status ? sql`r.status = ${f.status}` : sql`true`}
    order by (r.status in ('active', 'pending_approval')) desc, r.expires_at asc limit 100`;
}

export async function getReservation(sql: Sql, id: string) {
  if (!isId(id)) return null;
  const [r] = await sql<Record<string, unknown>[]>`
    select r.*, c.full_name as customer_name, c.phone as customer_phone, concat_ws(' ', v.model_year, b.name, m.name, v.variant) as vehicle_title,
           v.stock_no, v.listed_price, e.full_name as employee_name, ap.full_name as approved_by_name, cl.full_name as closed_by_name,
           q.quotation_no, q.revision as quotation_revision, q.status as quotation_status, l.lead_no,
           (select s.id from public.sales s where s.reservation_id = r.id and s.status <> 'cancelled' limit 1) as sale_id
    from public.reservations r
    join public.customers c on c.id = r.customer_id
    join public.vehicles v on v.id = r.vehicle_id
    join public.vehicle_brands b on b.id = v.brand_id join public.vehicle_models m on m.id = v.model_id
    left join public.employees e on e.id = r.employee_id
    left join public.employees ap on ap.id = r.approved_by
    left join public.employees cl on cl.id = r.closed_by
    left join public.quotations q on q.id = r.quotation_id
    left join public.leads l on l.id = r.lead_id
    where r.id = ${id}`;
  return r ?? null;
}

export type PaymentRow = {
  id: string; payment_no: string; direction: string; payment_type: string; amount: string; currency: string; amount_bdt: string;
  method_label: string; reference_no: string | null; account: string; paid_on: string; status: string; recorded_by: string | null;
  confirmed_by: string | null; void_reason: string | null; notes: string | null;
};

export async function paymentsFor(sql: Sql, where: { saleId?: string; reservationId?: string; reservationOfSale?: string | null }) {
  return sql<PaymentRow[]>`
    select p.id, p.payment_no, p.direction, p.payment_type, p.amount, p.currency, p.amount_bdt, lk.label as method_label,
           p.reference_no, coalesce(a.name, '—') as account, p.paid_on::text, p.status, rb.full_name as recorded_by, cb.full_name as confirmed_by,
           p.void_reason, p.notes
    from public.payments p
    -- left join: account names are finance-only (RLS); sales staff still see the payment itself
    left join public.financial_accounts a on a.id = p.account_id
    left join public.lookups lk on lk.category = 'payment_method' and lk.code = p.method
    left join public.employees rb on rb.id = p.recorded_by
    left join public.employees cb on cb.id = p.confirmed_by
    left join public.refunds rf on rf.id = p.refund_id
    where ${where.saleId
      ? sql`(p.sale_id = ${where.saleId} or (${where.reservationOfSale ?? null}::uuid is not null and (p.reservation_id = ${where.reservationOfSale ?? null}::uuid or rf.reservation_id = ${where.reservationOfSale ?? null}::uuid)) or rf.sale_id = ${where.saleId})`
      : sql`(p.reservation_id = ${where.reservationId!} or rf.reservation_id = ${where.reservationId!})`}
    order by p.paid_on, p.created_at`;
}

export async function listSales(sql: Sql, f: { status?: string; q?: string }) {
  const like = f.q ? `%${f.q.replace(/[%_\\]/g, (c) => "\\" + c)}%` : null;
  return sql<{
    id: string; sale_no: string; status: string; sale_date: string; customer: string; vehicle: string; stock_no: string;
    total_amount: string; outstanding: string; overdue_days: number; employee: string | null; payment_due_date: string | null;
  }[]>`
    select s.id, s.sale_no, s.status, s.sale_date::text, c.full_name as customer, concat_ws(' ', v.model_year, b.name, m.name) as vehicle,
           v.stock_no, s.total_amount, app.sale_outstanding(s.id) as outstanding,
           case when app.sale_outstanding(s.id) > 0 and s.payment_due_date < app.today() then app.today() - s.payment_due_date else 0 end as overdue_days,
           e.full_name as employee, s.payment_due_date::text
    from public.sales s
    join public.customers c on c.id = s.customer_id
    join public.vehicles v on v.id = s.vehicle_id
    join public.vehicle_brands b on b.id = v.brand_id join public.vehicle_models m on m.id = v.model_id
    left join public.employees e on e.id = s.employee_id
    where ${f.status ? sql`s.status = ${f.status}` : sql`true`}
      ${like ? sql`and (s.sale_no ilike ${like} or c.full_name ilike ${like} or v.stock_no ilike ${like})` : sql``}
    order by s.sale_date desc, s.created_at desc limit 100`;
}

export async function getSale(sql: Sql, id: string) {
  if (!isId(id)) return null;
  const [s] = await sql<Record<string, unknown>[]>`
    select s.*, app.sale_outstanding(s.id) as outstanding, c.full_name as customer_name, c.phone as customer_phone, c.customer_no,
           concat_ws(' ', v.model_year, b.name, m.name, v.variant) as vehicle_title, v.stock_no, v.chassis_no, v.status as vehicle_status,
           e.full_name as employee_name, q.quotation_no, q.revision as quotation_revision, r.reservation_no, l.lead_no,
           cb.full_name as cancelled_by_name
    from public.sales s
    join public.customers c on c.id = s.customer_id
    join public.vehicles v on v.id = s.vehicle_id
    join public.vehicle_brands b on b.id = v.brand_id join public.vehicle_models m on m.id = v.model_id
    left join public.employees e on e.id = s.employee_id
    left join public.employees cb on cb.id = s.cancelled_by
    left join public.quotations q on q.id = s.quotation_id
    left join public.reservations r on r.id = s.reservation_id
    left join public.leads l on l.id = s.lead_id
    where s.id = ${id}`;
  return s ?? null;
}

export async function deliveryFor(sql: Sql, saleId: string) {
  const [d] = await sql<Record<string, unknown>[]>`
    select d.*, e.full_name as delivered_by_name from public.deliveries d
    left join public.employees e on e.id = d.delivered_by where d.sale_id = ${saleId}`;
  return d ?? null;
}

export async function profitFor(sql: Sql, saleId: string) {
  const [p] = await sql<{ recorded_cost: string; estimated_cost: string; gross_profit: string; margin_pct: string | null; is_provisional: boolean }[]>`
    select recorded_cost, estimated_cost, gross_profit, margin_pct, is_provisional from public.v_vehicle_profitability where sale_id = ${saleId}`;
  return p ?? null;
}
