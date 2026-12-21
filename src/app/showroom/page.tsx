/* eslint-disable @next/next/no-img-element -- public photos are streamed through /api/public/images */
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import Link from "next/link";
import { VehiclePlaceholder } from "@/components/vehicles/vehicle-visual";
import { Badge, buttonClass, cn } from "@/components/ui/primitives";
import { bdt, num } from "@/lib/format";
import { catalogue, facets, PAGE_SIZE, type CatalogueFilters, type PublicVehicle } from "@/server/queries/showroom";

type SP = { q?: string; brand?: string; body?: string; fuel?: string; maxPrice?: string; minYear?: string; page?: string };

const BUDGETS = [
  { value: "5000000", label: "Up to ৳ 50 lakh" },
  { value: "10000000", label: "Up to ৳ 1 crore" },
  { value: "20000000", label: "Up to ৳ 2 crore" },
  { value: "30000000", label: "Up to ৳ 3 crore" },
  { value: "50000000", label: "Up to ৳ 5 crore" },
];

const select =
  "h-10 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink focus:border-gold focus:outline-none focus:ring-2 focus:ring-gold/25";

function positiveInt(v: string | undefined) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : undefined;
}

function short(v: string | undefined, max = 60) {
  const s = v?.trim();
  return s ? s.slice(0, max) : undefined;
}

export default async function ShowroomPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const page = positiveInt(sp.page) ?? 1;
  const filters: CatalogueFilters = {
    q: short(sp.q), brand: short(sp.brand), body: short(sp.body), fuel: short(sp.fuel),
    maxPrice: positiveInt(sp.maxPrice), minYear: positiveInt(sp.minYear),
  };
  const [{ total, vehicles }, f] = await Promise.all([catalogue(filters, page), facets()]);
  const of = (kind: string) => f.filter((x) => x.kind === kind);
  const bodyCode = Object.fromEntries(of("body_type").map((b) => [b.label, b.value]));
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const filtered = Object.values(filters).some((v) => v !== undefined);
  const href = (p: number) => {
    const qs = new URLSearchParams(Object.entries({ ...sp, page: String(p) }).filter(([, v]) => v) as [string, string][]);
    return `/showroom?${qs}`;
  };
  const years = Array.from({ length: 12 }, (_, i) => new Date().getFullYear() - i);

  return (
    <div className="animate-fade-up">
      <div className="mb-6">
        <div className="mb-3 h-px w-16 bg-gold" />
        <h1 className="font-display text-[40px] leading-tight font-medium text-ink">Vehicles in our showroom</h1>
        <p className="mt-1 text-sm text-ink-3">
          {total === 0 ? "No vehicles match right now." : `${num(total)} vehicle${total === 1 ? "" : "s"}${filtered ? " match your search" : " available to view"}.`}
          {" "}Every listing is inspected and ready to view by appointment.
        </p>
      </div>

      <form method="get" className="mb-8 grid gap-3 rounded-2xl border border-line bg-surface p-4 shadow-[var(--shadow-card)] sm:grid-cols-2 lg:grid-cols-6">
        <label className="relative lg:col-span-2">
          <span className="sr-only">Search</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-4" />
          <input name="q" defaultValue={sp.q} placeholder="Search make, model or year" className={cn(select, "pl-9")} />
        </label>
        <label><span className="sr-only">Make</span>
          <select name="brand" defaultValue={sp.brand ?? ""} className={select}>
            <option value="">All makes</option>
            {of("brand").map((b) => <option key={b.value} value={b.value}>{b.label} ({b.vehicles})</option>)}
          </select>
        </label>
        <label><span className="sr-only">Body type</span>
          <select name="body" defaultValue={sp.body ?? ""} className={select}>
            <option value="">All body types</option>
            {of("body_type").map((b) => <option key={b.value} value={b.value}>{b.label} ({b.vehicles})</option>)}
          </select>
        </label>
        <label><span className="sr-only">Fuel</span>
          <select name="fuel" defaultValue={sp.fuel ?? ""} className={select}>
            <option value="">Any fuel</option>
            {of("fuel_type").map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
          </select>
        </label>
        <label><span className="sr-only">Budget</span>
          <select name="maxPrice" defaultValue={sp.maxPrice ?? ""} className={select}>
            <option value="">Any budget</option>
            {BUDGETS.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
          </select>
        </label>
        <label className="lg:col-span-2"><span className="sr-only">Model year</span>
          <select name="minYear" defaultValue={sp.minYear ?? ""} className={select}>
            <option value="">Any model year</option>
            {years.map((y) => <option key={y} value={y}>{y} or newer</option>)}
          </select>
        </label>
        <div className="flex gap-2 sm:col-span-2 lg:col-span-4 lg:justify-end">
          {filtered && <Link href="/showroom" className={buttonClass("ghost", "md")}>Clear</Link>}
          <button className={buttonClass("primary", "md", "flex-1 lg:flex-none")}>Show vehicles</button>
        </div>
      </form>

      {vehicles.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line-strong bg-surface px-6 py-16 text-center">
          <p className="font-semibold text-ink">Nothing matches those filters.</p>
          <p className="mt-1 text-sm text-ink-3">New vehicles arrive regularly. Tell us what you are looking for and we will call you.</p>
          {filtered && <Link href="/showroom" className={buttonClass("secondary", "md", "mt-4")}>See all vehicles</Link>}
        </div>
      ) : (
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {vehicles.map((v) => <VehicleCard key={v.stock_no} v={v} body={bodyCode[v.body_type ?? ""]} />)}
        </ul>
      )}

      {pages > 1 && (
        <nav aria-label="Pages" className="mt-8 flex items-center justify-center gap-2 text-sm">
          {page > 1 ? <Link href={href(page - 1)} className={buttonClass("secondary", "sm")}><ChevronLeft className="h-4 w-4" /> Previous</Link> : <span />}
          <span className="px-3 text-ink-3">Page {page} of {pages}</span>
          {page < pages && <Link href={href(page + 1)} className={buttonClass("secondary", "sm")}>Next <ChevronRight className="h-4 w-4" /></Link>}
        </nav>
      )}
    </div>
  );
}

