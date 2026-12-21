import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import type { Permission } from "@/lib/permissions";
import { getSessionUserId } from "./auth/session";
import { withUser, type Sql } from "./db";

export interface Employee {
  id: string;
  fullName: string;
  email: string;
  position: string | null;
  roles: string[];
}

export interface Ctx {
  userId: string;
  employee: Employee;
  permissions: ReadonlySet<Permission>;
  can: (p: Permission) => boolean;
  canAny: (...p: Permission[]) => boolean;
  /** Run queries as this user, with RLS applied. */
  db: <T>(fn: (sql: Sql) => Promise<T>) => Promise<T>;
}

type Resolved = { status: "anonymous" } | { status: "inactive"; userId: string } | { status: "ok"; ctx: Ctx };

/** Resolves the signed-in employee once per request. */
export const resolveContext = cache(async (): Promise<Resolved> => {
  const userId = await getSessionUserId();
  if (!userId) return { status: "anonymous" };

  const data = await withUser(userId, async (sql) => {
    const [emp] = await sql<{ id: string; full_name: string; email: string; position: string | null; account_status: string }[]>`
      select id, full_name, email, position, account_status from public.employees where user_id = ${userId}`;
    if (!emp || emp.account_status !== "active") return null;
    const perms = await sql<{ code: Permission }[]>`select app.my_permissions() as code`;
    const roles = await sql<{ name: string }[]>`
      select r.name from public.employee_roles er join public.roles r on r.id = er.role_id
      where er.employee_id = ${emp.id} and r.is_active order by r.is_superuser desc, r.name`;
    return { emp, perms: perms.map((p) => p.code), roles: roles.map((r) => r.name) };
  });
  if (!data) return { status: "inactive", userId };

  const permissions = new Set<Permission>(data.perms);
  const ctx: Ctx = {
    userId,
    employee: {
      id: data.emp.id,
      fullName: data.emp.full_name,
      email: data.emp.email,
      position: data.emp.position,
      roles: data.roles,
    },
    permissions,
    can: (p) => permissions.has(p),
    canAny: (...ps) => ps.some((p) => permissions.has(p)),
    db: (fn) => withUser(userId, fn),
  };
  return { status: "ok", ctx };
});

/** For pages and server actions: signed-in, active employee or redirect. */
export async function requireContext(): Promise<Ctx> {
  const r = await resolveContext();
  if (r.status === "anonymous") redirect("/login");
  if (r.status === "inactive") redirect("/no-access");
  return r.ctx;
}

/** Require at least one of the permissions, otherwise show the forbidden page. */
export async function requirePermission(...perms: Permission[]): Promise<Ctx> {
  const ctx = await requireContext();
  if (!ctx.canAny(...perms)) redirect("/forbidden");
  return ctx;
}
