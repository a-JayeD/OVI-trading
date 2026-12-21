-- =============================================================================
-- OVI DRIVE — Migration 0300: Customers, leads, pipeline, follow-ups,
--                             appointments
-- =============================================================================

create table public.customers (
  id                    uuid primary key default gen_random_uuid(),
  customer_no           text not null unique default app.next_number('CU'),
  customer_type         text not null default 'individual' check (customer_type in ('individual', 'corporate')),
  full_name             text not null check (length(trim(full_name)) > 1),
  company_name          text,
  designation           text,
  phone                 text not null,
  phone_key             text generated always as (app.normalize_phone(phone)) stored,
  alt_phone             text,
  email                 text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  address               text,
  city                  text,
  preferred_channel     text,
  preferred_channel_cat text generated always as ('communication_channel') stored,
  source                text,
  source_cat            text generated always as ('lead_source') stored,
  interests             text,
  assigned_employee_id  uuid references public.employees(id),
  notes                 text,
  merged_into_id        uuid references public.customers(id),
  merged_at             timestamptz,
  is_active             boolean not null default true,
  created_at            timestamptz not null default now(),
  created_by            uuid references public.employees(id),
  updated_at            timestamptz not null default now(),
  updated_by            uuid references public.employees(id),
  foreign key (preferred_channel_cat, preferred_channel) references public.lookups (category, code),
  foreign key (source_cat, source) references public.lookups (category, code),
  check (merged_into_id is null or merged_into_id <> id),
  check (customer_type = 'individual' or company_name is not null)
);
-- One live customer per phone number (merged records are excluded).
create unique index customers_phone_uq on public.customers (phone_key) where merged_into_id is null;
create index customers_assigned_idx on public.customers (assigned_employee_id);
create index customers_name_idx on public.customers (lower(full_name));

-- Sales pipeline stages (configurable). outcome drives open/won/lost logic.
create table public.lead_stages (
  code         text primary key check (code ~ '^[a-z_]+$'),
  label        text not null,
  sort_order   int not null,
  outcome      text not null default 'open' check (outcome in ('open', 'won', 'lost')),
  probability  int not null default 0 check (probability between 0 and 100),
  is_system    boolean not null default false,
  is_active    boolean not null default true
);

create table public.leads (
  id                    uuid primary key default gen_random_uuid(),
  lead_no               text not null unique default app.next_number('LD'),
  customer_id           uuid not null references public.customers(id),
  vehicle_id            uuid references public.vehicles(id),
  interest_brand_id     uuid references public.vehicle_brands(id),
  interest_model_id     uuid references public.vehicle_models(id),
  preferred_specs       text,
  budget_min            numeric(16,2) check (budget_min >= 0),
  budget_max            numeric(16,2) check (budget_max >= 0),
  purchase_timeline     text check (purchase_timeline in ('immediate', 'within_1_month', '1_3_months', '3_6_months', 'exploring')),
  source                text not null,
  source_cat            text generated always as ('lead_source') stored,
  source_detail         text,
  stage                 text not null default 'new' references public.lead_stages(code),
  priority              text not null default 'medium' check (priority in ('low', 'medium', 'high', 'urgent')),
  assigned_employee_id  uuid references public.employees(id),
  next_follow_up_at     timestamptz,
  last_contacted_at     timestamptz,
  lost_reason           text,
  lost_reason_cat       text generated always as ('lead_loss_reason') stored,
  lost_notes            text,
  closed_at             timestamptz,
  notes                 text,
  created_at            timestamptz not null default now(),
  created_by            uuid references public.employees(id),
  updated_at            timestamptz not null default now(),
  updated_by            uuid references public.employees(id),
  foreign key (source_cat, source) references public.lookups (category, code),
  foreign key (lost_reason_cat, lost_reason) references public.lookups (category, code),
  check (budget_min is null or budget_max is null or budget_min <= budget_max)
);
create index leads_customer_idx on public.leads (customer_id);
create index leads_assigned_idx on public.leads (assigned_employee_id, stage);
create index leads_stage_idx on public.leads (stage);
create index leads_follow_up_idx on public.leads (next_follow_up_at) where next_follow_up_at is not null;
create index leads_vehicle_idx on public.leads (vehicle_id);
create index leads_created_idx on public.leads (created_at desc);

