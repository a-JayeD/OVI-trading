"use client";

import { useState } from "react";
import { SelectField, TextareaField, TextField } from "@/components/ui/fields";
import { ActionForm, SubmitButton } from "@/components/ui/interactive";
import { Card, CardBody, CardHeader, cn, LinkButton } from "@/components/ui/primitives";
import type { ServerAction } from "@/lib/action-result";
import { toDateTimeLocal } from "@/lib/format";
import { TIMELINES } from "@/lib/crm";
import { CustomerFields } from "../../crm-client";

type Opt = { value: string; label: string };

export function LeadForm({ action, customers, vehicles, brands, sources, channels, employees, defaults }: {
  action: ServerAction; customers: Opt[]; vehicles: Opt[]; brands: Opt[]; sources: Opt[]; channels: Opt[]; employees: Opt[];
  defaults: { customer?: string; vehicle?: string };
}) {
  const [tomorrow] = useState(() => new Date(Date.now() + 86400000));
  const [mode, setMode] = useState<"existing" | "new">(defaults.customer ? "existing" : customers.length ? "existing" : "new");
  return (
    <ActionForm action={action} className="space-y-6">
      <Card>
        <CardHeader title="Customer" description="Search existing customers first — duplicates are blocked by phone number." />
        <CardBody className="space-y-4">
          <div className="inline-flex rounded-lg border border-line p-0.5" role="tablist">
            {(["existing", "new"] as const).map((m) => (
              <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => setMode(m)}
                className={cn("rounded-md px-3 py-1.5 text-[13px] font-semibold", mode === m ? "bg-primary text-primary-ink" : "text-ink-3")}>
                {m === "existing" ? "Existing customer" : "New customer"}
              </button>
            ))}
          </div>
          {mode === "existing" ? (
            <SelectField label="Customer" name="customer_id" required options={customers} defaultValue={defaults.customer} placeholder="Select customer…" />
          ) : (
            <CustomerFields channels={channels} sources={sources} showSource={false} />
          )}
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Enquiry" />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <SelectField label="Lead source" name="source" required options={sources} placeholder="Select…" />
          <TextField label="Source detail" name="source_detail" placeholder="e.g. Facebook ad — Alphard campaign" />
          <SelectField label="Vehicle of interest" name="vehicle_id" options={vehicles} defaultValue={defaults.vehicle} placeholder="Not yet selected" className="sm:col-span-2" />
          <SelectField label="Preferred brand" name="interest_brand_id" options={brands} placeholder="Any" />
          <SelectField label="Purchase timeline" name="purchase_timeline" options={TIMELINES} placeholder="—" />
          <TextField label="Budget from (BDT)" name="budget_min" type="number" min={0} step={100000} />
          <TextField label="Budget to (BDT)" name="budget_max" type="number" min={0} step={100000} />
          <SelectField label="Priority" name="priority" defaultValue="medium" options={["urgent", "high", "medium", "low"].map((p) => ({ value: p, label: p[0]!.toUpperCase() + p.slice(1) }))} />
          {employees.length > 0 && <SelectField label="Assign to" name="assigned_employee_id" options={employees} placeholder="Me" />}
          <TextareaField label="Preferred specifications" name="preferred_specs" rows={2} className="sm:col-span-2" />
          <TextareaField label="Notes" name="notes" rows={2} className="sm:col-span-2" />
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="First follow-up" description="Optional — creates a reminder for the assigned salesperson." />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <TextField label="Follow up on" name="follow_up_at" type="datetime-local" defaultValue={toDateTimeLocal(tomorrow)} />
          <TextField label="Next action" name="follow_up_summary" placeholder="e.g. Call to arrange showroom visit" />
        </CardBody>
      </Card>
      <div className="flex justify-end gap-2">
        <LinkButton href="/crm/leads" variant="ghost">Cancel</LinkButton>
        <SubmitButton pendingText="Creating…">Create lead</SubmitButton>
      </div>
    </ActionForm>
  );
}
