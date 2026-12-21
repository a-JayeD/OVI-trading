-- =============================================================================
-- OVI DRIVE — Migration 0500: Approvals, quotations, reservations, sales,
--                             deliveries, accounts, payments, refunds,
--                             expenses, notifications
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Approval requests (generic). The requester can never decide their own
-- request; decisions are applied by app.decide_approval().
-- -----------------------------------------------------------------------------
create table public.approval_requests (
  id                   uuid primary key default gen_random_uuid(),
  request_type         text not null check (request_type in
                         ('discount', 'reservation', 'refund', 'expense', 'purchase_order', 'payment_void', 'sale_cancellation')),
  entity_table         text not null,
  entity_id            uuid not null,
  summary              text not null,
  amount               numeric(16,2),
  details              jsonb not null default '{}'::jsonb,
  required_permission  text not null references public.permissions(code),
  status               text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  requested_by         uuid references public.employees(id),
  requested_at         timestamptz not null default now(),
  decided_by           uuid references public.employees(id),
  decided_at           timestamptz,
  decision_notes       text,
  check (decided_by is null or requested_by is null or decided_by <> requested_by),
  check ((status in ('approved', 'rejected')) = (decided_at is not null))
);
create unique index approval_requests_one_pending on public.approval_requests (entity_table, entity_id, request_type)
  where status = 'pending';
create index approval_requests_status_idx on public.approval_requests (status, requested_at desc);

-- -----------------------------------------------------------------------------
-- Quotations with traceable revisions. A revision is a new row; the previous
-- one becomes 'superseded'. Totals are computed, never typed in.
-- -----------------------------------------------------------------------------
create table public.quotations (
  id                   uuid primary key default gen_random_uuid(),
  quotation_no         text not null,
  revision             int not null default 1 check (revision > 0),
  previous_id          uuid references public.quotations(id),
  customer_id          uuid not null references public.customers(id),
  lead_id              uuid references public.leads(id),
  vehicle_id           uuid not null references public.vehicles(id),
  employee_id          uuid references public.employees(id),
  status               text not null default 'draft'
                       check (status in ('draft', 'pending_approval', 'approved', 'sent', 'accepted',
                                         'rejected', 'expired', 'superseded', 'cancelled')),
  list_price           numeric(16,2),
  quoted_price         numeric(16,2) not null check (quoted_price > 0),
  discount_amount      numeric(16,2) not null default 0 check (discount_amount >= 0),
  discount_pct         numeric(7,3) generated always as (round(discount_amount * 100 / quoted_price, 3)) stored,
  fees                 jsonb not null default '[]'::jsonb,
  fees_total           numeric(16,2) not null default 0 check (fees_total >= 0),
  total_amount         numeric(16,2) generated always as (quoted_price - discount_amount + fees_total) stored,
  discount_approved    boolean not null default false,
  discount_approved_by uuid references public.employees(id),
  valid_until          date not null,
  terms                text,
  notes                text,
  vehicle_snapshot     jsonb not null default '{}'::jsonb,
  sent_at              timestamptz,
  accepted_at          timestamptz,
  created_at           timestamptz not null default now(),
  created_by           uuid references public.employees(id),
  updated_at           timestamptz not null default now(),
  updated_by           uuid references public.employees(id),
  unique (quotation_no, revision),
  check (discount_amount < quoted_price),
  check (jsonb_typeof(fees) = 'array')
);
create index quotations_customer_idx on public.quotations (customer_id);
create index quotations_vehicle_idx on public.quotations (vehicle_id);
create index quotations_lead_idx on public.quotations (lead_id);
create index quotations_employee_idx on public.quotations (employee_id, created_at desc);

-- Validate fee lines ([{label, amount}]) and compute fees_total.
create or replace function app.quotation_fees() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_total numeric(16,2) := 0;
  v_item  jsonb;
