-- =============================================================================
-- OVI DRIVE — Migration 1200: Document versions, shared-cost allocation
-- controls, shared rate limiting and public showroom functions
-- -----------------------------------------------------------------------------
--   1. Uploader attribution: documents and vehicle photos record who uploaded
--      them (previously never set, so "uploaded by" was blank and the RLS rule
--      letting uploaders see their own files could not match).
--   2. Document versions: a new version replaces the current one atomically,
--      inherits its links and confidentiality, and the replaced version is
--      kept as history. Removing the newest version restores the previous one.
--   3. Shared-cost allocation: input checks, readable descriptions and voiding
--      a whole allocation in one audited step.
--   4. Shared rate limiting for sign-in and the public enquiry form, so limits
--      hold across several application instances.
--   5. Public showroom: single-vehicle lookup, catalogue facets and the
--      company's public contact details (fixed whitelists, like the catalogue).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Uploader attribution
-- -----------------------------------------------------------------------------
-- uploaded_by is not in the INSERT grant, so employees cannot set it; the
-- trigger stamps the signed-in employee. System inserts (seed data, imports)
-- keep the value they provide.
create or replace function app.stamp_uploader() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.uploaded_by := coalesce(app.me(), new.uploaded_by);
  return new;
end $$;

create trigger documents_stamp_uploader before insert on public.documents
  for each row execute function app.stamp_uploader();
create trigger vehicle_images_stamp_uploader before insert on public.vehicle_images
  for each row execute function app.stamp_uploader();

-- Recover attribution for existing rows from the audit trail.
update public.documents d set uploaded_by = a.actor_employee_id
  from audit.audit_logs a
 where d.uploaded_by is null and a.actor_employee_id is not null
   and a.table_name = 'documents' and a.action = 'insert' and a.record_id = d.id::text;
update public.vehicle_images i set uploaded_by = a.actor_employee_id
  from audit.audit_logs a
 where i.uploaded_by is null and a.actor_employee_id is not null
   and a.table_name = 'vehicle_images' and a.action = 'insert' and a.record_id = i.id::text;

-- -----------------------------------------------------------------------------
-- 2. Document versions
-- -----------------------------------------------------------------------------
-- superseded_* are maintained only by the trigger below; they are not in any
-- grant, so they cannot be changed directly.
alter table public.documents
  add column superseded_at    timestamptz,
  add column superseded_by_id uuid references public.documents(id),
  add constraint documents_superseded_pair check ((superseded_at is null) = (superseded_by_id is null));

update public.documents p set superseded_at = n.uploaded_at, superseded_by_id = n.id
  from public.documents n
 where n.previous_version_id = p.id and n.removed_at is null and p.superseded_at is null;

-- At most one live successor per version, so concurrent uploads cannot fork history.
create unique index documents_one_successor on public.documents (previous_version_id)
  where previous_version_id is not null and removed_at is null;
create index documents_current_idx on public.documents (uploaded_at desc)
  where removed_at is null and superseded_at is null;

-- Runs with the caller's rights, so RLS decides whether the version being
-- replaced is visible: nobody can version a document they cannot open.
create or replace function app.guard_document_version() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_prev public.documents;
begin
  if new.previous_version_id is null then
    new.version := 1;
    return new;
  end if;
  select * into v_prev from public.documents
   where id = new.previous_version_id and removed_at is null and superseded_at is null;
  if not found then
    perform app.fail('The document being replaced was not found or is no longer the current version');
  end if;
  new.version           := v_prev.version + 1;
  new.is_confidential   := new.is_confidential or v_prev.is_confidential;
  new.vehicle_id        := v_prev.vehicle_id;
  new.partner_id        := v_prev.partner_id;
  new.customer_id       := v_prev.customer_id;
  new.sale_id           := v_prev.sale_id;
  new.reservation_id    := v_prev.reservation_id;
  new.quotation_id      := v_prev.quotation_id;
  new.payment_id        := v_prev.payment_id;
  new.expense_id        := v_prev.expense_id;
  new.shipment_id       := v_prev.shipment_id;
  new.purchase_order_id := v_prev.purchase_order_id;
  return new;
end $$;

create trigger documents_version_guard before insert on public.documents
  for each row execute function app.guard_document_version();

create or replace function app.track_document_versions() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.previous_version_id is null then
    return null;
  end if;
  if tg_op = 'INSERT' or (old.removed_at is not null and new.removed_at is null) then
    update public.documents set superseded_at = now(), superseded_by_id = new.id
     where id = new.previous_version_id and superseded_at is null;
  elsif old.removed_at is null and new.removed_at is not null then
    -- Removing the newest version brings the previous one back.
    update public.documents set superseded_at = null, superseded_by_id = null
     where id = new.previous_version_id and superseded_by_id = new.id;
  end if;
  return null;
