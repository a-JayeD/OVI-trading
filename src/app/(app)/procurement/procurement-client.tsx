"use client";

import { useMemo, useState } from "react";
import { Checkbox, Field, Input, SelectField, TextareaField, TextField } from "@/components/ui/fields";
import { ActionForm, ActionModal, Modal, SubmitButton } from "@/components/ui/interactive";
import { Button, cn } from "@/components/ui/primitives";
import type { ServerAction } from "@/lib/action-result";
import { splitSharedCost, type AllocationMethod } from "@/lib/allocation";
import { bdt, money, todayISO } from "@/lib/format";

type Opt = { value: string; label: string };

export interface AllocationVehicle {
  id: string;
  stockNo: string;
  title: string;
  status: string;
  /** Recorded purchase price in BDT, if any (the weight for a by-price split). */
  purchaseBdt: number | null;
}

const CURRENCIES = ["BDT", "USD", "JPY", "GBP", "AED", "EUR", "SGD", "THB"];

/** Split one bill (freight, clearing, transport…) across several vehicles' cost ledgers. */
export function AllocateCostModal({
  action, trigger, vehicles, categories, partners, preselected = [], context,
}: {
  action: ServerAction;
  trigger: React.ReactNode;
  vehicles: AllocationVehicle[];
  categories: Opt[];
  partners: Opt[];
  preselected?: string[];
  /** Shown under the title, e.g. the shipment this cost belongs to. */
  context?: string;
}) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>(preselected);
  const [filter, setFilter] = useState("");
  const [method, setMethod] = useState<AllocationMethod>("equal");
  const [currency, setCurrency] = useState("BDT");
  const [amount, setAmount] = useState("");
  const [rate, setRate] = useState("1");

  const reset = () => {
    setSelected(preselected);
    setFilter("");
    setMethod("equal");
    setCurrency("BDT");
    setAmount("");
    setRate("1");
  };

  const byId = useMemo(() => new Map(vehicles.map((v) => [v.id, v])), [vehicles]);
  const chosen = selected.map((id) => byId.get(id)).filter((v): v is AllocationVehicle => Boolean(v));
  const shown = vehicles.filter((v) => {
    const q = filter.trim().toLowerCase();
    return !q || `${v.stockNo} ${v.title} ${v.status}`.toLowerCase().includes(q);
  });
  const effectiveRate = currency === "BDT" ? 1 : Number(rate);
  const shares = splitSharedCost(Number(amount), chosen.map((v) => v.purchaseBdt ?? 0), method);
  const missingPrices = method === "by_purchase_price" && chosen.some((v) => !v.purchaseBdt);

  const toggle = (id: string, on: boolean) => setSelected((s) => (on ? [...s, id] : s.filter((x) => x !== id)));

  return (
    <Modal trigger={trigger} title="Share a cost across vehicles" size="xl" open={open}
      onOpenChange={(o) => { setOpen(o); if (!o) reset(); }}
      description={context ?? "One bill (e.g. container freight or clearing charges) is split into a cost line on each vehicle. Lines are permanent; void the allocation to correct it."}>
      <ActionForm action={action} onSuccess={() => { setOpen(false); reset(); }}>
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField label="Cost category" name="category" required options={categories} placeholder="Select…" />
            <SelectField label="Paid to (partner)" name="partner_id" options={partners} placeholder="—" />
          </div>
          <div className="grid gap-4 sm:grid-cols-4">
            <Field label="Currency" name="currency">
              {(a) => <Input {...a} name="currency" value={currency} maxLength={3} list="allocation-currencies"
                onChange={(e) => setCurrency(e.target.value.toUpperCase())} />}
            </Field>
            <Field label="Total amount" name="amount" required>
              {(a) => <Input {...a} name="amount" type="number" step="0.01" min="0" required value={amount} onChange={(e) => setAmount(e.target.value)} />}
            </Field>
            <Field label="Exchange rate to BDT" name="exchange_rate" hint={currency === "BDT" ? "Not needed for BDT" : "Stored with every line"}>
              {(a) => <Input {...a} name="exchange_rate" type="number" step="0.000001" value={currency === "BDT" ? "1" : rate}
                disabled={currency === "BDT"} onChange={(e) => setRate(e.target.value)} />}
            </Field>
            <TextField label="Date incurred" name="incurred_on" type="date" defaultValue={todayISO()} />
          </div>
          <datalist id="allocation-currencies">{CURRENCIES.map((c) => <option key={c} value={c} />)}</datalist>

          <fieldset>
            <legend className="mb-2 text-[13px] font-semibold text-ink-2">How to split</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {([
                ["equal", "Equally", "Every vehicle carries the same share."],
                ["by_purchase_price", "By purchase price", "Higher-value vehicles carry more, in proportion to their recorded purchase price."],
              ] as const).map(([value, label, hint]) => (
                <label key={value} className={cn(
                  "flex cursor-pointer items-start gap-2.5 rounded-xl border px-3.5 py-3 transition-colors",
                  method === value ? "border-gold bg-gold/10" : "border-line hover:border-line-strong",
                )}>
                  <input type="radio" name="method" value={value} checked={method === value} onChange={() => setMethod(value)} className="mt-1 accent-[#111315] dark:accent-[#c9ab75]" />
                  <span><span className="block text-sm font-semibold text-ink">{label}</span><span className="block text-xs text-ink-3">{hint}</span></span>
                </label>
              ))}
            </div>
          </fieldset>

          <Field label={`Vehicles (${chosen.length} selected)`} name="vehicle_ids" required>
            {(a) => (
              <div>
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <Input {...a} type="search" placeholder="Filter by stock no., model or status" value={filter}
                    onChange={(e) => setFilter(e.target.value)} className="h-9 min-w-[220px] flex-1" />
                  <Button size="sm" variant="ghost" onClick={() => setSelected((s) => [...new Set([...s, ...shown.map((v) => v.id)])])}>Select shown</Button>
                  <Button size="sm" variant="ghost" onClick={() => setSelected([])}>Clear</Button>
                </div>
                <div className="max-h-56 overflow-y-auto rounded-lg border border-line">
                  {shown.length === 0 ? <p className="px-3 py-4 text-center text-[13px] text-ink-3">No vehicles match.</p> : shown.map((v) => (
                    <label key={v.id} className="flex cursor-pointer items-center gap-3 border-b border-line px-3 py-2 text-[13px] last:border-0 hover:bg-surface-2">
                      <input type="checkbox" checked={selected.includes(v.id)} aria-label={`${v.stockNo} ${v.title}`}
                        onChange={(e) => toggle(v.id, e.target.checked)} className="h-4 w-4 accent-[#111315] dark:accent-[#c9ab75]" />
                      <span className="font-mono text-xs text-ink-3">{v.stockNo}</span>
                      <span className="min-w-0 flex-1 truncate font-semibold text-ink">{v.title}</span>
                      <span className="hidden text-xs text-ink-3 sm:inline">{v.status}</span>
                      <span className="w-28 text-right text-xs tabular-nums text-ink-3">{v.purchaseBdt ? bdt(v.purchaseBdt) : "no price"}</span>
                    </label>
                  ))}
                </div>
                {/* Submitted separately so vehicles hidden by the filter stay selected. */}
                {chosen.map((v) => <input key={v.id} type="hidden" name="vehicle_ids" value={v.id} />)}
              </div>
            )}
          </Field>

          <div className="rounded-xl border border-line bg-surface-2">
            <p className="border-b border-line px-4 py-2.5 text-[13px] font-semibold text-ink-2">Preview</p>
            {missingPrices ? (
              <p className="px-4 py-3 text-[13px] text-[var(--tone-warning)]">Some selected vehicles have no recorded purchase price, so they would carry no share. Record their purchase prices or split equally.</p>
            ) : chosen.length < 2 ? (
              <p className="px-4 py-3 text-[13px] text-ink-3">Select at least two vehicles.</p>
            ) : !shares ? (
              <p className="px-4 py-3 text-[13px] text-ink-3">Enter the total amount to see each vehicle&apos;s share.</p>
            ) : (
              <table className="w-full text-[13px]">
                <tbody>
                  {chosen.map((v, i) => (
                    <tr key={v.id} className="border-b border-line last:border-0">
                      <td className="px-4 py-2"><span className="font-mono text-xs text-ink-3">{v.stockNo}</span> <span className="font-semibold text-ink">{v.title}</span></td>
                      <td className="px-4 py-2 text-right tabular-nums text-ink">{currency === "BDT" ? bdt(shares[i]!, { decimals: true }) : money(shares[i]!, currency || "—")}</td>
                      {currency !== "BDT" && <td className="px-4 py-2 text-right tabular-nums text-ink-3">{Number.isFinite(effectiveRate) && effectiveRate > 0 ? bdt(shares[i]! * effectiveRate, { decimals: true }) : "—"}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
            <TextareaField label="Description" name="description" rows={2} placeholder="e.g. Container MSKU1234567 ocean freight, Chattogram" />
            <div className="flex items-end pb-2"><Checkbox name="is_estimate" label="This is an estimate" hint="Replace when the final bill arrives" /></div>
          </div>
        </div>
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          <SubmitButton disabled={chosen.length < 2 || missingPrices}>Allocate to {chosen.length} vehicles</SubmitButton>
        </div>
      </ActionForm>
    </Modal>
  );
}

export function ShipmentModal({ action, trigger, partners, vehicles, values = {} }: {
  action: ServerAction; trigger: React.ReactNode; partners: Opt[]; vehicles: Opt[]; values?: Record<string, string>;
}) {
  return (
    <ActionModal trigger={trigger} title={values.shipment_no ? `Update ${values.shipment_no}` : "New shipment"} size="xl" action={action}
      description="Tracking is updated manually. No shipping-line or customs API is connected unless one is configured.">
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField label="B/L or booking reference" name="reference" defaultValue={values.reference} />
        <TextField label="Shipping line" name="shipping_line" defaultValue={values.shipping_line} />
        <TextField label="Vessel" name="vessel_name" defaultValue={values.vessel_name} />
        <TextField label="Voyage no." name="voyage_no" defaultValue={values.voyage_no} />
        <TextField label="Container no." name="container_no" defaultValue={values.container_no} />
        <SelectField label="Forwarder" name="forwarder_partner_id" options={partners} defaultValue={values.forwarder_partner_id} placeholder="—" />
        <SelectField label="Clearing agent" name="clearing_agent_id" options={partners} defaultValue={values.clearing_agent_id} placeholder="—" />
        <TextField label="Departure port" name="departure_port" defaultValue={values.departure_port} />
        <TextField label="Destination port" name="destination_port" defaultValue={values.destination_port} />
        <TextField label="Departure date" name="departure_date" type="date" defaultValue={values.departure_date} />
        <TextField label="Expected arrival" name="expected_arrival_date" type="date" defaultValue={values.expected_arrival_date} />
        <TextField label="Actual arrival" name="actual_arrival_date" type="date" defaultValue={values.actual_arrival_date} />
        <SelectField label="Shipment status" name="status" defaultValue={values.status || "planned"} options={["planned", "in_transit", "arrived", "clearing", "cleared", "delivered", "cancelled"].map((s) => ({ value: s, label: s.replace(/_/g, " ") }))} />
        <SelectField label="Documents" name="documents_status" defaultValue={values.documents_status || "pending"} options={["pending", "partial", "complete"].map((s) => ({ value: s, label: s }))} />
        <SelectField label="Customs clearance" name="clearance_status" defaultValue={values.clearance_status || "not_started"} options={["not_started", "in_progress", "on_hold", "cleared"].map((s) => ({ value: s, label: s.replace(/_/g, " ") }))} />
      </div>
      {vehicles.length > 0 && (
        <fieldset>
          <legend className="mb-2 text-[13px] font-semibold text-ink-2">Add vehicles to this shipment</legend>
          <div className="grid max-h-48 gap-2 overflow-y-auto rounded-lg border border-line p-3 sm:grid-cols-2">
            {vehicles.map((v) => <Checkbox key={v.value} name="vehicle_ids" value={v.value} label={v.label} />)}
          </div>
        </fieldset>
      )}
      <TextareaField label="Notes" name="notes" defaultValue={values.notes} rows={2} />
      <p className="text-xs text-ink-3">Vehicle statuses (In Transit, Arrived, Customs Clearance…) are updated on each vehicle record so every change keeps its history.</p>
    </ActionModal>
  );
}

export function NewPOButton({ action, suppliers, employees }: { action: ServerAction; suppliers: Opt[]; employees: Opt[] }) {
  return (
    <ActionModal trigger={<Button variant="primary">New purchase order</Button>} title="New purchase order" action={action} size="lg" submitLabel="Create draft"
      description="Starts as a draft purchase request. Add vehicles, then submit for approval.">
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="Supplier" name="supplier_id" required options={suppliers} placeholder="Select…" />
        <SelectField label="Responsible employee" name="responsible_employee_id" options={employees} placeholder="Me" />
        <TextField label="Currency" name="currency" defaultValue="JPY" maxLength={3} hint="Prices on this PO are in this currency" />
        <TextField label="Exchange rate to BDT" name="exchange_rate" type="number" step="0.000001" required hint="Rate preserved permanently for this PO" />
        <TextField label="Expected delivery" name="expected_delivery_date" type="date" />
      </div>
      <TextareaField label="Payment terms" name="payment_terms" rows={2} placeholder="e.g. 30% advance, balance against shipping documents" />
      <TextareaField label="Notes" name="notes" rows={2} />
    </ActionModal>
  );
}

export function PartnerTypes({ options, selected = [] }: { options: Opt[]; selected?: string[] }) {
  return (
    <fieldset>
      <legend className="mb-2 text-[13px] font-semibold text-ink-2">Partner type</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {options.map((o) => <Checkbox key={o.value} name="partner_types" value={o.value} label={o.label} defaultChecked={selected.includes(o.value)} />)}
      </div>
    </fieldset>
  );
}

export function PartnerModal({ action, trigger, types, values = {}, selected = [] }: {
  action: ServerAction; trigger: React.ReactNode; types: Opt[]; values?: Record<string, string>; selected?: string[];
}) {
  return (
    <ActionModal trigger={trigger} title={values.name ? `Edit ${values.name}` : "New partner"} action={action} size="lg">
      <PartnerTypes options={types} selected={selected} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Name" name="name" required defaultValue={values.name} />
        <TextField label="Company / legal name" name="company_name" defaultValue={values.company_name} />
        <TextField label="Country" name="country" defaultValue={values.country} />
        <TextField label="Contact person" name="contact_person" defaultValue={values.contact_person} />
        <TextField label="Email" name="email" type="email" defaultValue={values.email} />
        <TextField label="Phone" name="phone" defaultValue={values.phone} />
        <TextField label="Website" name="website" defaultValue={values.website} />
        <SelectField label="Relationship" name="relationship_status" defaultValue={values.relationship_status || "prospective"}
          hint="“Verified” means management has confirmed the relationship with supporting documents."
          options={[{ value: "prospective", label: "Prospective" }, { value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }, { value: "verified", label: "Verified by management" }]} />
      </div>
      <TextareaField label="Address" name="address" defaultValue={values.address} rows={2} />
      <TextareaField label="Agreement summary" name="agreement_summary" defaultValue={values.agreement_summary} rows={2} />
      <TextareaField label="Internal notes" name="notes" defaultValue={values.notes} rows={2} />
    </ActionModal>
  );
}
