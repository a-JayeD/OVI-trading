-- =============================================================================
-- OVI DRIVE — Migration 0400: Procurement, shipments, supplier bills and the
--                             vehicle cost ledger
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Purchase orders: Purchase Request (draft) → Approval → Order → Receipt
-- -----------------------------------------------------------------------------
create table public.purchase_orders (
  id                       uuid primary key default gen_random_uuid(),
  po_no                    text not null unique default app.next_number('PO'),
  supplier_id              uuid not null references public.partners(id),
  status                   text not null default 'draft'
                           check (status in ('draft', 'pending_approval', 'approved', 'rejected',
                                             'ordered', 'partially_received', 'received', 'cancelled')),
  currency                 char(3) not null default 'BDT' check (currency ~ '^[A-Z]{3}$'),
  exchange_rate            numeric(14,6) not null default 1 check (exchange_rate > 0),
  payment_terms            text,
  expected_delivery_date   date,
  responsible_employee_id  uuid references public.employees(id),
  notes                    text,
  submitted_at             timestamptz,
  approved_by              uuid references public.employees(id),
  approved_at              timestamptz,
  rejection_reason         text,
  cancelled_reason         text,
  created_at               timestamptz not null default now(),
  created_by               uuid references public.employees(id),
  updated_at               timestamptz not null default now(),
  updated_by               uuid references public.employees(id),
  check (currency <> 'BDT' or exchange_rate = 1)
);
create index purchase_orders_supplier_idx on public.purchase_orders (supplier_id);
create index purchase_orders_status_idx on public.purchase_orders (status);

create table public.purchase_order_items (
  id                 uuid primary key default gen_random_uuid(),
  purchase_order_id  uuid not null references public.purchase_orders(id) on delete cascade,
  vehicle_id         uuid not null unique references public.vehicles(id),
  description        text,
  unit_price         numeric(16,2) not null check (unit_price >= 0),
  created_at         timestamptz not null default now()
);
create index purchase_order_items_po_idx on public.purchase_order_items (purchase_order_id);

alter table public.vehicle_acquisitions
  add column purchase_order_id uuid references public.purchase_orders(id);

-- -----------------------------------------------------------------------------
-- Shipments & import tracking (manual entry — no carrier / customs API is
-- assumed; integrations can be added when a supported API is configured).
-- -----------------------------------------------------------------------------
create table public.shipments (
  id                      uuid primary key default gen_random_uuid(),
  shipment_no             text not null unique default app.next_number('SH'),
  reference               text,
  shipping_line           text,
  vessel_name             text,
  voyage_no               text,
  container_no            text,
  forwarder_partner_id    uuid references public.partners(id),
  clearing_agent_id       uuid references public.partners(id),
  departure_port          text,
  destination_port        text,
  departure_date          date,
  expected_arrival_date   date,
  actual_arrival_date     date,
  status                  text not null default 'planned'
                          check (status in ('planned', 'in_transit', 'arrived', 'clearing', 'cleared', 'delivered', 'cancelled')),
  documents_status        text not null default 'pending' check (documents_status in ('pending', 'partial', 'complete')),
  clearance_status        text not null default 'not_started'
                          check (clearance_status in ('not_started', 'in_progress', 'on_hold', 'cleared')),
  notes                   text,
  created_at              timestamptz not null default now(),
  created_by              uuid references public.employees(id),
  updated_at              timestamptz not null default now(),
  updated_by              uuid references public.employees(id),
  check (expected_arrival_date is null or departure_date is null or expected_arrival_date >= departure_date),
  check (actual_arrival_date is null or departure_date is null or actual_arrival_date >= departure_date)
);
create index shipments_status_idx on public.shipments (status);

create table public.shipment_vehicles (
  shipment_id  uuid not null references public.shipments(id) on delete cascade,
  vehicle_id   uuid not null unique references public.vehicles(id),
  added_at     timestamptz not null default now(),
  primary key (shipment_id, vehicle_id)
);