function VehicleCard({ v, body }: { v: PublicVehicle; body?: string }) {
  const facts = [v.model_year, v.mileage_km !== null ? `${num(v.mileage_km)} km` : null, v.fuel_type, v.transmission].filter(Boolean);
  return (
    <li>
      <Link href={`/showroom/${encodeURIComponent(v.stock_no)}`}
        className="group block overflow-hidden rounded-2xl border border-line bg-surface shadow-[var(--shadow-card)] transition hover:-translate-y-0.5 hover:border-line-strong">
        <div className="relative aspect-[16/10]">
          {v.image_ids.length > 0
            ? <img src={`/api/public/images/${v.image_ids[0]}`} alt={v.title} loading="lazy" className="h-full w-full bg-surface-3 object-cover" />
            : <VehiclePlaceholder body={body} className="h-full w-full" label="Photos coming soon" />}
          {v.listing_status !== "available" && (
            <Badge tone={v.listing_status === "reserved" ? "accent" : "muted"} className="absolute top-3 left-3 capitalize">{v.listing_status}</Badge>
          )}
        </div>
        <div className="px-4 py-3.5">
          <p className="truncate font-semibold text-ink group-hover:underline">{v.title}</p>
          <p className="mt-0.5 truncate text-[13px] text-ink-3">{facts.join(" · ")}</p>
          <p className="mt-2 text-lg font-bold tracking-tight text-ink">
            {v.listing_status === "available" ? (v.price !== null ? bdt(v.price) : <span className="text-base font-semibold text-gold-ink">Price on request</span>) : <span className="text-base font-semibold text-ink-3">{v.listing_status === "reserved" ? "Reserved" : "Sold"}</span>}
          </p>
        </div>
      </Link>
    </li>
  );
}