begin
  for v_item in select * from jsonb_array_elements(new.fees) loop
    if jsonb_typeof(v_item -> 'label') <> 'string' or length(trim(v_item ->> 'label')) = 0
       or jsonb_typeof(v_item -> 'amount') <> 'number' or (v_item ->> 'amount')::numeric < 0 then
      raise exception 'Each fee needs a label and a non-negative amount' using errcode = 'P0001';
    end if;
    v_total := v_total + round((v_item ->> 'amount')::numeric, 2);
  end loop;
  new.fees_total := v_total;
  return new;
end $$;
create trigger quotations_fees before insert or update of fees on public.quotations
  for each row execute function app.quotation_fees();

-- Commercial terms are frozen once a quotation leaves draft; changes require
-- a new revision (app.revise_quotation).
create or replace function app.guard_quotation_terms() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.status <> 'draft' and (
       new.quoted_price is distinct from old.quoted_price
    or new.discount_amount is distinct from old.discount_amount
    or new.fees is distinct from old.fees
    or new.vehicle_id is distinct from old.vehicle_id
    or new.customer_id is distinct from old.customer_id) then
    raise exception 'This quotation is no longer a draft; create a revision to change its terms' using errcode = 'P0001';
  end if;
  if new.discount_amount is distinct from old.discount_amount then
    new.discount_approved := false;
    new.discount_approved_by := null;
  end if;
  return new;
end $$;
create trigger quotations_guard_terms before update on public.quotations
  for each row execute function app.guard_quotation_terms();

-- -----------------------------------------------------------------------------
-- Reservations — at most one live (pending/active) reservation per vehicle,
-- enforced by a partial unique index (Business Rule 3).
-- -----------------------------------------------------------------------------
create table public.reservations (
  id                    uuid primary key default gen_random_uuid(),
  reservation_no        text not null unique default app.next_number('RS'),
  vehicle_id            uuid not null references public.vehicles(id),
  customer_id           uuid not null references public.customers(id),
  lead_id               uuid references public.leads(id),
  quotation_id          uuid references public.quotations(id),
  employee_id           uuid references public.employees(id),
  status                text not null default 'pending_approval'
                        check (status in ('pending_approval', 'active', 'converted', 'expired', 'cancelled', 'rejected')),
  reserved_at           timestamptz not null default now(),
  expires_at            timestamptz not null,
  deposit_amount        numeric(16,2) not null default 0 check (deposit_amount >= 0),
  deposit_refundable    boolean not null,
  conditions            text,
  approved_by           uuid references public.employees(id),
  approved_at           timestamptz,
  closed_at             timestamptz,
  closed_by             uuid references public.employees(id),
  close_reason          text,
  created_at            timestamptz not null default now(),
  created_by            uuid references public.employees(id),
  updated_at            timestamptz not null default now(),
  updated_by            uuid references public.employees(id),
  check (expires_at > reserved_at)
);
create unique index reservations_one_live_per_vehicle on public.reservations (vehicle_id)
  where status in ('pending_approval', 'active');
create index reservations_customer_idx on public.reservations (customer_id);
create index reservations_expiry_idx on public.reservations (expires_at) where status = 'active';

