-- =============================================================================
-- OVI DRIVE — Migration 0600: Workflow functions
-- -----------------------------------------------------------------------------
-- Every multi-step business operation runs inside one of these functions so
-- that it is atomic, permission-checked in the database, and audited —
-- regardless of which client calls it. They are SECURITY DEFINER (they bypass
-- RLS), therefore each one performs its own explicit authorisation checks.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Access helpers
-- -----------------------------------------------------------------------------
create or replace function app.can_access_customer(p_customer uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.has_perm('crm.view_all')
      or exists (
        select 1 from public.customers c
        where c.id = p_customer
          and (c.assigned_employee_id = app.me() or c.created_by = app.me())
      )
      or exists (
        select 1 from public.leads l
        where l.customer_id = p_customer and l.assigned_employee_id = app.me()
      )
$$;

create or replace function app.can_access_lead(p_lead uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.has_perm('crm.view_all')
      or exists (
        select 1 from public.leads l
        where l.id = p_lead and (l.assigned_employee_id = app.me() or l.created_by = app.me())
      )
$$;

-- A salesperson owns a deal record if it is assigned to or created by them.
create or replace function app.owns_deal(p_employee uuid, p_created_by uuid) returns boolean
language sql stable set search_path = '' as $$
  select app.me() is not null and (p_employee = app.me() or p_created_by = app.me())
$$;

-- Internal: change a vehicle's status and record history. Not granted to users.
create or replace function app._set_vehicle_status(
  p_vehicle uuid, p_to text, p_source text, p_remarks text
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_from text;
begin
  select status into v_from from public.vehicles where id = p_vehicle for update;
  if not found then
    perform app.fail('Vehicle not found');
  end if;
  if v_from = p_to then
    return;
  end if;
  perform set_config('app.status_change', 'on', true);
  update public.vehicles set status = p_to, last_activity_at = now() where id = p_vehicle;
  perform set_config('app.status_change', 'off', true);
  insert into public.vehicle_status_history (vehicle_id, from_status, to_status, changed_by, source, remarks)
  values (p_vehicle, v_from, p_to, app.me(), p_source, p_remarks);
end $$;

-- Internal: set a lead's stage from a workflow (allows the system-only "won").
create or replace function app._set_lead_stage(p_lead uuid, p_stage text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_lead is null then
    return;
  end if;
  perform set_config('app.status_change', 'on', true);
  update public.leads set stage = p_stage
  where id = p_lead
    and stage is distinct from p_stage
    and (select outcome from public.lead_stages where code = public.leads.stage) = 'open';
  perform set_config('app.status_change', 'off', true);
end $$;

-- Internal: open an approval request and notify approvers.
create or replace function app._request_approval(
  p_type text, p_table text, p_entity uuid, p_summary text, p_amount numeric,
  p_permission text, p_link text, p_details jsonb default '{}'::jsonb
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  insert into public.approval_requests (request_type, entity_table, entity_id, summary, amount,
                                        details, required_permission, requested_by)
  values (p_type, p_table, p_entity, p_summary, p_amount, p_details, p_permission, app.me())
  returning id into v_id;
  perform app.notify_permission_holders(p_permission, 'approval_requested',
    'Approval needed: ' || p_summary, null, '/approvals', 'approval_requests', v_id, app.me());
  return v_id;
end $$;

create or replace function app._cancel_pending_approvals(p_table text, p_entity uuid) returns void
language sql security definer set search_path = '' as $$
  update public.approval_requests
     set status = 'cancelled', decision_notes = coalesce(decision_notes, 'Superseded by a later action')
   where entity_table = p_table and entity_id = p_entity and status = 'pending';
$$;

-- =============================================================================
-- Vehicle status
-- =============================================================================
create or replace function app.change_vehicle_status(
  p_vehicle uuid, p_to text, p_remarks text default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_from     text;
  v_target   public.vehicle_statuses;
begin
  perform app.require_perm('inventory.change_status');
  select status into v_from from public.vehicles where id = p_vehicle;
  if not found then
    perform app.fail('Vehicle not found');
  end if;
  select * into v_target from public.vehicle_statuses where code = p_to and is_active;
  if not found then
    perform app.fail('Unknown or inactive status: ' || p_to);
  end if;
  if v_target.workflow_only then
    perform app.fail(v_target.label || ' is set automatically by the reservation, sale or delivery workflow');
  end if;
  if not exists (select 1 from public.vehicle_status_transitions where from_status = v_from and to_status = p_to) then
    perform app.fail(format('A vehicle cannot move from %s to %s',
      (select label from public.vehicle_statuses where code = v_from), v_target.label));
  end if;
  if p_to = 'archived' then
    perform app.require_perm('inventory.archive');
  end if;
  perform app._set_vehicle_status(p_vehicle, p_to, 'manual', nullif(trim(p_remarks), ''));
  perform audit.log_event('workflow', 'vehicle.status_changed', 'vehicles', p_vehicle::text,
    jsonb_build_object('remarks', p_remarks), jsonb_build_object('status', v_from), jsonb_build_object('status', p_to));
end $$;

-- Pricing and website publication require dedicated permissions.
create or replace function app.guard_vehicle_commercial() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    return new;  -- system / migration context
  end if;
  -- Without inventory.edit, only the commercial fields may change. Columns
  -- maintained by triggers/workflows and generated columns are excluded.
  if tg_op = 'UPDATE' and current_user = 'authenticated' and not app.has_perm('inventory.edit') and
     (to_jsonb(new) - array['listed_price', 'price_on_request', 'is_public', 'public_title', 'public_description',
                            'updated_at', 'updated_by', 'last_activity_at', 'status', 'status_changed_at',
                            'fuel_type_cat', 'transmission_cat', 'drivetrain_cat', 'body_type_cat', 'condition_cat'])
     is distinct from
     (to_jsonb(old) - array['listed_price', 'price_on_request', 'is_public', 'public_title', 'public_description',
                            'updated_at', 'updated_by', 'last_activity_at', 'status', 'status_changed_at',
                            'fuel_type_cat', 'transmission_cat', 'drivetrain_cat', 'body_type_cat', 'condition_cat']) then
    perform app.require_perm('inventory.edit');
  end if;
  if (tg_op = 'INSERT' and new.listed_price is not null) or
     (tg_op = 'UPDATE' and (new.listed_price is distinct from old.listed_price
                            or new.price_on_request is distinct from old.price_on_request)) then
    perform app.require_perm('inventory.pricing');
  end if;
  if (tg_op = 'INSERT' and new.is_public) or
     (tg_op = 'UPDATE' and (new.is_public is distinct from old.is_public
                            or new.public_title is distinct from old.public_title
                            or new.public_description is distinct from old.public_description)) then
    perform app.require_perm('inventory.publish');
  end if;
  if new.is_public and new.status not in (select code from public.vehicle_statuses where stage in ('stock', 'committed', 'closed')) then
    perform app.fail('Only vehicles that have been received can be published to the website');
  end if;
  return new;
end $$;
create trigger vehicles_guard_commercial before insert or update on public.vehicles
  for each row execute function app.guard_vehicle_commercial();

-- Any CRM or sales activity on a vehicle counts as "attention".
create or replace function app.touch_vehicle_activity() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.vehicle_id is not null then
    update public.vehicles set last_activity_at = now() where id = new.vehicle_id;
  end if;
  return null;
end $$;
create trigger leads_touch_vehicle after insert or update of vehicle_id on public.leads
  for each row execute function app.touch_vehicle_activity();
create trigger quotations_touch_vehicle after insert on public.quotations
  for each row execute function app.touch_vehicle_activity();
create trigger appointments_touch_vehicle after insert on public.appointments
  for each row execute function app.touch_vehicle_activity();

-- =============================================================================
-- Quotations
-- =============================================================================
create or replace function app.create_quotation(
  p_customer uuid, p_vehicle uuid, p_lead uuid, p_quoted_price numeric,
  p_discount numeric, p_fees jsonb, p_valid_until date, p_terms text, p_notes text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id       uuid;
  v_vehicle  record;
  v_policy   public.business_policies;
begin
  perform app.require_perm('sales.quotations.manage');
  if not app.can_access_customer(p_customer) then
    perform app.fail('You do not have access to this customer');
  end if;
  if p_lead is not null and not exists (select 1 from public.leads where id = p_lead and customer_id = p_customer) then
    perform app.fail('The lead does not belong to this customer');
  end if;
  select v.*, b.name as brand_name, m.name as model_name, s.stage as status_stage
    into v_vehicle
    from public.vehicles v
    join public.vehicle_brands b on b.id = v.brand_id
    join public.vehicle_models m on m.id = v.model_id
    join public.vehicle_statuses s on s.code = v.status
   where v.id = p_vehicle;
  if not found then
    perform app.fail('Vehicle not found');
  end if;
  if v_vehicle.status_stage = 'closed' then
    perform app.fail('This vehicle has already been sold or archived');
  end if;
  select * into v_policy from public.business_policies where id;

  insert into public.quotations (quotation_no, customer_id, lead_id, vehicle_id, employee_id,
    list_price, quoted_price, discount_amount, fees, valid_until, terms, notes, vehicle_snapshot)
  values (app.next_number('QT'), p_customer, p_lead, p_vehicle, app.me(),
    v_vehicle.listed_price, p_quoted_price, coalesce(p_discount, 0), coalesce(p_fees, '[]'::jsonb),
    coalesce(p_valid_until, app.today() + coalesce(v_policy.quotation_validity_days, 7)),
    coalesce(p_terms, (select quotation_terms from public.company_settings where id)), p_notes,
    jsonb_build_object(
      'stock_no', v_vehicle.stock_no, 'brand', v_vehicle.brand_name, 'model', v_vehicle.model_name,
      'variant', v_vehicle.variant, 'model_year', v_vehicle.model_year,
      'chassis_no', v_vehicle.chassis_no, 'exterior_color', v_vehicle.exterior_color,
      'interior_color', v_vehicle.interior_color, 'engine_cc', v_vehicle.engine_cc,
      'fuel_type', v_vehicle.fuel_type, 'transmission', v_vehicle.transmission,
      'mileage_km', v_vehicle.mileage_km, 'condition', v_vehicle.condition,
      'auction_grade', v_vehicle.auction_grade))
  returning id into v_id;
  return v_id;
end $$;

-- Draft → Approved (discount within auto-approve limit) or Pending approval.
create or replace function app.submit_quotation(p_quotation uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_q       public.quotations;
  v_policy  public.business_policies;
begin
  perform app.require_perm('sales.quotations.manage');
  select * into v_q from public.quotations where id = p_quotation for update;
  if not found or not (app.has_perm('sales.view_all') or app.owns_deal(v_q.employee_id, v_q.created_by)) then
    perform app.fail('Quotation not found');
  end if;
  if v_q.status <> 'draft' then
    perform app.fail('Only draft quotations can be submitted');
  end if;
  select * into v_policy from public.business_policies where id;

  if v_q.discount_amount = 0 or v_q.discount_pct <= v_policy.discount_auto_approve_pct then
    update public.quotations set status = 'approved', discount_approved = true where id = p_quotation;
    return 'approved';
  end if;

  update public.quotations set status = 'pending_approval' where id = p_quotation;
  perform app._request_approval('discount', 'quotations', p_quotation,
    format('Discount of %s%% on quotation %s rev %s', round(v_q.discount_pct, 2), v_q.quotation_no, v_q.revision),
    v_q.discount_amount, 'sales.discount.approve', '/sales/quotations/' || p_quotation,
    jsonb_build_object('discount_pct', v_q.discount_pct, 'quoted_price', v_q.quoted_price));
  return 'pending_approval';
end $$;

create or replace function app.mark_quotation_sent(p_quotation uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_q public.quotations;
begin
  perform app.require_perm('sales.quotations.manage');
  select * into v_q from public.quotations where id = p_quotation for update;
  if not found or not (app.has_perm('sales.view_all') or app.owns_deal(v_q.employee_id, v_q.created_by)) then
    perform app.fail('Quotation not found');
  end if;
  if v_q.status <> 'approved' then
    perform app.fail('Only approved quotations can be marked as sent');
  end if;
  update public.quotations set status = 'sent', sent_at = now() where id = p_quotation;
  perform app._set_lead_stage(v_q.lead_id, 'quotation_sent');
end $$;

-- Creates a new draft revision; the original becomes superseded.
create or replace function app.revise_quotation(p_quotation uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_q   public.quotations;
  v_id  uuid;
begin
  perform app.require_perm('sales.quotations.manage');
  select * into v_q from public.quotations where id = p_quotation for update;
  if not found or not (app.has_perm('sales.view_all') or app.owns_deal(v_q.employee_id, v_q.created_by)) then
    perform app.fail('Quotation not found');
  end if;
  if v_q.status not in ('pending_approval', 'approved', 'sent', 'rejected', 'expired') then
    perform app.fail('This quotation cannot be revised in its current status');
  end if;
  if exists (select 1 from public.quotations where quotation_no = v_q.quotation_no and revision > v_q.revision) then
    perform app.fail('A newer revision of this quotation already exists');
  end if;
  perform app._cancel_pending_approvals('quotations', p_quotation);
  update public.quotations set status = 'superseded' where id = p_quotation;
  insert into public.quotations (quotation_no, revision, previous_id, customer_id, lead_id, vehicle_id,
    employee_id, list_price, quoted_price, discount_amount, fees, valid_until, terms, notes, vehicle_snapshot)
  values (v_q.quotation_no, v_q.revision + 1, v_q.id, v_q.customer_id, v_q.lead_id, v_q.vehicle_id,
    coalesce(app.me(), v_q.employee_id), v_q.list_price, v_q.quoted_price, v_q.discount_amount, v_q.fees,
    greatest(v_q.valid_until, app.today() + coalesce((select quotation_validity_days from public.business_policies where id), 7)),
    v_q.terms, v_q.notes, v_q.vehicle_snapshot)
  returning id into v_id;
  return v_id;
end $$;

-- =============================================================================
-- Reservations
-- =============================================================================
create or replace function app.create_reservation(
  p_vehicle uuid, p_customer uuid, p_lead uuid, p_quotation uuid,
  p_expires_at timestamptz, p_deposit numeric, p_refundable boolean, p_conditions text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id        uuid;
  v_vehicle   record;
  v_policy    public.business_policies;
  v_expires   timestamptz;
  v_needs_ok  boolean;
begin
  perform app.require_perm('sales.reservations.manage');
  if not app.can_access_customer(p_customer) then
    perform app.fail('You do not have access to this customer');
  end if;
  select v.id, v.stock_no, v.status, v.listed_price, s.is_sellable, s.label as status_label
    into v_vehicle
    from public.vehicles v join public.vehicle_statuses s on s.code = v.status
   where v.id = p_vehicle
   for update of v;
  if not found then
    perform app.fail('Vehicle not found');
  end if;
  if not v_vehicle.is_sellable then
    perform app.fail(format('Vehicle %s is %s and cannot be reserved', v_vehicle.stock_no, v_vehicle.status_label));
  end if;
  if p_refundable is null then
    perform app.fail('Specify whether the booking amount is refundable');
  end if;
  if p_quotation is not null and not exists (
    select 1 from public.quotations q where q.id = p_quotation and q.vehicle_id = p_vehicle and q.customer_id = p_customer
  ) then
    perform app.fail('The quotation does not match this vehicle and customer');
  end if;

  select * into v_policy from public.business_policies where id;
  v_expires := coalesce(p_expires_at, now() + make_interval(days => v_policy.reservation_default_days));
  if v_expires <= now() then
    perform app.fail('Reservation expiry must be in the future');
  end if;
  if v_policy.reservation_min_deposit_pct is not null and v_vehicle.listed_price is not null
     and coalesce(p_deposit, 0) < round(v_vehicle.listed_price * v_policy.reservation_min_deposit_pct / 100, 2) then
    perform app.fail(format('Company policy requires a booking amount of at least %s%% of the listed price',
      v_policy.reservation_min_deposit_pct));
  end if;

  v_needs_ok := v_policy.reservation_requires_approval and not app.has_perm('sales.reservations.approve');

  insert into public.reservations (vehicle_id, customer_id, lead_id, quotation_id, employee_id, status,
    expires_at, deposit_amount, deposit_refundable, conditions, approved_by, approved_at)
  values (p_vehicle, p_customer, p_lead, p_quotation, app.me(),
    case when v_needs_ok then 'pending_approval' else 'active' end,
    v_expires, coalesce(p_deposit, 0), p_refundable, p_conditions,
    case when v_needs_ok then null else app.me() end,
    case when v_needs_ok then null else now() end)
  returning id into v_id;

  perform app._set_vehicle_status(p_vehicle, 'reserved', 'reservation',
    'Reserved under ' || (select reservation_no from public.reservations where id = v_id));
  perform app._set_lead_stage(p_lead, 'reserved');

  if v_needs_ok then
    perform app._request_approval('reservation', 'reservations', v_id,
      'Reservation of ' || v_vehicle.stock_no, p_deposit, 'sales.reservations.approve',
      '/sales/reservations/' || v_id);
  end if;
  return v_id;
end $$;

create or replace function app.cancel_reservation(p_reservation uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_r public.reservations;
begin
  perform app.require_perm('sales.reservations.manage');
  select * into v_r from public.reservations where id = p_reservation for update;
  if not found or not (app.has_perm('sales.reservations.cancel_any') or app.owns_deal(v_r.employee_id, v_r.created_by)) then
    perform app.fail('Reservation not found or you are not allowed to cancel it');
  end if;
  if v_r.status not in ('pending_approval', 'active') then
    perform app.fail('Only pending or active reservations can be cancelled');
  end if;
  if coalesce(trim(p_reason), '') = '' then
    perform app.fail('A cancellation reason is required');
  end if;
  update public.reservations
     set status = 'cancelled', closed_at = now(), closed_by = app.me(), close_reason = p_reason
   where id = p_reservation;
  perform app._cancel_pending_approvals('reservations', p_reservation);
  perform app._set_vehicle_status(v_r.vehicle_id, 'ready_for_sale', 'reservation', 'Reservation cancelled: ' || p_reason);
end $$;

-- Releases reservations past their expiry. Safe to call repeatedly (cron).
create or replace function app.expire_reservations() returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_r     record;
  v_count int := 0;
begin
  for v_r in
    select * from public.reservations
     where status in ('active', 'pending_approval') and expires_at < now()
     for update skip locked
  loop
    update public.reservations set status = 'expired', closed_at = now(), close_reason = 'Reservation period ended'
     where id = v_r.id;
    perform app._cancel_pending_approvals('reservations', v_r.id);
    perform app._set_vehicle_status(v_r.vehicle_id, 'ready_for_sale', 'system',
      'Reservation ' || v_r.reservation_no || ' expired');
    perform app.notify(v_r.employee_id, 'reservation_expired', 'Reservation ' || v_r.reservation_no || ' expired',
      'The vehicle has been released back to available stock.', '/sales/reservations/' || v_r.id,
      'reservations', v_r.id, 'high');
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

-- =============================================================================
-- Sales & delivery
-- =============================================================================
create or replace function app.complete_sale(
  p_quotation uuid, p_sale_date date, p_payment_due date, p_notes text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_q        public.quotations;
  v_policy   public.business_policies;
  v_vehicle  record;
  v_res      public.reservations;
  v_id       uuid;
begin
  perform app.require_perm('sales.complete');
  select * into v_q from public.quotations where id = p_quotation for update;
  if not found or not (app.has_perm('sales.view_all') or app.owns_deal(v_q.employee_id, v_q.created_by)) then
    perform app.fail('Quotation not found');
  end if;
  if v_q.status not in ('approved', 'sent', 'accepted') then
    perform app.fail('A sale requires an approved quotation');
  end if;
  select * into v_policy from public.business_policies where id;
  if v_q.discount_amount > 0 and not v_q.discount_approved and v_q.discount_pct > v_policy.discount_auto_approve_pct then
    perform app.fail('The discount on this quotation has not been approved');
  end if;

  select v.id, v.stock_no, v.status, s.is_sellable into v_vehicle
    from public.vehicles v join public.vehicle_statuses s on s.code = v.status
   where v.id = v_q.vehicle_id for update of v;

  select * into v_res from public.reservations
   where vehicle_id = v_q.vehicle_id and status in ('pending_approval', 'active') for update;
  if found then
    if v_res.customer_id <> v_q.customer_id then
      perform app.fail('This vehicle is reserved for another customer');
    end if;
    if v_res.status = 'pending_approval' then
      perform app.fail('The reservation for this vehicle is still awaiting approval');
    end if;
  elsif not v_vehicle.is_sellable then
    perform app.fail(format('Vehicle %s is not available for sale', v_vehicle.stock_no));
  end if;

  insert into public.sales (vehicle_id, customer_id, lead_id, quotation_id, reservation_id, employee_id,
    sale_date, vehicle_price, discount_amount, fees_total, payment_due_date, notes)
  values (v_q.vehicle_id, v_q.customer_id, v_q.lead_id, v_q.id, v_res.id, coalesce(v_q.employee_id, app.me()),
    coalesce(p_sale_date, app.today()), v_q.quoted_price, v_q.discount_amount, v_q.fees_total,
    coalesce(p_payment_due, coalesce(p_sale_date, app.today()) + v_policy.payment_due_days_default), p_notes)
  returning id into v_id;

  if v_res.id is not null then
    update public.reservations set status = 'converted', closed_at = now(), closed_by = app.me(),
      close_reason = 'Converted to sale' where id = v_res.id;
  end if;
  update public.quotations set status = 'accepted', accepted_at = now() where id = v_q.id;
  perform app._set_vehicle_status(v_q.vehicle_id, 'sold', 'sale',
    'Sold under ' || (select sale_no from public.sales where id = v_id));
  perform app._set_lead_stage(v_q.lead_id, 'won');
  perform app.notify_permission_holders('finance.payments.record', 'sale_completed',
    'Sale completed: ' || v_vehicle.stock_no, 'Record and verify customer payments for this sale.',
    '/sales/deals/' || v_id, 'sales', v_id, app.me());
  return v_id;
end $$;

-- Outstanding balance on a sale = total − confirmed customer payments
-- (including converted reservation deposits) + confirmed refunds paid out.
create or replace function app.sale_outstanding(p_sale uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select s.total_amount
       - coalesce((select sum(p.amount_bdt) from public.payments p
                   where p.status = 'confirmed' and p.direction = 'in'
                     and (p.sale_id = s.id or (s.reservation_id is not null and p.reservation_id = s.reservation_id))), 0)
       + coalesce((select sum(p.amount_bdt) from public.payments p
                   join public.refunds r on r.id = p.refund_id
                   where p.status = 'confirmed' and p.direction = 'out'
                     and (r.sale_id = s.id or (s.reservation_id is not null and r.reservation_id = s.reservation_id))), 0)
  from public.sales s where s.id = p_sale
$$;

create or replace function app.record_delivery(
  p_sale uuid, p_inspection_done boolean, p_vehicle_cleaned boolean, p_keys int,
  p_accessories text, p_documents text[], p_acknowledged boolean, p_acknowledged_by text,
  p_override_reason text, p_notes text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_sale        public.sales;
  v_outstanding numeric;
  v_id          uuid;
begin
  perform app.require_perm('sales.deliver');
  select * into v_sale from public.sales where id = p_sale for update;
  if not found then
    perform app.fail('Sale not found');
  end if;
  if v_sale.status <> 'pending_delivery' then
    perform app.fail('This sale is not awaiting delivery');
  end if;
  if not coalesce(p_acknowledged, false) or coalesce(trim(p_acknowledged_by), '') = '' then
    perform app.fail('Customer acknowledgement (with the receiving person''s name) is required');
  end if;
  v_outstanding := app.sale_outstanding(p_sale);
  if v_outstanding > 0 then
    if not (select allow_delivery_with_balance from public.business_policies where id) then
      perform app.fail(format('Outstanding balance of BDT %s must be cleared before delivery', v_outstanding));
    end if;
    perform app.require_perm('sales.deliver_with_balance');
    if coalesce(trim(p_override_reason), '') = '' then
      perform app.fail('A reason is required to deliver with an outstanding balance');
    end if;
  end if;

  insert into public.deliveries (sale_id, delivered_by, inspection_done, vehicle_cleaned, keys_handed,
    accessories, documents_handed, customer_acknowledged, acknowledged_by_name,
    outstanding_at_delivery, balance_override_reason, notes)
  values (p_sale, app.me(), coalesce(p_inspection_done, false), coalesce(p_vehicle_cleaned, false),
    coalesce(p_keys, 0), p_accessories, coalesce(p_documents, '{}'), true, p_acknowledged_by,
    greatest(v_outstanding, 0), nullif(trim(p_override_reason), ''), p_notes)
  returning id into v_id;
  update public.sales set status = 'delivered' where id = p_sale;
  perform app._set_vehicle_status(v_sale.vehicle_id, 'delivered', 'delivery',
    'Delivered under ' || (select delivery_no from public.deliveries where id = v_id));
  return v_id;
end $$;

create or replace function app.request_sale_cancellation(p_sale uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_sale public.sales;
begin
  perform app.require_perm('sales.complete');
  select * into v_sale from public.sales where id = p_sale;
  if not found or not (app.has_perm('sales.view_all') or app.owns_deal(v_sale.employee_id, v_sale.created_by)) then
    perform app.fail('Sale not found');
  end if;
  if v_sale.status <> 'pending_delivery' then
    perform app.fail('Only sales awaiting delivery can be cancelled');
  end if;
  if coalesce(trim(p_reason), '') = '' then
    perform app.fail('A cancellation reason is required');
  end if;
  return app._request_approval('sale_cancellation', 'sales', p_sale, 'Cancel sale ' || v_sale.sale_no,
    v_sale.total_amount, 'sales.cancel', '/sales/deals/' || p_sale, jsonb_build_object('reason', p_reason));
end $$;

-- =============================================================================
-- Payments & refunds
-- =============================================================================

-- Validates links and prevents over-collection / over-payment on insert.
create or replace function app.validate_payment() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_customer   uuid;
  v_balance    numeric;
  v_refund     public.refunds;
  v_bill       public.supplier_bills;
  v_expense    public.expenses;
begin
  new.recorded_by := app.me();
  new.status := 'pending_verification';
  new.confirmed_by := null;
  new.confirmed_at := null;

  if new.payment_type = 'customer_payment' then
    select customer_id into v_customer from public.sales where id = new.sale_id and status <> 'cancelled';
    if v_customer is null or v_customer <> new.customer_id then
      perform app.fail('Payment customer does not match the sale');
    end if;
    v_balance := app.sale_outstanding(new.sale_id)
      - coalesce((select sum(amount_bdt) from public.payments
                  where sale_id = new.sale_id and status = 'pending_verification'), 0);
    if round(new.amount * new.exchange_rate, 2) > v_balance then
      perform app.fail(format('Payment exceeds the outstanding balance (BDT %s including unverified payments)', greatest(v_balance, 0)));
    end if;
  elsif new.payment_type = 'reservation_deposit' then
    select customer_id into v_customer from public.reservations
     where id = new.reservation_id and status in ('pending_approval', 'active');
    if v_customer is null or v_customer <> new.customer_id then
      perform app.fail('Deposits can only be recorded against a live reservation for the same customer');
    end if;
  elsif new.payment_type = 'refund' then
    select * into v_refund from public.refunds where id = new.refund_id;
    if v_refund.status <> 'approved' then
      perform app.fail('Refunds can only be paid after approval');
    end if;
    if v_refund.customer_id <> new.customer_id then
      perform app.fail('Refund customer mismatch');
    end if;
    if round(new.amount * new.exchange_rate, 2) + coalesce((select sum(amount_bdt) from public.payments
         where refund_id = new.refund_id and status <> 'void'), 0) > v_refund.amount then
      perform app.fail('Refund payments cannot exceed the approved refund amount');
    end if;
  elsif new.payment_type = 'supplier_payment' then
    select * into v_bill from public.supplier_bills where id = new.supplier_bill_id;
    if v_bill.status <> 'open' then
      perform app.fail('Payments can only be made against an open supplier bill');
    end if;
    new.partner_id := v_bill.supplier_id;
    if round(new.amount * new.exchange_rate, 2) + coalesce((select sum(amount_bdt) from public.payments
         where supplier_bill_id = new.supplier_bill_id and status <> 'void'), 0) > v_bill.amount_bdt then
      perform app.fail('Payment exceeds the outstanding bill amount');
    end if;
  elsif new.payment_type = 'expense_payment' then
    select * into v_expense from public.expenses where id = new.expense_id;
    if v_expense.status <> 'approved' then
      perform app.fail('Only approved expenses can be paid');
    end if;
  end if;
  return new;
end $$;
create trigger payments_validate before insert on public.payments
  for each row execute function app.validate_payment();

create or replace function app.confirm_payment(p_payment uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_p public.payments;
begin
  perform app.require_perm('finance.payments.confirm');
  select * into v_p from public.payments where id = p_payment for update;
  if not found then
    perform app.fail('Payment not found');
  end if;
  if v_p.status <> 'pending_verification' then
    perform app.fail('Only unverified payments can be confirmed');
  end if;
  update public.payments set status = 'confirmed', confirmed_by = app.me(), confirmed_at = now() where id = p_payment;
  if v_p.refund_id is not null and (
       select coalesce(sum(amount_bdt), 0) from public.payments where refund_id = v_p.refund_id and status = 'confirmed'
     ) >= (select amount from public.refunds where id = v_p.refund_id) then
    update public.refunds set status = 'paid' where id = v_p.refund_id;
  end if;
  perform app.notify(coalesce(
      (select employee_id from public.sales where id = v_p.sale_id),
      (select employee_id from public.reservations where id = v_p.reservation_id)),
    'payment_received', 'Payment ' || v_p.payment_no || ' confirmed', null,
    '/finance/payments', 'payments', v_p.id);
end $$;

-- Unverified entries can be rejected directly; confirmed payments need an
-- approved void request (separation of duties).
create or replace function app.void_payment(p_payment uuid, p_reason text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_p public.payments;
begin
  select * into v_p from public.payments where id = p_payment for update;
  if not found then
    perform app.fail('Payment not found');
  end if;
  if coalesce(trim(p_reason), '') = '' then
    perform app.fail('A reason is required to void a payment');
  end if;
  if v_p.status = 'void' then
    perform app.fail('Payment is already void');
  end if;
  if v_p.status = 'pending_verification' then
    perform app.require_perm('finance.payments.confirm');
    update public.payments set status = 'void', void_reason = p_reason, voided_by = app.me(), voided_at = now()
     where id = p_payment;
    return 'void';
  end if;
  perform app.require_perm('finance.payments.record');
  perform app._request_approval('payment_void', 'payments', p_payment,
    'Void confirmed payment ' || v_p.payment_no, v_p.amount_bdt, 'finance.payments.void',
    '/finance/payments', jsonb_build_object('reason', p_reason));
  return 'pending_approval';
end $$;

create or replace function app.request_refund(
  p_reservation uuid, p_sale uuid, p_amount numeric, p_reason text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_customer  uuid;
  v_paid      numeric;
  v_refunded  numeric;
  v_id        uuid;
begin
  perform app.require_perm('finance.refunds.request');
  if (p_reservation is null) = (p_sale is null) then
    perform app.fail('A refund must relate to exactly one reservation or sale');
  end if;
  if p_reservation is not null then
    select customer_id into v_customer from public.reservations where id = p_reservation;
    select coalesce(sum(amount_bdt), 0) into v_paid from public.payments
     where reservation_id = p_reservation and status = 'confirmed' and direction = 'in';
  else
    select customer_id into v_customer from public.sales where id = p_sale;
    select coalesce(sum(p.amount_bdt), 0) into v_paid from public.payments p
      join public.sales s on s.id = p_sale
     where p.status = 'confirmed' and p.direction = 'in'
       and (p.sale_id = s.id or (s.reservation_id is not null and p.reservation_id = s.reservation_id));
  end if;
  if v_customer is null then
    perform app.fail('Related reservation or sale not found');
  end if;
  select coalesce(sum(amount), 0) into v_refunded from public.refunds
   where status in ('requested', 'approved', 'paid')
     and (reservation_id = p_reservation or sale_id = p_sale);
  if p_amount > v_paid - v_refunded then
    perform app.fail(format('Refund exceeds confirmed payments available for refund (BDT %s)', greatest(v_paid - v_refunded, 0)));
  end if;
  insert into public.refunds (customer_id, reservation_id, sale_id, amount, reason, requested_by)
  values (v_customer, p_reservation, p_sale, p_amount, p_reason, app.me())
  returning id into v_id;
  perform app._request_approval('refund', 'refunds', v_id,
    'Refund ' || (select refund_no from public.refunds where id = v_id), p_amount,
    'finance.refunds.approve', '/finance/refunds');
  return v_id;
end $$;

-- =============================================================================
-- Expenses
-- =============================================================================
create or replace function app.expense_on_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_threshold numeric;
begin
  select expense_approval_threshold into v_threshold from public.business_policies where id;
  new.employee_id := coalesce(new.employee_id, app.me());
  if v_threshold > 0 and round(new.amount * new.exchange_rate, 2) <= v_threshold then
    new.status := 'approved';
    new.approved_at := now();
  else
    new.status := 'pending_approval';
  end if;
  new.approved_by := null;
  return new;
end $$;
create trigger expenses_on_insert before insert on public.expenses
  for each row execute function app.expense_on_insert();

create or replace function app.expense_after_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'pending_approval' then
    perform app._request_approval('expense', 'expenses', new.id,
      'Expense ' || new.expense_no || ': ' || left(new.description, 60), new.amount_bdt,
      'finance.expenses.approve', '/finance/expenses');
  elsif new.status = 'approved' then
    perform app._post_expense_cost(new.id);
  end if;
  return null;
end $$;

-- Approved vehicle-related expenses become cost lines on the vehicle.
create or replace function app._post_expense_cost(p_expense uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_e public.expenses;
begin
  select * into v_e from public.expenses where id = p_expense;
  if v_e.vehicle_id is null or exists (
    select 1 from public.vehicle_costs where source_type = 'expense' and source_id = p_expense and status = 'active'
  ) then
    return;
  end if;
  insert into public.vehicle_costs (vehicle_id, category, description, partner_id, currency, exchange_rate,
    amount, incurred_on, source_type, source_id, created_by)
  values (v_e.vehicle_id, v_e.cost_category, v_e.expense_no || ': ' || v_e.description, v_e.partner_id,
    v_e.currency, v_e.exchange_rate, v_e.amount, v_e.expense_date, 'expense', v_e.id, v_e.created_by);
end $$;

create trigger expenses_after_insert after insert on public.expenses
  for each row execute function app.expense_after_insert();

-- =============================================================================
-- Purchase orders
-- =============================================================================
create or replace function app.submit_purchase_order(p_po uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_po    public.purchase_orders;
  v_total numeric;
begin
  perform app.require_perm('procurement.manage');
  select * into v_po from public.purchase_orders where id = p_po for update;
  if not found then
    perform app.fail('Purchase order not found');
  end if;
  if v_po.status not in ('draft', 'rejected') then
    perform app.fail('Only draft or rejected purchase orders can be submitted');
  end if;
  select sum(unit_price) into v_total from public.purchase_order_items where purchase_order_id = p_po;
  if v_total is null then
    perform app.fail('Add at least one vehicle to the purchase order before submitting');
  end if;
  update public.purchase_orders set status = 'pending_approval', submitted_at = now(), rejection_reason = null
   where id = p_po;
  perform app._request_approval('purchase_order', 'purchase_orders', p_po,
    format('Purchase order %s (%s %s)', v_po.po_no, v_po.currency, v_total),
    round(v_total * v_po.exchange_rate, 2), 'procurement.approve', '/procurement/purchase-orders/' || p_po);
  return 'pending_approval';
end $$;

-- =============================================================================
-- Generic approval decision
-- =============================================================================
create or replace function app.decide_approval(p_request uuid, p_approve boolean, p_notes text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_req     public.approval_requests;
  v_policy  public.business_policies;
  v_q       public.quotations;
  v_r       public.reservations;
  v_sale    public.sales;
  v_item    record;
  v_po      public.purchase_orders;
begin
  select * into v_req from public.approval_requests where id = p_request for update;
  if not found then
    perform app.fail('Approval request not found');
  end if;
  if v_req.status <> 'pending' then
    perform app.fail('This request has already been decided');
  end if;
  if v_req.requested_by = app.me() then
    perform app.fail('You cannot decide your own request');
  end if;
  if v_req.request_type = 'discount' then
    if not (app.has_perm('sales.discount.approve') or app.has_perm('sales.discount.approve_any')) then
      perform app.require_perm('sales.discount.approve');
    end if;
  else
    perform app.require_perm(v_req.required_permission);
  end if;
  if not p_approve and coalesce(trim(p_notes), '') = '' then
    perform app.fail('Please give a reason for rejecting this request');
  end if;
  select * into v_policy from public.business_policies where id;

  if v_req.request_type = 'discount' then
    select * into v_q from public.quotations where id = v_req.entity_id for update;
    if v_q.status <> 'pending_approval' then
      perform app.fail('The quotation is no longer awaiting approval');
    end if;
    if p_approve then
      if (v_policy.discount_manager_limit_pct is null or v_q.discount_pct > v_policy.discount_manager_limit_pct)
         and not app.has_perm('sales.discount.approve_any') then
        perform app.fail(format('A %s%% discount exceeds your approval limit and must be approved by an authorised manager',
          round(v_q.discount_pct, 2)));
      end if;
      update public.quotations set status = 'approved', discount_approved = true, discount_approved_by = app.me()
       where id = v_q.id;
    else
      update public.quotations set status = 'rejected' where id = v_q.id;
    end if;
    perform app.notify(v_q.employee_id, 'approval_decided',
      'Discount ' || case when p_approve then 'approved' else 'rejected' end || ' — ' || v_q.quotation_no,
      p_notes, '/sales/quotations/' || v_q.id, 'quotations', v_q.id, 'high');

  elsif v_req.request_type = 'reservation' then
    select * into v_r from public.reservations where id = v_req.entity_id for update;
    if v_r.status <> 'pending_approval' then
      perform app.fail('The reservation is no longer awaiting approval');
    end if;
    if p_approve then
      update public.reservations set status = 'active', approved_by = app.me(), approved_at = now() where id = v_r.id;
    else
      update public.reservations set status = 'rejected', closed_at = now(), closed_by = app.me(), close_reason = p_notes
       where id = v_r.id;
      perform app._set_vehicle_status(v_r.vehicle_id, 'ready_for_sale', 'reservation', 'Reservation rejected: ' || p_notes);
    end if;
    perform app.notify(v_r.employee_id, 'approval_decided',
      'Reservation ' || v_r.reservation_no || ' ' || case when p_approve then 'approved' else 'rejected' end,
      p_notes, '/sales/reservations/' || v_r.id, 'reservations', v_r.id, 'high');

  elsif v_req.request_type = 'refund' then
    update public.refunds set
      status = case when p_approve then 'approved' else 'rejected' end,
      approved_by = case when p_approve then app.me() end,
      approved_at = case when p_approve then now() end,
      rejection_reason = case when p_approve then null else p_notes end
    where id = v_req.entity_id and status = 'requested';
    if not found then
      perform app.fail('The refund is no longer awaiting approval');
    end if;

  elsif v_req.request_type = 'expense' then
    update public.expenses set
      status = case when p_approve then 'approved' else 'rejected' end,
      approved_by = case when p_approve then app.me() end,
      approved_at = case when p_approve then now() end,
      rejection_reason = case when p_approve then null else p_notes end
    where id = v_req.entity_id and status = 'pending_approval';
    if not found then
      perform app.fail('The expense is no longer awaiting approval');
    end if;
    if p_approve then
      perform app._post_expense_cost(v_req.entity_id);
    end if;

  elsif v_req.request_type = 'purchase_order' then
    select * into v_po from public.purchase_orders where id = v_req.entity_id for update;
    if v_po.status <> 'pending_approval' then
      perform app.fail('The purchase order is no longer awaiting approval');
    end if;
    if p_approve then
      update public.purchase_orders set status = 'approved', approved_by = app.me(), approved_at = now() where id = v_po.id;
      for v_item in select * from public.purchase_order_items where purchase_order_id = v_po.id loop
        insert into public.vehicle_costs (vehicle_id, category, description, partner_id, currency, exchange_rate,
          amount, incurred_on, source_type, source_id)
        values (v_item.vehicle_id, 'purchase_price', 'Purchase price per ' || v_po.po_no, v_po.supplier_id,
          v_po.currency, v_po.exchange_rate, v_item.unit_price, app.today(), 'purchase_order', v_item.id);
        insert into public.vehicle_acquisitions (vehicle_id, supplier_id, purchase_order_id, purchase_date)
        values (v_item.vehicle_id, v_po.supplier_id, v_po.id, app.today())
        on conflict (vehicle_id) do update set supplier_id = excluded.supplier_id,
          purchase_order_id = excluded.purchase_order_id,
          purchase_date = coalesce(public.vehicle_acquisitions.purchase_date, excluded.purchase_date);
      end loop;
    else
      update public.purchase_orders set status = 'rejected', rejection_reason = p_notes where id = v_po.id;
    end if;

  elsif v_req.request_type = 'payment_void' then
    if p_approve then
      update public.payments set status = 'void', void_reason = coalesce(v_req.details ->> 'reason', p_notes),
        voided_by = app.me(), voided_at = now()
      where id = v_req.entity_id and status <> 'void';
    end if;

  elsif v_req.request_type = 'sale_cancellation' then
    select * into v_sale from public.sales where id = v_req.entity_id for update;
    if p_approve then
      if v_sale.status <> 'pending_delivery' then
        perform app.fail('Only sales awaiting delivery can be cancelled');
      end if;
      update public.sales set status = 'cancelled', cancelled_at = now(), cancelled_by = app.me(),
        cancellation_reason = coalesce(v_req.details ->> 'reason', p_notes)
      where id = v_sale.id;
      perform app._set_vehicle_status(v_sale.vehicle_id, 'ready_for_sale', 'sale',
        'Sale ' || v_sale.sale_no || ' cancelled');
    end if;
  end if;

  update public.approval_requests
     set status = case when p_approve then 'approved' else 'rejected' end,
         decided_by = app.me(), decided_at = now(), decision_notes = p_notes
   where id = p_request;
  perform audit.log_event('approval', 'approval.' || case when p_approve then 'approved' else 'rejected' end,
    v_req.entity_table, v_req.entity_id::text,
    jsonb_build_object('request_id', p_request, 'type', v_req.request_type, 'notes', p_notes, 'amount', v_req.amount));
  if v_req.requested_by is not null and v_req.request_type not in ('discount', 'reservation') then
    perform app.notify(v_req.requested_by, 'approval_decided',
      initcap(replace(v_req.request_type, '_', ' ')) || ' ' || case when p_approve then 'approved' else 'rejected' end,
      v_req.summary, '/approvals', 'approval_requests', v_req.id);
  end if;
end $$;

-- =============================================================================
-- Vehicle costs
-- =============================================================================
create or replace function app.void_vehicle_cost(p_cost uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_perm('costs.void');
  if coalesce(trim(p_reason), '') = '' then
    perform app.fail('A reason is required to void a cost line');
  end if;
  update public.vehicle_costs set status = 'void', void_reason = p_reason, voided_at = now(), voided_by = app.me()
   where id = p_cost and status = 'active';
  if not found then
    perform app.fail('Cost line not found or already void');
  end if;
end $$;

-- Split a shared cost (e.g. one container's freight) across vehicles,
-- equally or in proportion to each vehicle's recorded purchase price.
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
  i         int;
begin
  perform app.require_perm('costs.manage');
  if v_n < 2 then
    perform app.fail('Select at least two vehicles to allocate a shared cost');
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
  for i in 1 .. v_n loop
    if i < v_n then
      v_alloc := round(p_amount * v_weights[i] / v_total_w, 2);
    else
      v_alloc := p_amount - v_running;  -- last vehicle absorbs rounding
    end if;
    v_running := v_running + v_alloc;
    insert into public.vehicle_costs (vehicle_id, category, description, partner_id, currency, exchange_rate,
      amount, is_estimate, incurred_on, source_type, allocation_group_id)
    values (p_vehicles[i], p_category, p_description || ' (allocated ' || p_method || ')', p_partner,
      p_currency, p_rate, v_alloc, coalesce(p_is_estimate, false), p_incurred_on, 'allocation', v_group);
  end loop;
  return v_group;
end $$;

-- =============================================================================
-- Customer merge (authorised de-duplication)
-- =============================================================================
create or replace function app.merge_customers(p_source uuid, p_target uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_perm('crm.merge');
  if p_source = p_target then
    perform app.fail('Choose two different customers to merge');
  end if;
  if not exists (select 1 from public.customers where id = p_target and merged_into_id is null) then
    perform app.fail('Target customer not found');
  end if;
  update public.leads set customer_id = p_target where customer_id = p_source;
  update public.lead_activities set customer_id = p_target where customer_id = p_source;
  update public.appointments set customer_id = p_target where customer_id = p_source;
  update public.documents set customer_id = p_target where customer_id = p_source;
  -- Quotations, reservations, sales, refunds and payments keep pointing to the
  -- original record (financial history is not rewritten); the source record
  -- is marked as merged and links to the surviving customer.
  update public.customers set merged_into_id = p_target, merged_at = now(), is_active = false
   where id = p_source and merged_into_id is null;
  if not found then
    perform app.fail('Source customer not found or already merged');
  end if;
  perform audit.log_event('workflow', 'customer.merged', 'customers', p_target::text,
    jsonb_build_object('merged_customer_id', p_source));
end $$;

-- =============================================================================
-- Notifications for lead assignment
-- =============================================================================
create or replace function app.notify_lead_assignment() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.assigned_employee_id is not null
     and (tg_op = 'INSERT' or new.assigned_employee_id is distinct from old.assigned_employee_id)
     and new.assigned_employee_id is distinct from app.me() then
    perform app.notify(new.assigned_employee_id, 'lead_assigned', 'New lead assigned: ' || new.lead_no,
      null, '/crm/leads/' || new.id, 'leads', new.id,
      case when new.priority in ('high', 'urgent') then 'high' else 'normal' end);
  end if;
  return null;
end $$;
create trigger leads_notify_assignment after insert or update of assigned_employee_id on public.leads
  for each row execute function app.notify_lead_assignment();

-- Daily housekeeping: expire reservations and raise due/overdue reminders.
create or replace function app.run_daily_jobs() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_expired int;
  v_row     record;
  v_follow  int := 0;
  v_overdue int := 0;
begin
  v_expired := app.expire_reservations();
  for v_row in
    select a.id, a.employee_id, a.lead_id, l.lead_no
      from public.lead_activities a join public.leads l on l.id = a.lead_id
     where a.activity_type = 'follow_up' and a.completed_at is null and a.due_at < now() + interval '1 day'
  loop
    perform app.notify(v_row.employee_id, 'follow_up_due', 'Follow-up due: ' || v_row.lead_no, null,
      '/crm/leads/' || v_row.lead_id, 'lead_activities', v_row.id);
    v_follow := v_follow + 1;
  end loop;
  for v_row in
    select s.id, s.sale_no, s.employee_id from public.sales s
     where s.status <> 'cancelled' and s.payment_due_date < app.today() and app.sale_outstanding(s.id) > 0
  loop
    perform app.notify(v_row.employee_id, 'payment_overdue', 'Payment overdue: ' || v_row.sale_no, null,
      '/sales/deals/' || v_row.id, 'sales', v_row.id, 'high');
    v_overdue := v_overdue + 1;
  end loop;
  return jsonb_build_object('reservations_expired', v_expired, 'follow_up_reminders', v_follow,
                            'overdue_payment_alerts', v_overdue);
end $$;

-- =============================================================================
-- Guards for directly-editable workflow columns
-- (current_user is 'authenticated' for direct client updates; inside the
--  SECURITY DEFINER workflow functions it is the function owner.)
-- =============================================================================
create or replace function app.guard_purchase_order() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if old.status not in ('draft', 'rejected') and (
       new.supplier_id is distinct from old.supplier_id
    or new.currency is distinct from old.currency
    or new.exchange_rate is distinct from old.exchange_rate) then
    raise exception 'Supplier and currency cannot change after a purchase order is submitted' using errcode = 'P0001';
  end if;
  if new.status is distinct from old.status and not (
       (old.status = 'approved' and new.status = 'ordered')
    or (old.status = 'ordered' and new.status in ('partially_received', 'received'))
    or (old.status = 'partially_received' and new.status = 'received')
    or (old.status in ('draft', 'rejected', 'approved') and new.status = 'cancelled')) then
    raise exception 'A purchase order cannot move from % to % directly', old.status, new.status using errcode = 'P0001';
  end if;
  if new.status = 'cancelled' and coalesce(trim(new.cancelled_reason), '') = '' then
    raise exception 'A cancellation reason is required' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger purchase_orders_guard before update on public.purchase_orders
  for each row execute function app.guard_purchase_order();

create or replace function app.guard_purchase_order_items() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_status text;
begin
  if current_user <> 'authenticated' then
    return coalesce(new, old);
  end if;
  select status into v_status from public.purchase_orders
   where id = coalesce(new.purchase_order_id, old.purchase_order_id);
  if v_status not in ('draft', 'rejected') then
    raise exception 'Vehicles can only be changed while the purchase order is a draft' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end $$;
create trigger purchase_order_items_guard before insert or update or delete on public.purchase_order_items
  for each row execute function app.guard_purchase_order_items();

create or replace function app.guard_supplier_bill() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.status = 'void' then
    raise exception 'A void bill cannot be changed' using errcode = 'P0001';
  end if;
  if new.status = 'void' and exists (
    select 1 from public.payments where supplier_bill_id = old.id and status <> 'void'
  ) then
    raise exception 'Void the payments against this bill before voiding it' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger supplier_bills_guard before update on public.supplier_bills
  for each row execute function app.guard_supplier_bill();
