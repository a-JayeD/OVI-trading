/* eslint-disable @next/next/no-img-element -- public photos are streamed through /api/public/images */
import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { cn } from "@/components/ui/primitives";
import { VehiclePlaceholder } from "@/components/vehicles/vehicle-visual";
import { num } from "@/lib/format";
import type { PublicVehicle } from "@/server/queries/showroom";
import { priceLabel } from "./price";

export function VehicleCard({ v, body, priority = false, className }: { v: PublicVehicle; body?: string; priority?: boolean; className?: string }) {
  const facts = [v.mileage_km !== null ? `${num(v.mileage_km)} km` : null, v.fuel_type, v.transmission].filter(Boolean);
  return (
    <Link href={`/showroom/${encodeURIComponent(v.stock_no)}`}
      className={cn("group flex h-full flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-[var(--shadow-card)] transition-all duration-300 hover:border-gold-ink/50 dark:hover:border-gold/60", className)}>
      <div className="relative aspect-[16/10] overflow-hidden bg-surface-3">
        {v.image_ids.length > 0
          ? <img src={`/api/public/images/${v.image_ids[0]}`} alt={v.title} loading={priority ? "eager" : "lazy"} decoding="async"
              className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.04]" />
          : <VehiclePlaceholder body={body} className="h-full w-full" label="Photos coming soon" />}
        {(v.listing_status !== "available" || v.condition) && (
          <span className={cn("absolute top-3 left-3 rounded-full px-3 py-1 text-xs font-semibold backdrop-blur",
            v.listing_status === "available" ? "bg-black/60 text-white" : "bg-gold text-[#111315]")}>
            {v.listing_status === "available" ? v.condition : v.listing_status === "reserved" ? "Reserved" : "Sold"}
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col p-5">
        <p className="text-[13px] text-ink-3">{[v.model_year, v.brand].filter(Boolean).join(" · ")}</p>
        <h3 className="mt-0.5 text-lg leading-snug font-semibold text-ink">{[v.model, v.variant].filter(Boolean).join(" ")}</h3>
        <p className="mt-1.5 text-[13px] text-ink-3">{facts.join(" · ")}</p>
        <div className="mt-auto flex items-end justify-between gap-3 pt-5">
          <p className="font-display text-[27px] leading-none font-semibold text-gold-ink">{priceLabel(v)}</p>
          <ArrowUpRight aria-hidden className="h-5 w-5 shrink-0 text-ink-4 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-gold-ink dark:group-hover:text-gold" />
        </div>
      </div>
    </Link>
  );
}
