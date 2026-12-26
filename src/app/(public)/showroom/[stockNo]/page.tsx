import { ArrowLeft, Check, MessageCircle, Phone } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { priceLabel } from "@/components/showroom/price";
import { VehicleCard } from "@/components/showroom/vehicle-card";
import { Badge, buttonClass } from "@/components/ui/primitives";
import { bdt, num } from "@/lib/format";
import { catalogue, companyProfile, facets, imageCredits, phoneDigits, publicVehicle } from "@/server/queries/showroom";
import { sendEnquiry } from "../actions";
import { EnquiryForm, Gallery } from "../showroom-client";

type Props = { params: Promise<{ stockNo: string }> };

const decode = (s: string) => {
  try {
    return decodeURIComponent(s).slice(0, 40);
  } catch {
    return "";
  }
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const v = await publicVehicle(decode((await params).stockNo));
  if (!v) return { title: "Vehicle not found" };
  return { title: v.title, description: v.description?.slice(0, 160) ?? `${v.title}, available now.` };
}

export default async function ShowroomVehiclePage({ params }: Props) {
  const stockNo = decode((await params).stockNo);
  const [v, company, f, credits] = await Promise.all([publicVehicle(stockNo), companyProfile(), facets(), imageCredits(stockNo)]);
  if (!v) notFound();
  const body = f.find((x) => x.kind === "body_type" && x.label === v.body_type)?.value;
  // Closest in price among cars of the same body type.
  const price = Number(v.price ?? 0);
  const similar = body
    ? (await catalogue({ body }, 1, 60)).vehicles.filter((x) => x.stock_no !== v.stock_no && x.listing_status === "available")
        .sort((a, b) => Math.abs(Number(a.price ?? 0) - price) - Math.abs(Number(b.price ?? 0) - price)).slice(0, 3)
    : [];
  const tel = phoneDigits(company?.phone);
  const wa = phoneDigits(company?.whatsapp_number);
  const waText = encodeURIComponent(`Hello, I'm interested in the ${v.title} (stock no. ${v.stock_no}).`);
  const specs: [string, string | null][] = [
    ["Make", v.brand], ["Model", [v.model, v.variant].filter(Boolean).join(" ")], ["Model year", v.model_year ? String(v.model_year) : null],
    ["Body type", v.body_type], ["Fuel", v.fuel_type], ["Transmission", v.transmission], ["Drivetrain", v.drivetrain],
    ["Engine", v.engine_cc ? `${num(v.engine_cc)} cc` : null], ["Mileage", v.mileage_km !== null ? `${num(v.mileage_km)} km` : null],
    ["Seats", v.seats ? String(v.seats) : null], ["Exterior colour", v.exterior_color], ["Interior colour", v.interior_color],
    ["Condition", v.condition], ["Auction grade", v.auction_grade], ["Stock no.", v.stock_no],
  ];

  // Title, price and contact buttons: under the gallery on phones, in the sidebar on wide screens.
  const summary = (
    <div>
      {v.listing_status !== "available" && <Badge tone={v.listing_status === "reserved" ? "accent" : "muted"} className="mb-2 capitalize">{v.listing_status}</Badge>}
      <h1 className="font-display text-[42px] leading-[1.02] font-medium text-balance text-ink">{v.title}</h1>
      <p className="mt-1 text-sm text-ink-3">{[v.model_year, v.mileage_km !== null ? `${num(v.mileage_km)} km` : null, v.fuel_type, v.transmission].filter(Boolean).join(" · ")}</p>
      <p className="mt-5 font-display text-5xl leading-none font-semibold text-gold-ink">{priceLabel(v)}</p>
      {v.listing_status === "available" && v.price !== null && <p className="mt-2 text-sm text-ink-3 tabular-nums">{bdt(v.price)}</p>}
      {(tel || wa) && (
        <div className="mt-6 hidden grid-cols-2 gap-2 lg:grid">
          {wa && <a href={`https://wa.me/${wa.replace(/^\+/, "")}?text=${waText}`} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary", "md")}><MessageCircle className="h-4 w-4" /> WhatsApp</a>}
          {tel && <a href={`tel:${tel}`} className={buttonClass("secondary", "md")}><Phone className="h-4 w-4" /> Call us</a>}
        </div>
      )}
    </div>
  );

  return (
    <div className="mx-auto w-full max-w-7xl px-5 pt-6 sm:px-8 sm:pt-10 lg:pb-20">
      <Link href="/showroom" className="mb-5 inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink-3 hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> All vehicles
      </Link>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="min-w-0 space-y-8">
          <Gallery imageIds={v.image_ids} title={v.title} body={body} credits={credits} />
          <div className="lg:hidden">{summary}</div>

          <section>
            <h2 className="mb-4 font-display text-3xl font-medium text-ink">Specifications</h2>
            <dl className="grid overflow-hidden rounded-2xl border border-line bg-surface shadow-[var(--shadow-card)] sm:grid-cols-2">
              {specs.filter(([, val]) => val).map(([k, val]) => (
                <div key={k} className="flex justify-between gap-4 border-b border-line px-4 py-2.5 text-sm sm:odd:border-r">
                  <dt className="text-ink-3">{k}</dt><dd className="text-right font-semibold text-ink">{val}</dd>
                </div>
              ))}
            </dl>
          </section>

          {v.features && v.features.length > 0 && (
            <section>
              <h2 className="mb-4 font-display text-3xl font-medium text-ink">Features</h2>
              <ul className="grid gap-2 sm:grid-cols-2">
                {v.features.map((x) => <li key={x} className="flex items-start gap-2 text-sm text-ink-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-gold-ink" /> {x}</li>)}
              </ul>
            </section>
          )}

          {v.description && (
            <section>
              <h2 className="mb-4 font-display text-3xl font-medium text-ink">About this vehicle</h2>
              <p className="max-w-3xl text-sm leading-relaxed whitespace-pre-line text-ink-2">{v.description}</p>
            </section>
          )}
        </div>

        <aside className="space-y-5 lg:sticky lg:top-24 lg:self-start">
          <div className="hidden lg:block">{summary}</div>
          {v.listing_status === "sold"
            ? <p className="rounded-2xl border border-line bg-surface p-5 text-sm text-ink-2 shadow-[var(--shadow-card)]">This vehicle has been sold. <Link href="/showroom" className="font-semibold text-gold-ink hover:underline">See vehicles still available</Link> or ask us to source a similar one.</p>
            : <EnquiryForm action={sendEnquiry.bind(null, v.stock_no)} vehicleTitle={`${v.title} · ${v.stock_no}`} />}
        </aside>
      </div>

      {similar.length > 0 && (
        <section className="mt-20 border-t border-line pt-12">
          <h2 className="font-display text-4xl font-medium text-ink">Similar cars</h2>
          <ul className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {similar.map((x) => <li key={x.stock_no}><VehicleCard v={x} body={body} /></li>)}
          </ul>
        </section>
      )}

      {(tel || wa) && (
        <div className="sticky bottom-0 z-30 -mx-5 mt-12 flex gap-2 border-t sm:-mx-8 border-line bg-canvas/95 p-3 backdrop-blur-md lg:hidden">
          {wa && <a href={`https://wa.me/${wa.replace(/^\+/, "")}?text=${waText}`} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary", "lg", "flex-1")}><MessageCircle className="h-4 w-4" /> WhatsApp</a>}
          {tel && <a href={`tel:${tel}`} className={buttonClass("gold", "lg", "flex-1")}><Phone className="h-4 w-4" /> Call us</a>}
        </div>
      )}
    </div>
  );
}
