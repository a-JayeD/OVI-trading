"use client";

/* eslint-disable @next/next/no-img-element -- images stream through an authorised route */
import { Globe, ImagePlus, Star, Trash2 } from "lucide-react";
import { useState } from "react";
import { Checkbox, Field, Input, SelectField, Textarea, TextareaField, TextField } from "@/components/ui/fields";
import { ActionForm, ActionModal, SubmitButton } from "@/components/ui/interactive";
import { Button, cn } from "@/components/ui/primitives";
import type { ServerAction } from "@/lib/action-result";
import { todayISO } from "@/lib/format";

type Opt = { value: string; label: string };

export function StatusChangeButton({ action, options, current }: { action: ServerAction; options: Opt[]; current: string }) {
  if (options.length === 0) return null;
  return (
    <ActionModal
      trigger={<Button variant="secondary">Change status</Button>}
      title="Change vehicle status"
      description={`Currently ${current}. Only transitions allowed by the configured lifecycle are offered.`}
      action={action}
      submitLabel="Update status"
    >
      <SelectField label="New status" name="to_status" required options={options} placeholder="Select…" />
      <TextareaField label="Remarks" name="remarks" hint="Recorded in the vehicle's status history." rows={2} />
    </ActionModal>
  );
}

export function ListingButton({
  action, canPrice, canPublish, values,
}: {
  action: ServerAction;
  canPrice: boolean;
  canPublish: boolean;
  values: { listed_price: string | null; price_on_request: boolean; is_public: boolean; public_title: string | null; public_description: string | null };
}) {
  return (
    <ActionModal
      trigger={<Button variant="secondary"><Globe className="h-4 w-4" /> Pricing & listing</Button>}
      title="Pricing & website listing"
      description="Price changes and publication are audited. Only approved, received vehicles can be published."
      action={action}
      size="lg"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Listed selling price (BDT)" name="listed_price" type="number" min={0} step={1000} defaultValue={values.listed_price ?? ""} disabled={!canPrice} />
        <div className="flex items-end pb-2">
          <Checkbox name="price_on_request" label="Show “Price on request”" hint="Hide the price on the website" defaultChecked={values.price_on_request} disabled={!canPrice} />
        </div>
      </div>
      <div className="rounded-xl border border-line bg-surface-2 p-4">
        <Checkbox name="is_public" label="Publish on the public website" hint="Only whitelisted fields are exposed — never costs, suppliers or notes." defaultChecked={values.is_public} disabled={!canPublish} />
        <div className="mt-4 space-y-4">
          <TextField label="Public title" name="public_title" defaultValue={values.public_title ?? ""} placeholder="Defaults to year, brand, model and variant" disabled={!canPublish} />
          <TextareaField label="Public description" name="public_description" defaultValue={values.public_description ?? ""} rows={4} disabled={!canPublish} />
        </div>
      </div>
    </ActionModal>
  );
}

