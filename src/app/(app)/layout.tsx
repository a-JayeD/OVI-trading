import { after } from "next/server";
import { AppShell } from "@/components/shell/app-shell";
import { NAV } from "@/components/shell/nav";
import { requireContext } from "@/server/context";
import { StagingProvider } from "@/components/ui/direct-upload";
import { stagedPrefix } from "@/lib/uploads";
import { env, isDemo } from "@/server/env";
import { maybeRunHousekeeping } from "@/server/housekeeping";
import { markAllNotificationsRead, signOutAction } from "./shell-actions";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireContext();
  after(maybeRunHousekeeping);

  const nav = NAV.map((g) => ({
    ...g,
    items: g.items.filter((i) => i.any.length === 0 || ctx.canAny(...i.any)),
  })).filter((g) => g.items.length > 0);

  const data = await ctx.db(async (sql) => {
    const [company] = await sql<{ product_name: string; company_name: string }[]>`
      select product_name, company_name from public.company_settings where id`;
    const notifications = await sql<{
      id: string; title: string; body: string | null; link_path: string | null; created_at: Date; read_at: Date | null; priority: string;
    }[]>`
      select id, title, body, link_path, created_at, read_at, priority from public.notifications
      where employee_id = app.me() order by created_at desc limit 12`;
    const [counts] = await sql<{ unread: number; approvals: number }[]>`
      select (select count(*)::int from public.notifications where employee_id = app.me() and read_at is null) as unread,
             (select count(*)::int from public.approval_requests
               where status = 'pending' and requested_by is distinct from app.me()
                 and (app.has_perm(required_permission)
                      or (request_type = 'discount' and app.has_perm('sales.discount.approve_any')))) as approvals`;
    return { company, notifications, counts };
  });

  return (
    <AppShell
      nav={nav}
      productName={data.company?.product_name ?? "OVI DRIVE"}
      companyName={data.company?.company_name ?? ""}
      user={{ name: ctx.employee.fullName, email: ctx.employee.email, roles: ctx.employee.roles }}
      demo={isDemo()}
      approvalsCount={data.counts.approvals}
      unreadCount={data.counts.unread}
      notifications={data.notifications.map((n) => ({
        id: n.id, title: n.title, body: n.body, link: n.link_path, createdAt: n.created_at.toISOString(),
        read: n.read_at !== null, priority: n.priority,
      }))}
      signOutAction={signOutAction}
      markReadAction={markAllNotificationsRead}
    >
      <StagingProvider prefix={env().STORAGE_DRIVER === "vercel-blob" ? stagedPrefix(ctx.userId) : null}>{children}</StagingProvider>
    </AppShell>
  );
}
