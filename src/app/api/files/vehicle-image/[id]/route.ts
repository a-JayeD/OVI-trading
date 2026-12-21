import { resolveContext } from "@/server/context";
import { getObject } from "@/server/storage";

/** Streams a vehicle image after an RLS-checked lookup (inventory.view). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await resolveContext();
  if (r.status !== "ok") return new Response("Unauthorized", { status: 401 });
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  const [img] = await r.ctx.db((sql) => sql<{ storage_path: string; mime_type: string }[]>`
    select storage_path, mime_type from public.vehicle_images where id = ${id} and removed_at is null`);
  if (!img) return new Response("Not found", { status: 404 });
  const bytes = await getObject(img.storage_path);
  if (!bytes) return new Response("Not found", { status: 404 });
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": img.mime_type,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
