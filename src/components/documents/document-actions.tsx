"use client";

import { Pencil, Trash2, Upload } from "lucide-react";
import { Checkbox, Field, SelectField, TextareaField, TextField } from "../ui/fields";
import { ActionModal } from "../ui/interactive";
import { Button } from "../ui/primitives";
import type { ServerAction } from "@/lib/action-result";

const fileInput =
  "block w-full text-sm text-ink-2 file:mr-3 file:rounded-lg file:border-0 file:bg-surface-3 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-ink";

export function NewVersionButton({
  action, title, expiresOn, confidential, canConfidential, nextVersion,
}: {
  action: ServerAction;
  title: string;
  expiresOn: string | null;
  confidential: boolean;
  canConfidential: boolean;
  nextVersion: number;
}) {
  return (
    <ActionModal
      trigger={<Button variant="primary" size="sm"><Upload className="h-4 w-4" /> Upload new version</Button>}
      title={`Upload version ${nextVersion}`}
      description="The new file becomes the current version. The current file is kept in the version history and stays downloadable."
      action={action}
      submitLabel="Upload version"
    >
      <Field label="File" name="file" required hint="PDF, image, Word, Excel or CSV, up to 50 MB">
        {(a) => <input {...a} type="file" name="file" required className={fileInput} />}
      </Field>
      <TextField label="Title" name="title" required defaultValue={title} />
      <TextField label="Expiry date (if applicable)" name="expires_on" type="date" defaultValue={expiresOn ?? ""}
        hint="For renewed papers (insurance, fitness, registration), enter the new expiry date." />
      {confidential
        ? <p className="rounded-lg bg-surface-2 px-3 py-2 text-[13px] text-ink-2">This document is confidential, so the new version will be too.</p>
        : canConfidential && <Checkbox name="is_confidential" label="Confidential" hint="Only users with confidential-document access can open it" />}
      <TextareaField label="What changed?" name="notes" rows={2} placeholder="e.g. Corrected chassis number on page 2" />
    </ActionModal>
  );
}

export function EditDocumentButton({
  action, values, categories, canConfidential,
}: {
  action: ServerAction;
  values: { title: string; category: string; expires_on: string | null; notes: string | null; is_confidential: boolean };
  categories: { value: string; label: string }[];
  canConfidential: boolean;
}) {
  return (
    <ActionModal trigger={<Button size="sm"><Pencil className="h-3.5 w-3.5" /> Edit details</Button>} title="Edit document details" action={action}
      description="Changes are recorded in the audit history. To change the file itself, upload a new version.">
      <TextField label="Title" name="title" required defaultValue={values.title} />
      <SelectField label="Category" name="category" required options={categories} defaultValue={values.category} />
      <TextField label="Expiry date" name="expires_on" type="date" defaultValue={values.expires_on ?? ""} />
      {canConfidential && <Checkbox name="is_confidential" label="Confidential" defaultChecked={values.is_confidential} />}
      <TextareaField label="Notes" name="notes" rows={3} defaultValue={values.notes ?? ""} />
    </ActionModal>
  );
}

export function RemoveDocumentButton({ action }: { action: ServerAction }) {
  return (
    <ActionModal trigger={<Button size="sm" variant="ghost"><Trash2 className="h-3.5 w-3.5" /> Remove</Button>} title="Remove document"
      description="The document is hidden from everyone except document managers and stays in the audit history. If this is a newer version, the previous version becomes current again."
      action={action} submitLabel="Remove document" submitVariant="danger" size="sm">
      <TextareaField label="Reason" name="reason" required rows={2} />
    </ActionModal>
  );
}
