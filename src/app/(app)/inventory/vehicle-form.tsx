"use client";

import { useState, type ReactNode } from "react";
import { Checkbox, Field, Select, SelectField, TextareaField, TextField } from "@/components/ui/fields";
import { ActionForm, SubmitButton } from "@/components/ui/interactive";
import { Card, CardBody, CardHeader, LinkButton } from "@/components/ui/primitives";
import type { ServerAction } from "@/lib/action-result";

type Opt = { value: string; label: string };

export interface VehicleFormProps {
  action: ServerAction;
  brands: { id: string; name: string; models: Opt[] }[];
  lookups: Record<string, Opt[]>;
  partners: Opt[];
  canPrice: boolean;
  canAcquire: boolean;
  isNew: boolean;
  cancelHref: string;
  initial?: Record<string, unknown>;
}

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader title={title} description={description} />
      <CardBody className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{children}</CardBody>
    </Card>
  );
}

export function VehicleForm({ action, brands, lookups, partners, canPrice, canAcquire, isNew, cancelHref, initial = {} }: VehicleFormProps) {
  const s = (k: string) => (initial[k] === null || initial[k] === undefined ? "" : String(initial[k]));
  const [brandId, setBrandId] = useState(s("brand_id"));
  const [modelId, setModelId] = useState(s("model_id"));
  const models = brands.find((b) => b.id === brandId)?.models ?? [];
  const features = Array.isArray(initial.features) ? (initial.features as string[]).join("\n") : "";

  return (
    <ActionForm action={action} className="space-y-6">
      <Section title="Identification" description="Each vehicle receives a unique stock number automatically. Chassis and VIN must be unique.">
        <Field label="Brand" name="brand_id" required>
          {(a) => (
            <Select {...a} name="brand_id" required value={brandId} onChange={(e) => { setBrandId(e.target.value); setModelId(""); }}>
              <option value="">Select brand…</option>
              {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </Select>
          )}
        </Field>
        <Field label="Model" name="model_id" required>
          {(a) => (
            <Select {...a} name="model_id" value={modelId} onChange={(e) => setModelId(e.target.value)} disabled={!brandId}>
              <option value="">{brandId ? "Select model…" : "Choose a brand first"}</option>
              {models.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              <option value="__new">+ Add a new model</option>
            </Select>
          )}
        </Field>
        {modelId === "__new" ? <TextField label="New model name" name="new_model" required /> : <TextField label="Variant / trim" name="variant" defaultValue={s("variant")} />}
        {modelId === "__new" && <TextField label="Variant / trim" name="variant" defaultValue={s("variant")} />}
        <TextField label="Model year" name="model_year" type="number" min={1950} max={2100} defaultValue={s("model_year")} />
        <TextField label="Manufacture year" name="manufacture_year" type="number" min={1950} max={2100} defaultValue={s("manufacture_year")} />
        <TextField label="Chassis number" name="chassis_no" defaultValue={s("chassis_no")} className="font-mono" />
        <TextField label="VIN" name="vin" defaultValue={s("vin")} hint="Where applicable" />
        <TextField label="Engine number" name="engine_no" defaultValue={s("engine_no")} />
        <TextField label="Registration number" name="registration_no" defaultValue={s("registration_no")} />
        <TextField label="Origin country" name="origin_country" defaultValue={s("origin_country")} />
        <TextField label="Import source" name="import_source" defaultValue={s("import_source")} placeholder="e.g. Japan auction, UK dealer" />
        <TextField label="Exterior colour" name="exterior_color" defaultValue={s("exterior_color")} />
        <TextField label="Interior colour" name="interior_color" defaultValue={s("interior_color")} />
        {isNew && (
          <SelectField label="Starting status" name="status" defaultValue="draft" options={[
            { value: "draft", label: "Draft" }, { value: "sourcing", label: "Sourcing" }, { value: "ordered", label: "Ordered" },
          ]} hint="Later stages are reached through the status workflow." />
        )}
      </Section>

      <Section title="Technical specifications">
        <SelectField label="Body type" name="body_type" defaultValue={s("body_type")} options={lookups.body_type ?? []} placeholder="—" />
        <SelectField label="Fuel type" name="fuel_type" defaultValue={s("fuel_type")} options={lookups.fuel_type ?? []} placeholder="—" />
        <SelectField label="Transmission" name="transmission" defaultValue={s("transmission")} options={lookups.transmission ?? []} placeholder="—" />
        <SelectField label="Drivetrain" name="drivetrain" defaultValue={s("drivetrain")} options={lookups.drivetrain ?? []} placeholder="—" />
        <TextField label="Engine capacity (cc)" name="engine_cc" type="number" min={1} defaultValue={s("engine_cc")} />
        <TextField label="Engine configuration" name="engine_config" defaultValue={s("engine_config")} placeholder="e.g. V6 twin-turbo" />
        <TextField label="Mileage (km)" name="mileage_km" type="number" min={0} defaultValue={s("mileage_km")} />
        <TextField label="Seating capacity" name="seats" type="number" min={1} max={60} defaultValue={s("seats")} />
        <TextareaField label="Features" name="features" defaultValue={features} hint="One per line" rows={3} className="sm:col-span-2 lg:col-span-1" />
      </Section>

      <Section title="Condition & inspection">
        <SelectField label="Condition" name="condition" defaultValue={s("condition")} options={lookups.vehicle_condition ?? []} placeholder="—" />
        <TextField label="Auction grade" name="auction_grade" defaultValue={s("auction_grade")} placeholder="e.g. 4.5" />
        <div className="flex items-end pb-2">
          <Checkbox name="test_drive_allowed" label="Available for test drives" defaultChecked={Boolean(initial.test_drive_allowed)} />
        </div>
        <TextField label="Mechanical condition" name="mechanical_condition" defaultValue={s("mechanical_condition")} />
        <TextField label="Exterior condition" name="exterior_condition" defaultValue={s("exterior_condition")} />
        <TextField label="Interior condition" name="interior_condition" defaultValue={s("interior_condition")} />
        <TextareaField label="Inspection notes" name="inspection_notes" defaultValue={s("inspection_notes")} rows={3} className="sm:col-span-2 lg:col-span-3" />
      </Section>

      {(canAcquire || (isNew && canPrice)) && (
        <Section title="Acquisition & pricing" description="Supplier details are visible only to procurement and management roles.">
          {canAcquire && (
            <>
              <SelectField label="Supplier" name="supplier_id" defaultValue={s("supplier_id")} options={partners} placeholder="—" />
              <TextField label="Purchase date" name="purchase_date" type="date" defaultValue={s("purchase_date")} />
              <TextField label="Supplier reference" name="purchase_reference" defaultValue={s("purchase_reference")} />
              <TextField label="Auction house" name="auction_house" defaultValue={s("auction_house")} />
              <TextField label="Auction lot no." name="auction_lot_no" defaultValue={s("auction_lot_no")} />
            </>
          )}
          {isNew && canPrice && <TextField label="Planned selling price (BDT)" name="listed_price" type="number" min={0} step={1000} />}
        </Section>
      )}

      <Card>
        <CardHeader title="Internal notes" description="Never shown on the website or to customers." />
        <CardBody>
          <TextareaField label="Notes" name="internal_notes" defaultValue={s("internal_notes")} rows={3} />
        </CardBody>
      </Card>

      <div className="sticky bottom-0 z-10 -mx-4 flex justify-end gap-2 border-t border-line bg-canvas/90 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-xl sm:border">
        <LinkButton href={cancelHref} variant="ghost">Cancel</LinkButton>
        <SubmitButton pendingText="Saving…">{isNew ? "Create vehicle" : "Save changes"}</SubmitButton>
      </div>
    </ActionForm>
  );
}
