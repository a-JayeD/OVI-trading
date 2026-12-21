import { Plus, Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FilterInput, FilterSelect, toneFor } from "@/components/ui/list-tools";
import { Badge, Button, buttonClass, Card, EmptyState, PageHeader, Table, Td, Th, Tr } from "@/components/ui/primitives";
import { humanize } from "@/lib/format";
import { requirePermission } from "@/server/context";
import { lookups } from "@/server/queries/reference";
import { savePartner } from "../procurement/actions";
import { PartnerModal } from "../procurement/procurement-client";

export const metadata: Metadata = { title: "Partners" };

export default async function PartnersPage({ searchParams }: { searchParams: Promise<{ q?: string; type?: string }> }) {
  const ctx = await requirePermission("partners.view");
  const sp = await searchParams;
  const like = sp.q ? `%${sp.q}%` : null;
  const data = await ctx.db(async (sql) => ({
    rows: await sql<{ id: string; partner_no: string; name: string; company_name: string | null; partner_types: string[]; country: string | null;
      contact_person: string | null; phone: string | null; relationship_status: string; vehicles: number; open_payable: string }[]>`
      select p.id, p.partner_no, p.name, p.company_name, p.partner_types, p.country, p.contact_person, p.phone, p.relationship_status,
             (select count(*)::int from public.vehicle_acquisitions a where a.supplier_id = p.id) as vehicles,
             coalesce((select sum(outstanding_bdt) from public.v_supplier_payables sp where sp.supplier_id = p.id), 0) as open_payable
      from public.partners p
      where p.is_active ${like ? sql`and (p.name ilike ${like} or p.company_name ilike ${like} or p.contact_person ilike ${like})` : sql``}
        ${sp.type ? sql`and ${sp.type} = any(p.partner_types)` : sql``}
      order by p.name`,
    types: (await lookups(sql, ["partner_type"])).partner_type!,
  }));
  const typeLabel = Object.fromEntries(data.types.map((t) => [t.value, t.label]));
  return (
    <div className="animate-fade-up">
      <PageHeader title="Suppliers & partners" description="Vehicle suppliers, agents, shipping, inspection, logistics and financial institutions. A partner is shown as verified only after management confirms the relationship."
        actions={ctx.can("partners.manage") && <PartnerModal action={savePartner.bind(null, null)} types={data.types} trigger={<Button variant="primary"><Plus className="h-4 w-4" /> New partner</Button>} />} />
      <Card>
        <form method="get" className="flex flex-wrap gap-2 border-b border-line p-3">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-ink-4" />
            <FilterInput name="q" defaultValue={sp.q} placeholder="Name, company, contact" className="w-full pl-8" />
          </div>
          <FilterSelect name="type" value={sp.type} placeholder="All types" options={data.types} />
          <button className={buttonClass("primary", "sm", "h-9")}>Apply</button>
        </form>
        {data.rows.length === 0 ? <EmptyState title="No partners" /> : (
          <Table>
            <thead><tr><Th>Partner</Th><Th>Type</Th><Th>Country</Th><Th>Contact</Th><Th>Relationship</Th><Th align="right">Vehicles supplied</Th><Th align="right">Open payables</Th></tr></thead>
            <tbody>
              {data.rows.map((p) => (
                <Tr key={p.id}>
                  <Td><Link href={`/partners/${p.id}`} className="font-semibold text-ink hover:underline">{p.name}</Link><span className="block font-mono text-xs text-ink-4">{p.partner_no}</span></Td>
                  <Td><div className="flex flex-wrap gap-1">{p.partner_types.map((t) => <Badge key={t} tone="neutral">{typeLabel[t] ?? t}</Badge>)}</div></Td>
                  <Td>{p.country ?? "—"}</Td>
                  <Td>{p.contact_person ?? "—"}<span className="block text-xs text-ink-4">{p.phone}</span></Td>
                  <Td><Badge tone={toneFor(p.relationship_status)}>{humanize(p.relationship_status)}</Badge></Td>
                  <Td align="right">{p.vehicles}</Td>
                  <Td align="right">{Number(p.open_payable) > 0 ? `৳ ${Number(p.open_payable).toLocaleString("en-IN")}` : "—"}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
