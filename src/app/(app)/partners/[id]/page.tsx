import { ArrowLeft, Pencil } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DocumentPanel } from "@/components/documents/document-panel";
import { toneFor } from "@/components/ui/list-tools";
import { Badge, Button, Card, CardBody, CardHeader, DataList, EmptyState, Notice, Table, Td, Th, Tr } from "@/components/ui/primitives";
import { bdt, fmtDate, humanize } from "@/lib/format";
import { requirePermission } from "@/server/context";
import { recordDocuments } from "@/server/queries/inventory";
import { lookups } from "@/server/queries/reference";
import { savePartner } from "../../procurement/actions";
import { PartnerModal } from "../../procurement/procurement-client";

export const metadata: Metadata = { title: "Partner" };

export default async function PartnerPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission("partners.view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const data = await ctx.db(async (sql) => {
    const [p] = await sql<Record<string, unknown>[]>`select p.*, e.full_name as verified_by_name from public.partners p left join public.employees e on e.id = p.verified_by where p.id = ${id}`;
    if (!p) return null;
    return {
      p,
      pos: await sql<{ id: string; po_no: string; status: string; created_at: Date }[]>`select id, po_no, status, created_at from public.purchase_orders where supplier_id = ${id} order by created_at desc`,
      vehicles: await sql<{ vehicle_id: string; stock_no: string; title: string; purchase_date: string | null }[]>`
        select a.vehicle_id, v.stock_no, concat_ws(' ', v.model_year, b.name, m.name) as title, a.purchase_date::text
        from public.vehicle_acquisitions a join public.vehicles v on v.id = a.vehicle_id
        join public.vehicle_brands b on b.id = v.brand_id join public.vehicle_models m on m.id = v.model_id where a.supplier_id = ${id} order by a.purchase_date desc nulls last`,
      payables: await sql<{ bill_id: string; bill_no: string; outstanding_bdt: string; due_date: string | null }[]>`
        select bill_id, bill_no, outstanding_bdt, due_date::text from public.v_supplier_payables where supplier_id = ${id}`,
      docs: await recordDocuments(sql, "partner_id", id),
      lk: await lookups(sql, ["partner_type", "document_category"]),
    };
  });
  if (!data) notFound();
  const p = data.p as Record<string, string | null> & { partner_types: string[] };
  const values = Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v === null || Array.isArray(v) ? "" : String(v)]));
  const typeLabel = Object.fromEntries(data.lk.partner_type!.map((t) => [t.value, t.label]));
  return (
    <div className="animate-fade-up">
      <Link href="/partners" className="mb-4 inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink-3 hover:text-ink"><ArrowLeft className="h-4 w-4" /> Partners</Link>
      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="flex flex-wrap gap-1.5">{p.partner_types.map((t) => <Badge key={t}>{typeLabel[t] ?? t}</Badge>)}<Badge tone={toneFor(p.relationship_status!)}>{humanize(p.relationship_status)}</Badge></div>
          <h1 className="mt-2 text-[26px] font-bold tracking-tight text-ink">{p.name}</h1>
          <p className="text-sm text-ink-3">{p.company_name ?? ""} {p.country ? `· ${p.country}` : ""}</p>
        </div>
        {ctx.can("partners.manage") && <PartnerModal action={savePartner.bind(null, id)} types={data.lk.partner_type!} values={values} selected={p.partner_types} trigger={<Button><Pencil className="h-4 w-4" /> Edit</Button>} />}
      </div>
      {p.relationship_status !== "verified" && p.partner_types.includes("financial_institution") && (
        <Notice tone="warning" className="mb-4" title="Not a verified partnership">Do not present this institution as an active financing partner until management verifies the agreement.</Notice>
      )}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Vehicles supplied" />
            {data.vehicles.length === 0 ? <EmptyState title="None recorded" /> : (
              <Table><thead><tr><Th>Vehicle</Th><Th>Purchase date</Th></tr></thead>
                <tbody>{data.vehicles.map((v) => (
                  <Tr key={v.vehicle_id}><Td><Link href={`/inventory/${v.vehicle_id}`} className="font-semibold text-ink hover:underline">{v.title}</Link> <span className="font-mono text-xs text-ink-4">{v.stock_no}</span></Td><Td>{fmtDate(v.purchase_date)}</Td></Tr>
                ))}</tbody></Table>
            )}
          </Card>
          <Card>
            <CardHeader title="Purchase orders & open bills" />
            <CardBody className="space-y-1.5">
              {data.pos.map((po) => (
                <Link key={po.id} href={`/procurement/purchase-orders/${po.id}`} className="flex justify-between rounded-md px-2 py-1.5 text-[13px] hover:bg-surface-2">
                  <span>{po.po_no} · {fmtDate(po.created_at)}</span><Badge tone={toneFor(po.status)}>{humanize(po.status)}</Badge>
                </Link>
              ))}
              {data.payables.map((b) => <p key={b.bill_id} className="px-2 text-[13px] text-ink-2">{b.bill_no}: {bdt(b.outstanding_bdt)} outstanding, due {fmtDate(b.due_date)}</p>)}
              {data.pos.length + data.payables.length === 0 && <p className="text-[13px] text-ink-3">No purchase orders.</p>}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Agreements & documents" />
            <CardBody><DocumentPanel docs={data.docs} canUpload={ctx.can("documents.upload")} linkColumn="partner_id" linkId={id} categories={data.lk.document_category!} revalidate={`/partners/${id}`} canConfidential={ctx.can("documents.confidential")} /></CardBody>
          </Card>
        </div>
        <aside>
          <Card>
            <CardBody>
              <DataList columns={1} items={[
                ["Contact", p.contact_person ?? "—"], ["Email", p.email ?? "—"], ["Phone", p.phone ?? "—"], ["Website", p.website ?? "—"],
                ["Address", p.address ?? "—"], ["Agreement", p.agreement_summary ?? "—"],
                ["Verified", p.verified_by_name ? `${p.verified_by_name} · ${fmtDate(p.verified_at)}` : "Not verified"], ["Notes", p.notes ?? "—"],
              ]} />
            </CardBody>
          </Card>
        </aside>
      </div>
    </div>
  );
}
