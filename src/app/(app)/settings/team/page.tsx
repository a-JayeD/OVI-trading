import { KeyRound, Pencil, Plus, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import { Checkbox, SelectField, TextareaField, TextField } from "@/components/ui/fields";
import { ActionModal } from "@/components/ui/interactive";
import { LinkTabs, toneFor } from "@/components/ui/list-tools";
import { Avatar, Badge, Button, Card, CardHeader, PageHeader, Table, Td, Th, Tr } from "@/components/ui/primitives";
import { humanize, relative } from "@/lib/format";
import { requirePermission } from "@/server/context";
import { createEmployee, resetEmployeePassword, saveRole, updateEmployee } from "./actions";

export const metadata: Metadata = { title: "Team & roles" };

type Emp = { id: string; employee_code: string; full_name: string; email: string; phone: string | null; position: string | null; department: string | null;
  branch_id: string | null; reporting_manager_id: string | null; account_status: string; employment_status: string; last_login_at: Date | null;
  role_ids: string[]; role_names: string[]; has_login: boolean };

export default async function TeamPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const ctx = await requirePermission("team.manage", "team.roles");
  const tab = (await searchParams).tab ?? (ctx.can("team.manage") ? "employees" : "roles");
  const data = await ctx.db(async (sql) => ({
    employees: await sql<Emp[]>`
      select e.id, e.employee_code, e.full_name, e.email, e.phone, e.position, e.department, e.branch_id, e.reporting_manager_id, e.account_status,
             e.employment_status, e.last_login_at, (e.user_id is not null) as has_login,
             coalesce(array_agg(r.id) filter (where r.id is not null), '{}') as role_ids,
             coalesce(array_agg(r.name order by r.name) filter (where r.id is not null), '{}') as role_names
      from public.employees e left join public.employee_roles er on er.employee_id = e.id left join public.roles r on r.id = er.role_id
      group by e.id order by e.account_status = 'active' desc, e.full_name`,
    roles: await sql<{ id: string; code: string; name: string; description: string | null; is_superuser: boolean; is_system: boolean; perms: string[]; members: number }[]>`
      select r.id, r.code, r.name, r.description, r.is_superuser, r.is_system,
             coalesce((select array_agg(rp.permission_code) from public.role_permissions rp where rp.role_id = r.id), '{}') as perms,
             (select count(*)::int from public.employee_roles er where er.role_id = r.id) as members
      from public.roles r where r.is_active order by r.is_superuser desc, r.is_system desc, r.name`,
    permissions: await sql<{ code: string; module: string; label: string; description: string | null; is_sensitive: boolean }[]>`
      select code, module, label, description, is_sensitive from public.permissions order by sort_order`,
    branches: await sql<{ id: string; name: string }[]>`select id, name from public.branches where is_active order by name`,
  }));
  const roleOpts = data.roles;
  const empOpts = data.employees.filter((e) => e.account_status === "active").map((e) => ({ value: e.id, label: e.full_name }));
  const modules = [...new Set(data.permissions.map((p) => p.module))];

  const nextCode = `EMP-${String(data.employees.length + 1).padStart(4, "0")}`;
  const fieldProps = { roles: roleOpts, branches: data.branches, managers: empOpts, nextCode };

  return (
    <div className="animate-fade-up">
      <PageHeader title="Team & roles" description="Invite-only accounts with role-based permissions. Permissions are enforced by the database for every request, not just hidden in the interface." />
      <LinkTabs active={tab} tabs={[
        ...(ctx.can("team.manage") ? [{ key: "employees", label: "Employees", href: "/settings/team", count: data.employees.length }] : []),
        { key: "roles", label: "Roles & permissions", href: "/settings/team?tab=roles", count: data.roles.length },
      ]} />
      <div className="pt-5">
        {tab === "employees" ? (
          <Card>
            <CardHeader title="Employees" actions={
              <ActionModal trigger={<Button variant="primary"><Plus className="h-4 w-4" /> Add employee</Button>} title="Add employee" size="lg" action={createEmployee} submitLabel="Create & invite"
                description="Public sign-up is disabled — accounts exist only when created here.">
                <EmployeeFields {...fieldProps} />
              </ActionModal>
            } />
            <Table>
              <thead><tr><Th>Employee</Th><Th>Position</Th><Th>Roles</Th><Th>Status</Th><Th>Last sign-in</Th><Th /></tr></thead>
              <tbody>
                {data.employees.map((e) => (
                  <Tr key={e.id}>
                    <Td>
                      <div className="flex items-center gap-3">
                        <Avatar name={e.full_name} size={32} />
                        <div><p className="font-semibold text-ink">{e.full_name}</p><p className="text-xs text-ink-3">{e.email} · <span className="font-mono">{e.employee_code}</span></p></div>
                      </div>
                    </Td>
                    <Td>{e.position ?? "—"}<span className="block text-xs text-ink-4">{e.department}</span></Td>
                    <Td><div className="flex max-w-[260px] flex-wrap gap-1">{e.role_names.length ? e.role_names.map((r) => <Badge key={r} tone="neutral">{r}</Badge>) : <span className="text-xs text-[var(--tone-warning)]">No role</span>}</div></Td>
                    <Td><Badge tone={toneFor(e.account_status === "active" ? "confirmed" : e.account_status)}>{humanize(e.account_status)}</Badge></Td>
                    <Td className="whitespace-nowrap text-xs">{e.last_login_at ? relative(e.last_login_at) : "Never"}</Td>
                    <Td>
                      <div className="flex justify-end gap-1">
                        <ActionModal trigger={<Button size="sm" variant="ghost"><Pencil className="h-3.5 w-3.5" /> Edit</Button>} title={`Edit ${e.full_name}`} size="lg" action={updateEmployee.bind(null, e.id)}>
                          <EmployeeFields e={e} {...fieldProps} />
                        </ActionModal>
                        {e.has_login && (
                          <ActionModal trigger={<Button size="sm" variant="ghost"><KeyRound className="h-3.5 w-3.5" /></Button>} title="Reset password" action={resetEmployeePassword.bind(null, e.id)} submitLabel="Reset password" size="sm"
                            description={`Issue a password reset for ${e.full_name}. The action is recorded in the security audit log.`}>
                            <p className="text-sm text-ink-2">The employee must set a new password at next sign-in.</p>
                          </ActionModal>
                        )}
                      </div>
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </Card>
        ) : (
          <div className="space-y-4">
            <div className="flex justify-end">
              {ctx.can("team.roles") && (
                <ActionModal trigger={<Button variant="primary"><Plus className="h-4 w-4" /> New role</Button>} title="New role" size="xl" action={saveRole.bind(null, null)}>
                  <RoleFields permissions={data.permissions} modules={modules} />
                </ActionModal>
              )}
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              {data.roles.map((r) => (
                <Card key={r.id} className="p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="flex items-center gap-2 font-bold text-ink">{r.is_superuser && <ShieldCheck className="h-4 w-4 text-gold-ink" />}{r.name}</p>
                      <p className="text-[13px] text-ink-3">{r.description}</p>
                      <p className="mt-1 text-xs text-ink-4">{r.members} member{r.members === 1 ? "" : "s"} · {r.is_superuser ? "All permissions" : `${r.perms.length} permissions`}{r.is_system ? " · System role" : ""}</p>
                    </div>
                    {ctx.can("team.roles") && !r.is_superuser && (
                      <ActionModal trigger={<Button size="sm" variant="secondary"><Pencil className="h-3.5 w-3.5" /> Permissions</Button>} title={`Edit role — ${r.name}`} size="xl" action={saveRole.bind(null, r.id)}>
                        <RoleFields permissions={data.permissions} modules={modules} role={r} />
                      </ActionModal>
                    )}
                  </div>
                  {!r.is_superuser && (
                    <div className="mt-3 flex flex-wrap gap-1">
                      {modules.map((m) => {
                        const n = data.permissions.filter((p) => p.module === m && r.perms.includes(p.code)).length;
                        return n > 0 ? <Badge key={m} tone="neutral">{m} · {n}</Badge> : null;
                      })}
                    </div>
                  )}
                </Card>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function EmployeeFields({ e, roles, branches, managers, nextCode }: {
e?: Emp; roles: { id: string; name: string; is_superuser: boolean }[]; branches: { id: string; name: string }[];
managers: { value: string; label: string }[]; nextCode: string;
}) {
return (
  <>
    <div className="grid gap-4 sm:grid-cols-2">
      <TextField label="Employee ID" name="employee_code" required defaultValue={e?.employee_code ?? nextCode} />
      <TextField label="Full name" name="full_name" required defaultValue={e?.full_name} />
      <TextField label="Work email" name="email" type="email" required defaultValue={e?.email} hint="Used to sign in" />
      <TextField label="Phone" name="phone" defaultValue={e?.phone ?? ""} />
      <TextField label="Position" name="position" defaultValue={e?.position ?? ""} />
      <TextField label="Department" name="department" defaultValue={e?.department ?? ""} />
      <SelectField label="Branch" name="branch_id" defaultValue={e?.branch_id ?? ""} options={branches.map((b) => ({ value: b.id, label: b.name }))} placeholder="—" />
      <SelectField label="Reports to" name="reporting_manager_id" defaultValue={e?.reporting_manager_id ?? ""} options={managers.filter((o) => o.value !== e?.id)} placeholder="—" />
      {e && (
        <>
          <SelectField label="Account status" name="account_status" defaultValue={e.account_status} options={["active", "suspended", "deactivated", "invited"].map((s) => ({ value: s, label: humanize(s) }))}
            hint="Suspended accounts lose all access immediately" />
          <SelectField label="Employment status" name="employment_status" defaultValue={e.employment_status} options={["active", "on_leave", "resigned", "terminated"].map((s) => ({ value: s, label: humanize(s) }))} />
        </>
      )}
    </div>
    <fieldset>
      <legend className="mb-2 text-[13px] font-semibold text-ink-2">Roles</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {roles.map((r) => <Checkbox key={r.id} name="roles" value={r.id} label={r.name} hint={r.is_superuser ? "Full access — only an Owner can grant this" : undefined} defaultChecked={e?.role_ids.includes(r.id)} />)}
      </div>
    </fieldset>
  </>
);
}

function RoleFields({ permissions, modules, role }: {
  permissions: { code: string; module: string; label: string; description: string | null; is_sensitive: boolean }[];
  modules: string[];
  role?: { name: string; description: string | null; perms: string[] };
}) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Role name" name="name" required defaultValue={role?.name} />
        <TextareaField label="Description" name="description" rows={1} defaultValue={role?.description ?? ""} />
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        {modules.map((m) => (
          <fieldset key={m} className="rounded-xl border border-line p-3">
            <legend className="px-1 text-[13px] font-bold text-ink">{m}</legend>
            <div className="space-y-2">
              {permissions.filter((p) => p.module === m).map((p) => (
                <Checkbox key={p.code} name="perms" value={p.code} defaultChecked={role?.perms.includes(p.code)}
                  label={<>{p.label}{p.is_sensitive && <span className="ml-1.5 rounded bg-[var(--tone-warning-bg)] px-1 text-[10px] font-bold text-[var(--tone-warning)]">SENSITIVE</span>}</>}
                  hint={p.description ?? undefined} />
              ))}
            </div>
          </fieldset>
        ))}
      </div>
    </>
  );
}
