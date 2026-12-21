import { withAnon } from "@/server/db";
import { corsHeaders, json } from "@/server/public-api";

/**
 * Public vehicle catalogue for the OVI Trading website.
 * Data comes exclusively from app.public_catalogue(), which exposes a fixed
 * whitelist of fields for vehicles management has published. It never
 * returns purchase prices, costs, suppliers, notes, customers or employees.
 *
 *   GET /api/public/vehicles?brand=Toyota&body=suv&fuel=hybrid&minYear=2022&maxPrice=20000000&q=alphard&limit=24&offset=0
 */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const str = (k: string, max = 60) => {
    const v = sp.get(k)?.trim();
    return v ? v.slice(0, max) : null;
  };
  const int = (k: string) => {
    const v = Number(sp.get(k));
    return Number.isFinite(v) && v > 0 ? Math.floor(v) : null;
  };
  const rows = await withAnon((sql) => sql<Record<string, unknown>[]>`
    select * from app.public_catalogue(${str("brand")}, ${str("body")}, ${str("fuel")}, ${int("minYear")}, ${int("maxPrice")},
                                       ${str("q")}, ${int("limit") ?? 24}, ${int("offset") ?? 0})`);
  const total = Number(rows[0]?.total_count ?? 0);
  const vehicles = rows.map(({ total_count: _t, image_ids, price, ...v }) => ({
    ...v,
    price: price === null ? null : Number(price),
    images: ((image_ids as string[]) ?? []).map((id) => `/api/public/images/${id}`),
  }));
  return json(req, { total, vehicles }, { cache: "public, max-age=60, stale-while-revalidate=300" });
}

export function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(req) });
}
