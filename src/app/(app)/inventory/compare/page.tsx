import type { Metadata } from "next";
import Link from "next/link";
import { VehicleImage } from "@/components/vehicles/vehicle-visual";
import { Badge, Card, EmptyState, LinkButton, PageHeader } from "@/components/ui/primitives";
import { bdt, num } from "@/lib/format";
import { requirePermission } from "@/server/context";
import { lookupLabels } from "@/server/queries/reference";

export const metadata: Metadata = { title: "Compare vehicles" };

export default async function ComparePage({ searchParams }: { searchParams: Promise<{ ids?: string }> }) {
  const ctx = await requirePermission("inventory.view");
  const ids = ((await searchParams).ids ?? "").split(",").filter((s) => /^[0-9a-f-]{36}$/i.test(s)).slice(0, 3);
  const data = await ctx.db(async (sql) => ({
    rows: ids.length ? await sql<Record<string, unknown>[]>`
      select v.*, iv.brand_name, iv.model_name, iv.status_label, iv.status_tone, iv.days_in_stock, iv.primary_image_id
      from public.vehicles v join public.v_inventory iv on iv.id = v.id where v.id = any(${ids})` : [],
    labels: await lookupLabels(sql),
  }));
  const L = (cat: string, code: unknown) => (code ? (data.labels[`${cat}:${code}`] ?? String(code)) : "—");
  const rows: [string, (v: Record<string, unknown>) => React.ReactNode][] = [
    ["Status", (v) => <Badge tone={String(v.status_tone)}>{String(v.status_label)}</Badge>],
    ["Listed price", (v) => <span className="font-bold text-ink">{v.listed_price ? bdt(v.listed_price as string) : "Not priced"}</span>],
    ["Variant", (v) => String(v.variant ?? "—")],
    ["Model year", (v) => String(v.model_year ?? "—")],
    ["Condition", (v) => L("vehicle_condition", v.condition)],
    ["Auction grade", (v) => String(v.auction_grade ?? "—")],
    ["Mileage", (v) => (v.mileage_km !== null ? `${num(v.mileage_km as number)} km` : "—")],
    ["Body type", (v) => L("body_type", v.body_type)],
    ["Fuel", (v) => L("fuel_type", v.fuel_type)],
    ["Transmission", (v) => L("transmission", v.transmission)],
    ["Drivetrain", (v) => L("drivetrain", v.drivetrain)],
    ["Engine", (v) => (v.engine_cc ? `${num(v.engine_cc as number)} cc` : "—")],
    ["Seats", (v) => String(v.seats ?? "—")],
    ["Colours", (v) => `${v.exterior_color ?? "—"} / ${v.interior_color ?? "—"}`],
    ["Days in stock", (v) => String(v.days_in_stock ?? "—")],
    ["Features", (v) => ((v.features as string[]) ?? []).join(", ") || "—"],
  ];
  return (
    <div className="animate-fade-up">
      <PageHeader title="Compare vehicles" description="Side-by-side specification comparison." actions={<LinkButton href="/inventory">Back to vehicles</LinkButton>} />
      {data.rows.length < 2 ? (
        <Card><EmptyState title="Select two or three vehicles" description="Use the Compare checkboxes on the vehicles list." /></Card>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr>
                <th className="w-44" />
                {data.rows.map((v) => (
                  <th key={String(v.id)} className="p-4 text-left align-top">
                    <VehicleImage imageId={v.primary_image_id as string | null} body={v.body_type as string} alt="" className="aspect-[16/10] rounded-lg" />
                    <Link href={`/inventory/${v.id}`} className="mt-3 block hover:underline">
                      <span className="block text-[11px] font-bold uppercase tracking-[0.14em] text-gold-ink">{String(v.brand_name)}</span>
                      <span className="block text-base font-bold text-ink">{String(v.model_year ?? "")} {String(v.model_name)}</span>
                      <span className="block font-mono text-xs font-normal text-ink-3">{String(v.stock_no)}</span>
                    </Link>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(([label, render]) => (
                <tr key={label} className="border-t border-line">
                  <th className="px-4 py-3 text-left text-[11px] font-bold uppercase tracking-[0.08em] text-ink-3">{label}</th>
                  {data.rows.map((v) => <td key={String(v.id)} className="px-4 py-3 text-ink-2">{render(v)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
