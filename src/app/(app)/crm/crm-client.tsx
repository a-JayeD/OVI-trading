"use client";

import { useState } from "react";
import { Field, Select, SelectField, TextareaField, TextField } from "@/components/ui/fields";
import { ActionForm, ActionModal, SubmitButton } from "@/components/ui/interactive";
import { Button } from "@/components/ui/primitives";
import type { ServerAction } from "@/lib/action-result";
import { TIMELINES } from "@/lib/crm";
import { toDateTimeLocal } from "@/lib/format";

type Opt = { value: string; label: string };

export function LogActivityForm({ action }: { action: ServerAction }) {
  const [openedAt] = useState(() => new Date());
  return (
    <ActionForm action={action} resetOnSuccess className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <SelectField label="Type" name="activity_type" defaultValue="call" options={[
          { value: "call", label: "Phone call" }, { value: "whatsapp", label: "WhatsApp" }, { value: "meeting", label: "Meeting" },
          { value: "showroom_visit", label: "Showroom visit" }, { value: "test_drive", label: "Test drive" }, { value: "email", label: "Email" },
          { value: "sms", label: "SMS" }, { value: "note", label: "Internal note" },
        ]} />
        <SelectField label="Direction" name="direction" options={[{ value: "outbound", label: "Outbound" }, { value: "inbound", label: "Inbound" }]} placeholder="—" />
        <TextField label="When" name="occurred_at" type="datetime-local" defaultValue={toDateTimeLocal(openedAt)} />
      </div>
      <TextareaField label="What happened" name="summary" required rows={2} placeholder="e.g. Discussed financing options and delivery timeline" />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <TextField label="Outcome" name="outcome" className="flex-1" placeholder="e.g. Interested — will visit Saturday" />
        <SubmitButton>Log activity</SubmitButton>
      </div>
    </ActionForm>
  );
}

export function FollowUpButton({ action, employees }: { action: ServerAction; employees?: Opt[] }) {
  const [tomorrow] = useState(() => new Date(Date.now() + 86400000));
  return (
    <ActionModal trigger={<Button variant="secondary" size="sm">Schedule follow-up</Button>} title="Schedule follow-up"
      description="The owner receives reminders; overdue follow-ups appear on dashboards." action={action} submitLabel="Schedule">
      <TextField label="Due" name="due_at" type="datetime-local" required defaultValue={toDateTimeLocal(tomorrow)} />
      <TextField label="Next action" name="summary" required placeholder="e.g. Call with final price" />
      {employees && employees.length > 0 && <SelectField label="Owner" name="employee_id" options={employees} placeholder="Me" />}
    </ActionModal>
  );
}

export function CompleteFollowUpButton({ action }: { action: ServerAction }) {
  return (
    <ActionModal trigger={<Button variant="ghost" size="sm">Complete</Button>} title="Complete follow-up" action={action} submitLabel="Mark complete" size="sm">
      <TextareaField label="Outcome" name="outcome" required rows={2} />
    </ActionModal>
  );
}

