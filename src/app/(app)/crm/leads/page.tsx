import { Clock, KanbanSquare, List, Plus, Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FilterInput, FilterSelect, withParams } from "@/components/ui/list-tools";
import { Avatar, Badge, buttonClass, Card, cn, EmptyState, LinkButton, PageHeader, Table, Td, Th, Tr } from "@/components/ui/primitives";
import { bdtCompact, fmtDateTime, relative } from "@/lib/format";
import { requirePermission } from "@/server/context";
import { listLeads, parseLeadFilters } from "@/server/queries/crm";
import { employeesList, leadStages, lookups } from "@/server/queries/reference";
import { quickMoveStage } from "../actions";
import { StageSelect } from "./stage-select";

export const metadata: Metadata = { title: "Leads & Pipeline" };

const PRIORITY_TONE: Record<string, string> = { urgent: "danger", high: "warning", medium: "neutral", low: "muted" };
type SP = Record<string, string | string[] | undefined>;

export default async function LeadsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requirePermission("crm.manage", "crm.view_all");
  const sp = await searchParams;
  const f = parseLeadFilters(sp);
  const view = sp.view === "list" ? "list" : "board";
  const data = await ctx.db(async (sql) => ({
    leads: await listLeads(sql, view === "board" ? { ...f, outcome: f.outcome ?? (f.stage ? undefined : "open") } : f, view === "board" ? 300 : 60),
    stages: await leadStages(sql),
    lk: await lookups(sql, ["lead_source"]),
    employees: ctx.can("crm.view_all") ? await employeesList(sql) : [],
    counts: (await sql<{ open: number; won: number; lost: number; overdue: number; unassigned: number }[]>`
      select count(*) filter (where s.outcome = 'open')::int as open,
             count(*) filter (where s.outcome = 'won' and l.closed_at > now() - interval '30 days')::int as won,
             count(*) filter (where s.outcome = 'lost' and l.closed_at > now() - interval '30 days')::int as lost,
             count(*) filter (where s.outcome = 'open' and l.next_follow_up_at < now())::int as overdue,
             count(*) filter (where s.outcome = 'open' and l.assigned_employee_id is null)::int as unassigned
      from public.leads l join public.lead_stages s on s.code = l.stage`)[0]!,
  }));
  const openStages = data.stages.filter((s) => s.outcome === "open");
  const moveTargets = openStages.map((s) => ({ code: s.code, label: s.label }));
  const now = new Date();

  return (
    <div className="animate-fade-up">
      <PageHeader
        title="Leads & Pipeline"
        description="Every enquiry from first contact to a won or lost outcome. Leads are marked Won automatically when a sale is completed."
        actions={<LinkButton href="/crm/leads/new" variant="primary"><Plus className="h-4 w-4" /> New lead</LinkButton>}
      />
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[
          { label: "Open leads", value: data.counts.open, href: "/crm/leads" },
          { label: "Overdue follow-ups", value: data.counts.overdue, href: "/crm/leads?followup=overdue&view=list", tone: data.counts.overdue > 0 ? "danger" : undefined },
          { label: "Unassigned", value: data.counts.unassigned, href: "/crm/leads?assigned=none&view=list", tone: data.counts.unassigned > 0 ? "warning" : undefined },
          { label: "Won (30 days)", value: data.counts.won, href: "/crm/leads?outcome=won&view=list" },
          { label: "Lost (30 days)", value: data.counts.lost, href: "/crm/leads?outcome=lost&view=list" },
        ].map((s) => (
          <Link key={s.label} href={s.href} className="rounded-xl border border-line bg-surface px-4 py-3 shadow-[var(--shadow-card)] hover:border-line-strong">
            <p className="text-xs font-semibold text-ink-3">{s.label}</p>
            <p className="mt-1 text-xl font-bold" style={{ color: s.tone ? `var(--tone-${s.tone})` : "var(--ink)" }}>{s.value}</p>
          </Link>
        ))}
      </div>

      <Card className="mb-4">
        <form method="get" className="flex flex-wrap items-center gap-2 p-3">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-ink-4" />
            <FilterInput name="q" defaultValue={f.q} placeholder="Lead no., customer, phone, company…" className="w-full pl-8" />
          </div>
          <FilterSelect name="source" value={f.source} placeholder="All sources" options={data.lk.lead_source!} />
          <FilterSelect name="priority" value={f.priority} placeholder="Any priority" options={["urgent", "high", "medium", "low"].map((p) => ({ value: p, label: p[0]!.toUpperCase() + p.slice(1) }))} />
          {ctx.can("crm.view_all") && (
            <FilterSelect name="assigned" value={f.assigned} placeholder="All salespeople" options={[{ value: "none", label: "Unassigned" }, ...data.employees.map((e) => ({ value: e.id, label: e.full_name }))]} />
          )}
          <FilterSelect name="followup" value={f.followup} placeholder="Any follow-up" options={[{ value: "overdue", label: "Overdue" }, { value: "today", label: "Due today" }]} />
          {view === "list" && <FilterSelect name="outcome" value={f.outcome} placeholder="Open, won & lost" options={[{ value: "open", label: "Open" }, { value: "won", label: "Won" }, { value: "lost", label: "Lost" }]} />}
          <input type="hidden" name="view" value={view} />
          <button className={buttonClass("primary", "sm", "h-9")}>Apply</button>
          <div className="ml-auto inline-flex rounded-lg border border-line p-0.5">
            <Link href={withParams("/crm/leads", sp, { view: "board" })} aria-label="Board view" className={cn("rounded-md p-1.5", view === "board" ? "bg-surface-3 text-ink" : "text-ink-3")}><KanbanSquare className="h-4 w-4" /></Link>
            <Link href={withParams("/crm/leads", sp, { view: "list" })} aria-label="List view" className={cn("rounded-md p-1.5", view === "list" ? "bg-surface-3 text-ink" : "text-ink-3")}><List className="h-4 w-4" /></Link>
          </div>
        </form>
      </Card>

      {view === "board" ? (
        <div className="scrollbar-thin -mx-4 flex gap-3 overflow-x-auto px-4 pb-4 sm:mx-0 sm:px-0">
          {openStages.map((stage) => {
            const items = data.leads.filter((l) => l.stage === stage.code);
            return (
              <section key={stage.code} className="flex w-[280px] shrink-0 flex-col rounded-xl border border-line bg-surface-2">
                <header className="flex items-center justify-between border-b border-line px-3 py-2.5">
                  <h2 className="text-[13px] font-bold text-ink">{stage.label}</h2>
                  <span className="rounded-full bg-surface px-2 text-xs font-semibold text-ink-3">{items.length}</span>
                </header>
                <div className="flex max-h-[68vh] flex-col gap-2 overflow-y-auto p-2">
                  {items.length === 0 && <p className="py-6 text-center text-xs text-ink-4">No leads</p>}
                  {items.map((l) => {
                    const overdue = l.next_follow_up_at && new Date(l.next_follow_up_at) < now;
                    return (
                      <article key={l.id} className="rounded-lg border border-line bg-surface p-3 shadow-[var(--shadow-card)]">
                        <div className="flex items-start justify-between gap-2">
                          <Link href={`/crm/leads/${l.id}`} className="min-w-0 hover:underline">
                            <p className="truncate text-[13px] font-bold text-ink">{l.customer_name}</p>
                            <p className="truncate text-xs text-ink-3">{l.vehicle_title ?? l.interest ?? "No vehicle selected"}</p>
                          </Link>
                          <Badge tone={PRIORITY_TONE[l.priority]}>{l.priority}</Badge>
                        </div>
                        {(l.budget_min || l.budget_max) && (
                          <p className="mt-1.5 text-[11px] text-ink-3">Budget {bdtCompact(l.budget_min)} – {bdtCompact(l.budget_max)}</p>
                        )}
                        {l.next_follow_up_at && (
                          <p className={cn("mt-1.5 flex items-center gap-1 text-[11px] font-semibold", overdue ? "text-[var(--tone-danger)]" : "text-ink-3")}>
                            <Clock className="h-3 w-3" /> {overdue ? `Follow-up overdue ${relative(l.next_follow_up_at)}` : `Follow-up ${fmtDateTime(l.next_follow_up_at)}`}
                          </p>
                        )}
                        <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-line pt-2">
                          <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-ink-3">
                            {l.assigned_name ? <Avatar name={l.assigned_name} size={20} /> : <Badge tone="warning">Unassigned</Badge>}
                            <span className="truncate">{l.source_label}</span>
                          </span>
                          <StageSelect action={quickMoveStage.bind(null, l.id)} stages={moveTargets} current={l.stage} />
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <Card>
          {data.leads.length === 0 ? (
            <EmptyState title="No leads match these filters" />
          ) : (
            <Table>
              <thead>
                <tr><Th>Lead</Th><Th>Customer</Th><Th>Interest</Th><Th>Stage</Th><Th>Priority</Th><Th>Source</Th><Th>Assigned</Th><Th>Next follow-up</Th></tr>
              </thead>
              <tbody>
                {data.leads.map((l) => (
                  <Tr key={l.id}>
                    <Td className="font-mono text-xs"><Link href={`/crm/leads/${l.id}`} className="font-semibold text-ink hover:underline">{l.lead_no}</Link></Td>
                    <Td><span className="font-semibold text-ink">{l.customer_name}</span><span className="block text-xs text-ink-3">{l.customer_phone}</span></Td>
                    <Td className="max-w-[220px] truncate">{l.vehicle_title ?? l.interest ?? "—"}</Td>
                    <Td><Badge tone={l.outcome === "won" ? "success" : l.outcome === "lost" ? "danger" : "info"}>{l.stage_label}</Badge></Td>
                    <Td><Badge tone={PRIORITY_TONE[l.priority]}>{l.priority}</Badge></Td>
                    <Td>{l.source_label}</Td>
                    <Td>{l.assigned_name ?? <span className="text-[var(--tone-warning)]">Unassigned</span>}</Td>
                    <Td className={cn("whitespace-nowrap text-xs", l.next_follow_up_at && new Date(l.next_follow_up_at) < now && "font-semibold text-[var(--tone-danger)]")}>
                      {l.next_follow_up_at ? fmtDateTime(l.next_follow_up_at) : "—"}
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      )}
    </div>
  );
}