-- -----------------------------------------------------------------------------
-- Sales — at most one non-cancelled sale per vehicle (Business Rule 4).
-- Payment status is never stored: it is derived from confirmed payments.
-- -----------------------------------------------------------------------------
create table public.sales (
  id                uuid primary key default gen_random_uuid(),
  sale_no           text not null unique default app.next_number('SL'),
  vehicle_id        uuid not null references public.vehicles(id),
  customer_id       uuid not null references public.customers(id),
  lead_id           uuid references public.leads(id),
  quotation_id      uuid not null references public.quotations(id),
  reservation_id    uuid references public.reservations(id),
  employee_id       uuid references public.employees(id),
  sale_date         date not null,
  vehicle_price     numeric(16,2) not null check (vehicle_price > 0),
  discount_amount   numeric(16,2) not null default 0 check (discount_amount >= 0),
  fees_total        numeric(16,2) not null default 0 check (fees_total >= 0),
  total_amount      numeric(16,2) generated always as (vehicle_price - discount_amount + fees_total) stored,
  payment_due_date  date,
  status            text not null default 'pending_delivery'
                    check (status in ('pending_delivery', 'delivered', 'cancelled')),
  cancelled_at      timestamptz,
  cancelled_by      uuid references public.employees(id),
  cancellation_reason text,
  notes             text,
  created_at        timestamptz not null default now(),
  created_by        uuid references public.employees(id),
  updated_at        timestamptz not null default now(),
  updated_by        uuid references public.employees(id),
  check (status <> 'cancelled' or cancellation_reason is not null)
);
create unique index sales_one_per_vehicle on public.sales (vehicle_id) where status <> 'cancelled';
create unique index sales_one_per_quotation on public.sales (quotation_id) where status <> 'cancelled';
create index sales_date_idx on public.sales (sale_date desc);
create index sales_employee_idx on public.sales (employee_id, sale_date desc);
create index sales_customer_idx on public.sales (customer_id);

create table public.deliveries (
  id                     uuid primary key default gen_random_uuid(),
  delivery_no            text not null unique default app.next_number('DL'),
  sale_id                uuid not null unique references public.sales(id),
  delivered_at           timestamptz not null default now(),
  delivered_by           uuid references public.employees(id),
  inspection_done        boolean not null default false,
  vehicle_cleaned        boolean not null default false,
  keys_handed            int not null default 0 check (keys_handed >= 0),
  accessories            text,
  documents_handed       text[] not null default '{}',
  customer_acknowledged  boolean not null default false,
  acknowledged_by_name   text,
  outstanding_at_delivery numeric(16,2) not null default 0,
  balance_override_reason text,
  notes                  text,
  created_at             timestamptz not null default now(),
  created_by             uuid references public.employees(id)
);

-- -----------------------------------------------------------------------------
-- Financial accounts
-- -----------------------------------------------------------------------------
create table public.financial_accounts (
  id               uuid primary key default gen_random_uuid(),
  name             text not null,
  account_type     text not null check (account_type in ('cash', 'bank', 'mobile_financial', 'other')),
  institution      text,
  account_ref      text,   -- masked reference only, e.g. last 4 digits
  currency         char(3) not null default 'BDT' check (currency ~ '^[A-Z]{3}$'),
  opening_balance  numeric(16,2) not null default 0,
  opened_on        date,
  is_active        boolean not null default true,
  created_at       timestamptz not null default now(),
  created_by       uuid references public.employees(id),
  updated_at       timestamptz not null default now(),
  updated_by       uuid references public.employees(id)
);
create unique index financial_accounts_name_uq on public.financial_accounts (lower(name));

-- -----------------------------------------------------------------------------
-- Expenses (operating and vehicle-related). Approved vehicle-related expenses
-- flow into the vehicle cost ledger automatically.
-- -----------------------------------------------------------------------------
create table public.expenses (
  id                 uuid primary key default gen_random_uuid(),
  expense_no         text not null unique default app.next_number('EX'),
  category           text not null,
  category_cat       text generated always as ('expense_category') stored,
  description        text not null check (length(trim(description)) > 2),
  currency           char(3) not null default 'BDT' check (currency ~ '^[A-Z]{3}$'),
  exchange_rate      numeric(14,6) not null default 1 check (exchange_rate > 0),
  amount             numeric(16,2) not null check (amount > 0),
  amount_bdt         numeric(16,2) generated always as (round(amount * exchange_rate, 2)) stored,
  expense_date       date not null,
  vehicle_id         uuid references public.vehicles(id),
  cost_category      text,
  cost_category_cat  text generated always as ('cost_category') stored,
  partner_id         uuid references public.partners(id),
  employee_id        uuid references public.employees(id),
  status             text not null default 'pending_approval'
                     check (status in ('pending_approval', 'approved', 'rejected', 'void')),
  approved_by        uuid references public.employees(id),
  approved_at        timestamptz,
  rejection_reason   text,
  void_reason        text,
  created_at         timestamptz not null default now(),
  created_by         uuid references public.employees(id),
  updated_at         timestamptz not null default now(),
  updated_by         uuid references public.employees(id),
  foreign key (category_cat, category) references public.lookups (category, code),
  foreign key (cost_category_cat, cost_category) references public.lookups (category, code),
  check (currency <> 'BDT' or exchange_rate = 1),
  check (vehicle_id is null or cost_category is not null)
);
create index expenses_date_idx on public.expenses (expense_date desc);
create index expenses_vehicle_idx on public.expenses (vehicle_id);
create index expenses_status_idx on public.expenses (status);

