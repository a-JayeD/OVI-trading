import { Pencil } from "lucide-react";
import type { Metadata } from "next";
import { Checkbox, TextareaField, TextField } from "@/components/ui/fields";
import { ActionForm, ActionModal, SubmitButton } from "@/components/ui/interactive";
import { FilterSelect, LinkTabs } from "@/components/ui/list-tools";
import { Badge, Button, buttonClass, Card, CardBody, CardHeader, Notice, PageHeader, Table, Td, Th, Tr } from "@/components/ui/primitives";
import { fmtDateTime, humanize } from "@/lib/format";
import { requirePermission } from "@/server/context";
import { addLookup, renameItem, toggleLookup, updateCompany, updatePolicies } from "./actions";

export const metadata: Metadata = { title: "Settings" };

const CATEGORIES = ["lead_source", "lead_loss_reason", "vehicle_condition", "body_type", "fuel_type", "transmission", "drivetrain", "cost_category",
  "expense_category", "payment_method", "partner_type", "document_category", "communication_channel"];

function RenameButton({ action, label, order }: { action: Parameters<typeof ActionModal>[0]["action"]; label: string; order?: number }) {
  return (
    <ActionModal trigger={<Button size="sm" variant="ghost"><Pencil className="h-3.5 w-3.5" /></Button>} title="Edit label" action={action} size="sm">
      <TextField label="Label" name="label" required defaultValue={label} />
      <TextField label="Sort order" name="sort_order" type="number" defaultValue={order ?? ""} />
    </ActionModal>
  );
}

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string; category?: string }> }) {
  const ctx = await requirePermission("settings.manage");
  const sp = await searchParams;
  const tab = sp.tab ?? "company";
  const category = CATEGORIES.includes(sp.category ?? "") ? sp.category! : "lead_source";
  const data = await ctx.db(async (sql) => ({
    company: (await sql<Record<string, unknown>[]>`select * from public.company_settings where id`)[0]!,
    policy: (await sql<Record<string, unknown>[]>`select p.*, e.full_name as reviewed_by_name from public.business_policies p left join public.employees e on e.id = p.reviewed_by where p.id`)[0]!,
    lookups: await sql<{ code: string; label: string; sort_order: number; is_active: boolean; is_system: boolean }[]>`
      select code, label, sort_order, is_active, is_system from public.lookups where category = ${category} order by sort_order, label`,
    statuses: await sql<{ code: string; label: string; stage: string; sort_order: number; is_sellable: boolean; workflow_only: boolean }[]>`
      select code, label, stage, sort_order, is_sellable, workflow_only from public.vehicle_statuses order by sort_order`,
    transitions: await sql<{ from_status: string; to_status: string }[]>`select from_status, to_status from public.vehicle_status_transitions`,
    stages: await sql<{ code: string; label: string; sort_order: number; outcome: string; probability: number }[]>`select code, label, sort_order, outcome, probability from public.lead_stages order by sort_order`,
  }));
  const c = data.company;
  const p = data.policy;
  const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));

  return (
    <div className="animate-fade-up">
      <PageHeader title="Settings" description="Company profile, operating policies and configurable lists. Every change is recorded in the audit history." />
      <LinkTabs active={tab} tabs={[
        { key: "company", label: "Company & branding", href: "/settings" },
        { key: "policies", label: "Business policies", href: "/settings?tab=policies" },
        { key: "lists", label: "Configurable lists", href: "/settings?tab=lists" },
        { key: "lifecycle", label: "Lifecycle & pipeline", href: "/settings?tab=lifecycle" },
      ]} />
      <div className="pt-5">
        {tab === "company" && (
          <Card>
            <CardHeader title="Company profile & branding" description="Used on the login screen, quotations, receipts and the website integration." />
            <CardBody>
              {!c.details_verified && (
                <Notice tone="warning" className="mb-5" title="Not yet verified by management">
                  These details were taken from public listings. Confirm each one before production use, then tick “Verified by management”.
                </Notice>
              )}
              <ActionForm action={updateCompany} className="grid gap-4 sm:grid-cols-2">
                <TextField label="Company name" name="company_name" required defaultValue={s(c.company_name)} />
                <TextField label="Legal name" name="legal_name" defaultValue={s(c.legal_name)} />
                <TextField label="Parent company / concern of" name="parent_company" defaultValue={s(c.parent_company)} />
                <TextField label="Slogan" name="company_slogan" defaultValue={s(c.company_slogan)} />
                <TextField label="Product name" name="product_name" required defaultValue={s(c.product_name)} />
                <TextField label="Product tagline" name="product_tagline" defaultValue={s(c.product_tagline)} />
                <TextField label="Phone" name="phone" defaultValue={s(c.phone)} />
                <TextField label="WhatsApp number" name="whatsapp_number" defaultValue={s(c.whatsapp_number)} />
                <TextField label="Email" name="email" defaultValue={s(c.email)} />
                <TextField label="Website" name="website" defaultValue={s(c.website)} />
                <TextareaField label="Address" name="address" defaultValue={s(c.address)} rows={2} />
                <TextareaField label="Opening hours" name="opening_hours" defaultValue={s(c.opening_hours)} rows={2} />
                <TextareaField label="Default quotation terms" name="quotation_terms" defaultValue={s(c.quotation_terms)} rows={5} className="sm:col-span-2" />
                <div className="flex flex-col gap-3 sm:col-span-2 sm:flex-row sm:items-center sm:justify-between">
                  <Checkbox name="details_verified" label="Verified by management" hint={c.details_verified_at ? `Verified ${fmtDateTime(c.details_verified_at as Date)}` : "Confirms the details above are accurate"} defaultChecked={Boolean(c.details_verified)} />
                  <SubmitButton>Save company profile</SubmitButton>
                </div>
              </ActionForm>
            </CardBody>
          </Card>
        )}

        {tab === "policies" && (
          <Card>
            <CardHeader title="Business policies" description="Conservative defaults until management confirms the actual policies. Tax, VAT and duty rates are deliberately not configured here — they must come from the company's accountant." />
            <CardBody>
              {!p.reviewed_at ? (
                <Notice tone="warning" className="mb-5" title="Policies not yet reviewed">These values are system defaults or demo settings. Review them with management, then tick “Mark as reviewed”.</Notice>
              ) : <Notice tone="success" className="mb-5">Reviewed {fmtDateTime(p.reviewed_at as Date)} by {s(p.reviewed_by_name)}.</Notice>}
              <ActionForm action={updatePolicies} className="space-y-6">
                <fieldset className="grid gap-4 sm:grid-cols-3">
                  <legend className="mb-2 text-[13px] font-bold text-ink">Quotations & discounts</legend>
                  <TextField label="Quotation validity (days)" name="quotation_validity_days" type="number" min={1} defaultValue={s(p.quotation_validity_days)} />
                  <TextField label="Discount auto-approved up to (%)" name="discount_auto_approve_pct" type="number" step="0.01" min={0} max={100} defaultValue={s(p.discount_auto_approve_pct)} hint="0 = every discount needs approval" />
                  <TextField label="Managers may approve up to (%)" name="discount_manager_limit_pct" type="number" step="0.01" min={0} max={100} defaultValue={s(p.discount_manager_limit_pct)} hint="Above this, only holders of “Approve any discount”" />
                </fieldset>
                <fieldset className="grid gap-4 sm:grid-cols-3">
                  <legend className="mb-2 text-[13px] font-bold text-ink">Reservations, payments & delivery</legend>
                  <TextField label="Default reservation period (days)" name="reservation_default_days" type="number" min={1} defaultValue={s(p.reservation_default_days)} />
                  <TextField label="Minimum booking amount (% of list price)" name="reservation_min_deposit_pct" type="number" step="0.01" min={0} max={100} defaultValue={s(p.reservation_min_deposit_pct)} hint="Leave empty for no minimum" />
                  <TextField label="Default payment due (days after sale)" name="payment_due_days_default" type="number" min={0} defaultValue={s(p.payment_due_days_default)} />
                  <Checkbox name="reservation_requires_approval" label="Reservations need manager approval" defaultChecked={Boolean(p.reservation_requires_approval)} />
                  <Checkbox name="allow_delivery_with_balance" label="Allow delivery with an outstanding balance" hint="Still requires a special permission and a reason" defaultChecked={Boolean(p.allow_delivery_with_balance)} />
                </fieldset>
                <fieldset className="grid gap-4 sm:grid-cols-3">
                  <legend className="mb-2 text-[13px] font-bold text-ink">Expenses & inventory alerts</legend>
                  <TextField label="Expenses auto-approved up to (BDT)" name="expense_approval_threshold" type="number" min={0} defaultValue={s(p.expense_approval_threshold)} hint="0 = every expense needs approval" />
                  <TextField label="Ageing alert after (days in stock)" name="inventory_ageing_alert_days" type="number" min={1} defaultValue={s(p.inventory_ageing_alert_days)} />
                  <TextField label="“No attention” alert after (days)" name="inventory_attention_days" type="number" min={1} defaultValue={s(p.inventory_attention_days)} />
                </fieldset>
                <fieldset className="grid gap-4 sm:grid-cols-3">
                  <legend className="mb-2 text-[13px] font-bold text-ink">Public website catalogue</legend>
                  <Checkbox name="website_show_reserved" label="Show reserved vehicles (as “Reserved”)" defaultChecked={Boolean(p.website_show_reserved)} />
                  <Checkbox name="website_show_sold" label="Show sold vehicles (as “Sold”)" defaultChecked={Boolean(p.website_show_sold)} />
                </fieldset>
                <div className="flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <Checkbox name="mark_reviewed" label="Mark as reviewed by management" />
                  <SubmitButton>Save policies</SubmitButton>
                </div>
              </ActionForm>
            </CardBody>
          </Card>
        )}

        {tab === "lists" && (
          <Card>
            <CardHeader title="Configurable lists" description="Values are deactivated rather than deleted, so historical records always resolve."
              actions={
                <form method="get" className="flex gap-2">
                  <input type="hidden" name="tab" value="lists" />
                  <FilterSelect name="category" value={category} placeholder="Choose list" options={CATEGORIES.map((c) => ({ value: c, label: humanize(c) }))} />
                  <button className={buttonClass("secondary", "sm", "h-9")}>Open</button>
                </form>
              } />
            <Table>
              <thead><tr><Th>Label</Th><Th>Code</Th><Th align="right">Order</Th><Th>Status</Th><Th /></tr></thead>
              <tbody>
                {data.lookups.map((l) => (
                  <Tr key={l.code}>
                    <Td className="font-semibold text-ink">{l.label}</Td>
                    <Td className="font-mono text-xs">{l.code}</Td>
                    <Td align="right">{l.sort_order}</Td>
                    <Td>{l.is_active ? <Badge tone="success">Active</Badge> : <Badge tone="muted">Inactive</Badge>}{l.is_system && <Badge tone="neutral" className="ml-1">System</Badge>}</Td>
                    <Td>
                      <div className="flex justify-end gap-1">
                        <RenameButton action={renameItem.bind(null, "lookup", l.code, category)} label={l.label} order={l.sort_order} />
                        <form action={toggleLookup.bind(null, category, l.code)}><Button type="submit" size="sm" variant="ghost">{l.is_active ? "Deactivate" : "Activate"}</Button></form>
                      </div>
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            <CardBody className="border-t border-line">
              <ActionForm action={addLookup.bind(null, category)} resetOnSuccess className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <TextField label={`New ${humanize(category).toLowerCase()} value`} name="label" required className="flex-1" />
                <TextField label="Order" name="sort_order" type="number" className="sm:w-28" />
                <SubmitButton variant="secondary">Add value</SubmitButton>
              </ActionForm>
            </CardBody>
          </Card>
        )}

        {tab === "lifecycle" && (
          <div className="grid gap-6 xl:grid-cols-2">
            <Card>
              <CardHeader title="Vehicle status lifecycle" description="Reserved, Sold and Delivered are controlled by the sales workflow and cannot be set manually." />
              <Table>
                <thead><tr><Th>Status</Th><Th>Stage</Th><Th>Can move to</Th><Th /></tr></thead>
                <tbody>
                  {data.statuses.map((st) => (
                    <Tr key={st.code}>
                      <Td className="font-semibold text-ink">{st.label}{st.is_sellable && <Badge tone="success" className="ml-2">Sellable</Badge>}{st.workflow_only && <Badge tone="accent" className="ml-2">Workflow</Badge>}</Td>
                      <Td>{humanize(st.stage)}</Td>
                      <Td className="text-xs">{data.transitions.filter((t) => t.from_status === st.code).map((t) => data.statuses.find((x) => x.code === t.to_status)?.label).join(", ") || "—"}</Td>
                      <Td><RenameButton action={renameItem.bind(null, "status", st.code, null)} label={st.label} order={st.sort_order} /></Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </Card>
            <Card>
              <CardHeader title="Sales pipeline stages" description="“Won” is set only when a sale is completed; “Lost” requires a reason." />
              <Table>
                <thead><tr><Th>Stage</Th><Th>Outcome</Th><Th align="right">Probability</Th><Th /></tr></thead>
                <tbody>
                  {data.stages.map((st) => (
                    <Tr key={st.code}>
                      <Td className="font-semibold text-ink">{st.label}</Td>
                      <Td><Badge tone={st.outcome === "won" ? "success" : st.outcome === "lost" ? "danger" : "info"}>{st.outcome}</Badge></Td>
                      <Td align="right">{st.probability}%</Td>
                      <Td><RenameButton action={renameItem.bind(null, "stage", st.code, null)} label={st.label} order={st.sort_order} /></Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}
