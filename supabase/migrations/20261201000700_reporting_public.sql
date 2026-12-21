-- =============================================================================
-- OVI DRIVE — Migration 0700: Reporting views and public catalogue API
-- -----------------------------------------------------------------------------
-- All reporting views use security_invoker so the caller's RLS applies to the
-- underlying tables. Views exposing cost or margin data additionally require
-- the matching permission, so a user without access sees no rows rather than
-- misleading zero-cost figures.
-- =============================================================================

-- When a vehicle first entered physical stock (basis for inventory ageing).
create or replace view public.v_vehicle_received as
select h.vehicle_id, min(h.changed_at) as received_at
from public.vehicle_status_history h
join public.vehicle_statuses s on s.code = h.to_status
where s.stage in ('stock', 'committed', 'closed')
group by h.vehicle_id;
alter view public.v_vehicle_received set (security_invoker = true);

-- Inventory listing with brand/model/status labels and ageing.
create or replace view public.v_inventory as
select
  v.id, v.stock_no, v.brand_id, b.name as brand_name, v.model_id, m.name as model_name,
  v.variant, v.model_year, v.manufacture_year, v.chassis_no, v.vin, v.engine_no, v.registration_no,
  v.exterior_color, v.interior_color, v.engine_cc, v.fuel_type, v.transmission, v.drivetrain,
  v.body_type, v.mileage_km, v.seats, v.condition, v.auction_grade, v.origin_country,
  v.status, s.label as status_label, s.stage as status_stage, s.tone as status_tone, s.is_sellable,
  v.status_changed_at, v.listed_price, v.price_on_request, v.is_public, v.test_drive_allowed,
  v.branch_id, v.last_activity_at, v.created_at,
  r.received_at,
  case when s.stage in ('stock', 'committed') and r.received_at is not null
       then (app.today() - (r.received_at at time zone app.tz())::date) end as days_in_stock,
  (select i.id from public.vehicle_images i
    where i.vehicle_id = v.id and i.removed_at is null
    order by i.is_primary desc, i.sort_order, i.uploaded_at limit 1) as primary_image_id
from public.vehicles v
join public.vehicle_brands b on b.id = v.brand_id
join public.vehicle_models m on m.id = v.model_id
join public.vehicle_statuses s on s.code = v.status
left join public.v_vehicle_received r on r.vehicle_id = v.id;
alter view public.v_inventory set (security_invoker = true);

-- Landed cost per vehicle (requires costs.view).
--   recorded_cost  = active, non-estimate cost lines (actual recorded costs)
--   estimated_cost = active estimate lines not yet replaced by actuals
--   projected_cost = recorded + estimated
create or replace view public.v_vehicle_landed_cost as
select
  c.vehicle_id,
  sum(c.amount_bdt) filter (where not c.is_estimate) as recorded_cost,
  coalesce(sum(c.amount_bdt) filter (where c.is_estimate), 0) as estimated_cost,
  sum(c.amount_bdt) as projected_cost,
  sum(c.amount_bdt) filter (where c.category = 'purchase_price' and not c.is_estimate) as purchase_cost,
  count(*) as cost_lines
from public.vehicle_costs c
where c.status = 'active'
  and (select app.has_perm('costs.view'))
group by c.vehicle_id;
alter view public.v_vehicle_landed_cost set (security_invoker = true);

-- Vehicle-level estimated gross profit for completed sales (requires
-- reports.profitability). gross_profit is an ESTIMATE until all costs are
-- recorded and the books are finalised by the accountant.
create or replace view public.v_vehicle_profitability as
select
  s.id as sale_id, s.sale_no, s.sale_date, s.vehicle_id, v.stock_no,
  b.name as brand_name, m.name as model_name, v.model_year, v.body_type,
  s.employee_id, s.total_amount as sale_total, s.vehicle_price, s.discount_amount, s.fees_total,
  coalesce(lc.recorded_cost, 0) as recorded_cost,
  coalesce(lc.estimated_cost, 0) as estimated_cost,
  s.vehicle_price - s.discount_amount - coalesce(lc.projected_cost, 0) as gross_profit,
  case when s.vehicle_price - s.discount_amount > 0
       then round((s.vehicle_price - s.discount_amount - coalesce(lc.projected_cost, 0)) * 100
                  / (s.vehicle_price - s.discount_amount), 2) end as margin_pct,
  (coalesce(lc.estimated_cost, 0) > 0 or lc.vehicle_id is null) as is_provisional