-- -----------------------------------------------------------------------------
-- Refunds — always require approval by someone other than the requester.
-- -----------------------------------------------------------------------------
create table public.refunds (
  id               uuid primary key default gen_random_uuid(),
  refund_no        text not null unique default app.next_number('RF'),
  customer_id      uuid not null references public.customers(id),
  reservation_id   uuid references public.reservations(id),
  sale_id          uuid references public.sales(id),
  amount           numeric(16,2) not null check (amount > 0),
  reason           text not null check (length(trim(reason)) > 2),
  status           text not null default 'requested'
                   check (status in ('requested', 'approved', 'rejected', 'paid', 'cancelled')),
  requested_by     uuid references public.employees(id),
  requested_at     timestamptz not null default now(),
  approved_by      uuid references public.employees(id),
  approved_at      timestamptz,
  rejection_reason text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (reservation_id is not null or sale_id is not null),
  check (approved_by is null or requested_by is null or approved_by <> requested_by)
);

-- -----------------------------------------------------------------------------
-- Payments — every movement of money, in or out, linked to the business
-- record it settles (Business Rule 5). Amounts are immutable; a mistaken
-- payment is voided (with approval) and re-recorded.
-- -----------------------------------------------------------------------------
create table public.payments (
  id                uuid primary key default gen_random_uuid(),
  payment_no        text not null unique default app.next_number('PY'),
  direction         text not null check (direction in ('in', 'out')),
  payment_type      text not null check (payment_type in
                      ('reservation_deposit', 'customer_payment', 'supplier_payment', 'expense_payment', 'refund')),
  amount            numeric(16,2) not null check (amount > 0),
  currency          char(3) not null default 'BDT' check (currency ~ '^[A-Z]{3}$'),
  exchange_rate     numeric(14,6) not null default 1 check (exchange_rate > 0),
  amount_bdt        numeric(16,2) generated always as (round(amount * exchange_rate, 2)) stored,
  method            text not null,
  method_cat        text generated always as ('payment_method') stored,
  reference_no      text,
  account_id        uuid not null references public.financial_accounts(id),
  paid_on           date not null,
  customer_id       uuid references public.customers(id),
  reservation_id    uuid references public.reservations(id),
  sale_id           uuid references public.sales(id),
  supplier_bill_id  uuid references public.supplier_bills(id),
  expense_id        uuid references public.expenses(id),
  refund_id         uuid references public.refunds(id),
  partner_id        uuid references public.partners(id),
  status            text not null default 'pending_verification'
                    check (status in ('pending_verification', 'confirmed', 'void')),
  confirmed_by      uuid references public.employees(id),
  confirmed_at      timestamptz,
  void_reason       text,
  voided_by         uuid references public.employees(id),
  voided_at         timestamptz,
  notes             text,
  recorded_by       uuid references public.employees(id),
  created_at        timestamptz not null default now(),
  foreign key (method_cat, method) references public.lookups (category, code),
  check (currency <> 'BDT' or exchange_rate = 1),
  check ((status = 'confirmed') = (confirmed_at is not null) or status = 'void'),
  check (status <> 'void' or (void_reason is not null and voided_at is not null)),
  -- Each payment type must link to its business record.
  check (case payment_type
    when 'reservation_deposit' then reservation_id is not null and customer_id is not null and direction = 'in'
    when 'customer_payment'    then sale_id is not null and customer_id is not null and direction = 'in'
    when 'supplier_payment'    then supplier_bill_id is not null and direction = 'out'
    when 'expense_payment'     then expense_id is not null and direction = 'out'
    when 'refund'              then refund_id is not null and customer_id is not null and direction = 'out'
  end)
);
create index payments_sale_idx on public.payments (sale_id) where status <> 'void';
create index payments_reservation_idx on public.payments (reservation_id) where status <> 'void';
create index payments_bill_idx on public.payments (supplier_bill_id) where status <> 'void';
create index payments_paid_on_idx on public.payments (paid_on desc);
create index payments_account_idx on public.payments (account_id, paid_on);

