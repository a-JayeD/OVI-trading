import type { Metadata } from "next";
import { FilterInput, FilterSelect, Pagination } from "@/components/ui/list-tools";
import { Badge, buttonClass, Card, EmptyState, Notice, PageHeader } from "@/components/ui/primitives";
import { fmtDateTime, humanize } from "@/lib/format";
import { requirePermission } from "@/server/context";
import { employeesList } from "@/server/queries/reference";

export const metadata: Metadata = { title: "Audit history" };
type SP = { category?: string; table?: string; actor?: string; q?: string; from?: string; to?: string; page?: string };
const PAGE = 50;

const CATEGORY_TONE: Record<string, string> = { data: "neutral", security: "danger", workflow: "info", approval: "accent", document: "progress", system: "muted" };

function short(v: unknown): string {
  if (v === null || v === undefined) return "∅";
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return s.length > 80 ? s.slice(0, 77) + "…" : s;
}

export default async function AuditPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requirePermission("audit.view");
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page ?? 1) || 1);
  const data = await ctx.db(async (sql) => ({
    rows: await sql<{ id: number; occurred_at: Date; category: string; action: string; table_name: string | null; record_id: string | null;
      actor: string | null; old_values: Record<string, unknown> | null; new_values: Record<string, unknown> | null; changed_fields: string[] | null;
      context: Record<string, unknown> | null; total: number }[]>`
      select a.id, a.occurred_at, a.category, a.action, a.table_name, a.record_id, e.full_name as actor, a.old_values, a.new_values, a.changed_fields,
             a.context, count(*) over ()::int as total
      from audit.audit_logs a left join public.employees e on e.id = a.actor_employee_id
      where true
        ${sp.category ? sql`and a.category = ${sp.category}` : sql``}
        ${sp.table ? sql`and a.table_name = ${sp.table}` : sql``}
        ${sp.actor ? sql`and a.actor_employee_id = ${sp.actor}` : sql``}
        ${sp.q ? sql`and (a.record_id = ${sp.q} or a.action ilike ${"%" + sp.q + "%"})` : sql``}
        ${sp.from ? sql`and a.occurred_at >= ${sp.from}::date` : sql``}
        ${sp.to ? sql`and a.occurred_at < ${sp.to}::date + 1` : sql``}
      order by a.id desc limit ${PAGE} offset ${(page - 1) * PAGE}`,
    tables: await sql<{ table_name: string }[]>`select distinct table_name from audit.audit_logs where table_name is not null order by 1`,
    employees: await employeesList(sql),
  }));
  const total = data.rows[0]?.total ?? 0;

  return (
    <div className="animate-fade-up">
      <PageHeader title="Audit history" description="Append-only record of sensitive changes, approvals, workflow events, document access and sign-ins. It cannot be edited or deleted — not even by administrators." />
      <Notice tone="info" className="mb-4">Entries without a named employee were made by the system (migrations, scheduled jobs or the demo data loader).</Notice>
      <Card>
        <form method="get" className="flex flex-wrap gap-2 border-b border-line p-3">
          <FilterSelect name="category" value={sp.category} placeholder="All categories" options={["data", "workflow", "approval", "security", "document", "system"].map((c) => ({ value: c, label: humanize(c) }))} />
          <FilterSelect name="table" value={sp.table} placeholder="All records" options={data.tables.map((t) => ({ value: t.table_name, label: humanize(t.table_name) }))} />
          <FilterSelect name="actor" value={sp.actor} placeholder="All employees" options={data.employees.map((e) => ({ value: e.id, label: e.full_name }))} />
          <FilterInput name="q" defaultValue={sp.q} placeholder="Record ID or action" className="w-[200px]" />
          <FilterInput type="date" name="from" defaultValue={sp.from} aria-label="From" />
          <FilterInput type="date" name="to" defaultValue={sp.to} aria-label="To" />
          <button className={buttonClass("primary", "sm", "h-9")}>Apply</button>
        </form>
        {data.rows.length === 0 ? <EmptyState title="No audit entries match" /> : (
          <ul className="divide-y divide-line">
            {data.rows.map((a) => (
              <li key={a.id} className="px-5 py-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
                  <span className="tabular w-40 shrink-0 text-xs text-ink-3">{fmtDateTime(a.occurred_at)}</span>
                  <Badge tone={CATEGORY_TONE[a.category]}>{a.category}</Badge>
                  <span className="font-semibold text-ink">{a.actor ?? "System"}</span>
                  <span className="text-ink-2">{humanize(a.action.replace(/\./g, " "))}</span>
                  {a.table_name && <span className="text-ink-3">· {humanize(a.table_name)}</span>}
                  {a.record_id && <span className="font-mono text-[11px] text-ink-4">{a.record_id.slice(0, 8)}</span>}
                </div>
                {a.changed_fields && a.changed_fields.length > 0 && (
                  <div className="mt-1.5 ml-0 space-y-0.5 sm:ml-[172px]">
                    {a.changed_fields.slice(0, 8).map((f) => (
                      <p key={f} className="text-xs text-ink-3">
                        <span className="font-semibold text-ink-2">{humanize(f)}:</span>{" "}
                        <span className="text-[var(--tone-danger)] line-through decoration-1">{short(a.old_values?.[f])}</span> → <span className="text-[var(--tone-success)]">{short(a.new_values?.[f])}</span>
                      </p>
                    ))}
                  </div>
                )}
                {a.context && Object.keys(a.context).length > 0 && (
                  <p className="mt-1 text-xs text-ink-4 sm:ml-[172px]">{Object.entries(a.context).filter(([, v]) => v !== null && v !== "").map(([k, v]) => `${humanize(k)}: ${short(v)}`).join(" · ")}</p>
                )}
              </li>
            ))}
          </ul>
        )}
        <Pagination base="/audit" params={sp} page={page} total={total} pageSize={PAGE} />
      </Card>
    </div>
  );
}
