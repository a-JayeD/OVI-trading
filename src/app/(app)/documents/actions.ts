"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { formObject, runAction, zf } from "@/server/actions";
import { requireContext } from "@/server/context";
import { discardStaged, DOCUMENT_TYPES, newKey, putObject, readUploads, sniffMime } from "@/server/storage";

const LINK_COLUMNS = [
  "vehicle_id", "customer_id", "sale_id", "partner_id", "reservation_id", "quotation_id",
  "payment_id", "expense_id", "shipment_id", "purchase_order_id",
] as const;
const MAX_DOC = 50 * 1024 * 1024;

type PreparedFile = { key: string; bytes: Uint8Array; mime: string; name: string; size: number; sha256: string };

/** Validate the uploaded file by size and content (not by its name or declared type). */
async function prepareFile(fd: FormData, userId: string): Promise<PreparedFile | Extract<ActionResult, { ok: false }>> {
  const [file] = readUploads(fd, "file", userId);
  if (!file) {
    return { ok: false, error: "Choose a file to upload.", fieldErrors: { file: "File is required" } };
  }
  if (file.size > MAX_DOC) return { ok: false, error: "Files must be 50 MB or smaller." };
  const bytes = await file.bytes();
  const mime = sniffMime(bytes, file.type);
  if (!mime || !DOCUMENT_TYPES[mime]) {
    return { ok: false, error: "Unsupported file type. Upload PDF, image, Word, Excel or CSV files." };
  }
  return {
    key: newKey("documents", DOCUMENT_TYPES[mime]!), bytes, mime, name: file.name.slice(0, 200), size: file.size,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}

export async function uploadDocument(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = z.object({
      link_column: z.enum(LINK_COLUMNS).optional(),
      link_id: zf.uuid(),
      category: zf.required("Category", 40),
      title: zf.required("Title", 200),
      expires_on: zf.date(),
      is_confidential: zf.bool(),
      notes: zf.text(1000),
      revalidate: zf.text(200),
    }).parse(formObject(fd));
    const f = await prepareFile(fd, ctx.userId);
    if ("ok" in f) return f;
    const row: Record<string, unknown> = {
      category: d.category, title: d.title, storage_path: f.key, file_name: f.name, mime_type: f.mime,
      size_bytes: f.size, sha256: f.sha256, is_confidential: d.is_confidential,
      expires_on: d.expires_on ?? null, notes: d.notes ?? null,
    };
    if (d.link_column && d.link_id) row[d.link_column] = d.link_id;
    await ctx.db(async (sql) => {
      // Insert first (RLS checks permission); store the file inside the same transaction.
      await sql`insert into public.documents ${sql(row as never)}`;
      await putObject(f.key, f.bytes, f.mime);
    });
    await discardStaged(fd, "file", ctx.userId);
    if (d.revalidate?.startsWith("/")) revalidatePath(d.revalidate);
    revalidatePath("/documents");
    return { ok: true, message: "Document uploaded" };
  });
}

/**
 * Replace the current version of a document. The database assigns the
 * version number, copies the record links, keeps confidentiality and marks
 * the previous version as superseded (it stays downloadable as history).
 */
export async function uploadDocumentVersion(documentId: string, _prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = z.object({
      title: zf.required("Title", 200),
      expires_on: zf.date(),
      is_confidential: zf.bool(),
      notes: zf.text(1000),
    }).parse(formObject(fd));
    const f = await prepareFile(fd, ctx.userId);
    if ("ok" in f) return f;
    const id = await ctx.db(async (sql) => {
      const [prev] = await sql<{ category: string }[]>`
        select category from public.documents where id = ${documentId} and removed_at is null and superseded_at is null`;
      if (!prev) return null;
      const [row] = await sql<{ id: string }[]>`insert into public.documents ${sql({
        category: prev.category, title: d.title, storage_path: f.key, file_name: f.name, mime_type: f.mime, size_bytes: f.size,
        sha256: f.sha256, is_confidential: d.is_confidential, expires_on: d.expires_on ?? null, notes: d.notes ?? null,
        previous_version_id: documentId,
      } as never)} returning id`;
      await putObject(f.key, f.bytes, f.mime);
      return row!.id;
    });
    await discardStaged(fd, "file", ctx.userId);
    if (!id) return { ok: false, error: "This document is no longer the current version. Open the latest version to replace it." };
    revalidatePath("/documents");
    return { ok: true, message: "New version uploaded", redirectTo: `/documents/${id}` };
  });
}

export async function updateDocument(documentId: string, _prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = z.object({
      title: zf.required("Title", 200),
      category: zf.required("Category", 40),
      expires_on: zf.date(),
      notes: zf.text(1000),
      is_confidential: zf.bool(),
    }).parse(formObject(fd));
    const cols: Record<string, unknown> = { title: d.title, category: d.category, expires_on: d.expires_on ?? null, notes: d.notes ?? null };
    // Only users who may open confidential documents can change the flag.
    if (ctx.can("documents.confidential")) cols.is_confidential = d.is_confidential;
    const res = await ctx.db((sql) => sql`update public.documents set ${sql(cols as never)} where id = ${documentId} and removed_at is null`);
    if (res.count === 0) return { ok: false, error: "You do not have permission to edit this document." };
    revalidatePath(`/documents/${documentId}`);
    revalidatePath("/documents");
    return { ok: true, message: "Document details saved" };
  });
}

export async function removeDocument(documentId: string, revalidate: string, _prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ctx = await requireContext();
    const d = z.object({ reason: zf.required("Reason", 300) }).parse(formObject(fd));
    const res = await ctx.db((sql) => sql`
      update public.documents set removed_at = now(), removed_by = app.me(), removal_reason = ${d.reason}
      where id = ${documentId} and removed_at is null`);
    if (res.count === 0) return { ok: false, error: "You do not have permission to remove this document." };
    if (revalidate.startsWith("/")) revalidatePath(revalidate);
    revalidatePath("/documents");
    return { ok: true, message: "Document removed (kept in history)" };
  });
}