create or replace function app.guard_payment_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.status = 'void' then
    raise exception 'A voided payment cannot be changed' using errcode = 'P0001';
  end if;
  if (to_jsonb(new) - array['status', 'confirmed_by', 'confirmed_at', 'void_reason', 'voided_by', 'voided_at', 'notes', 'amount_bdt', 'method_cat'])
     is distinct from
     (to_jsonb(old) - array['status', 'confirmed_by', 'confirmed_at', 'void_reason', 'voided_by', 'voided_at', 'notes', 'amount_bdt', 'method_cat']) then
    raise exception 'Payment amounts and links are immutable; void and re-record the payment instead' using errcode = 'P0001';
  end if;
  if old.status = 'confirmed' and new.status = 'pending_verification' then
    raise exception 'A confirmed payment cannot return to pending' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger payments_guard_update before update on public.payments
  for each row execute function app.guard_payment_update();
create trigger payments_no_delete before delete on public.payments
  for each row execute function app.prevent_delete();
create trigger sales_no_delete before delete on public.sales
  for each row execute function app.prevent_delete();
create trigger refunds_no_delete before delete on public.refunds
  for each row execute function app.prevent_delete();
create trigger reservations_no_delete before delete on public.reservations
  for each row execute function app.prevent_delete();
create trigger quotations_no_delete before delete on public.quotations
  for each row execute function app.prevent_delete();
create trigger expenses_no_delete before delete on public.expenses
  for each row execute function app.prevent_delete();
create trigger vehicles_no_delete before delete on public.vehicles
  for each row execute function app.prevent_delete();

-- -----------------------------------------------------------------------------
-- Document links to CRM / sales / finance records
-- -----------------------------------------------------------------------------
alter table public.documents
  add column customer_id    uuid references public.customers(id),
  add column sale_id        uuid references public.sales(id),
  add column reservation_id uuid references public.reservations(id),
  add column quotation_id   uuid references public.quotations(id),
  add column payment_id     uuid references public.payments(id),
  add column expense_id     uuid references public.expenses(id),
  add column shipment_id    uuid references public.shipments(id),
  add column purchase_order_id uuid references public.purchase_orders(id);
create index documents_customer_idx on public.documents (customer_id) where removed_at is null;
create index documents_sale_idx on public.documents (sale_id) where removed_at is null;

