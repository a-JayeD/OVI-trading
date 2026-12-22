"use client";

import { createContext, type ReactNode } from "react";
import type { ActionResult } from "@/lib/action-result";
import { MAX_UPLOAD_BYTES, STAGED_SUFFIX } from "@/lib/uploads";

/** The signed-in user's staging folder, or null when files are sent inside the form. */
export const StagingContext = createContext<string | null>(null);

export function StagingProvider({ prefix, children }: { prefix: string | null; children: ReactNode }) {
  return <StagingContext value={prefix}>{children}</StagingContext>;
}

/**
 * Upload each file in the form straight to private storage and replace it with
 * a reference. The server action re-checks the stored bytes before saving.
 */
export async function stageFiles(
  fd: FormData,
  prefix: string | null,
): Promise<{ ok: true; formData: FormData } | Extract<ActionResult, { ok: false }>> {
  const files = [...fd.entries()].filter((e): e is [string, File] => e[1] instanceof File && e[1].size > 0);
  if (!prefix || files.length === 0) return { ok: true, formData: fd };
  const tooBig = files.find(([, f]) => f.size > MAX_UPLOAD_BYTES);
  if (tooBig) return { ok: false, error: `${tooBig[1].name} is larger than 50 MB.` };

  const out = new FormData();
  for (const [name, value] of fd.entries()) if (!(value instanceof File)) out.append(name, value);
  try {
    const { uploadPresigned } = await import("@vercel/blob/client");
    for (const [name, file] of files) {
      const path = prefix + crypto.randomUUID();
      await uploadPresigned(path, file, {
        access: "private",
        handleUploadUrl: "/api/files/upload",
        contentType: file.type || "application/octet-stream",
      });
      out.append(name + STAGED_SUFFIX, JSON.stringify({ path, name: file.name, type: file.type, size: file.size }));
    }
  } catch (error) {
    console.error("upload failed", error);
    return { ok: false, error: "The file could not be uploaded. Check your connection and try again." };
  }
  return { ok: true, formData: out };
}