end $$;

create trigger documents_track_versions after insert or update of removed_at on public.documents
  for each row execute function app.track_document_versions();

-- -----------------------------------------------------------------------------
-- 3. Shared-cost allocation
-- -----------------------------------------------------------------------------
create or replace function app.allocate_shared_cost(
  p_vehicles uuid[], p_method text, p_category text, p_description text, p_partner uuid,
  p_currency text, p_rate numeric, p_amount numeric, p_incurred_on date, p_is_estimate boolean
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_group   uuid := gen_random_uuid();
  v_weights numeric[];
  v_total_w numeric;
  v_alloc   numeric;
  v_running numeric := 0;
  v_n       int := coalesce(array_length(p_vehicles, 1), 0);
  v_desc    text;
  i         int;
begin
  perform app.require_perm('costs.manage');
  if v_n < 2 then
    perform app.fail('Select at least two vehicles to allocate a shared cost');
  end if;
  if array_position(p_vehicles, null) is not null
     or (select count(distinct v) from unnest(p_vehicles) v) <> v_n then
    perform app.fail('Each vehicle can only be selected once');
  end if;
  if p_amount is null or p_amount <= 0 then
    perform app.fail('The shared amount must be greater than zero');
  end if;
  if p_method not in ('equal', 'by_purchase_price') then
    perform app.fail('Unknown allocation method');
  end if;
  if p_method = 'equal' then
    select array_agg(1::numeric) into v_weights from generate_series(1, v_n);
  else
    select array_agg(coalesce((select sum(c.amount_bdt) from public.vehicle_costs c
                               where c.vehicle_id = v and c.category = 'purchase_price' and c.status = 'active'), 0)
                     order by ord)
      into v_weights
      from unnest(p_vehicles) with ordinality as t(v, ord);
  end if;
  select sum(w) into v_total_w from unnest(v_weights) w;
  if v_total_w is null or v_total_w = 0 then
    perform app.fail('Purchase prices are missing for the selected vehicles; use equal allocation');
  end if;
  v_desc := concat_ws(' — ', nullif(trim(p_description), ''),
                      'shared across ' || v_n || ' vehicles, '
                      || case p_method when 'equal' then 'split equally' else 'split by purchase price' end);
  for i in 1 .. v_n loop
    if i < v_n then
      v_alloc := round(p_amount * v_weights[i] / v_total_w, 2);
    else
      v_alloc := p_amount - v_running;  -- last vehicle absorbs rounding
    end if;
    v_running := v_running + v_alloc;
    if v_alloc = 0 then
      perform app.fail('The amount is too small to split across the selected vehicles');
    end if;
    insert into public.vehicle_costs (vehicle_id, category, description, partner_id, currency, exchange_rate,
      amount, is_estimate, incurred_on, source_type, allocation_group_id)
    values (p_vehicles[i], p_category, v_desc, p_partner,
      p_currency, p_rate, v_alloc, coalesce(p_is_estimate, false), p_incurred_on, 'allocation', v_group);
  end loop;
  perform audit.log_event('workflow', 'cost_allocation.created', 'vehicle_costs', v_group::text,
    jsonb_build_object('vehicles', v_n, 'method', p_method, 'category', p_category,
                       'currency', p_currency, 'amount', p_amount));
  return v_group;
end $$;

-- Void every active line of an allocation (e.g. a duplicated freight bill).
create or replace function app.void_cost_allocation(p_group uuid, p_reason text) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_n int;
begin
  perform app.require_perm('costs.void');
  if coalesce(trim(p_reason), '') = '' then
    perform app.fail('A reason is required to void an allocation');
  end if;
  update public.vehicle_costs
     set status = 'void', void_reason = trim(p_reason), voided_at = now(), voided_by = app.me()
   where allocation_group_id = p_group and status = 'active';
  get diagnostics v_n = row_count;
  if v_n = 0 then
    perform app.fail('Allocation not found or already void');
  end if;
  perform audit.log_event('workflow', 'cost_allocation.voided', 'vehicle_costs', p_group::text,
    jsonb_build_object('lines', v_n, 'reason', trim(p_reason)));
  return v_n;
end $$;

grant execute on function app.void_cost_allocation(uuid, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Shared rate limiting (fixed window). Called only by the server's system
--    connection; neither website visitors nor employees can read or call it.
-- -----------------------------------------------------------------------------
create table app.rate_limit_buckets (
  key          text primary key check (length(key) between 1 and 300),
  window_start timestamptz not null default now(),
  hits         int not null default 0 check (hits >= 0)
);
alter table app.rate_limit_buckets enable row level security;
revoke all on app.rate_limit_buckets from public, anon, authenticated;

-- Returns 0 when the request is allowed, otherwise the seconds until the
-- current window ends.
create or replace function app.rate_limit_hit(p_key text, p_limit int, p_window_seconds int) returns int
language plpgsql set search_path = '' as $$
declare
  v_window interval := make_interval(secs => p_window_seconds);
  v_row    app.rate_limit_buckets;
begin
  insert into app.rate_limit_buckets as b (key, window_start, hits) values (p_key, now(), 1)
  on conflict (key) do update
    set window_start = case when b.window_start <= now() - v_window then now() else b.window_start end,
        hits         = case when b.window_start <= now() - v_window then 1 else b.hits + 1 end
  returning * into v_row;
  if v_row.hits <= p_limit then
    return 0;
  end if;
  return greatest(1, ceil(extract(epoch from (v_row.window_start + v_window - now())))::int);
end $$;

create or replace function app.purge_rate_limits() returns int
language plpgsql set search_path = '' as $$
declare
  v_n int;
begin
  delete from app.rate_limit_buckets where window_start < now() - interval '1 day';
  get diagnostics v_n = row_count;
  return v_n;
end $$;

revoke all on function app.rate_limit_hit(text, int, int), app.purge_rate_limits() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 5. Public showroom
-- -----------------------------------------------------------------------------
-- One published vehicle, with exactly the catalogue's whitelist of fields.
create or replace function app.public_vehicle(p_stock_no text) returns table (
  stock_no text, title text, brand text, model text, variant text, model_year smallint,
  body_type text, fuel_type text, transmission text, drivetrain text, engine_cc int, mileage_km int,
  seats smallint, exterior_color text, interior_color text, condition text, auction_grade text,
  listing_status text, price numeric, price_on_request boolean, description text,
  features text[], image_ids uuid[]
)
language sql stable security definer set search_path = '' as $$
  with listed as (
    select v.*, b.name as brand_name, m.name as model_name,
           app.public_listing_status(v.status) as listing_status
    from public.vehicles v
    join public.vehicle_brands b on b.id = v.brand_id
    join public.vehicle_models m on m.id = v.model_id
    where v.is_public and v.stock_no = upper(trim(p_stock_no))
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
               order by i.is_primary desc, i.sort_order limit 12)
  from listed l
  left join public.lookups lb on lb.category = 'body_type' and lb.code = l.body_type
  left join public.lookups lf on lf.category = 'fuel_type' and lf.code = l.fuel_type
  left join public.lookups lt on lt.category = 'transmission' and lt.code = l.transmission
  left join public.lookups ld on ld.category = 'drivetrain' and ld.code = l.drivetrain
  left join public.lookups lc on lc.category = 'vehicle_condition' and lc.code = l.condition
  where l.listing_status <> 'hidden'
$$;

-- Filter options for the showroom: only values that have listed vehicles.
create or replace function app.public_catalogue_facets() returns table (kind text, value text, label text, vehicles bigint)
language sql stable security definer set search_path = '' as $$
  with listed as (
    select v.body_type, v.fuel_type, b.name as brand
    from public.vehicles v join public.vehicle_brands b on b.id = v.brand_id
    where v.is_public and app.public_listing_status(v.status) <> 'hidden'
  )
  select * from (
    select 'brand'::text, brand, brand, count(*) from listed group by brand
    union all
    select 'body_type', l.body_type, coalesce(lk.label, l.body_type), count(*)
      from listed l left join public.lookups lk on lk.category = 'body_type' and lk.code = l.body_type
     where l.body_type is not null group by l.body_type, lk.label
    union all
    select 'fuel_type', l.fuel_type, coalesce(lk.label, l.fuel_type), count(*)
      from listed l left join public.lookups lk on lk.category = 'fuel_type' and lk.code = l.fuel_type
     where l.fuel_type is not null group by l.fuel_type, lk.label
  ) f(kind, value, label, vehicles)
  order by kind, label
$$;

-- Contact details for the public website. Never internal settings or terms.
create or replace function app.public_company_profile() returns table (
  company_name text, slogan text, address text, phone text, whatsapp_number text,
  email text, website text, opening_hours text, details_verified boolean
)
language sql stable security definer set search_path = '' as $$
  select company_name, company_slogan, address, phone, whatsapp_number, email, website, opening_hours, details_verified
  from public.company_settings where id
$$;

grant execute on function app.public_vehicle(text), app.public_catalogue_facets(), app.public_company_profile()
  to anon, authenticated;
