-- =============================================================================
-- OVI DRIVE — Migration 0100: Platform foundation
-- -----------------------------------------------------------------------------
-- Company settings, business policies, branches, employees, roles &
-- permissions, numbering, audit infrastructure and shared helper functions.
--
-- Conventions used across all migrations
--   * public schema  : business tables (RLS enabled on every table).
--   * app schema     : private helpers and workflow functions. NOT exposed via
--                      the Supabase Data API, so it cannot be called over REST.
--   * audit schema   : append-only audit log.
--   * Every SECURITY DEFINER function pins `search_path = ''` and fully
--     qualifies every object to prevent search-path hijacking.
--   * Money is numeric(16,2). Foreign currency rows store the exchange rate
--     used at transaction time and a generated BDT amount, so historical
--     values never change when rates move.
-- =============================================================================

create schema if not exists extensions;
create extension if not exists btree_gist with schema extensions;

create schema if not exists app;
create schema if not exists audit;

-- -----------------------------------------------------------------------------
-- Company settings (single row) — branding & public details are editable and
-- must be approved by management before production use (details_verified).
-- -----------------------------------------------------------------------------
create table public.company_settings (
  id                boolean primary key default true check (id),
  company_name      text not null,
  legal_name        text,
  parent_company    text,
  product_name      text not null default 'OVI DRIVE',
  product_tagline   text default 'One Platform. Complete Business Control.',
  company_slogan    text,
  address           text,
  phone             text,
  whatsapp_number   text,
  email             text,
  website           text,
  logo_path         text,
  opening_hours     text,
  base_currency     char(3) not null default 'BDT' check (base_currency ~ '^[A-Z]{3}$'),
  timezone          text not null default 'Asia/Dhaka',
  default_locale    text not null default 'en' check (default_locale in ('en', 'bn')),
  quotation_terms   text,
  details_verified  boolean not null default false,
  details_verified_at timestamptz,
  updated_at        timestamptz not null default now(),
  updated_by        uuid
);
comment on table public.company_settings is
  'Single-row company profile and branding. details_verified must be set by management before go-live.';

-- -----------------------------------------------------------------------------
-- Business policies (single row). Defaults are deliberately conservative
-- (approval required) and flagged as unreviewed until management confirms.
-- -----------------------------------------------------------------------------
create table public.business_policies (
  id                              boolean primary key default true check (id),
  reservation_default_days        int not null default 7 check (reservation_default_days between 1 and 365),
  reservation_requires_approval   boolean not null default true,
  reservation_min_deposit_pct     numeric(5,2) check (reservation_min_deposit_pct between 0 and 100),
  quotation_validity_days         int not null default 7 check (quotation_validity_days between 1 and 365),
  -- Discounts at or below this % of the quoted price need no approval.
  discount_auto_approve_pct       numeric(5,2) not null default 0 check (discount_auto_approve_pct between 0 and 100),
  -- Holders of sales.discount.approve may approve up to this %. NULL = only
  -- holders of sales.discount.approve_any may approve any discount.
  discount_manager_limit_pct      numeric(5,2) check (discount_manager_limit_pct between 0 and 100),
  -- Expenses with BDT amount above this need approval. 0 = every expense.
  expense_approval_threshold      numeric(16,2) not null default 0 check (expense_approval_threshold >= 0),
  inventory_ageing_alert_days     int not null default 90 check (inventory_ageing_alert_days > 0),
  inventory_attention_days        int not null default 14 check (inventory_attention_days > 0),
  payment_due_days_default        int not null default 7 check (payment_due_days_default >= 0),
  allow_delivery_with_balance     boolean not null default false,
  -- Public website catalogue display rules
  website_show_reserved           boolean not null default true,
  website_show_sold               boolean not null default false,
  reviewed_at                     timestamptz,
  reviewed_by                     uuid,
  updated_at                      timestamptz not null default now(),
  updated_by                      uuid,
  check (discount_manager_limit_pct is null or discount_manager_limit_pct >= discount_auto_approve_pct)
);
comment on table public.business_policies is
  'Configurable operating policies. reviewed_at IS NULL means management has not yet confirmed the defaults.';