-- -----------------------------------------------------------------------------
-- In-app notifications and outbound delivery log (email / WhatsApp are only
-- attempted when an official provider is configured; never simulated).
-- -----------------------------------------------------------------------------
create table public.notifications (
  id            uuid primary key default gen_random_uuid(),
  employee_id   uuid not null references public.employees(id),
  kind          text not null,
  title         text not null,
  body          text,
  link_path     text check (link_path is null or link_path ~ '^/[A-Za-z0-9/_\-?=&.%]*$'),
  entity_table  text,
  entity_id     uuid,
  priority      text not null default 'normal' check (priority in ('low', 'normal', 'high')),
  read_at       timestamptz,
  created_at    timestamptz not null default now()
);
create index notifications_inbox_idx on public.notifications (employee_id, created_at desc);
create unique index notifications_dedupe on public.notifications (employee_id, kind, entity_id, ((created_at at time zone 'UTC')::date))
  where entity_id is not null;

create table public.notification_deliveries (
  id                   bigint generated always as identity primary key,
  notification_id      uuid not null references public.notifications(id),
  channel              text not null check (channel in ('email', 'whatsapp')),
  status               text not null check (status in ('queued', 'sent', 'failed', 'not_configured')),
  provider_message_id  text,
  error                text,
  attempted_at         timestamptz not null default now()
);

-- Helper used by workflows to notify employees (deduplicated per day).
create or replace function app.notify(
  p_employee uuid, p_kind text, p_title text, p_body text,
  p_link text, p_entity_table text, p_entity_id uuid, p_priority text default 'normal'
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_employee is null then
    return;
  end if;
  insert into public.notifications (employee_id, kind, title, body, link_path, entity_table, entity_id, priority)
  values (p_employee, p_kind, p_title, p_body, p_link, p_entity_table, p_entity_id, p_priority)
  on conflict do nothing;
end $$;

-- Notify every active employee holding a permission (used for approvals).
create or replace function app.notify_permission_holders(
  p_permission text, p_kind text, p_title text, p_body text,
  p_link text, p_entity_table text, p_entity_id uuid, p_exclude uuid default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_emp uuid;
begin
  for v_emp in
    select distinct e.id
    from public.employees e
    join public.employee_roles er on er.employee_id = e.id
    join public.roles r on r.id = er.role_id and r.is_active
    left join public.role_permissions rp on rp.role_id = r.id and rp.permission_code = p_permission
    where e.account_status = 'active' and (r.is_superuser or rp.permission_code is not null)
      and e.id is distinct from p_exclude
  loop
    perform app.notify(v_emp, p_kind, p_title, p_body, p_link, p_entity_table, p_entity_id, 'high');
  end loop;
end $$;

-- Stamps & audit
create trigger quotations_stamp before insert or update on public.quotations
  for each row execute function app.stamp_actor();
create trigger reservations_stamp before insert or update on public.reservations
  for each row execute function app.stamp_actor();
create trigger sales_stamp before insert or update on public.sales
  for each row execute function app.stamp_actor();
create trigger deliveries_stamp before insert on public.deliveries
  for each row execute function app.stamp_actor();
create trigger financial_accounts_stamp before insert or update on public.financial_accounts
  for each row execute function app.stamp_actor();
create trigger expenses_stamp before insert or update on public.expenses
  for each row execute function app.stamp_actor();
create trigger refunds_stamp before update on public.refunds
  for each row execute function app.stamp_actor();

create trigger approval_requests_audit after insert or update on public.approval_requests
  for each row execute function audit.log_row_change();
create trigger quotations_audit after insert or update on public.quotations
  for each row execute function audit.log_row_change();
create trigger reservations_audit after insert or update on public.reservations
  for each row execute function audit.log_row_change();
create trigger sales_audit after insert or update on public.sales
  for each row execute function audit.log_row_change();
create trigger deliveries_audit after insert or update on public.deliveries
  for each row execute function audit.log_row_change();
create trigger financial_accounts_audit after insert or update on public.financial_accounts
  for each row execute function audit.log_row_change();
create trigger expenses_audit after insert or update on public.expenses
  for each row execute function audit.log_row_change();
create trigger refunds_audit after insert or update on public.refunds
  for each row execute function audit.log_row_change();
create trigger payments_audit after insert or update on public.payments
  for each row execute function audit.log_row_change();
