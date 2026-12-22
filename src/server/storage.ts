import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { del, get, put } from "@vercel/blob";
import { z } from "zod";
import { STAGED_SUFFIX, stagedPrefix } from "@/lib/uploads";
import { env } from "./env";

/**
 * Private file storage. Files are never addressed by public URLs: every
 * download goes through a route handler that first checks access with the
 * user's RLS context, then streams the bytes with the server's credentials.
 *
 *   STORAGE_DRIVER=supabase    → private Supabase Storage bucket (production)
 *   STORAGE_DRIVER=vercel-blob → private Vercel Blob store (production on Vercel)
 *   STORAGE_DRIVER=local       → .data/storage on the server's disk (development)
 *
 * Vercel rejects request bodies above 4.5 MB, so with vercel-blob the browser
 * first uploads each file straight to a private staging path and the form then
 * carries only a reference. readUploads() returns the same thing either way, so
 * callers validate the actual bytes in both cases.
 */

export const IMAGE_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
};

export const DOCUMENT_TYPES: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/msword": "doc",
  "application/vnd.ms-excel": "xls",
  "text/csv": "csv",
};

/** Check the leading bytes so a renamed file cannot masquerade as an image/PDF. */
export function sniffMime(bytes: Uint8Array, declared: string): string | null {
  const b = bytes;
  const starts = (...sig: number[]) => sig.every((v, i) => b[i] === v);
  if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (starts(0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (starts(0x52, 0x49, 0x46, 0x46) && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  if (b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70 && String.fromCharCode(...b.slice(8, 12)).startsWith("avi")) return "image/avif";
  if (starts(0x25, 0x50, 0x44, 0x46)) return "application/pdf";
  // Office Open XML (zip) and legacy OLE documents: trust the declared type within these families
  if (starts(0x50, 0x4b, 0x03, 0x04) && declared.includes("openxmlformats")) return declared;
  if (starts(0xd0, 0xcf, 0x11, 0xe0) && (declared === "application/msword" || declared === "application/vnd.ms-excel")) return declared;
  if (declared === "text/csv" && !b.slice(0, 512).includes(0)) return declared;
  return null;
}

function localPath(key: string) {
  const root = path.resolve(/*turbopackIgnore: true*/ process.cwd(), env().LOCAL_STORAGE_DIR);
  const full = path.resolve(/*turbopackIgnore: true*/ root, key);
  if (!full.startsWith(root + path.sep)) throw new Error("Invalid storage key");
  return full;
}

function supabaseAdmin() {
  const e = env();
  return createClient(e.NEXT_PUBLIC_SUPABASE_URL!, e.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function newKey(prefix: string, ext: string) {
  return `${prefix}/${randomUUID()}.${ext}`;
}

export async function putObject(key: string, bytes: Uint8Array, contentType: string): Promise<void> {
  if (env().STORAGE_DRIVER === "local") {
    const full = localPath(key);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, bytes, { flag: "wx" });
    return;
  }
  if (env().STORAGE_DRIVER === "vercel-blob") {
    await put(key, Buffer.from(bytes), { access: "private", contentType, addRandomSuffix: false, allowOverwrite: false });
    return;
  }
  const { error } = await supabaseAdmin().storage.from(env().SUPABASE_STORAGE_BUCKET).upload(key, bytes, { contentType, upsert: false });
  if (error) throw new Error(`Upload failed: ${error.message}`);
}

/** File contents for an HTTP response. Blobs are streamed: Vercel caps buffered responses at 4.5 MB. */
export async function openObject(key: string): Promise<BodyInit | null> {
  if (env().STORAGE_DRIVER === "vercel-blob") {
    const result = await get(key, { access: "private" });
    return result?.statusCode === 200 ? result.stream : null;
  }
  const bytes = await getObject(key);
  return bytes ? Buffer.from(bytes) : null;
}

export async function getObject(key: string): Promise<Uint8Array | null> {
  if (env().STORAGE_DRIVER === "local") {
    try {
      return new Uint8Array(await readFile(localPath(key)));
    } catch {
      return null;
    }
  }
  if (env().STORAGE_DRIVER === "vercel-blob") {
    const result = await get(key, { access: "private" });
    return result?.statusCode === 200 ? new Uint8Array(await new Response(result.stream).arrayBuffer()) : null;
  }
  const { data, error } = await supabaseAdmin().storage.from(env().SUPABASE_STORAGE_BUCKET).download(key);
  if (error || !data) return null;
  return new Uint8Array(await data.arrayBuffer());
}

export interface UploadedFile {
  name: string;
  type: string;
  size: number;
  bytes: () => Promise<Uint8Array>;
}

const stagedSchema = z.object({
  path: z.string().max(200),
  name: z.string().min(1).max(500),
  type: z.string().max(200),
  size: z.number().int().positive(),
});

/**
 * Files submitted under a form field, whether sent in the form or staged in
 * Blob storage. A staged path is accepted only inside the user's own staging
 * folder, so nobody can claim another user's upload or an existing document.
 */
export function readUploads(fd: FormData, field: string, userId: string): UploadedFile[] {
  const direct = fd.getAll(field).filter((f): f is File => f instanceof File && f.size > 0)
    .map((f) => ({ name: f.name, type: f.type, size: f.size, bytes: async () => new Uint8Array(await f.arrayBuffer()) }));
  if (env().STORAGE_DRIVER !== "vercel-blob") return direct;

  const staged = fd.getAll(field + STAGED_SUFFIX).filter((v): v is string => typeof v === "string").map((raw) => {
    const ref = stagedSchema.parse(JSON.parse(raw));
    if (!isStagedPath(ref.path, userId)) throw new Error("Invalid staged upload path");
    return {
      name: ref.name, type: ref.type, size: ref.size,
      bytes: async () => {
        const bytes = await getObject(ref.path);
        if (!bytes) throw new Error("Staged upload not found");
        // The declared size was used for limits, so the stored file must match it.
        if (bytes.byteLength !== ref.size) throw new Error("Staged upload size mismatch");
        return bytes;
      },
    };
  });
  return [...direct, ...staged];
}

export function isStagedPath(pathname: string, userId: string): boolean {
  const prefix = stagedPrefix(userId);
  return pathname.startsWith(prefix) && /^[0-9a-f-]{36}$/.test(pathname.slice(prefix.length));
}

/** Remove staged copies once saved. Best effort: they also expire by themselves after a day or two. */
export async function discardStaged(fd: FormData, field: string, userId: string): Promise<void> {
  if (env().STORAGE_DRIVER !== "vercel-blob") return;
  try {
    const paths = fd.getAll(field + STAGED_SUFFIX).filter((v): v is string => typeof v === "string")
      .map((raw) => stagedSchema.parse(JSON.parse(raw)).path).filter((p) => isStagedPath(p, userId));
    if (paths.length) await del(paths);
  } catch (error) {
    console.error("could not remove staged uploads", error);
  }
}
