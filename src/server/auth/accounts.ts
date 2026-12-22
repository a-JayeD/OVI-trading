import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { withSystem } from "../db";
import { env } from "../env";

/** Account operations when password hashes live in this database (AUTH_MODE=password or local). */

/** Verify the current password and replace it. Returns false if the current password is wrong. */
export async function changePassword(userId: string, current: string, next: string): Promise<boolean> {
  return withSystem(async (sql) => {
    const res = await sql`
      update auth.users
      set encrypted_password = extensions.crypt(${next}, extensions.gen_salt('bf', 10)),
          raw_app_meta_data = raw_app_meta_data - 'must_change_password', updated_at = now()
      where id = ${userId} and encrypted_password = extensions.crypt(${current}, encrypted_password)`;
    if (res.count === 0) return false;
    await sql`select audit.log_security_event('auth.password_changed', ${userId}::uuid, '{}'::jsonb)`;
    return true;
  });
}

/** First-run setup is open only while no employee exists and a setup code is configured. */
export async function setupAvailable(): Promise<boolean> {
  if (env().AUTH_MODE !== "password" || !env().SETUP_CODE) return false;
  const [row] = await withSystem((sql) => sql<{ empty: boolean }[]>`select not exists (select 1 from public.employees) as empty`);
  return row?.empty ?? false;
}

export function setupCodeMatches(given: string): boolean {
  const expected = env().SETUP_CODE;
  if (!expected) return false;
  const digest = (v: string) => createHash("sha256").update(v).digest();
  return timingSafeEqual(digest(given.trim()), digest(expected));
}

/** Create the first Owner. The lock makes simultaneous submissions create only one. */
export async function createFirstOwner(d: { fullName: string; email: string; password: string }): Promise<boolean> {
  return withSystem(async (sql) => {
    await sql`select pg_advisory_xact_lock(hashtext('ovi-first-owner'))`;
    const [{ empty }] = await sql<{ empty: boolean }[]>`select not exists (select 1 from public.employees) as empty`;
    if (!empty) return false;
    const [user] = await sql<{ id: string }[]>`
      insert into auth.users (email, encrypted_password, email_confirmed_at)
      values (${d.email}, extensions.crypt(${d.password}, extensions.gen_salt('bf', 10)), now()) returning id`;
    const [employee] = await sql<{ id: string }[]>`
      insert into public.employees (user_id, employee_code, full_name, email, account_status)
      values (${user!.id}, 'EMP-0001', ${d.fullName}, ${d.email}, 'active') returning id`;
    const roles = await sql`
      insert into public.employee_roles (employee_id, role_id)
      select ${employee!.id}, id from public.roles where code = 'owner'`;
    if (roles.count !== 1) throw new Error("The owner role is missing. Run the database migrations.");
    await sql`select audit.log_security_event('auth.first_owner_created', ${user!.id}::uuid, ${sql.json({ email: d.email })})`;
    return true;
  });
}
