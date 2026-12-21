"use client";

import { Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { Checkbox, Field, Input, Select, SelectField, TextareaField, TextField } from "@/components/ui/fields";
import { ActionForm, ActionModal, SubmitButton } from "@/components/ui/interactive";
import { Button, Card, CardBody, CardHeader, LinkButton, Notice } from "@/components/ui/primitives";
import type { ServerAction } from "@/lib/action-result";
import { bdt, todayISO, toDateTimeLocal } from "@/lib/format";

type Opt = { value: string; label: string };
type VehicleOpt = Opt & { price: number | null; sellable: boolean };

export function FeeRows({ initial = [] }: { initial?: { label: string; amount: number }[] }) {
  const [rows, setRows] = useState(initial.length ? initial.map((r, i) => ({ ...r, k: i })) : []);
  return (
    <div className="space-y-2">
      {rows.map((r, i) => (
        <div key={r.k} className="flex gap-2">
          <Input name="fee_label" defaultValue={r.label} placeholder="e.g. Registration assistance" aria-label="Fee description" />
          <Input name="fee_amount" type="number" min={0} step={1000} defaultValue={r.amount || ""} placeholder="Amount" className="w-40" aria-label="Fee amount" />
          <Button variant="ghost" size="icon" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label="Remove fee"><Trash2 className="h-4 w-4" /></Button>
        </div>
      ))}
      <Button variant="ghost" size="sm" onClick={() => setRows([...rows, { label: "", amount: 0, k: Date.now() }])}>
        <Plus className="h-4 w-4" /> Add optional fee
      </Button>
    </div>
  );
}

export function QuotationForm({
  action, customers, vehicles, leads, defaults, policy, validityDays,
}: {
  action: ServerAction; customers: Opt[]; vehicles: VehicleOpt[]; leads: (Opt & { customer: string })[];
  defaults: { customer?: string; vehicle?: string; lead?: string; terms?: string };
  policy: { autoPct: number; managerPct: number | null }; validityDays: number;
}) {
  const [customer, setCustomer] = useState(defaults.customer ?? "");
  const [vehicle, setVehicle] = useState(defaults.vehicle ?? "");
  const [price, setPrice] = useState<number>(() => vehicles.find((v) => v.value === defaults.vehicle)?.price ?? 0);
  const [discount, setDiscount] = useState(0);
  const pctValue = price > 0 ? (discount / price) * 100 : 0;
  const needsApproval = discount > 0 && pctValue > policy.autoPct;
  const customerLeads = useMemo(() => leads.filter((l) => l.customer === customer), [leads, customer]);
  return (
    <ActionForm action={action} className="space-y-6">
      <Card>
        <CardHeader title="Customer & vehicle" />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <Field label="Customer" name="customer_id" required>
            {(a) => (
              <Select {...a} name="customer_id" value={customer} onChange={(e) => setCustomer(e.target.value)} required>
                <option value="">Select customer…</option>
                {customers.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </Select>
            )}
          </Field>
          <SelectField label="Related lead" name="lead_id" options={customerLeads} defaultValue={defaults.lead} placeholder={customerLeads.length ? "None" : "No open leads for this customer"} />
          <Field label="Vehicle" name="vehicle_id" required className="sm:col-span-2">
            {(a) => (
              <Select {...a} name="vehicle_id" value={vehicle} required onChange={(e) => {
                setVehicle(e.target.value);
                const p = vehicles.find((v) => v.value === e.target.value)?.price;
                if (p) setPrice(p);
              }}>
                <option value="">Select vehicle…</option>
                {vehicles.map((v) => <option key={v.value} value={v.value}>{v.label}</option>)}
              </Select>
            )}
          </Field>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Pricing" description="Totals are calculated by the system. Discounts above the auto-approval limit require manager approval." />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Quoted vehicle price (BDT)" name="quoted_price" required>
              {(a) => <Input {...a} name="quoted_price" type="number" min={1} step={1000} required value={price || ""} onChange={(e) => setPrice(Number(e.target.value))} />}
            </Field>
            <Field label="Discount (BDT)" name="discount_amount" hint={`${pctValue.toFixed(2)}% of quoted price`}>
              {(a) => <Input {...a} name="discount_amount" type="number" min={0} step={1000} value={discount || ""} onChange={(e) => setDiscount(Number(e.target.value))} />}
            </Field>
            <TextField label="Valid until" name="valid_until" type="date" defaultValue={todayISO(validityDays)} />
          </div>
          <div>
            <p className="mb-1.5 text-[13px] font-semibold text-ink-2">Optional fees</p>
            <FeeRows />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-surface-2 px-4 py-3">
            <span className="text-[13px] text-ink-3">Vehicle price after discount <span className="ml-1 font-bold text-ink">{bdt(Math.max(price - discount, 0))}</span> (+ fees)</span>
            {needsApproval && (
              <span className="text-[13px] font-semibold text-[var(--tone-warning)]">
                Requires approval{policy.managerPct !== null && pctValue > policy.managerPct ? " by an authorised manager (above manager limit)" : ""}
              </span>
            )}
          </div>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Terms" />
        <CardBody className="space-y-4">
          <TextareaField label="Terms & conditions" name="terms" defaultValue={defaults.terms} rows={5} />
          <TextareaField label="Internal notes" name="notes" rows={2} hint="Not printed on the quotation" />
        </CardBody>
      </Card>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <LinkButton href="/sales/quotations" variant="ghost">Cancel</LinkButton>
        <SubmitButton variant="secondary" name="intent" value="draft">Save draft</SubmitButton>
        <SubmitButton name="intent" value="submit">{needsApproval ? "Submit for approval" : "Create & approve"}</SubmitButton>
      </div>
    </ActionForm>
  );
}

export function ReservationForm({
  action, customers, vehicles, quotes, defaults, policy,
}: {
  action: ServerAction; customers: Opt[]; vehicles: VehicleOpt[]; quotes: (Opt & { customer: string; vehicle: string })[];
  defaults: { customer?: string; vehicle?: string; lead?: string };
  policy: { days: number; requiresApproval: boolean; minDepositPct: number | null; canApprove: boolean };
}) {
  const [customer, setCustomer] = useState(defaults.customer ?? "");
  const [vehicle, setVehicle] = useState(defaults.vehicle ?? "");
  const [defaultExpiry] = useState(() => new Date(Date.now() + policy.days * 86400000));
  const price = vehicles.find((v) => v.value === vehicle)?.price ?? null;
  const minDeposit = policy.minDepositPct !== null && price ? Math.ceil((price * policy.minDepositPct) / 100) : null;
  const matching = quotes.filter((q) => q.customer === customer && q.vehicle === vehicle);
  return (
    <ActionForm action={action} className="space-y-6">
      {defaults.lead && <input type="hidden" name="lead_id" value={defaults.lead} />}
      <Card>
        <CardHeader title="Reservation" description="The vehicle becomes unavailable to every other customer immediately." />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <Field label="Customer" name="customer_id" required>
            {(a) => (
              <Select {...a} name="customer_id" value={customer} onChange={(e) => setCustomer(e.target.value)} required>
                <option value="">Select customer…</option>
                {customers.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </Select>
            )}
          </Field>
          <Field label="Vehicle (available for sale)" name="vehicle_id" required>
            {(a) => (
              <Select {...a} name="vehicle_id" value={vehicle} onChange={(e) => setVehicle(e.target.value)} required>
                <option value="">Select vehicle…</option>
                {vehicles.map((v) => <option key={v.value} value={v.value}>{v.label}</option>)}
              </Select>
            )}
          </Field>
          <SelectField label="Linked quotation" name="quotation_id" options={matching} placeholder={matching.length ? "None" : "No quotation for this customer & vehicle"} className="sm:col-span-2" />
          <TextField label="Reservation expires" name="expires_at" type="datetime-local" defaultValue={toDateTimeLocal(defaultExpiry)}
            hint={`Company default: ${policy.days} days`} />
          <TextField label="Booking amount (BDT)" name="deposit_amount" type="number" min={0} step={10000}
            hint={minDeposit ? `Policy minimum: ${bdt(minDeposit)}` : "Record the actual payment separately once received"} />
          <SelectField label="Is the booking amount refundable?" name="deposit_refundable" required placeholder="Select…"
            options={[{ value: "yes", label: "Refundable" }, { value: "no", label: "Non-refundable" }]} />
          <TextareaField label="Conditions" name="conditions" rows={2} className="sm:col-span-2" />
        </CardBody>
      </Card>
      {policy.requiresApproval && !policy.canApprove && (
        <Notice tone="warning" title="Manager approval required">The vehicle is held immediately; the reservation becomes active once approved.</Notice>
      )}
      <div className="flex justify-end gap-2">
        <LinkButton href="/sales/reservations" variant="ghost">Cancel</LinkButton>
        <SubmitButton>Reserve vehicle</SubmitButton>
      </div>
    </ActionForm>
  );
}

export function PaymentButton({
  action, label, title, hidden, accounts, methods, maxHint, defaultAmount, variant = "primary",
}: {
  action: ServerAction; label: string; title: string; hidden: Record<string, string>; accounts: Opt[]; methods: Opt[];
  maxHint?: string; defaultAmount?: number; variant?: "primary" | "secondary";
}) {
  const [currency, setCurrency] = useState("BDT");
  return (
    <ActionModal trigger={<Button variant={variant} size="sm">{label}</Button>} title={title}
      description="Recorded as “pending verification”. It counts toward balances only after an authorised user confirms it."
      action={action} submitLabel="Record payment">
      {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Amount" name="amount" type="number" min={0.01} step="0.01" required defaultValue={defaultAmount || ""} hint={maxHint} />
        <Field label="Currency" name="currency">
          {(a) => <Input {...a} name="currency" value={currency} maxLength={3} onChange={(e) => setCurrency(e.target.value.toUpperCase())} />}
        </Field>
        {currency !== "BDT" && <TextField label="Exchange rate to BDT" name="exchange_rate" type="number" step="0.000001" required />}
        <SelectField label="Method" name="method" required options={methods} placeholder="Select…" />
        <SelectField label="Account" name="account_id" required options={accounts} placeholder="Select…" />
        <TextField label="Payment date" name="paid_on" type="date" required defaultValue={todayISO()} />
        <TextField label="Reference (cheque / transaction no.)" name="reference_no" />
      </div>
      <TextareaField label="Notes" name="notes" rows={2} />
    </ActionModal>
  );
}

export function ReasonButton({ action, label, title, description, submitLabel, variant = "secondary", danger = false }: {
  action: ServerAction; label: string; title: string; description?: string; submitLabel: string; variant?: "secondary" | "ghost"; danger?: boolean;
}) {
  return (
    <ActionModal trigger={<Button variant={variant} size="sm">{label}</Button>} title={title} description={description}
      action={action} submitLabel={submitLabel} submitVariant={danger ? "danger" : "primary"} size="sm">
      <TextareaField label="Reason" name="reason" required rows={3} />
    </ActionModal>
  );
}

export function StepButton({ action, label, title, description, variant = "primary" }: {
  action: ServerAction; label: string; title: string; description: string; variant?: "primary" | "secondary";
}) {
  return (
    <ActionModal trigger={<Button variant={variant}>{label}</Button>} title={title} description={description} action={action} submitLabel={label} size="sm">
      <p className="text-sm text-ink-2">This step is recorded in the audit history.</p>
    </ActionModal>
  );
}

export function CompleteSaleButton({ action, dueDays }: { action: ServerAction; dueDays: number }) {
  return (
    <ActionModal trigger={<Button variant="gold">Complete sale</Button>} title="Record the sale"
      description="Marks the vehicle as sold, converts any reservation and marks the lead as won." action={action} submitLabel="Record sale">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Sale date" name="sale_date" type="date" defaultValue={todayISO()} required />
        <TextField label="Payment due by" name="payment_due_date" type="date" defaultValue={todayISO(dueDays)} />
      </div>
      <TextareaField label="Notes" name="notes" rows={2} />
    </ActionModal>
  );
}

export function DeliveryForm({ action, outstanding, allowWithBalance, canOverride }: {
  action: ServerAction; outstanding: number; allowWithBalance: boolean; canOverride: boolean;
}) {
  const docs = ["Sales invoice", "Registration documents", "Import / customs papers", "Insurance certificate", "Owner's manual", "Service book"];
  return (
    <ActionForm action={action} className="space-y-4">
      {outstanding > 0 && (
        <Notice tone={allowWithBalance && canOverride ? "warning" : "danger"} title={`Outstanding balance: ${bdt(outstanding)}`}>
          {allowWithBalance && canOverride ? "Company policy allows delivery with a balance only with a recorded reason." : "The balance must be cleared (confirmed payments) before delivery."}
        </Notice>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Checkbox name="inspection_done" label="Pre-delivery inspection completed" />
        <Checkbox name="vehicle_cleaned" label="Vehicle cleaned & detailed" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Keys handed over" name="keys_handed" type="number" min={0} max={10} defaultValue="2" />
        <TextField label="Accessories" name="accessories" placeholder="Floor mats, first-aid kit…" />
      </div>
      <fieldset>
        <legend className="mb-2 text-[13px] font-semibold text-ink-2">Documents handed over</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {docs.map((d) => (
            <label key={d} className="flex items-center gap-2 text-sm text-ink-2">
              <input type="checkbox" name="documents_handed" value={d} className="h-4 w-4 accent-[#111315]" /> {d}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="rounded-xl border border-line bg-surface-2 p-4">
        <Checkbox name="customer_acknowledged" label="Customer acknowledged receipt of the vehicle" />
        <TextField label="Received by (name)" name="acknowledged_by_name" className="mt-3" />
      </div>
      {outstanding > 0 && allowWithBalance && canOverride && <TextareaField label="Reason for delivering with a balance" name="override_reason" rows={2} />}
      <TextareaField label="Notes" name="notes" rows={2} />
      <div className="flex justify-end"><SubmitButton disabled={outstanding > 0 && !(allowWithBalance && canOverride)}>Complete delivery</SubmitButton></div>
    </ActionForm>
  );
}

export function RefundButton({ action, hidden, max }: { action: ServerAction; hidden: Record<string, string>; max: number }) {
  return (
    <ActionModal trigger={<Button variant="ghost" size="sm">Request refund</Button>} title="Request a refund"
      description="Refunds always require approval by someone other than the requester." action={action} submitLabel="Request refund">
      {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <TextField label="Amount (BDT)" name="amount" type="number" min={1} max={max} required hint={`Up to ${bdt(max)} of confirmed payments`} />
      <TextareaField label="Reason" name="reason" required rows={3} />
    </ActionModal>
  );
}
