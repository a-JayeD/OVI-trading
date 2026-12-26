/* eslint-disable @next/next/no-img-element -- public photos are streamed through /api/public/images */
import { ArrowRight, Clock, MapPin, MessageCircle, Phone, Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { VehicleCard } from "@/components/showroom/vehicle-card";
import { priceLabel } from "@/components/showroom/price";
import { cn } from "@/components/ui/primitives";
import { num } from "@/lib/format";
import { catalogue, companyProfile, facets, phoneDigits, type PublicVehicle } from "@/server/queries/showroom";
import { sendEnquiry } from "./showroom/actions";
import { EnquiryForm } from "./showroom/showroom-client";

const BANDS = [
  { label: "Under ৳ 30 lakh", max: 3_000_000 },
  { label: "Under ৳ 50 lakh", max: 5_000_000 },
  { label: "Under ৳ 1 crore", max: 10_000_000 },
];
const BODY_ORDER = ["suv", "sedan", "hatchback", "mpv", "microbus", "wagon", "pickup", "coupe", "convertible"];
const wrap = "mx-auto w-full max-w-7xl px-5 sm:px-8";
const h2 = "font-display text-[38px] leading-[1.05] font-medium text-balance text-ink sm:text-5xl";
const photo = (v: PublicVehicle) => `/api/public/images/${v.image_ids[0]}`;

export async function generateMetadata(): Promise<Metadata> {
  const company = await companyProfile();
  return { title: { absolute: `${company?.company_name ?? "Showroom"} · Cars for sale in Dhaka` } };
}

export default async function HomePage() {
  const [premium, latest, f, company] = await Promise.all([
    catalogue({ sort: "price_desc" }, 1, 60), catalogue({ sort: "year_desc" }, 1, 6), facets(), companyProfile(),
  ]);
  const withPhoto = premium.vehicles.filter((v) => v.image_ids.length > 0 && v.listing_status === "available");
  const hero = withPhoto[0];
  // One car per make, so the row shows range rather than five trims of one model.
  const featured = withPhoto.slice(1).filter((v, i, all) => all.findIndex((x) => x.brand === v.brand) === i).slice(0, 3);
  const bodies = f.filter((x) => x.kind === "body_type")
    .sort((a, b) => BODY_ORDER.indexOf(a.value) - BODY_ORDER.indexOf(b.value))
    .map((b) => ({ ...b, car: withPhoto.find((v) => v.body_type === b.label && v !== hero) ?? withPhoto.find((v) => v.body_type === b.label) }))
    .filter((b) => b.car);
  // After the large tile and its four neighbours, widen the last tiles so the final row has no gap.
  const over = (bodies.length - 5) % 4;
  const wide = (i: number) => bodies.length > 5 && over > 1 && i >= bodies.length - (4 - over);
  const brands = f.filter((x) => x.kind === "brand");
  const tel = phoneDigits(company?.phone);
  const wa = phoneDigits(company?.whatsapp_number);

  return (
    <>
      <section
        className={cn(
          "relative isolate flex min-h-[640px] flex-col justify-end overflow-hidden lg:min-h-[min(780px,calc(100dvh-100px))]",
          hero ? "bg-[#111315]" : "border-b border-line bg-surface-3 dark:bg-canvas",
        )}
      >
        {hero && <img src={photo(hero)} alt="" fetchPriority="high" className="absolute inset-0 -z-20 h-full w-full object-cover object-center" />}
        {hero && (
          <div
            aria-hidden
            className="absolute inset-0 -z-10 bg-[linear-gradient(to_top,rgb(13_14_16/0.9)_0%,rgb(13_14_16/0.6)_44%,rgb(13_14_16/0.24)_100%)] dark:bg-[linear-gradient(to_top,var(--canvas)_4%,rgb(13_14_16/0.82)_42%,rgb(13_14_16/0.35)_100%)]"
          />
        )}
        <div className={cn(wrap, "pt-40 pb-12 sm:pb-16")}>
          <h1
            className={cn(
              "max-w-3xl font-display text-[52px] leading-[0.98] font-medium text-balance sm:text-7xl lg:text-[88px]",
              hero ? "text-white" : "text-ink",
            )}
          >
            See every car. See every price.
          </h1>
          <p className={cn("mt-5 max-w-xl text-base leading-relaxed sm:text-lg", hero ? "text-[#e2dfd8]" : "text-ink-2")}>
            {premium.total > 0 ? `${num(premium.total)} cars, from everyday hybrids to flagship SUVs. ` : ""}Browse freely, then call, message or come and see one.
          </p>
          <form
            action="/showroom"
            className={cn(
              "mt-8 flex max-w-2xl items-center gap-2 rounded-full border p-1.5 pl-5 focus-within:border-gold",
              hero
                ? "border-white/60 bg-white/95 shadow-[var(--shadow-pop)] backdrop-blur-md dark:border-white/20 dark:bg-black/55 dark:shadow-none"
                : "border-line-strong bg-surface shadow-[var(--shadow-card)]",
            )}
          >
            <Search aria-hidden className="h-5 w-5 shrink-0 text-gold-ink dark:text-gold" />
            <input
              name="q"
              aria-label="Search make or model"
              placeholder="Harrier, Vezel, Prado…"
              className={cn(
                "h-11 min-w-0 flex-1 bg-transparent text-base focus:outline-none",
                hero
                  ? "text-[#111315] placeholder:text-[#6f747b] dark:text-white dark:placeholder:text-[#b3b1ab]"
                  : "text-ink placeholder:text-ink-4",
              )}
            />
            <button className="h-11 shrink-0 rounded-full bg-gold px-5 text-sm font-semibold text-[#111315] transition hover:brightness-95 dark:hover:brightness-110 sm:px-7">
              Search
            </button>
          </form>
          <div className="mt-5 flex flex-wrap gap-2 text-sm">
            {BANDS.map((b) => (
              <Link
                key={b.max}
                href={`/showroom?maxPrice=${b.max}`}
                className={cn(
                  "rounded-full border px-4 py-2 font-semibold transition-colors",
                  hero
                    ? "border-white/30 bg-black/35 text-white backdrop-blur hover:border-gold hover:bg-black/55 hover:text-gold dark:border-white/25 dark:bg-black/30"
                    : "border-line-strong bg-surface text-ink-2 shadow-[var(--shadow-card)] hover:border-gold-ink hover:text-gold-ink dark:bg-surface-2 dark:hover:border-gold dark:hover:text-gold",
                )}
              >
                {b.label}
              </Link>
            ))}
          </div>
          {hero && (
            <Link href={`/showroom/${hero.stock_no}`} className="mt-10 inline-flex items-center gap-2 text-sm text-[#e5e2da] hover:text-gold">
              Pictured: {hero.title}, {priceLabel(hero)} <ArrowRight className="h-4 w-4" />
            </Link>
          )}
        </div>
      </section>

      {bodies.length > 0 && (
        <section className={cn(wrap, "py-16 sm:py-24")}>
          <h2 className={h2}>What are you looking for?</h2>
          <ul className="mt-10 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            {bodies.map((b, i) => (
              <li key={b.value} className={cn(i === 0 && "col-span-2 row-span-2", wide(i) && "lg:col-span-2")}>
                <Link
                  href={`/showroom?body=${b.value}`}
                  className={cn(
                    "group relative block h-full overflow-hidden rounded-2xl shadow-[var(--shadow-card)] ring-1 ring-black/5 dark:ring-white/10",
                    i === 0 ? "min-h-[280px]" : "aspect-[4/3]",
                    wide(i) && "lg:aspect-[8/3]",
                  )}
                >
                  <img src={photo(b.car!)} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-105" />
                  <span aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />
                  <span className="absolute inset-x-4 bottom-4 sm:inset-x-5">
                    <span className={cn("block font-display leading-tight font-semibold text-white", i === 0 ? "text-4xl sm:text-5xl" : "text-2xl sm:text-[28px]")}>{b.label}</span>
                    <span className="text-[13px] text-[#d9d6cf]">{b.vehicles} {Number(b.vehicles) === 1 ? "car" : "cars"}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {featured.length > 0 && (
        <section className="border-y border-line bg-surface dark:bg-[#121417]">
          <div className={cn(wrap, "py-16 sm:py-24")}>
            <h2 className={h2}>The top of the range</h2>
            <div className="mt-10 space-y-14 lg:space-y-20">
              {featured.map((v, i) => (
                <article key={v.stock_no} className="grid items-center gap-6 lg:grid-cols-12 lg:gap-12">
                  <Link href={`/showroom/${v.stock_no}`} tabIndex={-1} aria-hidden className={cn("group block overflow-hidden rounded-2xl shadow-[var(--shadow-card)] ring-1 ring-black/5 dark:ring-white/5 lg:col-span-7", i % 2 === 1 && "lg:order-2")}>
                    <img src={photo(v)} alt="" loading="lazy" className="aspect-[16/10] w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.03]" />
                  </Link>
                  <div className="lg:col-span-5">
                    <p className="text-sm text-ink-3">{[v.model_year, v.condition, v.fuel_type].filter(Boolean).join(" · ")}</p>
                    <h3 className="mt-2 font-display text-4xl leading-[1.05] font-medium text-ink sm:text-5xl">{[v.brand, v.model].join(" ")}</h3>
                    {v.variant && <p className="mt-1 text-lg text-ink-2">{v.variant}</p>}
                    {v.features && <p className="mt-4 max-w-md text-sm leading-relaxed text-ink-3">{v.features.slice(0, 4).join(", ")}.</p>}
                    <p className="mt-6 font-display text-4xl font-semibold text-gold-ink">{priceLabel(v)}</p>
                    <Link href={`/showroom/${v.stock_no}`} className="mt-6 inline-flex h-11 items-center gap-2 rounded-full border border-gold-ink/45 px-6 text-sm font-semibold text-ink transition-colors hover:border-gold hover:bg-gold hover:text-[#111315] dark:border-gold/60">View this car <ArrowRight className="h-4 w-4" /></Link>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>
      )}

      {latest.vehicles.length > 0 && (
        <section className={cn(wrap, "py-16 sm:py-24")}>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h2 className={h2}>Newest model years</h2>
            <Link href="/showroom" className="inline-flex items-center gap-2 text-sm font-semibold text-gold-ink hover:underline">See all {num(premium.total)} cars <ArrowRight className="h-4 w-4" /></Link>
          </div>
          <ul className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {latest.vehicles.map((v) => <li key={v.stock_no}><VehicleCard v={v} body={f.find((x) => x.kind === "body_type" && x.label === v.body_type)?.value} /></li>)}
          </ul>
          {brands.length > 1 && (
            <div className="mt-16 border-t border-line pt-8">
              <h3 className="text-sm font-semibold text-ink-3">Browse by make</h3>
              <ul className="mt-4 flex flex-wrap gap-x-7 gap-y-3">
                {brands.map((b) => (
                  <li key={b.value}><Link href={`/showroom?brand=${encodeURIComponent(b.value)}`} className="font-display text-[26px] leading-none font-medium text-ink-2 transition-colors hover:text-gold-ink">{b.label}<span className="ml-1.5 font-sans text-xs text-ink-3">{b.vehicles}</span></Link></li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      <section id="visit" className="scroll-mt-20 border-t border-line bg-surface-3 dark:bg-[#121417]">
        <div className={cn(wrap, "grid gap-12 py-16 sm:py-24 lg:grid-cols-2")}>
          <div>
            <h2 className={h2}>Come and sit in one</h2>
            <p className="mt-4 max-w-md leading-relaxed text-ink-3">Tell us which car you want to see, or what you need if it is not listed here.</p>
            <ul className="mt-8 space-y-4 text-ink-2">
              {company?.address && <li className="flex gap-3"><MapPin className="mt-1 h-5 w-5 shrink-0 text-gold-ink dark:text-gold" /> {company.address}</li>}
              {company?.opening_hours && <li className="flex gap-3"><Clock className="mt-1 h-5 w-5 shrink-0 text-gold-ink dark:text-gold" /> {company.opening_hours}</li>}
            </ul>
            <div className="mt-8 flex flex-wrap gap-3 text-sm">
              {tel && <a href={`tel:${tel}`} className="inline-flex h-11 items-center gap-2 rounded-full bg-gold px-6 font-semibold text-[#111315] shadow-sm transition hover:brightness-95 dark:hover:brightness-110"><Phone className="h-4 w-4" /> Call {company?.phone}</a>}
              {wa && <a href={`https://wa.me/${wa.replace(/^\+/, "")}`} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 items-center gap-2 rounded-full border border-line-strong bg-surface px-6 font-semibold text-ink shadow-[var(--shadow-card)] transition-colors hover:border-gold-ink dark:bg-transparent dark:hover:border-gold"><MessageCircle className="h-4 w-4" /> WhatsApp</a>}
            </div>
          </div>
          <EnquiryForm action={sendEnquiry.bind(null, null)} defaultType="showroom_visit" />
        </div>
      </section>
    </>
  );
}