-- Lead activities: calls, meetings, notes, follow-ups (tasks with due dates)
create table public.lead_activities (
  id             uuid primary key default gen_random_uuid(),
  lead_id        uuid references public.leads(id),
  customer_id    uuid not null references public.customers(id),
  activity_type  text not null check (activity_type in
                   ('call', 'whatsapp', 'email', 'sms', 'meeting', 'showroom_visit',
                    'test_drive', 'note', 'follow_up', 'stage_change', 'assignment')),
  direction      text check (direction in ('inbound', 'outbound')),
  summary        text not null check (length(trim(summary)) > 0),
  outcome        text,
  occurred_at    timestamptz not null default now(),
  due_at         timestamptz,
  completed_at   timestamptz,
  employee_id    uuid references public.employees(id),
  created_at     timestamptz not null default now(),
  created_by     uuid references public.employees(id),
  check (activity_type <> 'follow_up' or due_at is not null)
);
create index lead_activities_lead_idx on public.lead_activities (lead_id, occurred_at desc);
create index lead_activities_customer_idx on public.lead_activities (customer_id, occurred_at desc);
create index lead_activities_due_idx on public.lead_activities (employee_id, due_at)
  where activity_type = 'follow_up' and completed_at is null;

-- Assignment history (written by trigger whenever leads.assigned_employee_id changes)
create table public.lead_assignments (
  id             bigint generated always as identity primary key,
  lead_id        uuid not null references public.leads(id),
  from_employee  uuid references public.employees(id),
  to_employee    uuid references public.employees(id),
  assigned_by    uuid references public.employees(id),
  assigned_at    timestamptz not null default now()
);
create index lead_assignments_lead_idx on public.lead_assignments (lead_id, assigned_at desc);

-- -----------------------------------------------------------------------------
-- Appointments & test drives. Exclusion constraints prevent an employee — or
-- a vehicle used for a test drive — from being double-booked.
-- -----------------------------------------------------------------------------
create table public.appointments (
  id                uuid primary key default gen_random_uuid(),
  appointment_type  text not null default 'showroom_visit'
                    check (appointment_type in ('showroom_visit', 'test_drive', 'consultation', 'delivery')),
  customer_id       uuid not null references public.customers(id),
  lead_id           uuid references public.leads(id),
  vehicle_id        uuid references public.vehicles(id),
  employee_id       uuid not null references public.employees(id),
  branch_id         uuid references public.branches(id),
  starts_at         timestamptz not null,
  ends_at           timestamptz not null,
  status            text not null default 'scheduled'
                    check (status in ('scheduled', 'confirmed', 'arrived', 'completed', 'cancelled', 'no_show')),
  notes             text,
  outcome_notes     text,
  cancellation_reason text,
  created_at        timestamptz not null default now(),
  created_by        uuid references public.employees(id),
  updated_at        timestamptz not null default now(),
  updated_by        uuid references public.employees(id),
  check (ends_at > starts_at),
  check (ends_at - starts_at <= interval '12 hours'),
  check (appointment_type <> 'test_drive' or vehicle_id is not null),
  constraint appointments_employee_no_overlap exclude using gist (
    employee_id with =, tstzrange(starts_at, ends_at) with &&
  ) where (status in ('scheduled', 'confirmed', 'arrived')),
  constraint appointments_vehicle_no_overlap exclude using gist (
    vehicle_id with =, tstzrange(starts_at, ends_at) with &&
  ) where (appointment_type = 'test_drive' and status in ('scheduled', 'confirmed', 'arrived'))
);
create index appointments_starts_idx on public.appointments (starts_at);
create index appointments_customer_idx on public.appointments (customer_id);

-- -----------------------------------------------------------------------------
-- Triggers
-- -----------------------------------------------------------------------------

-- Test drives are only allowed for vehicles flagged test_drive_allowed.
create or replace function app.guard_test_drive() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.appointment_type = 'test_drive' and not exists (
    select 1 from public.vehicles v where v.id = new.vehicle_id and v.test_drive_allowed
  ) then
    raise exception 'This vehicle is not available for test drives' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger appointments_guard_test_drive before insert or update of vehicle_id, appointment_type on public.appointments
  for each row execute function app.guard_test_drive();

