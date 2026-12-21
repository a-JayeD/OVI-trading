"use client";

import { Upload } from "lucide-react";
import { uploadDocument } from "@/app/(app)/documents/actions";
import { Checkbox, Field, SelectField, TextareaField, TextField } from "../ui/fields";
import { ActionModal } from "../ui/interactive";
import { Button } from "../ui/primitives";

export function DocumentUpload({
  linkColumn, linkId, categories, revalidate, canConfidential,
}: {
  linkColumn: string;
  linkId: string;
  categories: { value: string; label: string }[];
  revalidate: string;
  canConfidential: boolean;
}) {
  return (
    <ActionModal
      trigger={<Button size="sm" variant="secondary"><Upload className="h-4 w-4" /> Upload document</Button>}
      title="Upload document"
      description="Stored in private storage. Downloads are permission-checked and logged."
      action={uploadDocument}
      submitLabel="Upload"
    >
      <input type="hidden" name="link_column" value={linkColumn} />
      <input type="hidden" name="link_id" value={linkId} />
      <input type="hidden" name="revalidate" value={revalidate} />
      <SelectField label="Category" name="category" required options={categories} placeholder="Select…" />
      <TextField label="Title" name="title" required placeholder="e.g. Bill of entry, Auction sheet" />
      <Field label="File" name="file" required hint="PDF, image, Word, Excel or CSV — up to 50 MB">
        {(a) => (
          <input
            {...a}
            type="file"
            name="file"
            required
            className="block w-full text-sm text-ink-2 file:mr-3 file:rounded-lg file:border-0 file:bg-surface-3 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-ink"
          />
        )}
      </Field>
      <TextField label="Expiry date (if applicable)" name="expires_on" type="date" />
      {canConfidential && <Checkbox name="is_confidential" label="Confidential" hint="Only users with confidential-document access can open it" />}
      <TextareaField label="Notes" name="notes" rows={2} />
    </ActionModal>
  );
}
