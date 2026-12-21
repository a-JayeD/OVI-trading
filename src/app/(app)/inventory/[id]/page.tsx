import { ArrowLeft, BookmarkPlus, FileText, Pencil, QrCode } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { DocumentPanel } from "@/components/documents/document-panel";
import { LinkTabs, toneFor } from "@/components/ui/list-tools";
import { Badge, Card, CardBody, CardHeader, DataList, EmptyState, LinkButton, Notice, Table, Td, Th, Tr } from "@/components/ui/primitives";
import { VehiclePlaceholder } from "@/components/vehicles/vehicle-visual";
import { bdt, bdtCompact, fmtDate, fmtDateTime, humanize, money, num, pct } from "@/lib/format";
import { requirePermission } from "@/server/context";
import { env } from "@/server/env";
import {
  getVehicle, recordDocuments, vehicleAcquisition, vehicleCosts, vehicleDeals, vehicleHistory, vehicleImages, vehicleTransitions,
} from "@/server/queries/inventory";
import { lookupLabels, lookups, partnerOptions } from "@/server/queries/reference";
import { addVehicleCost, changeVehicleStatus, imageFormAction, updateListing, uploadVehicleImages, voidVehicleCost } from "../actions";
import { AddCostButton, Gallery, ImageUploader, ListingButton, StatusChangeButton, VoidCostButton } from "./vehicle-client";

export const metadata: Metadata = { title: "Vehicle" };

type V = Record<string, unknown> & {
  id: string; stock_no: string; brand_name: string; model_name: string; variant: string | null; model_year: number | null;
  status: string; status_label: string; status_tone: string; status_stage: string; is_sellable: boolean; listed_price: string | null;
  price_on_request: boolean; is_public: boolean; public_title: string | null; public_description: string | null; body_type: string | null;
  features: string[]; days_in_stock: number | null; received_at: Date | null; specifications: Record<string, string>;
};

