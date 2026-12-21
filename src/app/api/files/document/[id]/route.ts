import { resolveContext } from "@/server/context";
import { getObject } from "@/server/storage";

/**
 * Document download: RLS decides visibility (incl. confidential documents),
 * every download is logged, and files are always sent as attachments.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await resolveContext();
  if (r.status !== "ok") return new Response("Unauthorized", { status: 401 });
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  const doc = await r.ctx.db(async (sql) => {
    const [d] = await sql<{ storage_path: string; mime_type: string; file_name: string }[]>`
      select storage_path, mime_type, file_name from public.documents where id = ${id}`;
    if (!d) return null;
    const [{ ok }] = await sql<{ ok: boolean }[]>`select app.log_document_access(${id}, 'download') as ok`;
    return ok ? d : null;
  });
  if (!doc) return new Response("Not found", { status: 404 });
  const bytes = await getObject(doc.storage_path);
  if (!bytes) return new Response("File missing from storage", { status: 404 });
  const safeName = doc.file_name.replace(/[^\w.\- ]+/g, "_");
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": doc.mime_type,
      "Content-Disposition": `attachment; filename="${safeName}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