-- Keep lead stage / closure consistent with the stage outcome, and record
-- assignment history + stage-change activities.
create or replace function app.lead_lifecycle() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_outcome text;
  v_label   text;
begin
  select outcome, label into v_outcome, v_label from public.lead_stages where code = new.stage;
  -- "Won" is set by the sale workflow only, so conversion figures always
  -- correspond to a recorded sale.
  if v_outcome = 'won' and (tg_op = 'INSERT' or new.stage is distinct from old.stage)
     and coalesce(current_setting('app.status_change', true), '') <> 'on' then
    raise exception 'Leads are marked Won automatically when a sale is completed' using errcode = 'P0001';
  end if;
  if v_outcome = 'lost' and new.lost_reason is null then
    raise exception 'A loss reason is required when marking a lead as lost' using errcode = 'P0001';
  end if;
  if v_outcome = 'open' then
    new.closed_at := null;
    new.lost_reason := null;
  elsif tg_op = 'INSERT' or new.stage is distinct from old.stage then
    new.closed_at := now();
  end if;
  return new;
end $$;
create trigger leads_lifecycle before insert or update of stage, lost_reason on public.leads
  for each row execute function app.lead_lifecycle();

create or replace function app.lead_history() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_label text;
begin
  if tg_op = 'INSERT' then
    if new.assigned_employee_id is not null then
      insert into public.lead_assignments (lead_id, from_employee, to_employee, assigned_by)
      values (new.id, null, new.assigned_employee_id, app.me());
    end if;
    return new;
  end if;
  if new.assigned_employee_id is distinct from old.assigned_employee_id then
    insert into public.lead_assignments (lead_id, from_employee, to_employee, assigned_by)
    values (new.id, old.assigned_employee_id, new.assigned_employee_id, app.me());
  end if;
  if new.stage is distinct from old.stage then
    select label into v_label from public.lead_stages where code = new.stage;
    insert into public.lead_activities (lead_id, customer_id, activity_type, summary, employee_id, created_by)
    values (new.id, new.customer_id, 'stage_change', 'Stage changed to ' || v_label, app.me(), app.me());
  end if;
  return new;
end $$;
create trigger leads_history after insert or update of assigned_employee_id, stage on public.leads
  for each row execute function app.lead_history();

-- Maintain leads.next_follow_up_at and last_contacted_at from activities.
create or replace function app.refresh_lead_follow_up() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_lead uuid := coalesce(new.lead_id, old.lead_id);
begin
  if v_lead is null then
    return null;
  end if;
  update public.leads l set
    next_follow_up_at = (
      select min(a.due_at) from public.lead_activities a
      where a.lead_id = v_lead and a.activity_type = 'follow_up' and a.completed_at is null
    ),
    last_contacted_at = greatest(l.last_contacted_at, (
      select max(a.occurred_at) from public.lead_activities a
      where a.lead_id = v_lead
        and a.activity_type in ('call', 'whatsapp', 'email', 'sms', 'meeting', 'showroom_visit', 'test_drive')
    ))
  where l.id = v_lead;
  return null;
end $$;
create trigger lead_activities_refresh after insert or update or delete on public.lead_activities
  for each row execute function app.refresh_lead_follow_up();

create trigger customers_stamp before insert or update on public.customers
  for each row execute function app.stamp_actor();
create trigger leads_stamp before insert or update on public.leads
  for each row execute function app.stamp_actor();
create trigger lead_activities_stamp before insert on public.lead_activities
  for each row execute function app.stamp_actor();
create trigger appointments_stamp before insert or update on public.appointments
  for each row execute function app.stamp_actor();

create trigger customers_audit after insert or update on public.customers
  for each row execute function audit.log_row_change();
create trigger leads_audit after insert or update on public.leads
  for each row execute function audit.log_row_change('next_follow_up_at', 'last_contacted_at');
create trigger appointments_audit after insert or update on public.appointments
  for each row execute function audit.log_row_change();
create trigger lead_stages_audit after insert or update on public.lead_stages
  for each row execute function audit.log_row_change();
