import "server-only";
import { cache } from "react";
import { withAnon } from "../db";

/**
 * Data for the public showroom. Everything runs as the anonymous role and
 * goes through the whitelisted app.public_* functions, exactly like the
 * public JSON API, so internal fields (costs, suppliers, notes, chassis
 * numbers, customers) can never reach these pages.
 */
export interface PublicVehicle {
  stock_no: string; title: string; brand: string; model: string; variant: string | null; model_year: number | null;
  body_type: string | null; fuel_type: string | null; transmission: string | null; drivetrain: string | null;
  engine_cc: number | null; mileage_km: number | null; seats: number | null; exterior_color: string | null;
  interior_color: string | null; condition: string | null; auction_grade: string | null;
  listing_status: "available" | "reserved" | "sold"; price: string | null; price_on_request: boolean;
  description: string | null; features: string[] | null; image_ids: string[];
}

export interface CompanyProfile {
  company_name: string; slogan: string | null; address: string | null; phone: string | null; whatsapp_number: string | null;
  email: string | null; website: string | null; opening_hours: string | null; details_verified: boolean;
}

export interface CatalogueFilters {
  brand?: string; body?: string; fuel?: string; minYear?: number; maxPrice?: number; q?: string; sort?: string;
}

export const PAGE_SIZE = 24;

export async function catalogue(f: CatalogueFilters, page = 1, size = PAGE_SIZE) {
  const rows = await withAnon((sql) => sql<(PublicVehicle & { total_count: string })[]>`
    select * from app.public_catalogue(${f.brand ?? null}, ${f.body ?? null}, ${f.fuel ?? null}, ${f.minYear ?? null},
                                       ${f.maxPrice ?? null}, ${f.q ?? null}, ${size}, ${(page - 1) * size}, ${f.sort ?? "newest"})`);
  return { total: Number(rows[0]?.total_count ?? 0), vehicles: rows as PublicVehicle[] };
}

export const publicVehicle = cache(async (stockNo: string): Promise<PublicVehicle | null> => {
  const [row] = await withAnon((sql) => sql<PublicVehicle[]>`select * from app.public_vehicle(${stockNo})`);
  return row ?? null;
});

/** Photographer credits by image id, for photos whose licence asks for one. */
export async function imageCredits(stockNo: string): Promise<Record<string, string>> {
  const rows = await withAnon((sql) => sql<{ image_id: string; credit: string }[]>`select * from app.public_image_credits(${stockNo})`);
  return Object.fromEntries(rows.map((r) => [r.image_id, r.credit]));
}

export const facets = cache(async () =>
  withAnon((sql) => sql<{ kind: "brand" | "body_type" | "fuel_type"; value: string; label: string; vehicles: string }[]>`
    select * from app.public_catalogue_facets()`),
);

export const companyProfile = cache(async (): Promise<CompanyProfile | null> => {
  const [row] = await withAnon((sql) => sql<CompanyProfile[]>`select * from app.public_company_profile()`);
  return row ?? null;
});

/** Digits only, for wa.me and tel: links. */
export function phoneDigits(v: string | null | undefined): string | null {
  const d = (v ?? "").replace(/[^\d+]/g, "");
  return d.replace(/^\+/, "").length >= 8 ? d : null;
}
