import { Download, LayoutGrid, Plus, Rows3, Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { CompareCheckbox, CompareProvider } from "@/components/vehicles/compare";
import { VehicleImage } from "@/components/vehicles/vehicle-visual";
import { FilterInput, FilterSelect, Pagination, withParams } from "@/components/ui/list-tools";
import { Badge, buttonClass, Card, cn, EmptyState, LinkButton, PageHeader, Table, Td, Th, Tr } from "@/components/ui/primitives";
import { bdt, bdtCompact, num } from "@/lib/format";
import { requirePermission } from "@/server/context";
import { listVehicles, PAGE_SIZE, parseInventoryFilters } from "@/server/queries/inventory";
import { brandsWithModels, lookupLabels, lookups, vehicleStatuses } from "@/server/queries/reference";

export const metadata: Metadata = { title: "Vehicles" };

type SP = Record<string, string | string[] | undefined>;

export default async function InventoryPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requirePermission("inventory.view");
  const sp = await searchParams;
  const f = parseInventoryFilters(sp);
  const view = sp.view === "table" ? "table" : "grid";

  const data = await ctx.db(async (sql) => ({
    rows: await listVehicles(sql, f),
    brands: await brandsWithModels(sql),
    statuses: await vehicleStatuses(sql),
    lk: await lookups(sql, ["body_type", "fuel_type", "transmission", "vehicle_condition"]),
    labels: await lookupLabels(sql),
  }));
  const total = data.rows[0]?.total ?? 0;
  const label = (cat: string, code: string | null) => (code ? (data.labels[`${cat}:${code}`] ?? code) : null);
  const activeFilters = ["q", "status", "stage", "brand", "body", "fuel", "transmission", "condition", "yearMin", "yearMax", "priceMax", "mileageMax", "attention", "docs", "public"]
    .filter((k) => typeof sp[k] === "string" && sp[k] !== "");

  return (
    <CompareProvider>
      <PageHeader
        title="Vehicles"
        description="Every vehicle from sourcing to delivery. Sold vehicles remain on record permanently."
        actions={
          <>
            <a href={withParams("/api/export/inventory", sp, { page: undefined, view: undefined })} className={buttonClass("secondary")}>
              <Download className="h-4 w-4" /> Export CSV
            </a>
            {ctx.can("inventory.create") && (
              <LinkButton href="/inventory/new" variant="primary">
                <Plus className="h-4 w-4" /> Add vehicle
              </LinkButton>
            )}
          </>
        }
      />

      <Card>
        <form method="get" className="flex flex-wrap items-center gap-2 border-b border-line p-4">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-ink-4" />
            <FilterInput name="q" defaultValue={f.q} placeholder="Stock no., chassis, VIN, model, colour…" className="w-full pl-8" />
          </div>
          <FilterSelect name="status" value={f.status} placeholder="All statuses" options={data.statuses.map((s) => ({ value: s.code, label: s.label }))} />
          <FilterSelect name="brand" value={f.brand} placeholder="All brands" options={data.brands.map((b) => ({ value: b.id, label: b.name }))} />
          <FilterSelect name="body" value={f.body} placeholder="Body type" options={data.lk.body_type!} />
          <FilterSelect name="fuel" value={f.fuel} placeholder="Fuel" options={data.lk.fuel_type!} />
          <FilterSelect name="transmission" value={f.transmission} placeholder="Transmission" options={data.lk.transmission!} />
          <FilterSelect name="condition" value={f.condition} placeholder="Condition" options={data.lk.vehicle_condition!} />
          <FilterInput name="yearMin" type="number" defaultValue={f.yearMin} placeholder="Year from" className="w-[100px]" min={1950} max={2100} />
          <FilterInput name="priceMax" type="number" defaultValue={f.priceMax} placeholder="Max price ৳" className="w-[130px]" min={0} step={100000} />
          <FilterInput name="mileageMax" type="number" defaultValue={f.mileageMax} placeholder="Max km" className="w-[100px]" min={0} step={1000} />
          <FilterSelect name="sort" value={f.sort} placeholder="Newest first" options={[
            { value: "price_desc", label: "Price: high to low" }, { value: "price_asc", label: "Price: low to high" },
            { value: "year_desc", label: "Model year" }, { value: "age_desc", label: "Longest in stock" }, { value: "mileage_asc", label: "Lowest mileage" },
          ]} />
          {f.stage && <input type="hidden" name="stage" value={f.stage} />}
          {f.attention && <input type="hidden" name="attention" value={f.attention} />}
          {f.docs && <input type="hidden" name="docs" value={f.docs} />}
          <input type="hidden" name="view" value={view} />
          <button className={buttonClass("primary", "sm", "h-9")}>Apply</button>
          {activeFilters.length > 0 && <Link href={`/inventory?view=${view}`} className="text-[13px] font-semibold text-ink-3 hover:text-ink">Reset</Link>}
        </form>

        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-[13px] text-ink-3">
          <span>
            <span className="font-semibold text-ink">{num(total)}</span> vehicle{total === 1 ? "" : "s"}
            {f.stage && <Badge tone="info" className="ml-2">Stage: {f.stage}</Badge>}
            {f.attention === "stale" && <Badge tone="warning" className="ml-2">No recent attention</Badge>}
            {f.docs === "missing" && <Badge tone="warning" className="ml-2">Missing import/customs documents</Badge>}
          </span>
          <div className="inline-flex rounded-lg border border-line p-0.5">
            <Link href={withParams("/inventory", sp, { view: "grid" })} aria-label="Grid view" className={cn("rounded-md p-1.5", view === "grid" ? "bg-surface-3 text-ink" : "text-ink-3")}><LayoutGrid className="h-4 w-4" /></Link>
            <Link href={withParams("/inventory", sp, { view: "table" })} aria-label="Table view" className={cn("rounded-md p-1.5", view === "table" ? "bg-surface-3 text-ink" : "text-ink-3")}><Rows3 className="h-4 w-4" /></Link>
          </div>
        </div>

        {data.rows.length === 0 ? (
          <EmptyState title="No vehicles match these filters" description="Try removing a filter, or add a new vehicle record." className="border-t border-line" />
        ) : view === "grid" ? (
          <div className="grid gap-4 border-t border-line p-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {data.rows.map((v) => (
              <article key={v.id} className="group relative overflow-hidden rounded-xl border border-line bg-surface transition-shadow hover:shadow-[var(--shadow-pop)]">
                <Link href={`/inventory/${v.id}`} className="block">
                  <VehicleImage imageId={v.primary_image_id} body={v.body_type} alt={`${v.brand_name} ${v.model_name}`} className="aspect-[16/10]" />
                </Link>
                <div className="absolute top-3 left-3"><Badge tone={v.status_tone} dot>{v.status_label}</Badge></div>
                <div className="absolute top-2.5 right-3"><CompareCheckbox id={v.id} /></div>
                <div className="p-4">
                  <Link href={`/inventory/${v.id}`} className="block">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-gold-ink">{v.brand_name}</p>
                    <h3 className="mt-0.5 truncate text-[16px] font-bold text-ink">{v.model_year} {v.model_name}</h3>
                    <p className="truncate text-[13px] text-ink-3">{v.variant ?? "—"}</p>
                  </Link>
                  <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-3">
                    {v.mileage_km !== null && <span>{num(v.mileage_km)} km</span>}
                    {v.fuel_type && <span>{label("fuel_type", v.fuel_type)}</span>}
                    {v.transmission && <span>{label("transmission", v.transmission)}</span>}
                    {v.auction_grade && <span>Grade {v.auction_grade}</span>}
                  </div>
                  <div className="mt-3 flex items-end justify-between border-t border-line pt-3">
                    <div>
                      <p className="text-[11px] text-ink-4">{v.price_on_request ? "Listed (price on request)" : "Listed price"}</p>
                      <p className="text-[17px] font-bold text-ink">{v.listed_price ? bdtCompact(v.listed_price) : "Not priced"}</p>
                    </div>
                    <div className="text-right text-[11px] text-ink-4">
                      <p className="font-mono">{v.stock_no}</p>
                      {v.days_in_stock !== null && <p>{v.days_in_stock} days in stock</p>}
                    </div>
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="border-t border-line">
            <Table>
              <thead>
                <tr>
                  <Th className="w-8" />
                  <Th>Stock no.</Th>
                  <Th>Vehicle</Th>
                  <Th>Status</Th>
                  <Th>Chassis</Th>
                  <Th align="right">Mileage</Th>
                  <Th align="right">Listed price</Th>
                  <Th align="right">Days in stock</Th>
                  <Th>Web</Th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((v) => (
                  <Tr key={v.id}>
                    <Td><CompareCheckbox id={v.id} /></Td>
                    <Td className="font-mono text-xs"><Link href={`/inventory/${v.id}`} className="font-semibold text-ink hover:underline">{v.stock_no}</Link></Td>
                    <Td>
                      <Link href={`/inventory/${v.id}`} className="font-semibold text-ink hover:underline">{v.model_year} {v.brand_name} {v.model_name}</Link>
                      <span className="block text-xs text-ink-3">{v.variant} · {v.exterior_color}</span>
                    </Td>
                    <Td><Badge tone={v.status_tone} dot>{v.status_label}</Badge></Td>
                    <Td className="font-mono text-xs">{v.chassis_no ?? "—"}</Td>
                    <Td align="right">{v.mileage_km !== null ? `${num(v.mileage_km)} km` : "—"}</Td>
                    <Td align="right" className="font-semibold text-ink">{v.listed_price ? bdt(v.listed_price) : "—"}</Td>
                    <Td align="right">{v.days_in_stock ?? "—"}</Td>
                    <Td>{v.is_public ? <Badge tone="success">Listed</Badge> : <span className="text-xs text-ink-4">Hidden</span>}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </div>
        )}
        <Pagination base="/inventory" params={sp} page={f.page ?? 1} total={total} pageSize={PAGE_SIZE} />
      </Card>
    </CompareProvider>
  );
}