from public.sales s
join public.vehicles v on v.id = s.vehicle_id
join public.vehicle_brands b on b.id = v.brand_id
join public.vehicle_models m on m.id = v.model_id
left join public.v_vehicle_landed_cost lc on lc.vehicle_id = s.vehicle_id
where s.status <> 'cancelled'
  and (select app.has_perm('reports.profitability'));
alter view public.v_vehicle_profitability set (security_invoker = true);

-- Customer receivables per sale (visible to whoever can see the sale).
create or replace view public.v_customer_receivables as
select
  s.id as sale_id, s.sale_no, s.sale_date, s.customer_id, c.full_name as customer_name, c.phone as customer_phone,
  s.vehicle_id, v.stock_no, s.employee_id, s.total_amount, s.payment_due_date, s.status as sale_status,
  s.total_amount - app.sale_outstanding(s.id) as amount_received,
  app.sale_outstanding(s.id) as outstanding,
  case when app.sale_outstanding(s.id) > 0 and s.payment_due_date < app.today()
       then app.today() - s.payment_due_date else 0 end as overdue_days
from public.sales s
join public.customers c on c.id = s.customer_id
join public.vehicles v on v.id = s.vehicle_id
where s.status <> 'cancelled';
alter view public.v_customer_receivables set (security_invoker = true);

-- Supplier payables per bill.
create or replace view public.v_supplier_payables as
select
  b.id as bill_id, b.bill_no, b.supplier_invoice_no, b.supplier_id, p.name as supplier_name,
  b.purchase_order_id, b.vehicle_id, b.description, b.bill_date, b.due_date,
  b.currency, b.amount, b.amount_bdt,
  coalesce(pay.paid, 0) as paid_bdt,
  b.amount_bdt - coalesce(pay.paid, 0) as outstanding_bdt,
  case when b.amount_bdt - coalesce(pay.paid, 0) > 0 and b.due_date < app.today()
       then app.today() - b.due_date else 0 end as overdue_days
from public.supplier_bills b
join public.partners p on p.id = b.supplier_id
left join lateral (
  select sum(x.amount_bdt) as paid from public.payments x
  where x.supplier_bill_id = b.id and x.status = 'confirmed'
) pay on true
where b.status = 'open';
alter view public.v_supplier_payables set (security_invoker = true);

-- Account balances = opening balance + confirmed inflows − confirmed outflows.
create or replace view public.v_account_balances as
select
  a.id, a.name, a.account_type, a.institution, a.currency, a.opening_balance, a.is_active,
  a.opening_balance
    + coalesce(sum(p.amount_bdt) filter (where p.direction = 'in' and p.status = 'confirmed'), 0)
    - coalesce(sum(p.amount_bdt) filter (where p.direction = 'out' and p.status = 'confirmed'), 0) as balance,
  coalesce(sum(p.amount_bdt) filter (where p.status = 'pending_verification'), 0) as pending_amount
from public.financial_accounts a
left join public.payments p on p.account_id = a.id
group by a.id;
alter view public.v_account_balances set (security_invoker = true);

-- =============================================================================
-- Public website catalogue — the ONLY data path available to anonymous
-- visitors. Explicit column whitelist; never exposes costs, suppliers,
-- internal notes, customers, employees or documents.
-- =============================================================================
create or replace function app.public_listing_status(p_status text) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when s.stage = 'stock' and s.is_sellable then 'available'
    when s.stage = 'committed' and pol.website_show_reserved then 'reserved'
    when s.code in ('sold', 'delivered') and pol.website_show_sold then 'sold'
    else 'hidden'
  end
  from public.vehicle_statuses s, public.business_policies pol
  where s.code = p_status and pol.id
$$;