-- -----------------------------------------------------------------------------
-- Branches / locations
-- -----------------------------------------------------------------------------
create table public.branches (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  address     text,
  phone       text,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index branches_name_uq on public.branches (lower(name));

-- -----------------------------------------------------------------------------
-- Permissions catalogue (system-defined; codes are referenced by RLS policies)
-- Roles and role→permission mapping are fully configurable.
-- -----------------------------------------------------------------------------
create table public.permissions (
  code          text primary key check (code ~ '^[a-z_]+(\.[a-z_]+)+$'),
  module        text not null,
  label         text not null,
  description   text,
  is_sensitive  boolean not null default false,
  sort_order    int not null default 0
);

create table public.roles (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique check (code ~ '^[a-z][a-z0-9_]*$'),
  name          text not null,
  description   text,
  -- A superuser role implicitly holds every permission (the Owner role).
  is_superuser  boolean not null default false,
  is_system     boolean not null default false,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table public.role_permissions (
  role_id         uuid not null references public.roles(id) on delete cascade,
  permission_code text not null references public.permissions(code) on delete cascade,
  granted_at      timestamptz not null default now(),
  primary key (role_id, permission_code)
);

-- -----------------------------------------------------------------------------
-- Employees (linked 1:1 to an auth user once they accept an invitation)
-- -----------------------------------------------------------------------------
create table public.employees (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid unique references auth.users(id) on delete set null,
  employee_code         text not null unique,
  full_name             text not null check (length(trim(full_name)) > 1),
  email                 text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone                 text,
  position              text,
  department            text,
  branch_id             uuid references public.branches(id),
  reporting_manager_id  uuid references public.employees(id),
  account_status        text not null default 'invited'
                        check (account_status in ('invited', 'active', 'suspended', 'deactivated')),
  employment_status     text not null default 'active'
                        check (employment_status in ('active', 'on_leave', 'resigned', 'terminated')),
  last_login_at         timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  created_by            uuid references public.employees(id),
  updated_by            uuid references public.employees(id),
  check (reporting_manager_id is null or reporting_manager_id <> id)
);
create unique index employees_email_uq on public.employees (lower(email));

create table public.employee_roles (
  employee_id  uuid not null references public.employees(id) on delete cascade,
  role_id      uuid not null references public.roles(id) on delete restrict,
  assigned_at  timestamptz not null default now(),
  assigned_by  uuid references public.employees(id),
  primary key (employee_id, role_id)
);
create index employee_roles_role_idx on public.employee_roles (role_id);

-- =============================================================================
-- Helper functions used by RLS policies and workflows
-- =============================================================================

-- Company timezone (defaults to Asia/Dhaka) and "today" in that timezone.
create or replace function app.tz() returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select timezone from public.company_settings where id), 'Asia/Dhaka')
$$;

create or replace function app.today() returns date
language sql stable set search_path = '' as $$
  select (now() at time zone app.tz())::date
$$;

-- The active employee record for the current authenticated user (or NULL).
create or replace function app.me() returns uuid
language sql stable security definer set search_path = '' as $$
  select e.id
  from public.employees e
  where e.user_id = auth.uid()
    and e.account_status = 'active'
$$;

-- Does the current user hold permission p_code (directly via an active role,
-- or via a superuser role)? Suspended/deactivated employees hold nothing.
create or replace function app.has_perm(p_code text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.employees e
    join public.employee_roles er on er.employee_id = e.id
    join public.roles r on r.id = er.role_id and r.is_active
    left join public.role_permissions rp on rp.role_id = r.id and rp.permission_code = p_code
    where e.user_id = auth.uid()
      and e.account_status = 'active'
      and (r.is_superuser or rp.permission_code is not null)
  )
$$;

-- All permission codes of the current user (used by the app to render UI;
-- the database still enforces every permission independently).
create or replace function app.my_permissions() returns setof text
language sql stable security definer set search_path = '' as $$
  select p.code
  from public.permissions p
  where exists (
    select 1
    from public.employees e
    join public.employee_roles er on er.employee_id = e.id
    join public.roles r on r.id = er.role_id and r.is_active
    left join public.role_permissions rp on rp.role_id = r.id and rp.permission_code = p.code
    where e.user_id = auth.uid()
      and e.account_status = 'active'
      and (r.is_superuser or rp.permission_code is not null)
  )
$$;

-- Raise a uniform permission error (SQLSTATE 42501 = insufficient_privilege).
create or replace function app.require_perm(p_code text) returns void
language plpgsql stable set search_path = '' as $$
begin
  if not app.has_perm(p_code) then
    raise exception 'Permission denied: % is required', p_code
      using errcode = '42501';
  end if;
end $$;

-- Raise a business-rule violation (SQLSTATE P0001 with a readable message).
create or replace function app.fail(p_message text) returns void
language plpgsql volatile set search_path = '' as $$
begin
  raise exception '%', p_message using errcode = 'P0001';
end $$;

-- -----------------------------------------------------------------------------
-- Human-readable document numbers, e.g. VH-2026-00012 (per prefix, per year)
-- -----------------------------------------------------------------------------
create table app.number_sequences (
  prefix      text not null,
  period      text not null,
  last_value  bigint not null default 0,
  primary key (prefix, period)
);

