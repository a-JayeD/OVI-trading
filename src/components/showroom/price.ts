import type { PublicVehicle } from "@/server/queries/showroom";

/** Prices the way buyers in Bangladesh say them: "৳ 82 lakh", "৳ 4.3 crore". */
export function priceWords(price: string | number): string {
  const n = Number(price);
  const trim = (x: number, d: number) => String(Number(x.toFixed(d)));
  if (n >= 1e7) return `৳ ${trim(n / 1e7, 2)} crore`;
  if (n >= 1e5) return `৳ ${trim(n / 1e5, 2)} lakh`;
  return `৳ ${n.toLocaleString("en-IN")}`;
}

export function priceLabel(v: Pick<PublicVehicle, "listing_status" | "price">): string {
  if (v.listing_status === "reserved") return "Reserved";
  if (v.listing_status === "sold") return "Sold";
  return v.price !== null ? priceWords(v.price) : "Price on request";
}
