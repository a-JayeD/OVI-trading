-- =============================================================================
-- OVI DRIVE — Migration 0200: Lookups, partners, vehicle inventory, documents
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Configurable lookup values (conditions, fuel types, lead sources, cost
-- categories, ...). Values are deactivated, never deleted, so historical
-- records always resolve. Columns referencing a lookup use a constant
-- generated "category" column so a real foreign key protects integrity.
-- -----------------------------------------------------------------------------
create table public.lookups (
  category    text not null check (category ~ '^[a-z_]+$'),
  code        text not null check (code ~ '^[a-z0-9_]+$'),
  label       text not null,
  sort_order  int not null default 0,
  is_active   boolean not null default true,
  is_system   boolean not null default false,
  metadata    jsonb not null default '{}'::jsonb,
  primary key (category, code)
);

-- -----------------------------------------------------------------------------
-- Partners: suppliers, import agents, shipping & logistics, inspection,
-- financial institutions and other business relationships.
-- -----------------------------------------------------------------------------
create table public.partners (
  id                 uuid primary key default gen_random_uuid(),
  partner_no         text not null unique default app.next_number('PT'),
  name               text not null check (length(trim(name)) > 1),
  company_name       text,
  partner_types      text[] not null default '{}',
  country            text,
  contact_person     text,
  email              text,
  phone              text,
  address            text,
  website            text,
  agreement_summary  text,
  -- A partner relationship is only presented as confirmed once management
  -- has verified supporting documentation.
  relationship_status text not null default 'prospective'
                     check (relationship_status in ('prospective', 'active', 'inactive', 'verified')),
  verified_at        timestamptz,
  verified_by        uuid references public.employees(id),
  notes              text,
  is_active          boolean not null default true,
  created_at         timestamptz not null default now(),
  created_by         uuid references public.employees(id),
  updated_at         timestamptz not null default now(),
  updated_by         uuid references public.employees(id)
);
create index partners_types_idx on public.partners using gin (partner_types);

create or replace function app.validate_partner_types() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (
    select 1 from unnest(new.partner_types) t
    where not exists (select 1 from public.lookups l where l.category = 'partner_type' and l.code = t)
  ) then
    raise exception 'Unknown partner type in %', new.partner_types using errcode = '23503';
  end if;
  return new;
end $$;
create trigger partners_validate_types before insert or update of partner_types on public.partners
  for each row execute function app.validate_partner_types();

-- -----------------------------------------------------------------------------
-- Brands & models
-- -----------------------------------------------------------------------------
create table public.vehicle_brands (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  country     text,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);
create unique index vehicle_brands_name_uq on public.vehicle_brands (lower(name));

create table public.vehicle_models (
  id          uuid primary key default gen_random_uuid(),
  brand_id    uuid not null references public.vehicle_brands(id),
  name        text not null,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);
create unique index vehicle_models_name_uq on public.vehicle_models (brand_id, lower(name));
create unique index vehicle_models_id_brand_uq on public.vehicle_models (id, brand_id);

-- -----------------------------------------------------------------------------
-- Vehicle status lifecycle (configurable labels/order/extra statuses).
--   stage: pipeline  = not yet physically received
--          stock     = in hand, not committed to a customer
--          committed = reserved for a customer
--          closed    = sold / delivered / archived
-- workflow_only statuses (reserved, sold, delivered) can only be entered or
-- left through the reservation / sale / delivery workflows.
-- -----------------------------------------------------------------------------
create table public.vehicle_statuses (
  code           text primary key check (code ~ '^[a-z_]+$'),
  label          text not null,
  stage          text not null check (stage in ('pipeline', 'stock', 'committed', 'closed')),
  sort_order     int not null,
  is_sellable    boolean not null default false,
  workflow_only  boolean not null default false,
  is_system      boolean not null default false,
  is_active      boolean not null default true,
  tone           text not null default 'neutral'
                 check (tone in ('neutral', 'info', 'progress', 'warning', 'success', 'accent', 'muted', 'danger'))
);

create table public.vehicle_status_transitions (
  from_status  text not null references public.vehicle_statuses(code),
  to_status    text not null references public.vehicle_statuses(code),
  primary key (from_status, to_status),
  check (from_status <> to_status)
);