create or replace function app.next_number(p_prefix text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_period text := to_char(now() at time zone app.tz(), 'YYYY');
  v_value  bigint;
begin
  insert into app.number_sequences as s (prefix, period, last_value)
  values (p_prefix, v_period, 1)
  on conflict (prefix, period) do update set last_value = s.last_value + 1
  returning last_value into v_value;
  return p_prefix || '-' || v_period || '-' || lpad(v_value::text, 5, '0');
end $$;

-- -----------------------------------------------------------------------------
-- Generic triggers
-- -----------------------------------------------------------------------------

-- Maintains updated_at / updated_by and stamps created_by from the session,
-- so these columns can never be forged by the client.
create or replace function app.stamp_actor() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := app.me();
  v_row jsonb := to_jsonb(new);
begin
  if tg_op = 'INSERT' then
    if v_row ? 'created_by' then
      new := jsonb_populate_record(new, jsonb_build_object('created_by', coalesce(v_me, (v_row->>'created_by')::uuid)));
    end if;
  else
    if v_row ? 'created_by' and (to_jsonb(old)->>'created_by') is distinct from (v_row->>'created_by') then
      new := jsonb_populate_record(new, jsonb_build_object('created_by', to_jsonb(old)->'created_by'));
    end if;
  end if;
  if v_row ? 'updated_at' then
    new := jsonb_populate_record(new, jsonb_build_object('updated_at', now()));
  end if;
  if v_row ? 'updated_by' then
    new := jsonb_populate_record(new, jsonb_build_object('updated_by', coalesce(v_me, (v_row->>'updated_by')::uuid)));
  end if;
  return new;
end $$;

-- Financial and historical records are never deleted; they are voided,
-- reversed or cancelled with a reason instead.
create or replace function app.prevent_delete() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception '% records cannot be deleted; void, reverse or cancel them instead', tg_table_name
    using errcode = '42501';
end $$;

-- Phone normalisation for duplicate detection (Bangladesh-aware but generic):
-- digits only; +8801XXXXXXXXX / 8801XXXXXXXXX → 01XXXXXXXXX.
create or replace function app.normalize_phone(p text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select case
    when p is null then null
    else (
      with d as (select regexp_replace(p, '[^0-9]', '', 'g') as digits)
      select case
        when digits ~ '^8801[0-9]{9}$' then substr(digits, 3)
        when digits ~ '^1[0-9]{9}$' then '0' || digits
        when digits = '' then null
        else digits
      end from d
    )
  end
$$;

-- =============================================================================
-- Audit log (append-only)
-- =============================================================================
create table audit.audit_logs (
  id                 bigint generated always as identity primary key,
  occurred_at        timestamptz not null default now(),
  actor_user_id      uuid,
  actor_employee_id  uuid,
  category           text not null default 'data'
                     check (category in ('data', 'security', 'workflow', 'approval', 'document', 'system')),
  action             text not null,
  table_name         text,
  record_id          text,
  old_values         jsonb,
  new_values         jsonb,
  changed_fields     text[],
  context            jsonb
);
create index audit_logs_occurred_idx on audit.audit_logs (occurred_at desc);
create index audit_logs_record_idx on audit.audit_logs (table_name, record_id);
create index audit_logs_actor_idx on audit.audit_logs (actor_employee_id, occurred_at desc);

-- Block every UPDATE / DELETE / TRUNCATE, even by the table owner.
create or replace function audit.prevent_mutation() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Audit history is append-only' using errcode = '42501';
end $$;

create trigger audit_logs_no_update before update or delete on audit.audit_logs
  for each row execute function audit.prevent_mutation();
create trigger audit_logs_no_truncate before truncate on audit.audit_logs
  for each statement execute function audit.prevent_mutation();

-- Generic row-change auditing. Optional trigger args name extra columns to
-- ignore when computing the diff.
create or replace function audit.log_row_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_old     jsonb;
  v_new     jsonb;
  v_changed text[];
  v_ignore  text[] := array['updated_at', 'updated_by', 'last_activity_at'];
  v_id      text;
begin
  if tg_nargs > 0 then
    v_ignore := v_ignore || tg_argv::text[];
  end if;

  if tg_op = 'INSERT' then
    v_new := to_jsonb(new);
  elsif tg_op = 'DELETE' then
    v_old := to_jsonb(old);
  else
    v_old := to_jsonb(old);
    v_new := to_jsonb(new);
    select array_agg(n.key order by n.key) into v_changed
    from jsonb_each(v_new) n
    where not (n.key = any (v_ignore))
      and n.value is distinct from (v_old -> n.key);
    if v_changed is null then
      return new;
    end if;
    select jsonb_object_agg(k, v_old -> k) into v_old from unnest(v_changed) k;
    select jsonb_object_agg(k, v_new -> k) into v_new from unnest(v_changed) k;
  end if;

  v_id := coalesce(to_jsonb(coalesce(new, old)) ->> 'id', to_jsonb(coalesce(new, old)) ->> 'vehicle_id');

  insert into audit.audit_logs (actor_user_id, actor_employee_id, category, action,
                                table_name, record_id, old_values, new_values, changed_fields)
  values (auth.uid(), app.me(), 'data', lower(tg_op),
          tg_table_name, v_id, v_old, v_new, v_changed);
  return coalesce(new, old);
end $$;

-- Explicit domain events (status changes, approvals, security events).
create or replace function audit.log_event(
  p_category  text,
  p_action    text,
  p_table     text,
  p_record_id text,
  p_context   jsonb default null,
  p_old       jsonb default null,
  p_new       jsonb default null
) returns void
language sql security definer set search_path = '' as $$
  insert into audit.audit_logs (actor_user_id, actor_employee_id, category, action,
                                table_name, record_id, context, old_values, new_values)
  values (auth.uid(), app.me(), p_category, p_action, p_table, p_record_id, p_context, p_old, p_new);
$$;

-- Server-side security events (login success/failure, sign-out). Called by
-- the application with its privileged connection, never by end users.
create or replace function audit.log_security_event(
  p_action    text,
  p_user_id   uuid,
  p_context   jsonb
) returns void
language sql security definer set search_path = '' as $$
  insert into audit.audit_logs (actor_user_id, actor_employee_id, category, action, table_name, record_id, context)
  values (p_user_id,
          (select id from public.employees where user_id = p_user_id),
          'security', p_action, 'auth.users', p_user_id::text, p_context);
$$;

-- =============================================================================
-- Guard rails on roles
-- =============================================================================

-- There must always be at least one active employee holding a superuser role.
create or replace function app.guard_last_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1
    from public.employee_roles er
    join public.roles r on r.id = er.role_id and r.is_superuser and r.is_active
    join public.employees e on e.id = er.employee_id and e.account_status = 'active'
  ) and exists (select 1 from public.employees where account_status = 'active') then
    raise exception 'At least one active Owner (superuser) account is required'
      using errcode = 'P0001';
  end if;
  return null;
end $$;

create constraint trigger employee_roles_last_owner
  after delete or update on public.employee_roles
  deferrable initially deferred
  for each row execute function app.guard_last_owner();
create constraint trigger employees_last_owner
  after update of account_status on public.employees
  deferrable initially deferred
  for each row execute function app.guard_last_owner();

-- Only a superuser may grant or revoke the superuser role, and system roles
-- cannot be deleted.
create or replace function app.guard_roles() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_role public.roles;
begin
  if tg_table_name = 'roles' then
    if tg_op = 'DELETE' and old.is_system then
      raise exception 'System roles cannot be deleted' using errcode = 'P0001';
    end if;
    if tg_op in ('INSERT', 'UPDATE') and new.is_superuser
       and (tg_op = 'INSERT' or not old.is_superuser)
       and auth.uid() is not null then
      raise exception 'Superuser roles cannot be created through the application' using errcode = '42501';
    end if;
    return coalesce(new, old);
  end if;

  -- employee_roles
  select * into v_role from public.roles where id = coalesce(new.role_id, old.role_id);
  if v_role.is_superuser and auth.uid() is not null and not exists (
    select 1 from public.employees e
    join public.employee_roles er on er.employee_id = e.id
    join public.roles r on r.id = er.role_id and r.is_superuser
    where e.user_id = auth.uid() and e.account_status = 'active'
  ) then
    raise exception 'Only an Owner can grant or revoke the Owner role' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;

create trigger roles_guard before insert or update or delete on public.roles
  for each row execute function app.guard_roles();
create trigger employee_roles_guard before insert or update or delete on public.employee_roles
  for each row execute function app.guard_roles();

-- Stamping & audit triggers for foundation tables
create trigger company_settings_stamp before insert or update on public.company_settings
  for each row execute function app.stamp_actor();
create trigger business_policies_stamp before insert or update on public.business_policies
  for each row execute function app.stamp_actor();
create trigger branches_stamp before insert or update on public.branches
  for each row execute function app.stamp_actor();
create trigger roles_stamp before insert or update on public.roles
  for each row execute function app.stamp_actor();
create trigger employees_stamp before insert or update on public.employees
  for each row execute function app.stamp_actor();

create trigger company_settings_audit after insert or update on public.company_settings
  for each row execute function audit.log_row_change();
create trigger business_policies_audit after insert or update on public.business_policies
  for each row execute function audit.log_row_change();
create trigger roles_audit after insert or update or delete on public.roles
  for each row execute function audit.log_row_change();
create trigger role_permissions_audit after insert or delete on public.role_permissions
  for each row execute function audit.log_row_change();
create trigger employees_audit after insert or update on public.employees
  for each row execute function audit.log_row_change('last_login_at');
create trigger employee_roles_audit after insert or delete on public.employee_roles
  for each row execute function audit.log_row_change();
