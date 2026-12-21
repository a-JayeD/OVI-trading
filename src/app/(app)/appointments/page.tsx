import { CalendarPlus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { SelectField, TextareaField, TextField } from "@/components/ui/fields";
import { ActionForm, ActionModal, SubmitButton } from "@/components/ui/interactive";
import { LinkTabs, toneFor } from "@/components/ui/list-tools";
import { Badge, Button, Card, CardBody, CardHeader, EmptyState, LinkButton, PageHeader } from "@/components/ui/primitives";
import { fmtTime, humanize, toDateTimeLocal } from "@/lib/format";
import { requirePermission } from "@/server/context";
import { customerOptions } from "@/server/queries/crm";
import { employeesList } from "@/server/queries/reference";
import { createAppointment, setAppointmentStatus } from "./actions";

export const metadata: Metadata = { title: "Appointments" };

type SP = { new?: string; customer?: string; lead?: string; vehicle?: string; tab?: string; scope?: string };

export default async function AppointmentsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requirePermission("appointments.manage", "appointments.view_all");
  const sp = await searchParams;
  const tab = sp.tab ?? "upcoming";
  const all = ctx.can("appointments.view_all") && sp.scope !== "mine";
  const data = await ctx.db(async (sql) => ({
    rows: await sql<{ id: string; appointment_type: string; starts_at: Date; ends_at: Date; status: string; customer_id: string; customer: string; phone: string;
      employee: string; vehicle_id: string | null; vehicle: string | null; lead_id: string | null; notes: string | null; outcome_notes: string | null; cancellation_reason: string | null; mine: boolean }[]>`
      select a.id, a.appointment_type, a.starts_at, a.ends_at, a.status, a.customer_id, c.full_name as customer, c.phone, e.full_name as employee,
             a.vehicle_id, case when v.id is not null then concat_ws(' ', v.model_year, b.name, m.name, '·', v.stock_no) end as vehicle,
             a.lead_id, a.notes, a.outcome_notes, a.cancellation_reason, (a.employee_id = app.me()) as mine
      from public.appointments a join public.customers c on c.id = a.customer_id join public.employees e on e.id = a.employee_id
      left join public.vehicles v on v.id = a.vehicle_id left join public.vehicle_brands b on b.id = v.brand_id left join public.vehicle_models m on m.id = v.model_id
      where ${tab === "past" ? sql`a.starts_at < now() - interval '12 hours'` : sql`a.starts_at >= now() - interval '12 hours'`}
        ${all ? sql`` : sql`and a.employee_id = app.me()`}
      order by a.starts_at ${tab === "past" ? sql`desc` : sql`asc`} limit 150`,
    customers: sp.new ? await customerOptions(sql) : [],
    vehicles: sp.new ? await sql<{ id: string; title: string; test_drive_allowed: boolean }[]>`
      select v.id, concat_ws(' ', v.model_year, b.name, m.name, '·', v.stock_no) as title, v.test_drive_allowed
      from public.vehicles v join public.vehicle_brands b on b.id = v.brand_id join public.vehicle_models m on m.id = v.model_id
      join public.vehicle_statuses s on s.code = v.status where s.stage in ('stock', 'committed') order by b.name, m.name` : [],
    employees: ctx.can("appointments.view_all") ? await employeesList(sql) : [],
  }));

  const groups = new Map<string, (typeof data.rows)[number][]>();
  for (const r of data.rows) {
    const key = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", weekday: "long", day: "numeric", month: "long" }).format(r.starts_at);
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const statusAction = (id: string, status: string, label: string, needsNote: boolean, variant: "secondary" | "ghost" = "secondary") => (
    <ActionModal key={status} trigger={<Button size="sm" variant={variant}>{label}</Button>} title={`${label} appointment`} action={setAppointmentStatus.bind(null, id, status)} submitLabel={label} size="sm">
      <TextareaField label={status === "cancelled" ? "Reason" : "Notes"} name="note" required={needsNote} rows={2} />
    </ActionModal>
  );

  return (
    <div className="animate-fade-up">
      <PageHeader title="Appointments & showroom visits" description="Salespeople cannot be double-booked, and test drives are only offered for vehicles flagged as available for test drives."
        actions={!sp.new && <LinkButton href="/appointments?new=1" variant="primary"><CalendarPlus className="h-4 w-4" /> Schedule</LinkButton>} />
      {sp.new && (
        <Card className="mb-6">
          <CardHeader title="Schedule an appointment" actions={<Link href="/appointments" className="text-[13px] font-semibold text-ink-3 hover:text-ink">Close</Link>} />
          <CardBody>
            <ActionForm action={createAppointment} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {sp.lead && <input type="hidden" name="lead_id" value={sp.lead} />}
              <SelectField label="Type" name="appointment_type" required defaultValue={sp.vehicle ? "test_drive" : "showroom_visit"}
                options={[{ value: "showroom_visit", label: "Showroom visit" }, { value: "test_drive", label: "Test drive" }, { value: "consultation", label: "Consultation" }, { value: "delivery", label: "Vehicle delivery" }]} />
              <SelectField label="Customer" name="customer_id" required defaultValue={sp.customer} options={data.customers.map((c) => ({ value: c.id, label: `${c.full_name} · ${c.phone}` }))} placeholder="Select…" />
              <SelectField label="Vehicle" name="vehicle_id" defaultValue={sp.vehicle} placeholder="—"
                options={data.vehicles.map((v) => ({ value: v.id, label: `${v.title}${v.test_drive_allowed ? "" : " (no test drives)"}` }))} />
              {/* eslint-disable-next-line react-hooks/purity -- server component: rendered per request */}
              <TextField label="Start" name="starts_at" type="datetime-local" required defaultValue={toDateTimeLocal(new Date(Date.now() + 86400000))} />
              <SelectField label="Duration" name="duration" defaultValue="60" options={[30, 45, 60, 90, 120].map((m) => ({ value: String(m), label: `${m} minutes` }))} />
              {data.employees.length > 0 && <SelectField label="Salesperson" name="employee_id" options={data.employees.map((e) => ({ value: e.id, label: e.full_name }))} placeholder="Me" />}
              <TextareaField label="Notes" name="notes" rows={2} className="sm:col-span-2 lg:col-span-3" />
              <div className="flex justify-end sm:col-span-2 lg:col-span-3"><SubmitButton>Schedule appointment</SubmitButton></div>
            </ActionForm>
          </CardBody>
        </Card>
      )}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <LinkTabs active={tab} tabs={[{ key: "upcoming", label: "Upcoming", href: `/appointments${all ? "" : "?scope=mine"}` }, { key: "past", label: "Past", href: `/appointments?tab=past${all ? "" : "&scope=mine"}` }]} />
        {ctx.can("appointments.view_all") && (
          <Link href={all ? `/appointments?scope=mine&tab=${tab}` : `/appointments?tab=${tab}`} className="pb-2 text-[13px] font-semibold text-gold-ink hover:underline">
            {all ? "Show only mine" : "Show everyone's"}
          </Link>
        )}
      </div>
      <div className="space-y-6 pt-5">
        {data.rows.length === 0 && <Card><EmptyState title="No appointments" /></Card>}
        {[...groups.entries()].map(([day, items]) => (
          <section key={day}>
            <h2 className="mb-2 text-[13px] font-bold uppercase tracking-[0.12em] text-ink-3">{day}</h2>
            <Card className="divide-y divide-line">
              {items.map((a) => {
                const live = ["scheduled", "confirmed", "arrived"].includes(a.status);
                return (
                  <div key={a.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
                    <div className="w-28 shrink-0">
                      <p className="text-[15px] font-bold text-ink">{fmtTime(a.starts_at)}</p>
                      <p className="text-xs text-ink-4">to {fmtTime(a.ends_at)}</p>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href={`/crm/customers/${a.customer_id}`} className="font-semibold text-ink hover:underline">{a.customer}</Link>
                        <Badge tone="neutral">{humanize(a.appointment_type)}</Badge>
                        <Badge tone={toneFor(a.status === "arrived" ? "arrived_appt" : a.status)}>{humanize(a.status)}</Badge>
                      </div>
                      <p className="text-[13px] text-ink-3">{a.phone} · {a.employee}{a.vehicle ? ` · ${a.vehicle}` : ""}</p>
                      {(a.notes || a.outcome_notes || a.cancellation_reason) && <p className="mt-0.5 text-[13px] text-ink-2">{a.cancellation_reason ?? a.outcome_notes ?? a.notes}</p>}
                    </div>
                    {live && (a.mine || ctx.can("appointments.view_all")) && (
                      <div className="flex flex-wrap gap-1.5">
                        {a.status === "scheduled" && statusAction(a.id, "confirmed", "Confirm", false)}
                        {a.status !== "arrived" && statusAction(a.id, "arrived", "Arrived", false)}
                        {statusAction(a.id, "completed", "Complete", false)}
                        {statusAction(a.id, "no_show", "No-show", false, "ghost")}
                        {statusAction(a.id, "cancelled", "Cancel", true, "ghost")}
                      </div>
                    )}
                  </div>
                );
              })}
            </Card>
          </section>
        ))}
      </div>
    </div>
  );
}
