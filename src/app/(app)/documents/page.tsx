import { Download, Lock } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FilterInput, FilterSelect } from "@/components/ui/list-tools";
import { Badge, buttonClass, Card, EmptyState, PageHeader, Table, Td, Th, Tr } from "@/components/ui/primitives";
import { fmtDate } from "@/lib/format";
import { requirePermission } from "@/server/context";
import { lookups } from "@/server/queries/reference";

export const metadata: Metadata = { title: "Documents" };

export default async function DocumentsPage({ searchParams }: { searchParams: Promise<{ q?: string; category?: string; expiring?: string }> }) {
  const ctx = await requirePermission("documents.view", "documents.manage");
  const sp = await searchParams;
  const data = await ctx.db(async (sql) => ({
    rows: await sql<{ id: string; title: string; category_label: string; file_name: string; is_confidential: boolean; expires_on: string | null;
      uploaded_at: Date; uploaded_by: string | null; link: string | null; link_label: string | null; downloads: number; version: number }[]>`
      select d.id, d.title, l.label as category_label, d.file_name, d.is_confidential, d.expires_on::text, d.uploaded_at, e.full_name as uploaded_by, d.version,
        coalesce('/inventory/' || d.vehicle_id, '/crm/customers/' || d.customer_id, '/sales/deals/' || d.sale_id, '/partners/' || d.partner_id) as link,
        coalesce(v.stock_no, c.full_name, s.sale_no, p.name) as link_label,
        (select count(*)::int from public.document_access_log x where x.document_id = d.id) as downloads
      from public.documents d join public.lookups l on l.category = 'document_category' and l.code = d.category
      left join public.employees e on e.id = d.uploaded_by left join public.vehicles v on v.id = d.vehicle_id
      left join public.customers c on c.id = d.customer_id left join public.sales s on s.id = d.sale_id left join public.partners p on p.id = d.partner_id
      where d.removed_at is null and d.superseded_at is null
        ${sp.q ? sql`and (d.title ilike ${"%" + sp.q + "%"} or d.file_name ilike ${"%" + sp.q + "%"})` : sql``}
        ${sp.category ? sql`and d.category = ${sp.category}` : sql``}
        ${sp.expiring === "1" ? sql`and d.expires_on <= app.today() + 30` : sql``}
      order by d.uploaded_at desc limit 200`,
    lk: await lookups(sql, ["document_category"]),
  }));
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="animate-fade-up">
      <PageHeader title="Documents" description="Private repository. Files are never publicly addressable; downloads are permission-checked and logged. Upload documents from the related vehicle, customer, sale or partner; open a document to upload a new version or see its history." />
      <Card>
        <form method="get" className="flex flex-wrap gap-2 border-b border-line p-3">
          <FilterInput name="q" defaultValue={sp.q} placeholder="Title or file name" className="min-w-[220px] flex-1" />
          <FilterSelect name="category" value={sp.category} placeholder="All categories" options={data.lk.document_category!} />
          <FilterSelect name="expiring" value={sp.expiring} placeholder="Any expiry" options={[{ value: "1", label: "Expired or expiring in 30 days" }]} />
          <button className={buttonClass("primary", "sm", "h-9")}>Apply</button>
        </form>
        {data.rows.length === 0 ? <EmptyState title="No documents" description="Upload documents from vehicle, customer, sale or partner records." /> : (
          <Table>
            <thead><tr><Th>Document</Th><Th>Category</Th><Th>Linked to</Th><Th>Uploaded</Th><Th>Expiry</Th><Th align="right">Downloads</Th><Th /></tr></thead>
            <tbody>
              {data.rows.map((d) => (
                <Tr key={d.id}>
                  <Td>
                    <span className="flex items-center gap-1.5 font-semibold text-ink">
                      <Link href={`/documents/${d.id}`} className="hover:underline">{d.title}</Link>
                      {d.version > 1 && <span className="rounded bg-surface-3 px-1.5 py-px text-[11px] font-semibold text-ink-3">v{d.version}</span>}
                      {d.is_confidential && <Lock className="h-3.5 w-3.5 text-[var(--tone-warning)]" />}
                    </span>
                    <span className="text-xs text-ink-4">{d.file_name}</span>
                  </Td>
                  <Td>{d.category_label}</Td>
                  <Td>{d.link ? <Link href={d.link} className="text-gold-ink hover:underline">{d.link_label}</Link> : "—"}</Td>
                  <Td className="whitespace-nowrap text-xs">{fmtDate(d.uploaded_at)}<span className="block text-ink-4">{d.uploaded_by}</span></Td>
                  <Td>{d.expires_on ? <Badge tone={d.expires_on < today ? "danger" : "neutral"}>{fmtDate(d.expires_on)}</Badge> : "—"}</Td>
                  <Td align="right">{d.downloads}</Td>
                  <Td><a href={`/api/files/document/${d.id}`} className="rounded-md p-2 text-ink-3 hover:bg-surface-3" aria-label="Download"><Download className="h-4 w-4" /></a></Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