export default async function VehiclePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const ctx = await requirePermission("inventory.view");
  const { id } = await params;
  const tab = (await searchParams).tab ?? "overview";

  const data = await ctx.db(async (sql) => {
    const v = (await getVehicle(sql, id)) as V | null;
    if (!v) return null;
    return {
      v,
      history: await vehicleHistory(sql, id),
      transitions: ctx.can("inventory.change_status") ? await vehicleTransitions(sql, v.status) : [],
      images: await vehicleImages(sql, id),
      costs: ctx.can("costs.view") ? await vehicleCosts(sql, id) : null,
      acq: await vehicleAcquisition(sql, id),
      docs: await recordDocuments(sql, "vehicle_id", id),
      deals: await vehicleDeals(sql, id),
      labels: await lookupLabels(sql),
      lk: await lookups(sql, ["cost_category", "document_category"]),
      partners: ctx.can("partners.view") ? await partnerOptions(sql) : [],
    };
  });
  if (!data) notFound();
  const { v, costs } = data;
  const L = (cat: string, code: unknown) => (code ? (data.labels[`${cat}:${code}`] ?? String(code)) : "—");
  const title = `${v.model_year ?? ""} ${v.brand_name} ${v.model_name}`.trim();
  const appUrl = env().APP_URL ?? "http://localhost:3000";
  const qr = await QRCode.toString(`${appUrl}/inventory/${v.id}`, { type: "svg", margin: 0, color: { dark: "#111315", light: "#00000000" } });
  const projected = costs?.summary?.projected_cost ? Number(costs.summary.projected_cost) : null;
  const margin = projected !== null && v.listed_price ? Number(v.listed_price) - projected : null;
  const closed = v.status_stage === "closed";

  const tabs = [
    { key: "overview", label: "Overview", href: `/inventory/${id}` },
    ...(costs ? [{ key: "costs", label: "Costs", href: `/inventory/${id}?tab=costs`, count: costs.lines.filter((l) => l.status === "active").length }] : []),
    ...(ctx.can("procurement.view") ? [{ key: "acquisition", label: "Acquisition & import", href: `/inventory/${id}?tab=acquisition` }] : []),
    { key: "deals", label: "Enquiries & deals", href: `/inventory/${id}?tab=deals`, count: data.deals.leads.length + data.deals.quotes.length },
    { key: "documents", label: "Documents", href: `/inventory/${id}?tab=documents`, count: data.docs.length },
    { key: "history", label: "History", href: `/inventory/${id}?tab=history`, count: data.history.length },
  ];

  return (
    <div className="animate-fade-up">
      <Link href="/inventory" className="mb-4 inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink-3 hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> All vehicles
      </Link>

      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={v.status_tone} dot>{v.status_label}</Badge>
            {v.is_public ? <Badge tone="success">On website</Badge> : <Badge tone="muted">Not on website</Badge>}
            <span className="font-mono text-xs text-ink-3">{v.stock_no}</span>
          </div>
          <p className="mt-3 text-xs font-bold uppercase tracking-[0.16em] text-gold-ink">{v.brand_name}</p>
          <h1 className="text-[28px] font-bold tracking-tight text-ink">{v.model_year} {v.model_name}</h1>
          <p className="text-[15px] text-ink-3">{v.variant ?? ""}{v.exterior_color ? ` · ${v.exterior_color}` : ""}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <StatusChangeButton
            action={changeVehicleStatus.bind(null, id)}
            current={v.status_label}
            options={data.transitions.map((t) => ({ value: t.code, label: t.label }))}
          />
          {(ctx.can("inventory.pricing") || ctx.can("inventory.publish")) && (
            <ListingButton
              action={updateListing.bind(null, id)}
              canPrice={ctx.can("inventory.pricing")}
              canPublish={ctx.can("inventory.publish")}
              values={{ listed_price: v.listed_price, price_on_request: v.price_on_request, is_public: v.is_public, public_title: v.public_title, public_description: v.public_description }}
            />
          )}
          {ctx.can("inventory.edit") && (
            <LinkButton href={`/inventory/${id}/edit`}><Pencil className="h-4 w-4" /> Edit</LinkButton>
          )}
          {!closed && ctx.can("sales.quotations.manage") && (
            <LinkButton href={`/sales/quotations/new?vehicle=${id}`}><FileText className="h-4 w-4" /> Quotation</LinkButton>
          )}
          {v.is_sellable && ctx.can("sales.reservations.manage") && (
            <LinkButton href={`/sales/reservations/new?vehicle=${id}`} variant="primary"><BookmarkPlus className="h-4 w-4" /> Reserve</LinkButton>
          )}
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-6">
          <Card className="p-4">
            {data.images.length > 0 ? (
              <Gallery
                images={data.images}
                alt={title}
                manage={ctx.can("inventory.images")}
                actions={Object.fromEntries(data.images.map((img) => [img.id, {
                  primary: imageFormAction.bind(null, id, img.id, "primary"),
                  remove: imageFormAction.bind(null, id, img.id, "remove"),
                  togglePublic: imageFormAction.bind(null, id, img.id, "toggle_public"),
                }]))}
              />
            ) : (
              <VehiclePlaceholder body={v.body_type} className="aspect-[16/9] rounded-xl" label="No photographs uploaded yet" />
            )}
            {ctx.can("inventory.images") && <ImageUploader action={uploadVehicleImages.bind(null, id)} />}
          </Card>

          <div>
            <LinkTabs tabs={tabs} active={tab} />
            <div className="pt-5">
              {tab === "overview" && (
                <div className="space-y-6">
                  <Card>
                    <CardHeader title="Identification" />
                    <CardBody>
                      <DataList columns={3} items={[
                        ["Stock no.", <span key="s" className="font-mono">{v.stock_no}</span>],
                        ["Chassis no.", <span key="c" className="font-mono">{String(v.chassis_no ?? "—")}</span>],
                        ["VIN", <span key="v" className="font-mono">{String(v.vin ?? "—")}</span>],
                        ["Engine no.", String(v.engine_no ?? "—")],
                        ["Registration no.", String(v.registration_no ?? "—")],
                        ["Model / manufacture year", `${v.model_year ?? "—"} / ${v.manufacture_year ?? "—"}`],
                        ["Origin country", String(v.origin_country ?? "—")],
                        ["Import source", String(v.import_source ?? "—")],
                        ["Location", String(v.branch_name ?? "—")],
                      ]} />
                    </CardBody>
                  </Card>
                  <Card>
                    <CardHeader title="Specifications" />
                    <CardBody>
                      <DataList columns={3} items={[
                        ["Body type", L("body_type", v.body_type)],
                        ["Fuel", L("fuel_type", v.fuel_type)],
                        ["Transmission", L("transmission", v.transmission)],
                        ["Drivetrain", L("drivetrain", v.drivetrain)],
                        ["Engine", v.engine_cc ? `${num(v.engine_cc as number)} cc` : "—"],
                        ["Configuration", String(v.engine_config ?? "—")],
                        ["Mileage", v.mileage_km !== null ? `${num(v.mileage_km as number)} km` : "—"],
                        ["Seats", String(v.seats ?? "—")],
                        ["Colours (ext. / int.)", `${v.exterior_color ?? "—"} / ${v.interior_color ?? "—"}`],
                        ...Object.entries(v.specifications ?? {}).map(([k, val]) => [k, String(val)] as [string, string]),
                      ]} />
                      {v.features.length > 0 && (
                        <div className="mt-5 border-t border-line pt-4">
                          <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-4">Features</p>
                          <div className="flex flex-wrap gap-1.5">
                            {v.features.map((f) => <span key={f} className="rounded-full border border-line bg-surface-2 px-2.5 py-1 text-xs text-ink-2">{f}</span>)}
                          </div>
                        </div>
                      )}
                    </CardBody>
                  </Card>
                  <Card>
                    <CardHeader title="Condition & inspection" />
                    <CardBody>
                      <DataList columns={2} items={[
                        ["Classification", L("vehicle_condition", v.condition)],
                        ["Auction grade", String(v.auction_grade ?? "—")],
                        ["Mechanical", String(v.mechanical_condition ?? "—")],
                        ["Exterior", String(v.exterior_condition ?? "—")],
                        ["Interior", String(v.interior_condition ?? "—")],
                        ["Test drives", v.test_drive_allowed ? "Allowed" : "Not offered for this vehicle"],
                      ]} />
                      {Boolean(v.inspection_notes) && <p className="mt-4 rounded-lg bg-surface-2 p-3 text-[13px] text-ink-2">{String(v.inspection_notes)}</p>}
                    </CardBody>
                  </Card>
                  {Boolean(v.internal_notes) && (
                    <Notice tone="neutral" title="Internal notes (never shown publicly)">{String(v.internal_notes)}</Notice>
                  )}
                </div>
              )}

              {tab === "costs" && costs && (
                <Card>
                  <CardHeader
                    title="Landed cost ledger"
                    description="Append-only. Foreign-currency lines keep the exchange rate used at the time."
                    actions={ctx.can("costs.manage") && (
                      <AddCostButton action={addVehicleCost.bind(null, id)} categories={data.lk.cost_category!} partners={data.partners.map((p) => ({ value: p.id, label: p.name }))} />
                    )}
                  />
                  {costs.lines.length === 0 ? (
                    <EmptyState title="No costs recorded" description="Purchase price is added automatically when a purchase order is approved." />
                  ) : (
                    <Table>
                      <thead>
                        <tr><Th>Category</Th><Th>Description</Th><Th align="right">Amount</Th><Th align="right">Rate</Th><Th align="right">BDT</Th><Th>Date</Th><Th /></tr>
                      </thead>
                      <tbody>
                        {costs.lines.map((c) => (
                          <Tr key={c.id} className={c.status === "void" ? "opacity-55" : undefined}>
                            <Td>
                              <span className="whitespace-nowrap font-semibold text-ink">{c.category_label}</span>
                              <span className="mt-0.5 flex gap-1">
                                {c.is_estimate && <Badge tone="warning">Estimate</Badge>}
                                {c.status === "void" && <Badge tone="muted">Void</Badge>}
                                {c.source_type !== "manual" && <Badge tone="neutral">{humanize(c.source_type)}</Badge>}
                              </span>
                            </Td>
                            <Td className="max-w-[260px]">
                              <span className="block truncate">{c.description ?? c.partner ?? "—"}</span>
                              {c.status === "void" && <span className="block text-xs text-[var(--tone-danger)]">Voided: {c.void_reason}</span>}
                            </Td>
                            <Td align="right">{money(c.amount, c.currency)}</Td>
                            <Td align="right" className="text-xs">{c.currency === "BDT" ? "—" : Number(c.exchange_rate).toString()}</Td>
                            <Td align="right" className="font-semibold text-ink">{bdt(c.amount_bdt)}</Td>
                            <Td className="whitespace-nowrap text-xs">{fmtDate(c.incurred_on)}</Td>
                            <Td>
                              {c.status === "active" && (
                                <div className="flex justify-end gap-1">
                                  {ctx.can("costs.manage") && (
                                    <AddCostButton action={addVehicleCost.bind(null, id)} categories={data.lk.cost_category!} partners={data.partners.map((p) => ({ value: p.id, label: p.name }))}
                                      replaces={{ id: c.id, label: `${c.category_label} ${money(c.amount, c.currency)}` }} />
                                  )}
                                  {ctx.can("costs.void") && <VoidCostButton action={voidVehicleCost.bind(null, id, c.id)} />}
                                </div>
                              )}
                            </Td>
                          </Tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="bg-surface-2 text-[13px]">
                          <td colSpan={4} className="px-4 py-3 text-right font-semibold text-ink-2">Recorded landed cost</td>
                          <td className="tabular px-4 py-3 text-right font-bold text-ink">{bdt(costs.summary?.recorded_cost ?? 0)}</td>
                          <td colSpan={2} className="px-4 py-3 text-xs text-ink-3">
                            {Number(costs.summary?.estimated_cost ?? 0) > 0 && `+ ${bdt(costs.summary?.estimated_cost)} estimated`}
                          </td>
                        </tr>
                      </tfoot>
                    </Table>
                  )}
                </Card>
              )}

              {tab === "acquisition" && (
                <div className="grid gap-6 lg:grid-cols-2">
                  <Card>
                    <CardHeader title="Acquisition" />
                    <CardBody>
                      {data.acq.acquisition ? (
                        <DataList columns={1} items={[
                          ["Supplier", String(data.acq.acquisition.supplier_name ?? "—")],
                          ["Purchase date", fmtDate(data.acq.acquisition.purchase_date as string)],
                          ["Supplier reference", String(data.acq.acquisition.purchase_reference ?? "—")],
                          ["Auction", `${data.acq.acquisition.auction_house ?? "—"}${data.acq.acquisition.auction_lot_no ? ` · Lot ${data.acq.acquisition.auction_lot_no}` : ""}`],
                          ["Purchase order", data.acq.acquisition.po_id
                            ? <Link key="po" href={`/procurement/purchase-orders/${data.acq.acquisition.po_id}`} className="font-semibold text-gold-ink hover:underline">{String(data.acq.acquisition.po_no)} · {humanize(data.acq.acquisition.po_status as string)}</Link>
                            : "—"],
                        ]} />
                      ) : <p className="text-[13px] text-ink-3">No acquisition details recorded.</p>}
                    </CardBody>
                  </Card>
                  <Card>
                    <CardHeader title="Shipment & clearance" description="Updated manually — no carrier or customs API is connected" />
                    <CardBody>
                      {data.acq.shipment ? (
                        <DataList columns={1} items={[
                          ["Shipment", `${data.acq.shipment.shipment_no} · ${humanize(data.acq.shipment.status as string)}`],
                          ["Vessel / voyage", `${data.acq.shipment.vessel_name ?? "—"} ${data.acq.shipment.voyage_no ?? ""}`],
                          ["Container", String(data.acq.shipment.container_no ?? "—")],
                          ["Route", `${data.acq.shipment.departure_port ?? "—"} → ${data.acq.shipment.destination_port ?? "—"}`],
                          ["Departure / ETA", `${fmtDate(data.acq.shipment.departure_date as string)} → ${fmtDate(data.acq.shipment.expected_arrival_date as string)}`],
                          ["Actual arrival", fmtDate(data.acq.shipment.actual_arrival_date as string)],
                          ["Documents / clearance", `${humanize(data.acq.shipment.documents_status as string)} · ${humanize(data.acq.shipment.clearance_status as string)}`],
                        ]} />
                      ) : <p className="text-[13px] text-ink-3">Not assigned to a shipment.</p>}
                    </CardBody>
                  </Card>
                </div>
              )}

              {tab === "deals" && (
                <div className="space-y-6">
                  <Card>
                    <CardHeader title="Enquiries" description="Leads interested in this vehicle" />
                    {data.deals.leads.length === 0 ? <EmptyState title="No enquiries yet" /> : (
                      <Table><thead><tr><Th>Lead</Th><Th>Customer</Th><Th>Stage</Th><Th>Assigned</Th><Th>Created</Th></tr></thead>
                        <tbody>{data.deals.leads.map((l) => (
                          <Tr key={l.id}><Td><Link href={`/crm/leads/${l.id}`} className="font-semibold text-ink hover:underline">{l.lead_no}</Link></Td>
                            <Td>{l.customer}</Td><Td>{l.stage}</Td><Td>{l.assigned ?? "Unassigned"}</Td><Td>{fmtDate(l.created_at)}</Td></Tr>
                        ))}</tbody></Table>
                    )}
                  </Card>
                  <Card>
                    <CardHeader title="Quotations, reservations & sales" />
                    <CardBody className="space-y-2">
                      {data.deals.quotes.map((q) => (
                        <Link key={q.id} href={`/sales/quotations/${q.id}`} className="flex items-center justify-between rounded-lg px-3 py-2 hover:bg-surface-2">
                          <span className="text-[13px]"><span className="font-semibold text-ink">{q.quotation_no} rev {q.revision}</span> · {q.customer}</span>
                          <span className="flex items-center gap-2"><span className="tabular text-[13px] text-ink-2">{bdt(q.total_amount)}</span><Badge tone={toneFor(q.status)}>{humanize(q.status)}</Badge></span>
                        </Link>
                      ))}
                      {data.deals.reservations.map((r) => (
                        <Link key={r.id} href={`/sales/reservations/${r.id}`} className="flex items-center justify-between rounded-lg px-3 py-2 hover:bg-surface-2">
                          <span className="text-[13px]"><span className="font-semibold text-ink">{r.reservation_no}</span> · {r.customer} · expires {fmtDateTime(r.expires_at)}</span>
                          <Badge tone={toneFor(r.status)}>{humanize(r.status)}</Badge>
                        </Link>
                      ))}
                      {data.deals.sales.map((s) => (
                        <Link key={s.id} href={`/sales/deals/${s.id}`} className="flex items-center justify-between rounded-lg px-3 py-2 hover:bg-surface-2">
                          <span className="text-[13px]"><span className="font-semibold text-ink">{s.sale_no}</span> · {s.customer} · {fmtDate(s.sale_date)}</span>
                          <span className="flex items-center gap-2"><span className="tabular text-[13px] text-ink-2">{bdt(s.total_amount)}</span><Badge tone={toneFor(s.status)}>{humanize(s.status)}</Badge></span>
                        </Link>
                      ))}
                      {data.deals.quotes.length + data.deals.reservations.length + data.deals.sales.length === 0 && (
                        <p className="py-4 text-center text-[13px] text-ink-3">No quotations, reservations or sales yet.</p>
                      )}
                    </CardBody>
                  </Card>
                </div>
              )}

              {tab === "documents" && (
                <DocumentPanel docs={data.docs} canUpload={ctx.can("documents.upload")} linkColumn="vehicle_id" linkId={id}
                  categories={data.lk.document_category!} revalidate={`/inventory/${id}`} canConfidential={ctx.can("documents.confidential")} />
              )}

              {tab === "history" && (
                <Card>
                  <CardHeader title="Status history" description="Every transition with the responsible employee — permanent record" />
                  <CardBody>
                    <ol className="relative ml-2 border-l border-line">
                      {data.history.map((h) => (
                        <li key={h.id} className="mb-5 ml-5 last:mb-0">
                          <span className="absolute -left-[6px] mt-1.5 h-3 w-3 rounded-full ring-4 ring-[var(--surface)]" style={{ background: `var(--tone-${h.to_tone})` }} />
                          <p className="text-[13px] font-semibold text-ink">
                            {h.from_label ? <>{h.from_label} → </> : null}{h.to_label}
                            <span className="ml-2 text-xs font-normal text-ink-4">{humanize(h.source)}</span>
                          </p>
                          <p className="text-xs text-ink-3">{fmtDateTime(h.changed_at)} · {h.changed_by ?? "System"}</p>
                          {h.remarks && <p className="mt-1 text-[13px] text-ink-2">{h.remarks}</p>}
                        </li>
                      ))}
                    </ol>
                  </CardBody>
                </Card>
              )}
            </div>
          </div>
        </div>

        {/* Side column */}
        <aside className="space-y-4">
          <Card>
            <CardBody className="space-y-4">
              <div>
                <p className="text-xs font-semibold text-ink-3">{v.price_on_request ? "Listed price (shown as “Price on request”)" : "Listed selling price"}</p>
                <p className="mt-1 text-3xl font-bold tracking-tight text-ink">{v.listed_price ? bdt(v.listed_price) : "Not priced"}</p>
              </div>
              {costs && (
                <div className="grid grid-cols-2 gap-3 border-t border-line pt-4">
                  <div>
                    <p className="text-xs text-ink-3">Landed cost</p>
                    <p className="font-bold text-ink">{projected !== null ? bdtCompact(projected) : "—"}</p>
                    {Number(costs.summary?.estimated_cost ?? 0) > 0 && <p className="text-[11px] text-[var(--tone-warning)]">incl. estimates</p>}
                  </div>
                  <div>
                    <p className="text-xs text-ink-3">Est. gross margin</p>
                    <p className="font-bold" style={{ color: margin !== null && margin < 0 ? "var(--tone-danger)" : "var(--ink)" }}>
                      {margin !== null ? bdtCompact(margin) : "—"}
                    </p>
                    {margin !== null && v.listed_price && <p className="text-[11px] text-ink-4">{pct((margin / Number(v.listed_price)) * 100)} of list</p>}
                  </div>
                </div>
              )}
              {!costs && <p className="border-t border-line pt-3 text-xs text-ink-4">Cost and margin information is restricted for your role.</p>}
            </CardBody>
          </Card>
          <Card>
            <CardBody>
              <DataList columns={1} items={[
                ["Days in stock", v.days_in_stock !== null ? `${v.days_in_stock} days` : v.received_at ? "No longer in stock" : "Not yet received"],
                ["Received", fmtDate(v.received_at)],
                ["Status since", fmtDateTime(v.status_changed_at as Date)],
                ["Record created", `${fmtDate(v.created_at as Date)}${v.created_by_name ? ` by ${v.created_by_name}` : ""}`],
                ["Last updated", `${fmtDateTime(v.updated_at as Date)}${v.updated_by_name ? ` by ${v.updated_by_name}` : ""}`],
              ]} />
            </CardBody>
          </Card>
          <Card>
            <CardBody className="flex items-center gap-4">
              <div className="h-24 w-24 shrink-0 rounded-lg border border-line bg-white p-2" dangerouslySetInnerHTML={{ __html: qr }} aria-label="QR code linking to this vehicle record" />
              <div>
                <p className="flex items-center gap-1.5 text-[13px] font-semibold text-ink"><QrCode className="h-4 w-4" /> Internal lookup</p>
                <p className="mt-1 font-mono text-sm text-ink-2">{v.stock_no}</p>
                <p className="mt-1 text-xs text-ink-3">Scan to open this record (sign-in required). Print for the vehicle file or windscreen tag.</p>
              </div>
            </CardBody>
          </Card>
        </aside>
      </div>
    </div>
  );
}