export function StageButton({ action, stages, lossReasons, current }: { action: ServerAction; stages: Opt[]; lossReasons: Opt[]; current: string }) {
  const [stage, setStage] = useState(current);
  return (
    <ActionModal trigger={<Button variant="secondary">Change stage</Button>} title="Change pipeline stage"
      description="Won is set automatically when a sale is completed." action={action} submitLabel="Update stage">
      <Field label="Stage" name="stage" required>
        {(a) => (
          <Select {...a} name="stage" value={stage} onChange={(e) => setStage(e.target.value)}>
            {stages.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </Select>
        )}
      </Field>
      {stage === "lost" && (
        <>
          <SelectField label="Loss reason" name="lost_reason" required options={lossReasons} placeholder="Select…" />
          <TextareaField label="Notes" name="lost_notes" rows={2} />
        </>
      )}
    </ActionModal>
  );
}

export function AssignButton({ action, employees, current }: { action: ServerAction; employees: Opt[]; current?: string | null }) {
  return (
    <ActionModal trigger={<Button variant="secondary">Reassign</Button>} title="Reassign lead"
      description="The change is recorded in the assignment history and the new owner is notified." action={action} submitLabel="Reassign">
      <SelectField label="Salesperson" name="assigned_employee_id" required options={employees} defaultValue={current ?? ""} placeholder="Select…" />
    </ActionModal>
  );
}

export function EditLeadButton({ action, vehicles, brands, values }: {
  action: ServerAction; vehicles: Opt[]; brands: Opt[]; values: Record<string, string>;
}) {
  return (
    <ActionModal trigger={<Button variant="ghost" size="sm">Edit</Button>} title="Edit lead requirements" action={action} size="lg">
      <SelectField label="Vehicle of interest" name="vehicle_id" options={vehicles} defaultValue={values.vehicle_id} placeholder="None selected" />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="Preferred brand" name="interest_brand_id" options={brands} defaultValue={values.interest_brand_id} placeholder="Any" />
        <SelectField label="Priority" name="priority" defaultValue={values.priority} options={["urgent", "high", "medium", "low"].map((p) => ({ value: p, label: p[0]!.toUpperCase() + p.slice(1) }))} />
        <TextField label="Budget from (BDT)" name="budget_min" type="number" min={0} step={100000} defaultValue={values.budget_min} />
        <TextField label="Budget to (BDT)" name="budget_max" type="number" min={0} step={100000} defaultValue={values.budget_max} />
        <SelectField label="Purchase timeline" name="purchase_timeline" defaultValue={values.purchase_timeline} placeholder="—" options={TIMELINES} />
      </div>
      <TextareaField label="Preferred specifications" name="preferred_specs" defaultValue={values.preferred_specs} rows={2} />
      <TextareaField label="Notes" name="notes" defaultValue={values.notes} rows={3} />
    </ActionModal>
  );
}


export function CustomerFields({ channels, sources, values = {}, showSource = true }: {
  channels: Opt[]; sources: Opt[]; values?: Record<string, string>; showSource?: boolean;
}) {
  const [type, setType] = useState(values.customer_type || "individual");
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Customer type" name="customer_type">
        {(a) => (
          <Select {...a} name="customer_type" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="individual">Individual</option>
            <option value="corporate">Corporate</option>
          </Select>
        )}
      </Field>
      <TextField label="Full name" name="full_name" required defaultValue={values.full_name} />
      {type === "corporate" && (
        <>
          <TextField label="Company name" name="company_name" required defaultValue={values.company_name} />
          <TextField label="Designation" name="designation" defaultValue={values.designation} />
        </>
      )}
      <TextField label="Phone" name="phone" type="tel" required defaultValue={values.phone} hint="Duplicates are detected by phone number" />
      <TextField label="Alternative phone" name="alt_phone" type="tel" defaultValue={values.alt_phone} />
      <TextField label="Email" name="email" type="email" defaultValue={values.email} />
      <SelectField label="Preferred channel" name="preferred_channel" options={channels} defaultValue={values.preferred_channel} placeholder="—" />
      <TextField label="City" name="city" defaultValue={values.city} />
      {showSource && <SelectField label="How did they find us?" name="source" options={sources} defaultValue={values.source} placeholder="—" />}
      <TextareaField label="Address" name="address" defaultValue={values.address} rows={2} className="sm:col-span-2" />
      <TextareaField label="Interests" name="interests" defaultValue={values.interests} rows={2} className="sm:col-span-2" />
    </div>
  );
}

export function CustomerModal({ action, title, channels, sources, values, trigger, employees }: {
  action: ServerAction; title: string; channels: Opt[]; sources: Opt[]; values?: Record<string, string>;
  trigger: React.ReactNode; employees?: Opt[];
}) {
  return (
    <ActionModal trigger={trigger} title={title} action={action} size="lg">
      <CustomerFields channels={channels} sources={sources} values={values} />
      {employees && employees.length > 0 && (
        <SelectField label="Assigned salesperson" name="assigned_employee_id" options={employees} defaultValue={values?.assigned_employee_id} placeholder="Me" />
      )}
      <TextareaField label="Internal notes" name="notes" defaultValue={values?.notes} rows={2} />
    </ActionModal>
  );
}

export function MergeButton({ action }: { action: ServerAction }) {
  return (
    <ActionModal trigger={<Button variant="ghost" size="sm">Merge duplicate…</Button>} title="Merge into another customer"
      description="Leads, activities and appointments move to the surviving customer. Financial records stay linked to the original record for traceability."
      action={action} submitLabel="Merge" submitVariant="danger">
      <TextField label="Surviving customer number" name="target_no" required placeholder="CU-2026-00012" />
    </ActionModal>
  );
}
