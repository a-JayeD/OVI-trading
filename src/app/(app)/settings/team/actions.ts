"use server";

import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { PERMISSIONS } from "@/lib/permissions";
import { formObject, runAction, zf } from "@/server/actions";
import { requireContext } from "@/server/context";
import { withSystem } from "@/server/db";
import { env, ownsPasswords } from "@/server/env";

const employeeSchema = z.object({
  employee_code: zf.required("Employee ID", 30),
  full_name: zf.required("Full name", 160),
  email: z.string().trim().toLowerCase().email("Enter a valid email").max(200),
  phone: zf.text(40), position: zf.text(120), department: zf.text(120),
  branch_id: zf.uuid(), reporting_manager_id: zf.uuid(),
});

function tempPassword() {
  return randomBytes(9).toString("base64url") + "!7a";
}

/**
 * Invite-only onboarding. Supabase mode sends an invitation email; otherwise
 * the account gets a temporary password, shown once, which the employee is
 * asked to replace when they sign in.
 */
export async function createEmployee(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    if (!ctx.can("team.manage")) return { ok: false, error: "You do not have permission to add employees." };
    const d = employeeSchema.parse(formObject(fd));
    const roles = fd.getAll("roles").map(String).filter((r) => /^[0-9a-f-]{36}$/i.test(r));

    // 1. Employee record + roles as the current user (RLS and role guards apply)
    const employeeId = await ctx.db(async (sql) => {
      const [e] = await sql<{ id: string }[]>`insert into public.employees ${sql({
        ...Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v ?? null])), account_status: "invited",
      } as never)} returning id`;
      for (const r of roles) await sql`insert into public.employee_roles (employee_id, role_id) values (${e!.id}, ${r})`;
      return e!.id;
    });

    // 2. Auth account (privileged — only after the permission check above)
    let message: string;
    let userId: string;
    if (ownsPasswords()) {
      const password = tempPassword();
      const [u] = await withSystem((sql) => sql<{ id: string }[]>`
        insert into auth.users (email, encrypted_password, email_confirmed_at, raw_app_meta_data)
        values (${d.email}, extensions.crypt(${password}, extensions.gen_salt('bf', 10)), now(),
                '{"must_change_password": true}'::jsonb) returning id`);
      userId = u!.id;
      message = `Account created. Temporary password (shown once): ${password}`;
    } else {
      const admin = createClient(env().NEXT_PUBLIC_SUPABASE_URL!, env().SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
      const { data, error } = await admin.auth.admin.inviteUserByEmail(d.email, { redirectTo: `${env().APP_URL ?? ""}/auth/confirm` });
      if (error || !data.user) throw new Error(`Invitation failed: ${error?.message ?? "unknown error"}`);
      userId = data.user.id;
      message = `Invitation emailed to ${d.email}`;
    }
    await withSystem((sql) => sql`update public.employees set user_id = ${userId}, account_status = 'active' where id = ${employeeId}`);
    revalidatePath("/settings/team");
    return { ok: true, message, sticky: ownsPasswords() };
  });
}

export async function updateEmployee(employeeId: string, _prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = employeeSchema.extend({
      account_status: z.enum(["active", "suspended", "deactivated", "invited"]),
      employment_status: z.enum(["active", "on_leave", "resigned", "terminated"]),
    }).parse(formObject(fd));
    if (employeeId === ctx.employee.id && d.account_status !== "active") return { ok: false, error: "You cannot suspend your own account." };
    const roles = new Set(fd.getAll("roles").map(String));
    await ctx.db(async (sql) => {
      const res = await sql`update public.employees set ${sql(Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v ?? null])) as never)} where id = ${employeeId}`;
      if (res.count === 0) throw Object.assign(new Error("denied"), { code: "42501" });
      const current = (await sql<{ role_id: string }[]>`select role_id from public.employee_roles where employee_id = ${employeeId}`).map((r) => r.role_id);
      for (const r of current) if (!roles.has(r)) await sql`delete from public.employee_roles where employee_id = ${employeeId} and role_id = ${r}`;
      for (const r of roles) if (!current.includes(r)) await sql`insert into public.employee_roles (employee_id, role_id) values (${employeeId}, ${r})`;
    });
    revalidatePath("/settings/team");
    return { ok: true, message: "Employee updated" };
  });
}

export async function resetEmployeePassword(employeeId: string, _prev: ActionResult, _fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    if (!ctx.can("team.manage")) return { ok: false, error: "You do not have permission to reset passwords." };
    const [emp] = await ctx.db((sql) => sql<{ user_id: string | null; email: string }[]>`select user_id, email from public.employees where id = ${employeeId}`);
    if (!emp?.user_id) return { ok: false, error: "This employee has no sign-in account yet." };
    if (ownsPasswords()) {
      const password = tempPassword();
      await withSystem((sql) => sql`
        update auth.users set encrypted_password = extensions.crypt(${password}, extensions.gen_salt('bf', 10)),
          raw_app_meta_data = raw_app_meta_data || '{"must_change_password": true}'::jsonb, updated_at = now()
        where id = ${emp.user_id}`);
      await withSystem((sql) => sql`select audit.log_security_event('auth.password_reset_by_admin', ${emp.user_id}::uuid, ${sql.json({ by: ctx.employee.id })})`);
      return { ok: true, message: `New temporary password (shown once): ${password}`, sticky: true };
    }
    const admin = createClient(env().NEXT_PUBLIC_SUPABASE_URL!, env().SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
    const { error } = await admin.auth.resetPasswordForEmail(emp.email, { redirectTo: `${env().APP_URL ?? ""}/auth/confirm` });
    if (error) throw new Error(error.message);
    return { ok: true, message: `Password reset link emailed to ${emp.email}` };
  });
}

export async function saveRole(roleId: string | null, _prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = z.object({ name: zf.required("Role name", 80), description: zf.text(300) }).parse(formObject(fd));
    const perms = new Set(fd.getAll("perms").map(String).filter((p) => (PERMISSIONS as readonly string[]).includes(p)));
    await ctx.db(async (sql) => {
      let id = roleId;
      if (id) {
        const res = await sql`update public.roles set name = ${d.name}, description = ${d.description ?? null} where id = ${id}`;
        if (res.count === 0) throw Object.assign(new Error("denied"), { code: "42501" });
      } else {
        const code = d.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40) || "role";
        [{ id }] = await sql<{ id: string }[]>`insert into public.roles (code, name, description) values (${code}, ${d.name}, ${d.description ?? null}) returning id`;
      }
      const [role] = await sql<{ is_superuser: boolean }[]>`select is_superuser from public.roles where id = ${id}`;
      if (role?.is_superuser) return; // Owner implicitly holds everything
      const current = (await sql<{ permission_code: string }[]>`select permission_code from public.role_permissions where role_id = ${id}`).map((r) => r.permission_code);
      for (const p of current) if (!perms.has(p)) await sql`delete from public.role_permissions where role_id = ${id} and permission_code = ${p}`;
      for (const p of perms) if (!current.includes(p)) await sql`insert into public.role_permissions (role_id, permission_code) values (${id}, ${p})`;
    });
    revalidatePath("/settings/team");
    return { ok: true, message: roleId ? "Role updated" : "Role created" };
  });
}
