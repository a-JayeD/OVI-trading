import { ArrowLeft, BookmarkPlus, CalendarPlus, FileText } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActivityTimeline, ContactLinks } from "@/components/crm/activity-timeline";
import { toneFor } from "@/components/ui/list-tools";
import { Badge, Card, CardBody, CardHeader, DataList, LinkButton, Notice } from "@/components/ui/primitives";
import { bdt, bdtCompact, fmtDate, fmtDateTime, humanize } from "@/lib/format";
import { requirePermission } from "@/server/context";
import { activities, assignmentHistory, customerDeals, getLead, vehicleOptions } from "@/server/queries/crm";
import { brandsWithModels, employeesList, leadStages, lookups } from "@/server/queries/reference";
import { assignLead, logActivity, moveLeadStage, scheduleFollowUp, updateLead } from "../../actions";
import { TIMELINES } from "@/lib/crm";
import { AssignButton, EditLeadButton, FollowUpButton, LogActivityForm, StageButton } from "../../crm-client";

export const metadata: Metadata = { title: "Lead" };

type L = Record<string, unknown> & { id: string; customer_id: string; lead_no: string; customer_name: string; customer_phone: string;
  stage: string; stage_label: string; outcome: string; priority: string; vehicle_id: string | null; vehicle_title: string | null };

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission("crm.manage", "crm.view_all");
  const { id } = await params;
  const data = await ctx.db(async (sql) => {
    const lead = (await getLead(sql, id)) as L | null;
    if (!lead) return null;
    return {
      lead,
      acts: await activities(sql, { leadId: id }),
      assignments: await assignmentHistory(sql, id),
      deals: await customerDeals(sql, { leadId: id }),
      stages: await leadStages(sql),
      lk: await lookups(sql, ["lead_loss_reason"]),
      employees: ctx.can("crm.assign") || ctx.can("crm.view_all") ? await employeesList(sql) : [],
      vehicles: await vehicleOptions(sql),
      brands: await brandsWithModels(sql),
    };
  });
  if (!data) notFound();
  const { lead } = data;
  const open = lead.outcome === "open";
  const empOpts = data.employees.map((e) => ({ value: e.id, label: e.full_name }));
  const timeline = TIMELINES.find((t) => t.value === lead.purchase_timeline)?.label ?? "—";

  return (
    <div className="animate-fade-up">
      <Link href="/crm/leads" className="mb-4 inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink-3 hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> Pipeline
      </Link>
      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={lead.outcome === "won" ? "success" : lead.outcome === "lost" ? "danger" : "info"} dot>{lead.stage_label}</Badge>
            <Badge tone={lead.priority === "urgent" ? "danger" : lead.priority === "high" ? "warning" : "neutral"}>{humanize(lead.priority)} priority</Badge>
            <span className="font-mono text-xs text-ink-3">{lead.lead_no}</span>
          </div>
          <h1 className="mt-2 text-[26px] font-bold tracking-tight text-ink">
            <Link href={`/crm/customers/${lead.customer_id}`} className="hover:underline">{lead.customer_name}</Link>
          </h1>
          <p className="text-sm text-ink-3">{lead.company_name ? `${lead.company_name} · ` : ""}{String(lead.source_label ?? "")}{lead.source_detail ? ` — ${lead.source_detail}` : ""}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {open && (
            <StageButton action={moveLeadStage.bind(null, id)} current={lead.stage} lossReasons={data.lk.lead_loss_reason!}
              stages={data.stages.filter((s) => s.outcome !== "won").map((s) => ({ value: s.code, label: s.label }))} />
          )}
          {ctx.can("crm.assign") && open && <AssignButton action={assignLead.bind(null, id)} employees={empOpts} current={lead.assigned_employee_id as string | null} />}
          {ctx.can("appointments.manage") && open && (
            <LinkButton href={`/appointments?new=1&customer=${lead.customer_id}&lead=${id}${lead.vehicle_id ? `&vehicle=${lead.vehicle_id}` : ""}`}><CalendarPlus className="h-4 w-4" /> Appointment</LinkButton>
          )}
          {ctx.can("sales.quotations.manage") && open && (
            <LinkButton href={`/sales/quotations/new?customer=${lead.customer_id}&lead=${id}${lead.vehicle_id ? `&vehicle=${lead.vehicle_id}` : ""}`}><FileText className="h-4 w-4" /> Quotation</LinkButton>
          )}
          {ctx.can("sales.reservations.manage") && open && lead.vehicle_id && lead.vehicle_sellable === true && (
            <LinkButton variant="primary" href={`/sales/reservations/new?customer=${lead.customer_id}&lead=${id}&vehicle=${lead.vehicle_id}`}><BookmarkPlus className="h-4 w-4" /> Reserve vehicle</LinkButton>
          )}
        </div>
      </div>

      {lead.outcome === "lost" && (
        <Notice tone="danger" className="mb-4" title={`Lost — ${lead.lost_reason_label ?? "reason not recorded"}`}>{String(lead.lost_notes ?? "")}</Notice>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-6">
          {open && (
            <Card>
              <CardHeader title="Log an interaction" description="Calls, visits and messages build the customer history" />
              <CardBody><LogActivityForm action={logActivity.bind(null, lead.customer_id, id)} /></CardBody>
            </Card>
          )}
          <Card>
            <CardHeader title="Activity & follow-ups"
              actions={open && <FollowUpButton action={scheduleFollowUp.bind(null, lead.customer_id, id)} employees={ctx.can("crm.assign") ? empOpts : undefined} />} />
            <CardBody><ActivityTimeline items={data.acts} path={`/crm/leads/${id}`} /></CardBody>
          </Card>
        </div>

        <aside className="space-y-4">
          <Card>
            <CardHeader title="Customer" />
            <CardBody className="space-y-3">
              <DataList columns={1} items={[
                ["Phone", String(lead.customer_phone)],
                ["Email", String(lead.customer_email ?? "—")],
                ["Customer no.", <Link key="c" href={`/crm/customers/${lead.customer_id}`} className="font-mono text-gold-ink hover:underline">{String(lead.customer_no)}</Link>],
              ]} />
              <ContactLinks phone={lead.customer_phone} name={lead.customer_name} />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Requirements" actions={
              <EditLeadButton action={updateLead.bind(null, id)}
                vehicles={data.vehicles.map((v) => ({ value: v.id, label: `${v.title} · ${v.stock_no} (${v.status_label})` }))}
                brands={data.brands.map((b) => ({ value: b.id, label: b.name }))}
                values={Object.fromEntries(["vehicle_id", "interest_brand_id", "priority", "budget_min", "budget_max", "purchase_timeline", "preferred_specs", "notes"]
                  .map((k) => [k, lead[k] === null || lead[k] === undefined ? "" : String(lead[k])]))} />
            } />
            <CardBody>
              <DataList columns={1} items={[
                ["Vehicle of interest", lead.vehicle_id
                  ? <Link key="v" href={`/inventory/${lead.vehicle_id}`} className="font-semibold text-gold-ink hover:underline">{lead.vehicle_title} · {String(lead.vehicle_status_label)}</Link>
                  : lead.interest_brand ? `Any ${lead.interest_brand}` : "Not yet selected"],
                ["Listed price", lead.vehicle_price ? bdt(lead.vehicle_price as string) : "—"],
                ["Budget", lead.budget_min || lead.budget_max ? `${bdtCompact(lead.budget_min as string)} – ${bdtCompact(lead.budget_max as string)}` : "—"],
                ["Timeline", timeline],
                ["Preferences", String(lead.preferred_specs ?? "—")],
                ["Notes", String(lead.notes ?? "—")],
              ]} />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Ownership" />
            <CardBody className="space-y-3">
              <DataList columns={1} items={[
                ["Assigned to", String(lead.assigned_name ?? "Unassigned")],
                ["Created", `${fmtDate(lead.created_at as Date)}${lead.created_by_name ? ` by ${lead.created_by_name}` : ""}`],
                ["Last contact", lead.last_contacted_at ? fmtDateTime(lead.last_contacted_at as Date) : "No contact logged"],
              ]} />
              {data.assignments.length > 0 && (
                <div className="border-t border-line pt-3">
                  <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-4">Assignment history</p>
                  <ul className="space-y-1 text-xs text-ink-3">
                    {data.assignments.map((a) => (
                      <li key={a.id}>{fmtDate(a.assigned_at)}: {a.from_name ?? "—"} → <span className="font-semibold text-ink-2">{a.to_name ?? "Unassigned"}</span>{a.by_name ? ` (by ${a.by_name})` : ""}</li>
                    ))}
                  </ul>
                </div>
              )}
            </CardBody>
          </Card>
          {(data.deals.quotes.length > 0 || data.deals.reservations.length > 0 || data.deals.sales.length > 0) && (
            <Card>
              <CardHeader title="Deals" />
              <CardBody className="space-y-1.5">
                {data.deals.quotes.map((q) => (
                  <Link key={q.id} href={`/sales/quotations/${q.id}`} className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-[13px] hover:bg-surface-2">
                    <span className="truncate">{q.quotation_no} r{q.revision}</span><Badge tone={toneFor(q.status)}>{humanize(q.status)}</Badge>
                  </Link>
                ))}
                {data.deals.reservations.map((r) => (
                  <Link key={r.id} href={`/sales/reservations/${r.id}`} className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-[13px] hover:bg-surface-2">
                    <span className="truncate">{r.reservation_no}</span><Badge tone={toneFor(r.status)}>{humanize(r.status)}</Badge>
                  </Link>
                ))}
                {data.deals.sales.map((s) => (
                  <Link key={s.id} href={`/sales/deals/${s.id}`} className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-[13px] hover:bg-surface-2">
                    <span className="truncate">{s.sale_no}</span><Badge tone={toneFor(s.status)}>{humanize(s.status)}</Badge>
                  </Link>
                ))}
              </CardBody>
            </Card>
          )}
        </aside>
      </div>
    </div>
  );
}