-- -----------------------------------------------------------------------------
-- Supplier bills (invoices) → supplier payables
-- -----------------------------------------------------------------------------
create table public.supplier_bills (
  id                 uuid primary key default gen_random_uuid(),
  bill_no            text not null default app.next_number('BL'),
  supplier_invoice_no text,
  supplier_id        uuid not null references public.partners(id),
  purchase_order_id  uuid references public.purchase_orders(id),
  vehicle_id         uuid references public.vehicles(id),
  description        text not null,
  bill_date          date not null,
  due_date           date,
  currency           char(3) not null default 'BDT' check (currency ~ '^[A-Z]{3}$'),
  exchange_rate      numeric(14,6) not null default 1 check (exchange_rate > 0),
  amount             numeric(16,2) not null check (amount > 0),
  amount_bdt         numeric(16,2) generated always as (round(amount * exchange_rate, 2)) stored,
  status             text not null default 'open' check (status in ('open', 'void')),
  void_reason        text,
  created_at         timestamptz not null default now(),
  created_by         uuid references public.employees(id),
  updated_at         timestamptz not null default now(),
  updated_by         uuid references public.employees(id),
  unique (bill_no),
  check (currency <> 'BDT' or exchange_rate = 1),
  check (due_date is null or due_date >= bill_date),
  check (status <> 'void' or void_reason is not null)
);
create index supplier_bills_supplier_idx on public.supplier_bills (supplier_id);

-- -----------------------------------------------------------------------------
-- Vehicle cost ledger — append-only. Corrections are made by voiding a line
-- (with a reason) and recording a new one, never by editing amounts, so the
-- landed-cost history is always reconstructable.
-- -----------------------------------------------------------------------------
create table public.vehicle_costs (
  id                   uuid primary key default gen_random_uuid(),
  vehicle_id           uuid not null references public.vehicles(id),
  category             text not null,
  category_cat         text generated always as ('cost_category') stored,
  description          text,
  partner_id           uuid references public.partners(id),
  currency             char(3) not null default 'BDT' check (currency ~ '^[A-Z]{3}$'),
  exchange_rate        numeric(14,6) not null default 1 check (exchange_rate > 0),
  amount               numeric(16,2) not null check (amount <> 0),
  amount_bdt           numeric(16,2) generated always as (round(amount * exchange_rate, 2)) stored,
  is_estimate          boolean not null default false,
  incurred_on          date,
  source_type          text not null default 'manual'
                       check (source_type in ('manual', 'purchase_order', 'expense', 'allocation', 'correction')),
  source_id            uuid,
  allocation_group_id  uuid,
  status               text not null default 'active' check (status in ('active', 'void')),
  void_reason          text,
  voided_at            timestamptz,
  voided_by            uuid references public.employees(id),
  replaces_cost_id     uuid references public.vehicle_costs(id),
  created_at           timestamptz not null default now(),
  created_by           uuid references public.employees(id),
  foreign key (category_cat, category) references public.lookups (category, code),
  check (currency <> 'BDT' or exchange_rate = 1),
  check ((status = 'void') = (voided_at is not null)),
  check (status <> 'void' or void_reason is not null)
);
create index vehicle_costs_vehicle_idx on public.vehicle_costs (vehicle_id) where status = 'active';
create index vehicle_costs_source_idx on public.vehicle_costs (source_type, source_id);

-- Only status/void columns may ever change on a cost line, and only once.
create or replace function app.guard_vehicle_cost_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.status = 'void' then
    raise exception 'A voided cost line cannot be changed' using errcode = 'P0001';
  end if;
  -- Generated columns (amount_bdt, category_cat) are NULL in BEFORE triggers, so
  -- they are excluded; they derive from columns that are compared.
  if (to_jsonb(new) - array['status', 'void_reason', 'voided_at', 'voided_by', 'amount_bdt', 'category_cat'])
     is distinct from (to_jsonb(old) - array['status', 'void_reason', 'voided_at', 'voided_by', 'amount_bdt', 'category_cat']) then
    raise exception 'Cost lines are immutable; void the line and record a correction instead' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger vehicle_costs_guard_update before update on public.vehicle_costs
  for each row execute function app.guard_vehicle_cost_update();
create trigger vehicle_costs_no_delete before delete on public.vehicle_costs
  for each row execute function app.prevent_delete();

create trigger purchase_orders_stamp before insert or update on public.purchase_orders
  for each row execute function app.stamp_actor();
create trigger shipments_stamp before insert or update on public.shipments
  for each row execute function app.stamp_actor();
create trigger supplier_bills_stamp before insert or update on public.supplier_bills
  for each row execute function app.stamp_actor();
create trigger vehicle_costs_stamp before insert on public.vehicle_costs
  for each row execute function app.stamp_actor();

create trigger purchase_orders_audit after insert or update on public.purchase_orders
  for each row execute function audit.log_row_change();
create trigger purchase_order_items_audit after insert or update or delete on public.purchase_order_items
  for each row execute function audit.log_row_change();
create trigger shipments_audit after insert or update on public.shipments
  for each row execute function audit.log_row_change();
create trigger supplier_bills_audit after insert or update on public.supplier_bills
  for each row execute function audit.log_row_change();
create trigger vehicle_costs_audit after insert or update on public.vehicle_costs
  for each row execute function audit.log_row_change();
