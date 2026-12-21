import { Download, FileText, Lock } from "lucide-react";
import Link from "next/link";
import { fmtDate } from "@/lib/format";
import { Badge, EmptyState } from "../ui/primitives";
import { DocumentUpload } from "./document-upload";

export interface DocRow {
  id: string; title: string; category_label: string; file_name: string; size_bytes: string; is_confidential: boolean;
  expires_on: string | null; uploaded_at: Date; uploaded_by: string | null; version: number;
}

const size = (b: string) => {
  const n = Number(b);
  return n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
};

export function DocumentPanel({
  docs, canUpload, linkColumn, linkId, categories, revalidate, canConfidential,
}: {
  docs: DocRow[];
  canUpload: boolean;
  linkColumn: string;
  linkId: string;
  categories: { value: string; label: string }[];
  revalidate: string;
  canConfidential: boolean;
}) {
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div>
      {canUpload && (
        <div className="mb-3 flex justify-end">
          <DocumentUpload linkColumn={linkColumn} linkId={linkId} categories={categories} revalidate={revalidate} canConfidential={canConfidential} />
        </div>
      )}
      {docs.length === 0 ? (
        <EmptyState icon={<FileText className="h-5 w-5" />} title="No documents yet" description="Uploaded files are stored privately and every download is logged." />
      ) : (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {docs.map((d) => {
            const expired = d.expires_on !== null && d.expires_on < today;
            return (
              <li key={d.id} className="flex items-center gap-3 px-4 py-3">
                <FileText className="h-5 w-5 shrink-0 text-ink-4" />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 truncate text-[13px] font-semibold text-ink">
                    <Link href={`/documents/${d.id}`} className="truncate hover:underline">{d.title}</Link>
                    {d.version > 1 && <span className="rounded bg-surface-3 px-1.5 py-px text-[11px] font-semibold text-ink-3">v{d.version}</span>}
                    {d.is_confidential && <Lock className="h-3.5 w-3.5 text-[var(--tone-warning)]" aria-label="Confidential" />}
                  </p>
                  <p className="truncate text-xs text-ink-3">
                    {d.category_label} · {d.file_name} · {size(d.size_bytes)} · {fmtDate(d.uploaded_at)}
                    {d.uploaded_by ? ` by ${d.uploaded_by}` : ""}
                  </p>
                </div>
                {d.expires_on && <Badge tone={expired ? "danger" : "neutral"}>{expired ? "Expired" : "Expires"} {fmtDate(d.expires_on)}</Badge>}
                <a href={`/api/files/document/${d.id}`} className="rounded-md p-2 text-ink-3 hover:bg-surface-3 hover:text-ink" aria-label={`Download ${d.title}`}>
                  <Download className="h-4 w-4" />
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
