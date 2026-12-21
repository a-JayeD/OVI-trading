import { AlertTriangle, ArrowUpRight, CalendarClock, Clock3, Info } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BarList, ColumnChart, Funnel, SegmentedBar, StatTile } from "@/components/charts/charts";
import { Badge, Card, CardBody, CardHeader, cn, EmptyState, PageHeader } from "@/components/ui/primitives";
import { bdt, bdtCompact, fmtDate, fmtDateTime, fmtMonth, humanize, num, pct, relative } from "@/lib/format";
import { requireContext } from "@/server/context";
import {
  businessAlerts, financeSnapshot, inventoryAgeing, inventoryByBrand, inventoryCost, inventorySnapshot,
  leadFunnel, monthlySeries, myWork, parseRange, RANGES, salesByCategory, salesByEmployee, salesSummary,
  type Alert, type RangeKey,
} from "@/server/queries/dashboard";

export const metadata: Metadata = { title: "Dashboard" };

function greeting() {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", hour: "numeric", hour12: false }).format(new Date()));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

function RangeFilter({ current }: { current: RangeKey }) {
  return (
    <div className="inline-flex rounded-lg border border-line bg-surface p-0.5 shadow-[var(--shadow-card)]" role="group" aria-label="Reporting period">
      {(Object.keys(RANGES) as RangeKey[]).map((k) => (
        <Link
          key={k}
          href={`/dashboard?range=${k}`}
          aria-current={k === current ? "true" : undefined}
          className={cn(
            "rounded-md px-3 py-1.5 text-[13px] font-semibold transition-colors",
            k === current ? "bg-primary text-primary-ink" : "text-ink-3 hover:text-ink",
          )}
        >
          {RANGES[k].label.replace("Last ", "")}
        </Link>
      ))}
    </div>
  );
}

function AlertList({ alerts }: { alerts: Alert[] }) {
  if (alerts.length === 0) {
    return <EmptyState title="No alerts" description="Nothing needs attention right now." className="py-10" />;
  }
  return (
    <ul className="divide-y divide-line">
      {alerts.map((a) => (
        <li key={a.key}>
          <Link href={a.href} className="flex gap-3 px-5 py-3 transition-colors hover:bg-surface-2">
            {a.tone === "info" ? (
              <Info className="mt-0.5 h-4 w-4 shrink-0" style={{ color: "var(--tone-info)" }} />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" style={{ color: `var(--tone-${a.tone})` }} />
            )}
            <span className="min-w-0">
              <span className="block text-[13px] font-semibold text-ink">{a.title}</span>
              <span className="block text-xs text-ink-3">{a.detail}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

const STAGE_PARTS = [
  { key: "pipeline", label: "Import pipeline", color: "var(--ord-1)", ink: "var(--ord-1-ink)" },
  { key: "prep", label: "In stock — preparing", color: "var(--ord-2)", ink: "var(--ord-2-ink)" },
  { key: "available", label: "Available", color: "var(--ord-3)", ink: "var(--ord-3-ink)" },
  { key: "reserved", label: "Reserved", color: "var(--ord-4)", ink: "var(--ord-4-ink)" },
];

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const ctx = await requireContext();
  const range = parseRange((await searchParams).range);
  const executive = ctx.can("dashboard.executive");
  const first = ctx.employee.fullName.split(" ")[0];
  const today = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date());

  if (!executive) return <PersonalDashboard ctx={ctx} first={first!} today={today} />;

  const data = await ctx.db(async (sql) => ({
    inv: await inventorySnapshot(sql),
    cost: ctx.can("costs.view") ? await inventoryCost(sql) : null,
    sales: await salesSummary(sql, range),
    fin: ctx.can("finance.view") ? await financeSnapshot(sql) : null,
    months: await monthlySeries(sql, range),
    funnel: await leadFunnel(sql, range),
    brands: await inventoryByBrand(sql),
    ageing: await inventoryAgeing(sql),
    byEmployee: await salesByEmployee(sql, range),
    byCategory: await salesByCategory(sql, range),
    alerts: await businessAlerts(sql, (p) => ctx.can(p as never)),
  }));
  const { inv, sales, fin, months, funnel } = data;
  const conversion = funnel.total > 0 ? (funnel.won / funnel.total) * 100 : null;
  const labels = months.map((m) => fmtMonth(m.month));
  const canProfit = ctx.can("reports.profitability");
  const prep = inv.stages.filter((s) => s.stage === "stock" && s.status !== "ready_for_sale").reduce((a, s) => a + s.count, 0);
  const pipelineCount = inv.stages.filter((s) => s.stage === "pipeline" && s.status !== "draft").reduce((a, s) => a + s.count, 0);
  const stageValues: Record<string, number> = { pipeline: pipelineCount, prep, available: inv.available, reserved: inv.reserved };

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow={today}
        title={`${greeting()}, ${first}`}
        description="Live business overview — every figure is calculated from recorded transactions."
        actions={<RangeFilter current={range} />}
      />

      {/* Hero + inventory KPIs */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,2fr)]">
        <Card className="relative overflow-hidden">
          <div aria-hidden className="absolute inset-x-0 top-0 h-[3px] gold-rule" />
          <CardBody className="flex h-full flex-col justify-between gap-4 py-5">
            <div>
              <p className="text-[13px] font-semibold text-ink-3">Sales revenue · {RANGES[range].label.toLowerCase()}</p>
              <p className="mt-2 text-[44px] leading-none font-bold tracking-tight text-ink sm:text-5xl">{bdtCompact(sales.revenue)}</p>
              <p className="mt-2 text-[13px] text-ink-3">
                {sales.units} vehicle{sales.units === 1 ? "" : "s"} sold · average {bdtCompact(sales.avgValue)}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3 border-t border-line pt-4">
              <div>
                <p className="text-xs font-semibold text-ink-3">Estimated gross profit</p>
                <p className="mt-0.5 text-lg font-bold text-ink">{canProfit && sales.grossProfit !== null ? bdtCompact(sales.grossProfit) : "Restricted"}</p>
                {canProfit && sales.provisional > 0 && <p className="text-[11px] text-ink-4">{sales.provisional} sale(s) include estimated costs</p>}
              </div>
              <div>
                <p className="text-xs font-semibold text-ink-3">Discounts given</p>
                <p className="mt-0.5 text-lg font-bold text-ink">{bdtCompact(sales.discounts)}</p>
                <p className="text-[11px] text-ink-4">{sales.revenue > 0 ? pct((sales.discounts / sales.revenue) * 100) : "—"} of revenue</p>
              </div>
            </div>
          </CardBody>
        </Card>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <StatTile label="Vehicles in stock" value={num(inv.inStock)} hint={`${inv.unpriced} without a listed price`} href="/inventory?stage=stock" />
          <StatTile label="Available for sale" value={num(inv.available)} hint="Ready for sale, not reserved" href="/inventory?status=ready_for_sale" />
          <StatTile label="Reserved" value={num(inv.reserved)} hint="Held for customers" href="/inventory?status=reserved" />
          <StatTile label="Being imported" value={num(inv.importing)} hint="Ordered · in transit · at port" href="/inventory?stage=pipeline" />
          <StatTile label="Clearance / inspection" value={num(inv.awaiting)} hint="Customs, received, inspection" href="/inventory?stage=awaiting" />
          <StatTile label="Sold in period" value={num(sales.units)} hint={`${inv.awaitingDelivery} awaiting delivery`} href="/sales/deals" />
        </div>
      </div>

      {/* Financial KPIs */}
      <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile label="Inventory at cost" value={data.cost ? bdtCompact(data.cost.projected) : null} restricted={!data.cost}
          hint={data.cost && data.cost.estimated > 0 ? `incl. ${bdtCompact(data.cost.estimated)} estimated` : "Landed cost, current stock"} />
        <StatTile label="Est. selling value" value={bdtCompact(inv.stockListValue)} hint="Listed prices, current stock" />
        <StatTile label="Vehicle purchases" value={sales.purchases !== null ? bdtCompact(sales.purchases) : null} restricted={sales.purchases === null} hint="Recorded purchase cost, period" />
        <StatTile label="Receivables" value={fin ? bdtCompact(fin.receivables) : null} restricted={!fin}
          tone={fin && fin.overdueReceivables > 0 ? "danger" : undefined}
          hint={fin ? (fin.overdueReceivables > 0 ? `${bdtCompact(fin.overdueReceivables)} overdue` : "Nothing overdue") : undefined} href="/finance/receivables" />
        <StatTile label="Supplier payables" value={fin ? bdtCompact(fin.payables) : null} restricted={!fin} hint="Open supplier bills" href="/finance/receivables" />
        <StatTile label="Expenses this month" value={fin ? bdtCompact(fin.monthExpenses) : null} restricted={!fin} hint="Approved expenses" href="/finance/expenses" />
        <StatTile label="Enquiries" value={num(funnel.total)} hint={RANGES[range].label} href="/crm/leads" />
        <StatTile label="Conversion rate" value={conversion !== null ? pct(conversion) : "—"} hint={`${funnel.won} won · ${funnel.lost} lost`} />
      </div>

      {/* Revenue vs expenses + alerts */}
      <div className="mt-6 grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader title="Revenue vs expenses" description="Monthly sales revenue (sale date) against approved operating expenses" />
          <CardBody>
            <ColumnChart
              ariaLabel="Monthly revenue versus expenses"
              categories={labels}
              format="bdt"
              axisFormat="bdtCompact"
              series={[
                { key: "revenue", label: "Revenue", color: "var(--series-1)", values: months.map((m) => Number(m.revenue)) },
                { key: "expenses", label: "Expenses", color: "var(--series-2)", values: months.map((m) => Number(m.expenses)) },
              ]}
            />
          </CardBody>
        </Card>
        <Card className="flex flex-col">
          <CardHeader
            title="Business alerts"
            description="Items that need action"
            actions={data.alerts.length > 0 ? <Badge tone="danger">{data.alerts.length}</Badge> : undefined}
          />
          <div className="max-h-[360px] flex-1 overflow-y-auto">
            <AlertList alerts={data.alerts} />
          </div>
        </Card>
      </div>

      {/* Cash flow + inventory status */}
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Net cash flow" description="Confirmed money in minus money out, by month" />
          <CardBody>
            {ctx.can("finance.view") ? (
              <ColumnChart
                ariaLabel="Monthly net cash flow"
                categories={labels}
                format="bdt"
                axisFormat="bdtCompact"
                diverging
                height={200}
                series={[{ key: "net", label: "Net cash flow", color: "var(--series-1)", values: months.map((m) => Number(m.cash_in) - Number(m.cash_out)) }]}
              />
            ) : (
              <EmptyState title="Restricted" description="Cash flow requires finance access." />
            )}
            <p className="mt-2 text-xs text-ink-3">
              <span className="mr-1 inline-block h-2 w-2 rounded-sm align-middle" style={{ background: "var(--series-1)" }} /> Net inflow
              <span className="mr-1 ml-3 inline-block h-2 w-2 rounded-sm align-middle" style={{ background: "var(--series-2)" }} /> Net outflow
              <span className="ml-3 text-ink-4">Includes supplier payments for imports.</span>
            </p>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Inventory by stage" description="Every vehicle record, by where it is in the lifecycle" actions={<Link href="/inventory" className="text-xs font-semibold text-gold-ink hover:underline">Open inventory</Link>} />
          <CardBody>
            <SegmentedBar parts={STAGE_PARTS.map((p) => ({ label: p.label, value: stageValues[p.key] ?? 0, color: p.color, ink: p.ink }))} />
            <div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-1.5 sm:grid-cols-3">
              {inv.stages.filter((s) => s.count > 0).map((s) => (
                <Link key={s.status} href={`/inventory?status=${s.status}`} className="flex items-center justify-between gap-2 rounded-md px-1.5 py-1 text-[13px] hover:bg-surface-3">
                  <span className="truncate text-ink-2">{s.label}</span>
                  <span className="tabular font-semibold text-ink">{s.count}</span>
                </Link>
              ))}
            </div>
          </CardBody>
        </Card>
      </div>

      {/* Leads + funnel */}
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Lead generation" description="New enquiries per month, all sources" />
          <CardBody>
            <ColumnChart ariaLabel="New leads per month" categories={labels} format="count" height={200}
              series={[{ key: "leads", label: "New leads", color: "var(--series-1)", values: months.map((m) => m.leads) }]} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Sales conversion funnel" description={`Leads created ${RANGES[range].label.toLowerCase()} that reached each stage`} />
          <CardBody>
            <Funnel steps={[{ label: "Enquiries", value: funnel.total }, ...funnel.steps.map((s) => ({ label: s.label, value: s.reached }))]} />
            <p className="mt-3 text-[11px] text-ink-4">Percentages are conversion from the previous step. Lost leads count at the first step only.</p>
          </CardBody>
        </Card>
      </div>

      {/* Inventory distribution, ageing */}
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader title="Inventory by brand" description="Vehicles in pipeline and stock" />
          <CardBody>
            <BarList format="count" rows={data.brands.map((b) => ({ label: b.brand, value: b.count, sub: bdtCompact(b.value) }))} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Inventory ageing" description={`Days since received · alert after ${data.ageing.alert} days`} />
          <CardBody>
            <BarList format="count" rows={data.ageing.buckets.map((b) => ({ label: b.label, value: b.value, highlight: b.highlight }))} />
            <p className="mt-3 text-[11px] text-ink-4">The highlighted band exceeds the configured ageing threshold.</p>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Top vehicle categories" description={`Revenue by body type · ${RANGES[range].label.toLowerCase()}`} />
          <CardBody>
            <BarList format="bdtCompact" rows={data.byCategory.map((c) => ({ label: c.category, value: Number(c.revenue), sub: `${c.units} sold` }))} />
          </CardBody>
        </Card>
      </div>

      <div className="mt-4">
        <Card>
          <CardHeader title="Sales performance by salesperson" description={`Revenue and units · ${RANGES[range].label.toLowerCase()}`}
            actions={ctx.can("reports.team") ? <Link href="/reports?report=salespeople" className="text-xs font-semibold text-gold-ink hover:underline">Full report</Link> : undefined} />
          <CardBody>
            <BarList format="bdtCompact" rows={data.byEmployee.map((e) => ({ label: e.name, value: Number(e.revenue), sub: `${e.units} vehicle${e.units === 1 ? "" : "s"}` }))} />
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

async function PersonalDashboard({ ctx, first, today }: { ctx: Awaited<ReturnType<typeof requireContext>>; first: string; today: string }) {
  const data = await ctx.db(async (sql) => ({
    work: await myWork(sql),
    inv: ctx.can("inventory.view") ? await inventorySnapshot(sql) : null,
    alerts: await businessAlerts(sql, (p) => ctx.can(p as never)),
  }));
  const c = data.work.counts;
  return (
    <div className="animate-fade-up">
      <PageHeader eyebrow={today} title={`${greeting()}, ${first}`} description={`Your workspace · ${ctx.employee.roles.join(", ")}`} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <StatTile label="My open leads" value={num(c.open_leads)} href="/crm/leads?mine=1" />
        <StatTile label="Follow-ups due" value={num(c.due_follow_ups)} tone={c.due_follow_ups > 0 ? "warning" : undefined} hint="Today and overdue" href="/crm/leads?followup=overdue" />
        <StatTile label="Appointments (7 days)" value={num(c.upcoming_appointments)} href="/appointments" />
        <StatTile label="Open quotations" value={num(c.open_quotes)} href="/sales/quotations" />
        <StatTile label="My sales this month" value={num(c.my_month_sales)} href="/sales/deals" />
      </div>
      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="My follow-ups" description="Next actions on your leads" />
          {data.work.followUps.length === 0 ? (
            <EmptyState icon={<Clock3 className="h-5 w-5" />} title="No pending follow-ups" />
          ) : (
            <ul className="divide-y divide-line">
              {data.work.followUps.map((f) => {
                const overdue = new Date(f.due_at) < new Date();
                return (
                  <li key={f.id}>
                    <Link href={`/crm/leads/${f.lead_id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-surface-2">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-semibold text-ink">{f.summary}</span>
                        <span className="block text-xs text-ink-3">{f.lead_no} · {f.customer}</span>
                      </span>
                      <Badge tone={overdue ? "danger" : "neutral"}>{overdue ? `Overdue ${relative(f.due_at)}` : fmtDateTime(f.due_at)}</Badge>
                      <ArrowUpRight className="h-4 w-4 text-ink-4" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        <Card>
          <CardHeader title="Upcoming appointments" />
          {data.work.appointments.length === 0 ? (
            <EmptyState icon={<CalendarClock className="h-5 w-5" />} title="No upcoming appointments" />
          ) : (
            <ul className="divide-y divide-line">
              {data.work.appointments.map((a) => (
                <li key={a.id} className="px-5 py-3">
                  <p className="text-[13px] font-semibold text-ink">{a.customer}</p>
                  <p className="text-xs text-ink-3">{humanize(a.appointment_type)} · {fmtDateTime(a.starts_at)}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Alerts" />
          <AlertList alerts={data.alerts} />
        </Card>
        {data.inv && (
          <Card>
            <CardHeader title="Inventory at a glance" actions={<Link href="/inventory" className="text-xs font-semibold text-gold-ink hover:underline">Browse vehicles</Link>} />
            <CardBody>
              <div className="grid grid-cols-3 gap-3 text-center">
                <div><p className="text-2xl font-bold text-ink">{data.inv.available}</p><p className="text-xs text-ink-3">Available</p></div>
                <div><p className="text-2xl font-bold text-ink">{data.inv.reserved}</p><p className="text-xs text-ink-3">Reserved</p></div>
                <div><p className="text-2xl font-bold text-ink">{data.inv.importing}</p><p className="text-xs text-ink-3">Arriving</p></div>
              </div>
              <p className="mt-4 text-xs text-ink-3">Updated {fmtDate(new Date())}. Stock value {bdt(data.inv.stockListValue)} at listed prices.</p>
            </CardBody>
          </Card>
        )}
      </div>
    </div>
  );
}
