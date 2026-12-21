import { Pencil, Plus, Split } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { TextareaField } from "@/components/ui/fields";
import { ConfirmAction } from "@/components/ui/interactive";
import { LinkTabs, toneFor } from "@/components/ui/list-tools";
import { Badge, Button, Card, CardHeader, EmptyState, PageHeader, Table, Td, Th, Tr } from "@/components/ui/primitives";
import { bdt, fmtDate, humanize, money } from "@/lib/format";
import { requirePermission } from "@/server/context";
import { employeesList, lookups, partnerOptions } from "@/server/queries/reference";
import { allocateSharedCost, createPurchaseOrder, saveShipment, voidCostAllocation } from "./actions";
import { AllocateCostModal, NewPOButton, ShipmentModal, type AllocationVehicle } from "./procurement-client";

export const metadata: Metadata = { title: "Procurement" };

export default async function ProcurementPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const ctx = await requirePermission("procurement.view");
  const canCosts = ctx.can("costs.view");
  const canAllocate = ctx.can("costs.manage");
  const requested = (await searchParams).tab ?? "orders";
  const tab = ["orders", "shipments", "costs"].includes(requested) && (requested !== "costs" || canCosts) ? requested : "orders";
  const data = await ctx.db(async (sql) => ({
    pos: await sql<{ id: string; po_no: string; status: string; supplier: string; currency: string; total: string | null; total_bdt: string | null;
      items: number; expected_delivery_date: string | null; responsible: string | null; created_at: Date }[]>`
      select po.id, po.po_no, po.status, p.name as supplier, po.currency, sum(i.unit_price) as total,
             round(sum(i.unit_price) * po.exchange_rate, 2) as total_bdt, count(i.id)::int as items,
             po.expected_delivery_date::text, e.full_name as responsible, po.created_at
      from public.purchase_orders po join public.partners p on p.id = po.supplier_id
      left join public.purchase_order_items i on i.purchase_order_id = po.id
      left join public.employees e on e.id = po.responsible_employee_id
      group by po.id, p.name, e.full_name order by po.created_at desc limit 100`,
    shipments: await sql<{ id: string; shipment_no: string; reference: string | null; vessel_name: string | null; voyage_no: string | null; container_no: string | null;
      shipping_line: string | null; departure_port: string | null; destination_port: string | null; departure_date: string | null; expected_arrival_date: string | null;
      actual_arrival_date: string | null; status: string; documents_status: string; clearance_status: string; notes: string | null;
      forwarder_partner_id: string | null; clearing_agent_id: string | null; vehicles: { id: string; stock_no: string; title: string; status: string }[]; delayed_days: number }[]>`
      select s.id, s.shipment_no, s.reference, s.vessel_name, s.voyage_no, s.container_no, s.shipping_line, s.departure_port, s.destination_port,
             s.departure_date::text, s.expected_arrival_date::text, s.actual_arrival_date::text, s.status, s.documents_status, s.clearance_status, s.notes,
             s.forwarder_partner_id, s.clearing_agent_id,
             coalesce((select json_agg(json_build_object('id', v.id, 'stock_no', v.stock_no, 'title', concat_ws(' ', v.model_year, b.name, m.name), 'status', vs.label))
                       from public.shipment_vehicles sv join public.vehicles v on v.id = sv.vehicle_id
                       join public.vehicle_brands b on b.id = v.brand_id join public.vehicle_models m on m.id = v.model_id
                       join public.vehicle_statuses vs on vs.code = v.status where sv.shipment_id = s.id), '[]') as vehicles,
             case when s.actual_arrival_date is null and s.expected_arrival_date < app.today() and s.status not in ('cancelled', 'delivered')
                  then app.today() - s.expected_arrival_date else 0 end as delayed_days
      from public.shipments s order by s.created_at desc limit 100`,
    unshipped: await sql<{ id: string; stock_no: string; title: string }[]>`
      select v.id, v.stock_no, concat_ws(' ', v.model_year, v.brand_name, v.model_name) as title from public.v_inventory v
      where v.status in ('ordered', 'in_transit', 'arrived', 'customs_clearance', 'sourcing')
        and not exists (select 1 from public.shipment_vehicles sv where sv.vehicle_id = v.id) order by v.stock_no`,
    suppliers: ctx.can("partners.view") ? await partnerOptions(sql, "vehicle_supplier") : [],
    partners: ctx.can("partners.view") ? await partnerOptions(sql) : [],
    employees: await employeesList(sql),
    allocations: canCosts ? await sql<{ id: string; created_at: Date; incurred_on: string | null; category: string; description: string | null;
      currency: string; total: string; total_bdt: string; is_estimate: boolean; partner: string | null; created_by: string | null;
      active: number; void_reason: string | null; lines: { vehicle_id: string; stock_no: string; amount: string; amount_bdt: string; status: string }[] }[]>`
      select c.allocation_group_id as id, min(c.created_at) as created_at, min(c.incurred_on)::text as incurred_on, l.label as category,
             min(c.description) as description, min(c.currency) as currency, sum(c.amount) as total, sum(c.amount_bdt) as total_bdt,
             bool_or(c.is_estimate) as is_estimate, min(p.name) as partner, min(e.full_name) as created_by,
             count(*) filter (where c.status = 'active')::int as active, max(c.void_reason) as void_reason,
             json_agg(json_build_object('vehicle_id', v.id, 'stock_no', v.stock_no, 'amount', c.amount, 'amount_bdt', c.amount_bdt, 'status', c.status)
                      order by v.stock_no) as lines
      from public.vehicle_costs c join public.vehicles v on v.id = c.vehicle_id
      join public.lookups l on l.category = 'cost_category' and l.code = c.category
      left join public.partners p on p.id = c.partner_id left join public.employees e on e.id = c.created_by
      where c.source_type = 'allocation' and c.allocation_group_id is not null
      group by c.allocation_group_id, l.label order by min(c.created_at) desc limit 100` : [],
    allocationVehicles: canAllocate ? await sql<{ id: string; stock_no: string; title: string; status_label: string; purchase_bdt: string | null }[]>`
      select v.id, v.stock_no, concat_ws(' ', v.model_year, v.brand_name, v.model_name, v.variant) as title, v.status_label,
             (select sum(c.amount_bdt) from public.vehicle_costs c
               where c.vehicle_id = v.id and c.category = 'purchase_price' and c.status = 'active') as purchase_bdt
      from public.v_inventory v where v.status_stage in ('pipeline', 'stock', 'committed') order by v.stock_no` : [],
    costCategories: canAllocate ? (await lookups(sql, ["cost_category"])).cost_category! : [],
  }));
  const partnerOpts = data.partners.map((p) => ({ value: p.id, label: p.name }));
  const unshippedOpts = data.unshipped.map((v) => ({ value: v.id, label: `${v.stock_no} · ${v.title}` }));
  const canManage = ctx.can("procurement.manage");
  const canVoid = ctx.can("costs.void");
  const allocationVehicles: AllocationVehicle[] = data.allocationVehicles.map((v) => ({
    id: v.id, stockNo: v.stock_no, title: v.title, status: v.status_label, purchaseBdt: v.purchase_bdt === null ? null : Number(v.purchase_bdt),
  }));
  const shareCost = (trigger: React.ReactNode, preselected?: string[], context?: string) => (
    <AllocateCostModal action={allocateSharedCost} trigger={trigger} vehicles={allocationVehicles} categories={data.costCategories}
      partners={partnerOpts} preselected={preselected} context={context} />
  );

  return (
    <div className="animate-fade-up">
      <PageHeader title="Procurement & imports"
        description="Supplier selection → purchase request → approval → order → payment → shipment → arrival → clearance → inspection → inventory. Every stage is traceable."
        actions={tab === "costs"
          ? canAllocate && shareCost(<Button variant="primary"><Split className="h-4 w-4" /> Share a cost</Button>)
          : canManage && (tab === "orders"
            ? <NewPOButton action={createPurchaseOrder} suppliers={data.suppliers.map((s) => ({ value: s.id, label: s.name }))} employees={data.employees.map((e) => ({ value: e.id, label: e.full_name }))} />
            : <ShipmentModal action={saveShipment.bind(null, null)} partners={partnerOpts} vehicles={unshippedOpts} trigger={<Button variant="primary"><Plus className="h-4 w-4" /> New shipment</Button>} />)} />
      <LinkTabs active={tab} tabs={[
        { key: "orders", label: "Purchase orders", href: "/procurement", count: data.pos.length },
        { key: "shipments", label: "Shipments & clearance", href: "/procurement?tab=shipments", count: data.shipments.filter((s) => !["delivered", "cancelled"].includes(s.status)).length },
        ...(canCosts ? [{ key: "costs", label: "Shared costs", href: "/procurement?tab=costs", count: data.allocations.filter((a) => a.active > 0).length }] : []),
      ]} />
      <div className="pt-5">
        {tab === "costs" ? (
          <Card>
            <CardHeader title="Shared cost allocations"
              description="Bills that cover several vehicles (container freight, clearing, transport) split into a cost line on each vehicle's ledger, so landed cost and profit stay complete." />
            {data.allocations.length === 0 ? (
              <EmptyState icon={<Split className="h-5 w-5" />} title="No shared costs yet"
                description={canAllocate ? "Use “Share a cost”, here or on a shipment, to split one bill across its vehicles." : "Allocations recorded by procurement or finance appear here."} />
            ) : (
              <Table>
                <thead><tr><Th>Date</Th><Th>Cost</Th><Th>Vehicles &amp; shares</Th><Th align="right">Total</Th><Th>Status</Th><Th /></tr></thead>
                <tbody>
                  {data.allocations.map((a) => (
                    <Tr key={a.id}>
                      <Td className="whitespace-nowrap text-xs">{fmtDate(a.incurred_on ?? a.created_at)}<span className="block text-ink-4">{a.created_by ?? "—"}</span></Td>
                      <Td className="max-w-[280px]">
                        <span className="block font-semibold text-ink">{a.category}{a.is_estimate && <Badge tone="warning" className="ml-2">Estimate</Badge>}</span>
                        <span className="block text-xs text-ink-3">{a.description}</span>
                        {a.partner && <span className="block text-xs text-ink-4">Paid to {a.partner}</span>}
                      </Td>
                      <Td>
                        <ul className="space-y-0.5 text-xs">
                          {a.lines.map((l) => (
                            <li key={l.vehicle_id} className={l.status === "void" ? "text-ink-4 line-through" : undefined}>
                              <Link href={`/inventory/${l.vehicle_id}`} className="font-mono text-gold-ink hover:underline">{l.stock_no}</Link>{" "}
                              <span className="tabular-nums">{money(l.amount, a.currency)}</span>
                            </li>
                          ))}
                        </ul>
                      </Td>
                      <Td align="right" className="whitespace-nowrap">{money(a.total, a.currency)}{a.currency !== "BDT" && <span className="block text-xs text-ink-4">{bdt(a.total_bdt)}</span>}</Td>
                      <Td>
                        {a.active === 0
                          ? <><Badge tone="muted">Void</Badge>{a.void_reason && <span className="mt-1 block max-w-[180px] text-xs text-ink-4">{a.void_reason}</span>}</>
                          : a.active < a.lines.length ? <Badge tone="warning">Partly void</Badge> : <Badge tone="success">Active</Badge>}
                      </Td>
                      <Td align="right">
                        {canVoid && a.active > 0 && (
                          <ConfirmAction action={voidCostAllocation.bind(null, a.id)} label="Void" variant="ghost" title="Void this allocation"
                            description="Every active line of this allocation is voided with your reason. The lines stay visible in each vehicle's cost history."
                            confirmLabel="Void allocation" confirmVariant="danger"
                            fields={<TextareaField label="Reason" name="reason" required rows={2} placeholder="e.g. Duplicate freight bill" />} />
                        )}
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        ) : tab === "orders" ? (
          <Card>
            {data.pos.length === 0 ? <EmptyState title="No purchase orders" /> : (
              <Table>
                <thead><tr><Th>PO</Th><Th>Supplier</Th><Th align="right">Vehicles</Th><Th align="right">Value</Th><Th>Status</Th><Th>Expected</Th><Th>Responsible</Th></tr></thead>
                <tbody>
                  {data.pos.map((po) => (
                    <Tr key={po.id}>
                      <Td className="font-mono text-xs"><Link href={`/procurement/purchase-orders/${po.id}`} className="font-semibold text-ink hover:underline">{po.po_no}</Link></Td>
                      <Td className="font-semibold text-ink">{po.supplier}</Td>
                      <Td align="right">{po.items}</Td>
                      <Td align="right">{po.total ? money(po.total, po.currency) : "—"}{po.currency !== "BDT" && po.total_bdt && <span className="block text-xs text-ink-4">{bdt(po.total_bdt)}</span>}</Td>
                      <Td><Badge tone={toneFor(po.status)}>{humanize(po.status)}</Badge></Td>
                      <Td>{fmtDate(po.expected_delivery_date)}</Td>
                      <Td>{po.responsible ?? "—"}</Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        ) : (
          <div className="space-y-4">
            {data.shipments.length === 0 && <Card><EmptyState title="No shipments" /></Card>}
            {data.shipments.map((s) => (
              <Card key={s.id}>
                <CardHeader
                  title={<span className="flex flex-wrap items-center gap-2">{s.shipment_no} <Badge tone={toneFor(s.status)}>{humanize(s.status)}</Badge>{s.delayed_days > 0 && <Badge tone="danger">{s.delayed_days} days late</Badge>}</span>}
                  description={`${s.vessel_name ?? "Vessel TBC"}${s.voyage_no ? ` · ${s.voyage_no}` : ""} · ${s.departure_port ?? "—"} → ${s.destination_port ?? "—"}${s.container_no ? ` · ${s.container_no}` : ""}`}
                  actions={(canManage || (canAllocate && s.vehicles.length >= 2)) && (
                    <div className="flex flex-wrap gap-2">
                      {canAllocate && s.vehicles.length >= 2 && shareCost(
                        <Button size="sm"><Split className="h-3.5 w-3.5" /> Share a cost</Button>,
                        s.vehicles.map((v) => v.id),
                        `Shipment ${s.shipment_no}${s.container_no ? ` · container ${s.container_no}` : ""}: its vehicles are preselected. Each gets a permanent cost line; void the allocation to correct it.`,
                      )}
                      {canManage && (
                        <ShipmentModal action={saveShipment.bind(null, s.id)} partners={partnerOpts} vehicles={unshippedOpts}
                          values={Object.fromEntries(Object.entries(s).filter(([k]) => k !== "vehicles").map(([k, v]) => [k, v === null ? "" : String(v)]))}
                          trigger={<Button size="sm"><Pencil className="h-3.5 w-3.5" /> Update</Button>} />
                      )}
                    </div>
                  )}
                />
                <div className="grid gap-4 px-5 py-4 sm:grid-cols-4">
                  <div><p className="text-[11px] font-semibold uppercase tracking-wider text-ink-4">Departed</p><p className="text-sm text-ink">{fmtDate(s.departure_date)}</p></div>
                  <div><p className="text-[11px] font-semibold uppercase tracking-wider text-ink-4">ETA</p><p className="text-sm text-ink">{fmtDate(s.expected_arrival_date)}</p></div>
                  <div><p className="text-[11px] font-semibold uppercase tracking-wider text-ink-4">Arrived</p><p className="text-sm text-ink">{fmtDate(s.actual_arrival_date)}</p></div>
                  <div><p className="text-[11px] font-semibold uppercase tracking-wider text-ink-4">Docs / customs</p><p className="text-sm text-ink">{humanize(s.documents_status)} · {humanize(s.clearance_status)}</p></div>
                </div>
                <div className="flex flex-wrap gap-2 border-t border-line px-5 py-3">
                  {s.vehicles.length === 0 ? <span className="text-[13px] text-ink-3">No vehicles assigned</span> : s.vehicles.map((v) => (
                    <Link key={v.id} href={`/inventory/${v.id}`} className="rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-[13px] hover:border-line-strong">
                      <span className="font-mono text-xs text-ink-3">{v.stock_no}</span> <span className="font-semibold text-ink">{v.title}</span> <span className="text-xs text-ink-3">· {v.status}</span>
                    </Link>
                  ))}
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