export function AddCostButton({
  action, categories, partners, replaces,
}: { action: ServerAction; categories: Opt[]; partners: Opt[]; replaces?: { id: string; label: string } }) {
  const [currency, setCurrency] = useState("BDT");
  return (
    <ActionModal
      trigger={<Button variant={replaces ? "ghost" : "primary"} size="sm">{replaces ? "Correct" : "Record cost"}</Button>}
      title={replaces ? "Record a correction" : "Record a vehicle cost"}
      description="Cost lines are permanent. Mistakes are corrected by voiding a line and recording a new one."
      action={action}
      size="lg"
      successMessage="Cost recorded"
    >
      {replaces && <input type="hidden" name="replaces_cost_id" value={replaces.id} />}
      {replaces && <p className="rounded-lg bg-surface-2 px-3 py-2 text-[13px] text-ink-2">Correcting: {replaces.label}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="Category" name="category" required options={categories} placeholder="Select…" />
        <SelectField label="Paid to (partner)" name="partner_id" options={partners} placeholder="—" />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Currency" name="currency">
          {(a) => (
            <Input {...a} name="currency" value={currency} maxLength={3} onChange={(e) => setCurrency(e.target.value.toUpperCase())} list="currency-list" />
          )}
        </Field>
        <TextField label="Amount" name="amount" type="number" step="0.01" required />
        <TextField label="Exchange rate to BDT" name="exchange_rate" type="number" step="0.000001" defaultValue="1" disabled={currency === "BDT"}
          hint={currency === "BDT" ? "Not needed for BDT" : "Rate used for this transaction; stored permanently"} />
      </div>
      <datalist id="currency-list">
        {["BDT", "USD", "JPY", "GBP", "AED", "EUR", "SGD", "THB"].map((c) => <option key={c} value={c} />)}
      </datalist>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Date incurred" name="incurred_on" type="date" defaultValue={todayISO()} />
        <div className="flex items-end pb-2"><Checkbox name="is_estimate" label="This is an estimate" hint="Replace with the actual amount when known" /></div>
      </div>
      <TextareaField label="Description" name="description" rows={2} />
    </ActionModal>
  );
}

export function VoidCostButton({ action }: { action: ServerAction }) {
  return (
    <ActionModal
      trigger={<Button variant="ghost" size="sm">Void</Button>}
      title="Void cost line"
      description="The line stays visible in history, marked void, with your reason."
      action={action}
      submitLabel="Void line"
      submitVariant="danger"
      size="sm"
    >
      <TextareaField label="Reason" name="reason" required rows={2} />
    </ActionModal>
  );
}

export function ImageUploader({ action }: { action: ServerAction }) {
  const [count, setCount] = useState(0);
  return (
    <ActionForm action={action} resetOnSuccess onSuccess={() => setCount(0)} className="mt-3">
      <label className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-line-strong bg-surface-2 px-4 py-5 text-center hover:border-gold">
        <ImagePlus className="h-5 w-5 text-ink-3" />
        <span className="text-[13px] font-semibold text-ink">{count > 0 ? `${count} image${count === 1 ? "" : "s"} selected` : "Add photographs"}</span>
        <span className="text-xs text-ink-3">JPEG, PNG, WebP or AVIF · up to 20 files · 15 MB each</span>
        <input type="file" name="images" accept="image/jpeg,image/png,image/webp,image/avif" multiple className="sr-only"
          onChange={(e) => setCount(e.target.files?.length ?? 0)} />
      </label>
      {count > 0 && (
        <div className="mt-2 flex justify-end">
          <SubmitButton size="sm" pendingText="Uploading…">Upload</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function Gallery({
  images, alt, manage, actions,
}: {
  images: { id: string; is_primary: boolean; is_public: boolean; caption: string | null }[];
  alt: string;
  manage: boolean;
  actions: Record<string, { primary: (fd: FormData) => Promise<void>; remove: (fd: FormData) => Promise<void>; togglePublic: (fd: FormData) => Promise<void> }>;
}) {
  const [active, setActive] = useState(images[0]?.id);
  const current = images.find((i) => i.id === active) ?? images[0];
  if (!current) return null;
  return (
    <div>
      <div className="aspect-[16/9] overflow-hidden rounded-xl bg-surface-3">
        <img src={`/api/files/vehicle-image/${current.id}`} alt={alt} className="h-full w-full object-cover" />
      </div>
      <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
        {images.map((img) => (
          <div key={img.id} className="group relative shrink-0">
            <button onClick={() => setActive(img.id)} className={cn("block h-16 w-24 overflow-hidden rounded-lg ring-2", img.id === current.id ? "ring-gold" : "ring-transparent")}>
              <img src={`/api/files/vehicle-image/${img.id}`} alt="" className="h-full w-full object-cover" />
            </button>
            {img.is_primary && <Star className="absolute top-1 left-1 h-3.5 w-3.5 fill-[var(--gold)] text-[var(--gold)]" />}
            {!img.is_public && <span className="absolute right-1 bottom-1 rounded bg-black/60 px-1 text-[9px] font-bold text-white">INTERNAL</span>}
          </div>
        ))}
      </div>
      {manage && actions[current.id] && (
        <div className="mt-2 flex flex-wrap gap-2">
          {!current.is_primary && (
            <form action={actions[current.id]!.primary}><Button type="submit" size="sm" variant="ghost"><Star className="h-3.5 w-3.5" /> Set as main photo</Button></form>
          )}
          <form action={actions[current.id]!.togglePublic}>
            <Button type="submit" size="sm" variant="ghost"><Globe className="h-3.5 w-3.5" /> {current.is_public ? "Hide from website" : "Show on website"}</Button>
          </form>
          <form action={actions[current.id]!.remove}><Button type="submit" size="sm" variant="ghost" className="text-[var(--tone-danger)]"><Trash2 className="h-3.5 w-3.5" /> Remove</Button></form>
        </div>
      )}
    </div>
  );
}

export function NotesField({ name, defaultValue }: { name: string; defaultValue?: string }) {
  return <Textarea name={name} defaultValue={defaultValue} rows={3} />;
}
