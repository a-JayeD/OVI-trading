import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { bdt, fmtDateTime } from "@/lib/format";
import { requirePermission } from "@/server/context";
import { deliveryFor, getSale } from "@/server/queries/sales";
import { Letterhead, loadCompany } from "../../letterhead";

export const metadata: Metadata = { title: "Delivery receipt" };

export default async function PrintDelivery({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission("sales.complete", "sales.view_all", "finance.view", "sales.deliver");
  const { id } = await params;
  const data = await ctx.db(async (sql) => {
    const s = await getSale(sql, id);
    const d = s ? await deliveryFor(sql, id) : null;
    return s && d ? { s, d, company: await loadCompany(sql) } : null;
  });
  if (!data) notFound();
  const { s, d } = data;
  return (
    <article className="text-[13px]">
      <Letterhead company={data.company} title="Delivery Receipt" number={String(d.delivery_no)} meta={[
        ["Delivered", fmtDateTime(d.delivered_at as Date)], ["Sale", String(s.sale_no)], ["Handed over by", String(d.delivered_by_name ?? "—")],
      ]} />
      <section className="mt-6 grid grid-cols-2 gap-8">
        <div><p className="text-[10px] font-bold tracking-[0.16em] text-[#85693a] uppercase">Customer</p><p className="mt-1 text-base font-bold">{String(s.customer_name)}</p><p>{String(s.customer_phone)}</p></div>
        <div><p className="text-[10px] font-bold tracking-[0.16em] text-[#85693a] uppercase">Vehicle</p><p className="mt-1 text-base font-bold">{String(s.vehicle_title)}</p>
          <p>Stock {String(s.stock_no)} · Chassis {String(s.chassis_no ?? "—")}</p></div>
      </section>
      <table className="mt-6 w-full border-collapse text-[12px]">
        <tbody>
          {[["Pre-delivery inspection", d.inspection_done ? "Completed" : "Not recorded"], ["Vehicle cleaned", d.vehicle_cleaned ? "Yes" : "No"],
            ["Keys handed over", String(d.keys_handed)], ["Accessories", String(d.accessories ?? "—")],
            ["Documents handed over", ((d.documents_handed as string[]) ?? []).join(", ") || "—"],
            ["Balance at delivery", Number(d.outstanding_at_delivery) > 0 ? `${bdt(d.outstanding_at_delivery as string)} (${d.balance_override_reason})` : "Fully paid"]]
            .map(([k, v]) => <tr key={k} className="border-b border-[#e7e3db]"><td className="w-56 py-2.5 text-[#6f747b]">{k}</td><td className="py-2.5 font-semibold">{v}</td></tr>)}
        </tbody>
      </table>
      <p className="mt-6 text-[12px] text-[#3f444a]">I confirm that I have received the vehicle described above together with the keys, accessories and documents listed.</p>
      <footer className="mt-16 grid grid-cols-2 gap-16 text-[11px]">
        <div className="border-t border-[#111315] pt-2">For {data.company.company_name}</div>
        <div className="border-t border-[#111315] pt-2">Received by: {String(d.acknowledged_by_name ?? "")}<br /><span className="text-[#6f747b]">Signature & date</span></div>
      </footer>
    </article>
  );
}
