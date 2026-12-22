import { issueSignedToken } from "@vercel/blob";
import { handleUploadPresigned, type HandleUploadPresignedBody } from "@vercel/blob/client";
import { MAX_UPLOAD_BYTES } from "@/lib/uploads";
import { resolveContext } from "@/server/context";
import { env } from "@/server/env";
import { isStagedPath } from "@/server/storage";

/**
 * Issues a short-lived URL that lets a signed-in employee upload one file to
 * their own staging folder. Nothing becomes visible here: the form's server
 * action checks permissions and the file's contents before saving it.
 */
export async function POST(request: Request) {
  if (env().STORAGE_DRIVER !== "vercel-blob") return new Response("Not found", { status: 404 });
  const r = await resolveContext();
  if (r.status !== "ok") return new Response("Unauthorized", { status: 401 });
  if (!r.ctx.canAny("documents.upload", "inventory.images")) return new Response("Forbidden", { status: 403 });

  const body = (await request.json().catch(() => null)) as HandleUploadPresignedBody | null;
  if (body?.type !== "blob.generate-presigned-url" || !isStagedPath(body.payload?.pathname ?? "", r.ctx.userId)) {
    return new Response("Bad request", { status: 400 });
  }
  try {
    const result = await handleUploadPresigned({
      body,
      request,
      // Only verifies upload-completed callbacks, which this route rejects above,
      // but the SDK insists on a value.
      webhookPublicKey: process.env.BLOB_WEBHOOK_PUBLIC_KEY ?? "unused",
      getSignedToken: async (pathname) => ({
        token: await issueSignedToken({
          pathname,
          operations: ["put"],
          maximumSizeInBytes: MAX_UPLOAD_BYTES,
          validUntil: Date.now() + 10 * 60_000,
        }),
        // Abandoned uploads delete themselves.
        urlOptions: { allowOverwrite: false, addRandomSuffix: false, ttlDays: 1 },
      }),
    });
    return Response.json(result);
  } catch (error) {
    console.error("could not authorise upload", error);
    return Response.json({ error: "Upload could not be started" }, { status: 502 });
  }
}
