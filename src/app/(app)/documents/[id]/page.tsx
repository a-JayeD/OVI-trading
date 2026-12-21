import { ArrowLeft, Download, FileText, History, Lock } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EditDocumentButton, NewVersionButton, RemoveDocumentButton } from "@/components/documents/document-actions";
import { Badge, buttonClass, Card, CardBody, CardHeader, DataList, EmptyState, Notice, Table, Td, Th, Tr } from "@/components/ui/primitives";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { requireContext } from "@/server/context";
import { lookups } from "@/server/queries/reference";
import { removeDocument, updateDocument, uploadDocumentVersion } from "../actions";

export const metadata: Metadata = { title: "Document" };

interface DocDetail {
  id: string; title: string; category: string; category_label: string; file_name: string; mime_type: string; size_bytes: string;
  sha256: string | null; is_confidential: boolean; expires_on: string | null; version: number; notes: string | null;
  uploaded_at: Date; uploaded_by: string | null; removed_at: Date | null; removed_by: string | null; removal_reason: string | null;
  superseded_at: Date | null; superseded_by_id: string | null; previous_version_id: string | null;
  link: string | null; link_label: string | null;
}

const size = (b: string) => {
  const n = Number(b);
  return n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
};

export default async function DocumentPage({ params }: { params: Promise<{ id: string }> }) {
  // Visibility is decided by RLS: document permissions, confidentiality, and
  // uploaders seeing their own files. Anything else is simply not found.
  const ctx = await requireContext();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const canManage = ctx.can("documents.manage");
  const data = await ctx.db(async (sql) => {
    const [doc] = await sql<DocDetail[]>`
      select d.id, d.title, d.category, l.label as category_label, d.file_name, d.mime_type, d.size_bytes, d.sha256, d.is_confidential,
             d.expires_on::text, d.version, d.notes, d.uploaded_at, e.full_name as uploaded_by, d.removed_at, r.full_name as removed_by,
             d.removal_reason, d.superseded_at, d.superseded_by_id, d.previous_version_id,
             coalesce('/inventory/' || d.vehicle_id, '/crm/customers/' || d.customer_id, '/sales/deals/' || d.sale_id, '/partners/' || d.partner_id,
                      '/sales/reservations/' || d.reservation_id, '/sales/quotations/' || d.quotation_id,
                      '/procurement/purchase-orders/' || d.purchase_order_id) as link,
             coalesce(v.stock_no || ' · ' || concat_ws(' ', v.model_year, b.name, m.name), c.full_name, s.sale_no, p.name,
                      rs.reservation_no, q.quotation_no, po.po_no) as link_label
      from public.documents d
      join public.lookups l on l.category = 'document_category' and l.code = d.category
      left join public.employees e on e.id = d.uploaded_by left join public.employees r on r.id = d.removed_by
      left join public.vehicles v on v.id = d.vehicle_id left join public.vehicle_brands b on b.id = v.brand_id
      left join public.vehicle_models m on m.id = v.model_id left join public.customers c on c.id = d.customer_id
      left join public.sales s on s.id = d.sale_id left join public.partners p on p.id = d.partner_id
      left join public.reservations rs on rs.id = d.reservation_id left join public.quotations q on q.id = d.quotation_id
      left join public.purchase_orders po on po.id = d.purchase_order_id
      where d.id = ${id}`;
    if (!doc) return null;
    // Walk back to the first version, then forward through every successor.
    const versions = await sql<{ id: string; version: number; title: string; file_name: string; size_bytes: string; notes: string | null;
      uploaded_at: Date; uploaded_by: string | null; removed_at: Date | null; superseded_at: Date | null; downloads: number }[]>`
      with recursive back as (
        select id, previous_version_id from public.documents where id = ${id}
        union all
        select d.id, d.previous_version_id from public.documents d join back on d.id = back.previous_version_id
      ), chain as (
        select id from back where previous_version_id is null
        union all
        select d.id from public.documents d join chain on d.previous_version_id = chain.id
      )
      select d.id, d.version, d.title, d.file_name, d.size_bytes, d.notes, d.uploaded_at, e.full_name as uploaded_by, d.removed_at, d.superseded_at,
             (select count(*)::int from public.document_access_log x where x.document_id = d.id) as downloads
      from public.documents d join chain on chain.id = d.id left join public.employees e on e.id = d.uploaded_by
      order by d.version desc, d.uploaded_at desc`;
    const access = canManage || ctx.can("audit.view")
      ? await sql<{ id: string; action: string; accessed_at: Date; employee: string | null }[]>`
          select a.id, a.action, a.accessed_at, e.full_name as employee from public.document_access_log a
          left join public.employees e on e.id = a.employee_id where a.document_id = ${id} order by a.accessed_at desc limit 50`
      : null;
    return { doc, versions, access, lk: canManage ? await lookups(sql, ["document_category"]) : null };
  });
  if (!data) notFound();
  const { doc } = data;
  const isCurrent = doc.superseded_at === null && doc.removed_at === null;
  const latest = data.versions.find((v) => v.superseded_at === null && v.removed_at === null);
  const today = new Date().toISOString().slice(0, 10);
  const expired = doc.expires_on !== null && doc.expires_on < today;
  const canConfidential = ctx.can("documents.confidential");

  return (
    <div className="animate-fade-up">
      <Link href={ctx.canAny("documents.view", "documents.manage") ? "/documents" : (doc.link ?? "/dashboard")}
        className="mb-4 inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink-3 hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> {ctx.canAny("documents.view", "documents.manage") ? "Documents" : "Back"}
      </Link>
      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap gap-1.5">
            <Badge>{doc.category_label}</Badge>
            <Badge tone={isCurrent ? "success" : "muted"}>Version {doc.version}{isCurrent ? " · current" : ""}</Badge>
            {doc.is_confidential && <Badge tone="warning"><Lock className="h-3 w-3" /> Confidential</Badge>}
            {doc.expires_on && <Badge tone={expired ? "danger" : "neutral"}>{expired ? "Expired" : "Expires"} {fmtDate(doc.expires_on)}</Badge>}
          </div>
          <h1 className="mt-2 text-[26px] font-bold tracking-tight text-ink">{doc.title}</h1>
          <p className="text-sm text-ink-3">{doc.file_name} · {size(doc.size_bytes)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href={`/api/files/document/${doc.id}`} className={buttonClass("secondary", "sm")}><Download className="h-4 w-4" /> Download</a>
          {isCurrent && ctx.can("documents.upload") && (
            <NewVersionButton action={uploadDocumentVersion.bind(null, doc.id)} title={doc.title} expiresOn={doc.expires_on}
              confidential={doc.is_confidential} canConfidential={canConfidential} nextVersion={doc.version + 1} />
          )}
          {canManage && doc.removed_at === null && data.lk && (
            <EditDocumentButton action={updateDocument.bind(null, doc.id)} categories={data.lk.document_category!} canConfidential={canConfidential}
              values={{ title: doc.title, category: doc.category, expires_on: doc.expires_on, notes: doc.notes, is_confidential: doc.is_confidential }} />
          )}
          {canManage && doc.removed_at === null && <RemoveDocumentButton action={removeDocument.bind(null, doc.id, `/documents/${doc.id}`)} />}
        </div>
      </div>

      {doc.removed_at && (
        <Notice tone="danger" className="mb-4" title="Removed">
          Removed {fmtDateTime(doc.removed_at)}{doc.removed_by ? ` by ${doc.removed_by}` : ""}{doc.removal_reason ? `: ${doc.removal_reason}` : ""}. Only document managers can see it.
        </Notice>
      )}
      {!doc.removed_at && doc.superseded_at && (
        <Notice tone="warning" className="mb-4" title="This is an older version">
          It was replaced on {fmtDate(doc.superseded_at)}.{" "}
          {latest ? <Link href={`/documents/${latest.id}`} className="font-semibold underline">Open the current version (v{latest.version})</Link> : "The current version is not visible to you."}
        </Notice>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-6">
          <Card>
            <CardHeader title={<span className="flex items-center gap-2"><History className="h-4 w-4 text-ink-3" /> Version history</span>}
              description="Each upload of a corrected or renewed file is a new version. Older versions stay available for audit." />
            {data.versions.length === 0 ? <EmptyState title="No versions" /> : (
              <Table>
                <thead><tr><Th>Version</Th><Th>File</Th><Th>Uploaded</Th><Th align="right">Downloads</Th><Th /></tr></thead>
                <tbody>
                  {data.versions.map((v) => (
                    <Tr key={v.id} className={v.id === doc.id ? "bg-surface-2" : undefined}>
                      <Td className="whitespace-nowrap">
                        <Link href={`/documents/${v.id}`} className="font-semibold text-ink hover:underline">v{v.version}</Link>{" "}
                        {v.removed_at ? <Badge tone="danger">Removed</Badge> : v.superseded_at ? <Badge tone="muted">Superseded</Badge> : <Badge tone="success">Current</Badge>}
                      </Td>
                      <Td className="max-w-[320px]">
                        <span className="block truncate text-ink">{v.file_name}</span>
                        <span className="block text-xs text-ink-4">{size(v.size_bytes)}{v.notes ? ` · ${v.notes}` : ""}</span>
                      </Td>
                      <Td className="whitespace-nowrap text-xs">{fmtDateTime(v.uploaded_at)}<span className="block text-ink-4">{v.uploaded_by ?? "—"}</span></Td>
                      <Td align="right">{v.downloads}</Td>
                      <Td align="right">
                        <a href={`/api/files/document/${v.id}`} className="rounded-md p-2 text-ink-3 hover:bg-surface-3 hover:text-ink" aria-label={`Download version ${v.version}`}>
                          <Download className="inline h-4 w-4" />
                        </a>
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
          {data.access && (
            <Card>
              <CardHeader title="Access log" description="Every download of this version, with who and when." />
              {data.access.length === 0 ? <EmptyState icon={<FileText className="h-5 w-5" />} title="Not downloaded yet" /> : (
                <Table>
                  <thead><tr><Th>When</Th><Th>Employee</Th><Th>Action</Th></tr></thead>
                  <tbody>{data.access.map((a) => (
                    <Tr key={a.id}><Td className="whitespace-nowrap">{fmtDateTime(a.accessed_at)}</Td><Td>{a.employee ?? "—"}</Td><Td className="capitalize">{a.action}</Td></Tr>
                  ))}</tbody>
                </Table>
              )}
            </Card>
          )}
        </div>
        <Card className="self-start">
          <CardHeader title="Details" />
          <CardBody>
            <DataList columns={1} items={[
              ["Linked to", doc.link ? <Link href={doc.link} className="text-gold-ink hover:underline">{doc.link_label ?? "Open record"}</Link> : "Not linked"],
              ["Uploaded", `${fmtDateTime(doc.uploaded_at)}${doc.uploaded_by ? ` by ${doc.uploaded_by}` : ""}`],
              ["File type", doc.mime_type],
              ["SHA-256", doc.sha256 ? <span className="font-mono text-xs" title={doc.sha256}>{doc.sha256.slice(0, 16)}…</span> : "—"],
              ["Notes", doc.notes ?? "—"],
            ]} />
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