-- -----------------------------------------------------------------------------
-- Vehicles — the authoritative record for every automobile.
-- Sensitive acquisition data and costs live in separate permission-protected
-- tables (vehicle_acquisitions, vehicle_costs) so row-level security can hide
-- them from roles that may see the vehicle itself.
-- -----------------------------------------------------------------------------
create table public.vehicles (
  id                    uuid primary key default gen_random_uuid(),
  stock_no              text not null unique default app.next_number('VH'),
  brand_id              uuid not null references public.vehicle_brands(id),
  model_id              uuid not null,
  variant               text,
  model_year            smallint check (model_year between 1950 and 2100),
  manufacture_year      smallint check (manufacture_year between 1950 and 2100),
  chassis_no            text,
  vin                   text,
  engine_no             text,
  registration_no       text,
  origin_country        text,
  import_source         text,
  exterior_color        text,
  interior_color        text,
  -- Technical
  engine_cc             int check (engine_cc between 1 and 20000),
  engine_config         text,
  fuel_type             text,
  fuel_type_cat         text generated always as ('fuel_type') stored,
  transmission          text,
  transmission_cat      text generated always as ('transmission') stored,
  drivetrain            text,
  drivetrain_cat        text generated always as ('drivetrain') stored,
  body_type             text,
  body_type_cat         text generated always as ('body_type') stored,
  mileage_km            int check (mileage_km >= 0),
  seats                 smallint check (seats between 1 and 60),
  specifications        jsonb not null default '{}'::jsonb,
  features              text[] not null default '{}',
  -- Condition
  condition             text,
  condition_cat         text generated always as ('vehicle_condition') stored,
  auction_grade         text,
  mechanical_condition  text,
  exterior_condition    text,
  interior_condition    text,
  inspection_notes      text,
  -- Status & location
  status                text not null default 'draft' references public.vehicle_statuses(code),
  status_changed_at     timestamptz not null default now(),
  branch_id             uuid references public.branches(id),
  test_drive_allowed    boolean not null default false,
  -- Commercial (non-sensitive)
  listed_price          numeric(16,2) check (listed_price >= 0),
  price_on_request      boolean not null default true,
  -- Public website listing
  is_public             boolean not null default false,
  public_title          text,
  public_description    text,
  internal_notes        text,
  last_activity_at      timestamptz not null default now(),
  created_at            timestamptz not null default now(),
  created_by            uuid references public.employees(id),
  updated_at            timestamptz not null default now(),
  updated_by            uuid references public.employees(id),
  foreign key (model_id, brand_id) references public.vehicle_models (id, brand_id),
  foreign key (fuel_type_cat, fuel_type) references public.lookups (category, code),
  foreign key (transmission_cat, transmission) references public.lookups (category, code),
  foreign key (drivetrain_cat, drivetrain) references public.lookups (category, code),
  foreign key (body_type_cat, body_type) references public.lookups (category, code),
  foreign key (condition_cat, condition) references public.lookups (category, code),
  check (manufacture_year is null or model_year is null or manufacture_year <= model_year + 1)
);
-- Duplicate chassis / VIN prevention (normalised: upper-case, no spaces/dashes)
create unique index vehicles_chassis_uq on public.vehicles (upper(regexp_replace(chassis_no, '[\s-]', '', 'g')))
  where chassis_no is not null and chassis_no <> '';
create unique index vehicles_vin_uq on public.vehicles (upper(regexp_replace(vin, '[\s-]', '', 'g')))
  where vin is not null and vin <> '';
create index vehicles_status_idx on public.vehicles (status);
create index vehicles_brand_model_idx on public.vehicles (brand_id, model_id);
create index vehicles_public_idx on public.vehicles (is_public) where is_public;
create index vehicles_created_idx on public.vehicles (created_at desc);

-- Status history — one row per transition, written only by app functions.
create table public.vehicle_status_history (
  id            bigint generated always as identity primary key,
  vehicle_id    uuid not null references public.vehicles(id),
  from_status   text references public.vehicle_statuses(code),
  to_status     text not null references public.vehicle_statuses(code),
  changed_at    timestamptz not null default now(),
  changed_by    uuid references public.employees(id),
  source        text not null default 'manual'
                check (source in ('manual', 'created', 'reservation', 'sale', 'delivery', 'system')),
  remarks       text
);
create index vehicle_status_history_vehicle_idx on public.vehicle_status_history (vehicle_id, changed_at desc);

-- Acquisition details (sensitive: supplier relationship & sourcing).
create table public.vehicle_acquisitions (
  vehicle_id         uuid primary key references public.vehicles(id),
  supplier_id        uuid references public.partners(id),
  purchase_date      date,
  purchase_reference text,
  auction_house      text,
  auction_lot_no     text,
  notes              text,
  created_at         timestamptz not null default now(),
  created_by         uuid references public.employees(id),
  updated_at         timestamptz not null default now(),
  updated_by         uuid references public.employees(id)
);
create index vehicle_acquisitions_supplier_idx on public.vehicle_acquisitions (supplier_id);

