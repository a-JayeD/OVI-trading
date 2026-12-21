import { csvResponse, toCsv } from "@/lib/csv";
import { resolveContext } from "@/server/context";
import { exportVehicles, parseInventoryFilters } from "@/server/queries/inventory";

export async function GET(req: Request) {
  const r = await resolveContext();
  if (r.status !== "ok" || !r.ctx.can("inventory.view")) return new Response("Forbidden", { status: 403 });
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const rows = await r.ctx.db((sql) => exportVehicles(sql, parseInventoryFilters(sp)));
  const csv = toCsv(
    ["Stock no", "Brand", "Model", "Variant", "Model year", "Status", "Chassis no", "Exterior colour", "Mileage (km)",
     "Fuel", "Transmission", "Body type", "Condition", "Auction grade", "Listed price (BDT)", "Price on request", "Days in stock", "On website"],
    rows.map((v) => [v.stock_no, v.brand_name, v.model_name, v.variant, v.model_year, v.status_label, v.chassis_no, v.exterior_color,
      v.mileage_km, v.fuel_type, v.transmission, v.body_type, v.condition, v.auction_grade, v.listed_price, v.price_on_request ? "Yes" : "No",
      v.days_in_stock, v.is_public ? "Yes" : "No"]),
  );
  const stamp = new Date().toISOString().slice(0, 10);
  return csvResponse(`ovi-inventory-${stamp}.csv`, csv);
}
