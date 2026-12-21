import { ArrowLeft, Pencil, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActivityTimeline, ContactLinks } from "@/components/crm/activity-timeline";
import { DocumentPanel } from "@/components/documents/document-panel";
import { toneFor } from "@/components/ui/list-tools";
import { Badge, Button, Card, CardBody, CardHeader, DataList, EmptyState, LinkButton, Notice, Table, Td, Th, Tr } from "@/components/ui/primitives";
import { bdt, fmtDate, fmtDateTime, humanize } from "@/lib/format";
import { requirePermission } from "@/server/context";
import { activities, customerDeals, customerLeads, getCustomer } from "@/server/queries/crm";
import { recordDocuments } from "@/server/queries/inventory";
import { employeesList, lookups } from "@/server/queries/reference";
import { logActivity, mergeCustomer, updateCustomer } from "../../actions";
import { CustomerModal, LogActivityForm, MergeButton } from "../../crm-client";

export const metadata: Metadata = { title: "Customer" };

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission("crm.manage", "crm.view_all");
  const { id } = await params;
  const data = await ctx.db(async (sql) => {
    const c = await getCustomer(sql, id);
    if (!c) return null;
    const receivables = await sql<{ total: string | null; outstanding: string | null }[]>`
      select sum(total_amount) as total, sum(outstanding) as outstanding from public.v_customer_receivables where customer_id = ${id}`;
    return {
      c,
      leads: await customerLeads(sql, id),
      acts: await activities(sql, { customerId: id }),
      deals: await customerDeals(sql, { customerId: id }),
      docs: await recordDocuments(sql, "customer_id", id),
      lk: await lookups(sql, ["lead_source", "communication_channel", "document_category"]),
      employees: ctx.can("crm.assign") ? await employeesList(sql) : [],
      fin: receivables[0]!,
    };
  });
  if (!data) notFound();
  const c = data.c as Record<string, string | null> & { id: string; full_name: string; phone: string };
  const values = Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v === null || v === undefined ? "" : String(v)]));

  return (
    <div className="animate-fade-up">
      <Link href="/crm/customers" className="mb-4 inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink-3 hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> Customers
      </Link>
      {c.merged_into_id && (
        <Notice tone="warning" className="mb-4" title="This record was merged">
          It now lives under <Link href={`/crm/customers/${c.merged_into_id}`} className="font-semibold underline">{c.merged_into_name}</Link>. Financial history remains linked here.
        </Notice>
      )}
      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Badge tone={c.customer_type === "corporate" ? "progress" : "neutral"}>{humanize(c.customer_type)}</Badge>
            <span className="font-mono text-xs text-ink-3">{c.customer_no}</span>
          </div>
          <h1 className="mt-2 text-[26px] font-bold tracking-tight text-ink">{c.full_name}</h1>
          <p className="text-sm text-ink-3">{c.company_name ? `${c.designation ? c.designation + ", " : ""}${c.company_name}` : (c.city ?? "")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {ctx.can("crm.merge") && !c.merged_into_id && <MergeButton action={mergeCustomer.bind(null, id)} />}
          {ctx.can("crm.manage") && (
            <CustomerModal action={updateCustomer.bind(null, id)} title="Edit customer" channels={data.lk.communication_channel!} sources={data.lk.lead_source!}
              values={values} employees={data.employees.map((e) => ({ value: e.id, label: e.full_name }))}
              trigger={<Button><Pencil className="h-4 w-4" /> Edit</Button>} />
          )}
          {ctx.can("crm.manage") && <LinkButton variant="primary" href={`/crm/leads/new?customer=${id}`}><Plus className="h-4 w-4" /> New lead</LinkButton>}
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader title="Leads" />
            {data.leads.length === 0 ? <EmptyState title="No leads" /> : (
              <Table>
                <thead><tr><Th>Lead</Th><Th>Interest</Th><Th>Stage</Th><Th>Assigned</Th><Th>Created</Th></tr></thead>
                <tbody>
                  {data.leads.map((l) => (
                    <Tr key={l.id}>
                      <Td className="font-mono text-xs"><Link href={`/crm/leads/${l.id}`} className="font-semibold text-ink hover:underline">{l.lead_no}</Link></Td>
                      <Td>{l.interest ?? "—"}</Td>
                      <Td><Badge tone={l.outcome === "won" ? "success" : l.outcome === "lost" ? "danger" : "info"}>{l.stage_label}</Badge></Td>
                      <Td>{l.assigned_name ?? "—"}</Td>
                      <Td>{fmtDate(l.created_at)}</Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
          <Card>
            <CardHeader title="Purchases & deals" />
            <CardBody className="space-y-1.5">
              {[...data.deals.sales.map((s) => ({ k: s.id, href: `/sales/deals/${s.id}`, a: s.sale_no, b: `${s.vehicle} · ${fmtDate(s.sale_date)}`, amt: s.total_amount, st: s.status })),
                ...data.deals.reservations.map((r) => ({ k: r.id, href: `/sales/reservations/${r.id}`, a: r.reservation_no, b: `${r.vehicle} · expires ${fmtDateTime(r.expires_at)}`, amt: r.deposit_amount, st: r.status })),
                ...data.deals.quotes.map((q) => ({ k: q.id, href: `/sales/quotations/${q.id}`, a: `${q.quotation_no} r${q.revision}`, b: q.vehicle, amt: q.total_amount, st: q.status }))]
                .map((d) => (
                  <Link key={d.k} href={d.href} className="flex items-center justify-between gap-3 rounded-lg px-3 py-2 hover:bg-surface-2">
                    <span className="min-w-0 text-[13px]"><span className="font-semibold text-ink">{d.a}</span> <span className="text-ink-3">· {d.b}</span></span>
                    <span className="flex shrink-0 items-center gap-2"><span className="tabular text-[13px] text-ink-2">{bdt(d.amt)}</span><Badge tone={toneFor(d.st)}>{humanize(d.st)}</Badge></span>
                  </Link>
                ))}
              {data.deals.sales.length + data.deals.reservations.length + data.deals.quotes.length === 0 && (
                <p className="py-4 text-center text-[13px] text-ink-3">No quotations, reservations or purchases yet.</p>
              )}
            </CardBody>
          </Card>
          {ctx.can("crm.manage") && (
            <Card>
              <CardHeader title="Log an interaction" />
              <CardBody><LogActivityForm action={logActivity.bind(null, id, null)} /></CardBody>
            </Card>
          )}
          <Card>
            <CardHeader title="Communication history" description="All activity across this customer's leads" />
            <CardBody><ActivityTimeline items={data.acts} path={`/crm/customers/${id}`} showLead /></CardBody>
          </Card>
          <Card>
            <CardHeader title="Documents" description="Identity documents should be stored only when operationally necessary — mark them confidential." />
            <CardBody>
              <DocumentPanel docs={data.docs} canUpload={ctx.can("documents.upload")} linkColumn="customer_id" linkId={id}
                categories={data.lk.document_category!} revalidate={`/crm/customers/${id}`} canConfidential={ctx.can("documents.confidential")} />
            </CardBody>
          </Card>
        </div>
        <aside className="space-y-4">
          <Card>
            <CardHeader title="Contact" />
            <CardBody className="space-y-3">
              <DataList columns={1} items={[
                ["Phone", c.phone], ["Alternative", c.alt_phone ?? "—"], ["Email", c.email ?? "—"],
                ["Preferred channel", c.channel_label ?? "—"], ["Address", c.address ?? "—"],
              ]} />
              <ContactLinks phone={c.phone} name={c.full_name} />
            </CardBody>
          </Card>
          <Card>
            <CardBody>
              <DataList columns={1} items={[
                ["Assigned salesperson", c.assigned_name ?? "—"],
                ["Source", c.source_label ?? "—"],
                ["Interests", c.interests ?? "—"],
                ["Total purchased", bdt(data.fin.total ?? 0)],
                ["Outstanding balance", <span key="o" style={{ color: Number(data.fin.outstanding ?? 0) > 0 ? "var(--tone-danger)" : undefined }}>{bdt(data.fin.outstanding ?? 0)}</span>],
                ["Customer since", `${fmtDate(c.created_at)}${c.created_by_name ? ` · ${c.created_by_name}` : ""}`],
                ["Internal notes", c.notes ?? "—"],
              ]} />
            </CardBody>
          </Card>
        </aside>
      </div>
    </div>
  );
}