-- -----------------------------------------------------------------------------
-- Vehicle images (files live in private storage; access is always brokered
-- by the server after an authorisation check — no predictable public URLs).
-- -----------------------------------------------------------------------------
create table public.vehicle_images (
  id            uuid primary key default gen_random_uuid(),
  vehicle_id    uuid not null references public.vehicles(id),
  storage_path  text not null unique,
  file_name     text,
  mime_type     text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp', 'image/avif')),
  size_bytes    int not null check (size_bytes > 0 and size_bytes <= 15728640),
  caption       text,
  sort_order    int not null default 0,
  is_primary    boolean not null default false,
  is_public     boolean not null default true,
  uploaded_at   timestamptz not null default now(),
  uploaded_by   uuid references public.employees(id),
  removed_at    timestamptz,
  removed_by    uuid references public.employees(id)
);
create index vehicle_images_vehicle_idx on public.vehicle_images (vehicle_id, sort_order) where removed_at is null;
create unique index vehicle_images_one_primary on public.vehicle_images (vehicle_id) where is_primary and removed_at is null;

-- -----------------------------------------------------------------------------
-- Documents — central repository linked to any business record.
-- -----------------------------------------------------------------------------
create table public.documents (
  id                  uuid primary key default gen_random_uuid(),
  category            text not null,
  category_cat        text generated always as ('document_category') stored,
  title               text not null,
  storage_path        text not null unique,
  file_name           text not null,
  mime_type           text not null,
  size_bytes          bigint not null check (size_bytes > 0 and size_bytes <= 52428800),
  sha256              text check (sha256 ~ '^[0-9a-f]{64}$'),
  vehicle_id          uuid references public.vehicles(id),
  partner_id          uuid references public.partners(id),
  -- customer_id, sale_id etc. are added by later migrations
  is_confidential     boolean not null default false,
  expires_on          date,
  version             int not null default 1 check (version > 0),
  previous_version_id uuid references public.documents(id),
  notes               text,
  uploaded_at         timestamptz not null default now(),
  uploaded_by         uuid references public.employees(id),
  removed_at          timestamptz,
  removed_by          uuid references public.employees(id),
  removal_reason      text,
  foreign key (category_cat, category) references public.lookups (category, code),
  check ((removed_at is null) = (removed_by is null))
);
create index documents_vehicle_idx on public.documents (vehicle_id) where removed_at is null;
create index documents_partner_idx on public.documents (partner_id) where removed_at is null;
create index documents_expiry_idx on public.documents (expires_on) where removed_at is null and expires_on is not null;

create table public.document_access_log (
  id           bigint generated always as identity primary key,
  document_id  uuid not null references public.documents(id),
  employee_id  uuid references public.employees(id),
  action       text not null check (action in ('view', 'download')),
  accessed_at  timestamptz not null default now()
);
create index document_access_log_doc_idx on public.document_access_log (document_id, accessed_at desc);

-- -----------------------------------------------------------------------------
-- Vehicle triggers
-- -----------------------------------------------------------------------------

-- Status may only change through app.change_vehicle_status() / workflows,
-- which set this transaction-local flag. Combined with column privileges
-- (no UPDATE grant on vehicles.status) this is enforced twice.
create or replace function app.guard_vehicle_status() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.status not in ('draft', 'sourcing', 'ordered') and coalesce(current_setting('app.status_change', true), '') <> 'on' then
      raise exception 'New vehicles must start as Draft, Sourcing or Ordered' using errcode = 'P0001';
    end if;
    new.status_changed_at := now();
    return new;
  end if;
  if new.status is distinct from old.status then
    if coalesce(current_setting('app.status_change', true), '') <> 'on' then
      raise exception 'Vehicle status can only change through the status workflow' using errcode = '42501';
    end if;
    new.status_changed_at := now();
  end if;
  return new;
end $$;
create trigger vehicles_guard_status before insert or update of status on public.vehicles
  for each row execute function app.guard_vehicle_status();

create or replace function app.vehicle_created_history() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.vehicle_status_history (vehicle_id, from_status, to_status, changed_by, source, remarks)
  values (new.id, null, new.status, app.me(), 'created', 'Vehicle record created');
  return new;
end $$;
create trigger vehicles_created_history after insert on public.vehicles
  for each row execute function app.vehicle_created_history();

create trigger vehicles_stamp before insert or update on public.vehicles
  for each row execute function app.stamp_actor();
create trigger vehicle_acquisitions_stamp before insert or update on public.vehicle_acquisitions
  for each row execute function app.stamp_actor();
create trigger partners_stamp before insert or update on public.partners
  for each row execute function app.stamp_actor();

create trigger vehicles_audit after insert or update on public.vehicles
  for each row execute function audit.log_row_change();
create trigger vehicle_acquisitions_audit after insert or update on public.vehicle_acquisitions
  for each row execute function audit.log_row_change();
create trigger partners_audit after insert or update on public.partners
  for each row execute function audit.log_row_change();
create trigger documents_audit after insert or update on public.documents
  for each row execute function audit.log_row_change();
create trigger vehicle_images_audit after insert or update on public.vehicle_images
  for each row execute function audit.log_row_change();
create trigger lookups_audit after insert or update on public.lookups
  for each row execute function audit.log_row_change();
create trigger vehicle_statuses_audit after insert or update on public.vehicle_statuses
  for each row execute function audit.log_row_change();
