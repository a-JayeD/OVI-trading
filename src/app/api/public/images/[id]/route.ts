import { withAnon } from "@/server/db";
import { getObject } from "@/server/storage";

/** Public vehicle photo — served only if the image AND its vehicle are published. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });
  const [row] = await withAnon((sql) => sql<{ path: string | null }[]>`select app.public_image_path(${id}) as path`);
  if (!row?.path) return new Response("Not found", { status: 404 });
  const bytes = await getObject(row.path);
  if (!bytes) return new Response("Not found", { status: 404 });
  const ext = row.path.split(".").pop();
  const type = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : ext === "avif" ? "image/avif" : "image/jpeg";
  return new Response(Buffer.from(bytes), {
    headers: { "Content-Type": type, "Cache-Control": "public, max-age=3600", "X-Content-Type-Options": "nosniff" },
  });
}
