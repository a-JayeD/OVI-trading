import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { VehicleCard } from "@/components/showroom/vehicle-card";
import { buttonClass, cn } from "@/components/ui/primitives";
import { num } from "@/lib/format";
import { catalogue, facets, PAGE_SIZE, type CatalogueFilters } from "@/server/queries/showroom";

type SP = { q?: string; brand?: string; body?: string; fuel?: string; maxPrice?: string; minYear?: string; page?: string; sort?: string };

const SORTS = [
  { value: "newest", label: "Recently added" },
  { value: "price_asc", label: "Price: low to high" },
  { value: "price_desc", label: "Price: high to low" },
  { value: "year_desc", label: "Newest model year" },
  { value: "mileage_asc", label: "Lowest mileage" },
];

const BUDGETS = [
  { value: "3000000", label: "Up to ৳ 30 lakh" },
  { value: "5000000", label: "Up to ৳ 50 lakh" },
  { value: "10000000", label: "Up to ৳ 1 crore" },
  { value: "20000000", label: "Up to ৳ 2 crore" },
  { value: "30000000", label: "Up to ৳ 3 crore" },
  { value: "50000000", label: "Up to ৳ 5 crore" },
];

const select =
  "h-11 w-full rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink focus:border-gold focus:outline-none focus:ring-2 focus:ring-gold/25";

function positiveInt(v: string | undefined) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : undefined;
}

function short(v: string | undefined, max = 60) {
  const s = v?.trim();
  return s ? s.slice(0, max) : undefined;
}

export const metadata: Metadata = { title: "Our vehicles" };

export default async function ShowroomPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const page = positiveInt(sp.page) ?? 1;
  const filters: CatalogueFilters = {
    q: short(sp.q), brand: short(sp.brand), body: short(sp.body), fuel: short(sp.fuel),
    maxPrice: positiveInt(sp.maxPrice), minYear: positiveInt(sp.minYear),
  };
  const sort = SORTS.some((x) => x.value === sp.sort) ? sp.sort : undefined;
  const [{ total, vehicles }, f] = await Promise.all([catalogue({ ...filters, sort }, page), facets()]);
  const of = (kind: string) => f.filter((x) => x.kind === kind);
  const bodyCode = Object.fromEntries(of("body_type").map((b) => [b.label, b.value]));
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const filtered = Object.values(filters).some((v) => v !== undefined);
  const href = (p: number) => {
    const qs = new URLSearchParams(Object.entries({ ...sp, page: String(p) }).filter(([, v]) => v) as [string, string][]);
    return `/showroom?${qs}`;
  };
  const years = Array.from({ length: 12 }, (_, i) => new Date().getFullYear() - i);

  const bodyHref = (body?: string) => {
    const qs = new URLSearchParams(Object.entries({ ...sp, body, page: undefined }).filter(([, v]) => v) as [string, string][]);
    return qs.size ? `/showroom?${qs}` : "/showroom";
  };
  const chip = (on: boolean) => cn(
    "inline-flex h-10 shrink-0 items-center rounded-full border px-4 text-sm font-semibold transition-colors",
    on
      ? "border-gold bg-gold text-[#111315]"
      : "border-line-strong bg-surface text-ink-2 shadow-[var(--shadow-card)] hover:border-gold-ink hover:text-gold-ink dark:bg-transparent dark:shadow-none dark:hover:border-gold dark:hover:text-gold",
  );

  return (
    <div className="mx-auto w-full max-w-7xl px-5 py-10 sm:px-8 sm:py-14">
      <h1 className="font-display text-5xl leading-none font-medium text-ink sm:text-6xl">Our vehicles</h1>
      <p className="mt-3 text-ink-3" role="status">
        {total === 0 ? "No vehicles match right now." : `${num(total)} vehicle${total === 1 ? "" : "s"}${filtered ? " match your search" : " to browse"}.`}
      </p>

      {of("body_type").length > 0 && (
        <nav aria-label="Body type" className="-mx-5 mt-8 flex gap-2 overflow-x-auto px-5 pb-2 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
          <Link href={bodyHref()} aria-current={!sp.body ? "true" : undefined} className={chip(!sp.body)}>All</Link>
          {of("body_type").map((b) => <Link key={b.value} href={bodyHref(b.value)} aria-current={sp.body === b.value ? "true" : undefined} className={chip(sp.body === b.value)}>{b.label}<span className="ml-1.5 font-normal opacity-75">{b.vehicles}</span></Link>)}
        </nav>
      )}

      <form method="get" className="mt-4 mb-10 grid grid-cols-2 gap-3 rounded-2xl border border-line bg-surface p-4 shadow-[var(--shadow-card)] lg:grid-cols-[1.5fr_1fr_1fr_1fr_1fr_1.15fr_auto]">
        {sp.body && <input type="hidden" name="body" value={sp.body} />}
        <label className="relative col-span-2 lg:col-span-1">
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
        <label><span className="sr-only">Model year</span>
          <select name="minYear" defaultValue={sp.minYear ?? ""} className={select}>
            <option value="">Any model year</option>
            {years.map((y) => <option key={y} value={y}>{y} or newer</option>)}
          </select>
        </label>
        <label><span className="sr-only">Sort by</span>
          <select name="sort" defaultValue={sort ?? "newest"} className={select}>
            {SORTS.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
          </select>
        </label>
        <div className="col-span-2 flex gap-2 lg:col-span-1">
          <button className={buttonClass("gold", "lg", "flex-1")}>Show</button>
          {filtered && <Link href="/showroom" className={buttonClass("ghost", "lg")}>Clear</Link>}
        </div>
      </form>

      {vehicles.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line-strong bg-surface px-6 py-16 text-center shadow-[var(--shadow-card)]">
          <p className="font-semibold text-ink">Nothing matches those filters.</p>
          <p className="mt-1 text-sm text-ink-3">New vehicles arrive regularly. Tell us what you are looking for and we will call you.</p>
          {filtered && <Link href="/showroom" className={buttonClass("secondary", "md", "mt-4")}>See all vehicles</Link>}
        </div>
      ) : (
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {vehicles.map((v, i) => <li key={v.stock_no}><VehicleCard v={v} body={bodyCode[v.body_type ?? ""]} priority={i < 3} /></li>)}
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
