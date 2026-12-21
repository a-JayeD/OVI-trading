import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { env } from "./env";

/**
 * Private file storage. Files are never addressed by public URLs: every
 * download goes through a route handler that first checks access with the
 * user's RLS context, then streams the bytes with the server's credentials.
 *
 *   STORAGE_DRIVER=supabase → private Supabase Storage bucket (production)
 *   STORAGE_DRIVER=local    → .data/storage on the server's disk (development)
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
  const { error } = await supabaseAdmin().storage.from(env().SUPABASE_STORAGE_BUCKET).upload(key, bytes, { contentType, upsert: false });
  if (error) throw new Error(`Upload failed: ${error.message}`);
}

export async function getObject(key: string): Promise<Uint8Array | null> {
  if (env().STORAGE_DRIVER === "local") {
    try {
      return new Uint8Array(await readFile(localPath(key)));
    } catch {
      return null;
    }
  }
  const { data, error } = await supabaseAdmin().storage.from(env().SUPABASE_STORAGE_BUCKET).download(key);
  if (error || !data) return null;
  return new Uint8Array(await data.arrayBuffer());
}
