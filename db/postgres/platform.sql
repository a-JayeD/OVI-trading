-- =============================================================================
-- Platform schema for plain managed Postgres (e.g. Neon) — AUTH_MODE=password.
-- -----------------------------------------------------------------------------
-- The migrations rely on a few objects that Supabase provides out of the box.
-- scripts/migrate.ts applies this file first when AUTH_MODE=password and the
-- database has no auth.users table. It is idempotent and never touches a
-- Supabase project, where auth.users already exists.
--   * roles anon and authenticated, which every request switches to (RLS)
--   * schema auth: users table, auth.uid(), auth.role(), auth.jwt()
--   * schema extensions with pgcrypto (bcrypt password hashes)
-- =============================================================================

do $$
begin
  if not exists (select from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
  -- Since PostgreSQL 16, creating a role does not let its creator SET ROLE to
  -- it. INHERIT FALSE keeps the owner from picking up these roles implicitly.
  execute format('grant anon, authenticated to %I with set true, inherit false', current_user);
end $$;

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create schema if not exists auth;

-- Password hashes live here: only the database owner may read this table.
create table if not exists auth.users (
  id                  uuid primary key default gen_random_uuid(),
  aud                 text default 'authenticated',
  role                text default 'authenticated',
  email               text unique,
  encrypted_password  text,
  email_confirmed_at  timestamptz,
  last_sign_in_at     timestamptz,
  raw_app_meta_data   jsonb not null default '{}'::jsonb,
  raw_user_meta_data  jsonb not null default '{}'::jsonb,
  banned_until        timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
revoke all on auth.users from public;

create or replace function auth.uid() returns uuid
language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;

create or replace function auth.role() returns text
language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role')
  )::text
$$;

create or replace function auth.jwt() returns jsonb
language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;

grant usage on schema auth, extensions to anon, authenticated;
grant execute on function auth.uid(), auth.role(), auth.jwt() to anon, authenticated;