create or replace function app.public_catalogue(
  p_brand text default null, p_body_type text default null, p_fuel text default null,
  p_min_year int default null, p_max_price numeric default null, p_search text default null,
  p_limit int default 24, p_offset int default 0
) returns table (
  stock_no text, title text, brand text, model text, variant text, model_year smallint,
  body_type text, fuel_type text, transmission text, drivetrain text, engine_cc int, mileage_km int,
  seats smallint, exterior_color text, interior_color text, condition text, auction_grade text,
  listing_status text, price numeric, price_on_request boolean, description text,
  features text[], image_ids uuid[], total_count bigint
)
language sql stable security definer set search_path = '' as $$
  with listed as (
    select v.*, b.name as brand_name, m.name as model_name,
           app.public_listing_status(v.status) as listing_status
    from public.vehicles v
    join public.vehicle_brands b on b.id = v.brand_id
    join public.vehicle_models m on m.id = v.model_id
    where v.is_public
  )
  select l.stock_no,
         coalesce(l.public_title, concat_ws(' ', l.model_year, l.brand_name, l.model_name, l.variant)),
         l.brand_name, l.model_name, l.variant, l.model_year, lb.label, lf.label, lt.label, ld.label,
         l.engine_cc, l.mileage_km, l.seats, l.exterior_color, l.interior_color, lc.label, l.auction_grade,
         l.listing_status,
         case when l.price_on_request or l.listing_status <> 'available' then null else l.listed_price end,
         l.price_on_request or l.listed_price is null,
         l.public_description, l.features,
         array(select i.id from public.vehicle_images i
               where i.vehicle_id = l.id and i.is_public and i.removed_at is null
               order by i.is_primary desc, i.sort_order limit 12),
         count(*) over ()
  from listed l
  left join public.lookups lb on lb.category = 'body_type' and lb.code = l.body_type
  left join public.lookups lf on lf.category = 'fuel_type' and lf.code = l.fuel_type
  left join public.lookups lt on lt.category = 'transmission' and lt.code = l.transmission
  left join public.lookups ld on ld.category = 'drivetrain' and ld.code = l.drivetrain
  left join public.lookups lc on lc.category = 'vehicle_condition' and lc.code = l.condition
  where l.listing_status <> 'hidden'
    and (p_brand is null or lower(l.brand_name) = lower(p_brand))
    and (p_body_type is null or l.body_type = p_body_type)
    and (p_fuel is null or l.fuel_type = p_fuel)
    and (p_min_year is null or l.model_year >= p_min_year)
    and (p_max_price is null or (not l.price_on_request and l.listed_price <= p_max_price))
    and (p_search is null or concat_ws(' ', l.brand_name, l.model_name, l.variant, l.model_year) ilike '%' || p_search || '%')
  order by (l.listing_status = 'available') desc, l.created_at desc
  limit least(greatest(coalesce(p_limit, 24), 1), 60) offset greatest(coalesce(p_offset, 0), 0)
$$;

-- Is this image publicly viewable? (used by the public image endpoint)
create or replace function app.public_image_path(p_image uuid) returns text
language sql stable security definer set search_path = '' as $$
  select i.storage_path
  from public.vehicle_images i
  join public.vehicles v on v.id = i.vehicle_id
  where i.id = p_image and i.is_public and i.removed_at is null and v.is_public
    and app.public_listing_status(v.status) <> 'hidden'
$$;

-- Website enquiry capture → customer (matched by phone) + lead.
create or replace function app.public_submit_enquiry(
  p_name text, p_phone text, p_email text, p_message text, p_stock_no text,
  p_enquiry_type text, p_preferred_date date
) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_customer uuid;
  v_vehicle  uuid;
  v_lead     uuid;
  v_lead_no  text;
begin
  if length(trim(coalesce(p_name, ''))) < 2 or length(p_name) > 120 then
    perform app.fail('Please provide your name');
  end if;
  if app.normalize_phone(p_phone) is null or length(app.normalize_phone(p_phone)) not between 8 and 15 then
    perform app.fail('Please provide a valid phone number');
  end if;
  if length(coalesce(p_message, '')) > 2000 or length(coalesce(p_email, '')) > 200 then
    perform app.fail('Enquiry is too long');
  end if;
  if p_enquiry_type not in ('price_request', 'general', 'showroom_visit', 'test_drive') then
    perform app.fail('Unknown enquiry type');
  end if;

  if p_stock_no is not null then
    select id into v_vehicle from public.vehicles
     where stock_no = p_stock_no and is_public and app.public_listing_status(status) <> 'hidden';
  end if;

  select id into v_customer from public.customers
   where phone_key = app.normalize_phone(p_phone) and merged_into_id is null;
  if v_customer is null then
    insert into public.customers (full_name, phone, email, source, notes)
    values (trim(p_name), trim(p_phone), nullif(trim(p_email), ''), 'website', 'Created from website enquiry')
    returning id into v_customer;
  end if;

  insert into public.leads (customer_id, vehicle_id, source, source_detail, priority, notes, next_follow_up_at)
  values (v_customer, v_vehicle, 'website', 'Website: ' || replace(p_enquiry_type, '_', ' '),
    case when p_enquiry_type in ('showroom_visit', 'test_drive', 'price_request') then 'high' else 'medium' end,
    concat_ws(E'\n', nullif(trim(p_message), ''),
      case when p_preferred_date is not null then 'Preferred date: ' || p_preferred_date end),
    now())
  returning id, lead_no into v_lead, v_lead_no;

  perform app.notify_permission_holders('crm.assign', 'new_enquiry', 'New website enquiry: ' || v_lead_no,
    trim(p_name), '/crm/leads/' || v_lead, 'leads', v_lead);
  return v_lead_no;
end $$;
