import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { bdt, fmtDate, num } from "@/lib/format";
import { requirePermission } from "@/server/context";
import { isDemo } from "@/server/env";
import { getQuotation } from "@/server/queries/sales";
import { Letterhead, loadCompany } from "../../letterhead";

export const metadata: Metadata = { title: "Quotation" };

export default async function PrintQuotation({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission("sales.quotations.manage", "sales.view_all", "finance.view");
  const { id } = await params;
  const data = await ctx.db(async (sql) => {
    const q = await getQuotation(sql, id);
    return q ? { q, company: await loadCompany(sql) } : null;
  });
  if (!data) notFound();
  const q = data.q as Record<string, unknown> & { fees: { label: string; amount: number }[]; vehicle_snapshot: Record<string, unknown> };
  const s = q.vehicle_snapshot ?? {};
  const draft = ["draft", "pending_approval", "rejected", "superseded", "cancelled"].includes(String(q.status));
  return (
    <article className="relative text-[13px]">
      {(draft || isDemo()) && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="rotate-[-24deg] text-[88px] font-extrabold tracking-widest text-[#111315]/[0.05]">{draft ? String(q.status).replace("_", " ").toUpperCase() : "SAMPLE"}</span>
        </div>
      )}
      <Letterhead company={data.company} title="Quotation" number={`${q.quotation_no} · Rev ${q.revision}`} meta={[
        ["Date", fmtDate(q.created_at as Date)], ["Valid until", fmtDate(q.valid_until as string)], ["Sales consultant", String(q.employee_name ?? "—")],
      ]} />
      <section className="mt-6 grid grid-cols-2 gap-8">
        <div>
          <p className="text-[10px] font-bold tracking-[0.16em] text-[#85693a] uppercase">Prepared for</p>
          <p className="mt-1 text-base font-bold">{String(q.customer_name)}</p>
          {Boolean(q.company_name) && <p>{String(q.company_name)}</p>}
          <p className="text-[#4a4f55]">{String(q.customer_phone)}{q.customer_email ? ` · ${q.customer_email}` : ""}</p>
          {Boolean(q.customer_address) && <p className="text-[#4a4f55]">{String(q.customer_address)}</p>}
        </div>
        <div>
          <p className="text-[10px] font-bold tracking-[0.16em] text-[#85693a] uppercase">Vehicle</p>
          <p className="mt-1 text-base font-bold">{`${s.model_year ?? ""} ${s.brand ?? ""} ${s.model ?? ""}`}</p>
          <p>{String(s.variant ?? "")}</p>
          <p className="text-[#4a4f55]">Stock {String(s.stock_no ?? q.stock_no)}{s.exterior_color ? ` · ${s.exterior_color}` : ""}</p>
        </div>
      </section>
      <section className="mt-5 grid grid-cols-4 gap-px overflow-hidden rounded-lg border border-[#e7e3db] bg-[#e7e3db] text-[12px]">
        {[["Chassis", s.chassis_no], ["Engine", s.engine_cc ? `${num(s.engine_cc as number)} cc` : null], ["Mileage", s.mileage_km ? `${num(s.mileage_km as number)} km` : null],
          ["Grade", s.auction_grade]].map(([k, v]) => (
          <div key={String(k)} className="bg-white px-3 py-2"><p className="text-[10px] text-[#6f747b] uppercase">{String(k)}</p><p className="font-semibold">{v ? String(v) : "—"}</p></div>
        ))}
      </section>
      <table className="mt-6 w-full border-collapse">
        <thead>
          <tr className="border-b border-[#111315] text-left text-[10px] tracking-[0.12em] text-[#6f747b] uppercase">
            <th className="py-2">Description</th><th className="py-2 text-right">Amount (BDT)</th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-b border-[#e7e3db]"><td className="py-2.5">Vehicle price</td><td className="py-2.5 text-right tabular-nums">{bdt(q.quoted_price as string)}</td></tr>
          {Number(q.discount_amount) > 0 && (
            <tr className="border-b border-[#e7e3db]"><td className="py-2.5">Discount</td><td className="py-2.5 text-right tabular-nums">− {bdt(q.discount_amount as string)}</td></tr>
          )}
          {q.fees.map((f, i) => (
            <tr key={i} className="border-b border-[#e7e3db]"><td className="py-2.5">{f.label}</td><td className="py-2.5 text-right tabular-nums">{bdt(f.amount)}</td></tr>
          ))}
          <tr><td className="pt-4 text-base font-bold">Total</td><td className="pt-4 text-right text-xl font-bold tabular-nums">{bdt(q.total_amount as string)}</td></tr>
        </tbody>
      </table>
      {Boolean(q.terms) && (
        <section className="mt-8">
          <p className="text-[10px] font-bold tracking-[0.16em] text-[#85693a] uppercase">Terms & conditions</p>
          <p className="mt-2 text-[11px] leading-relaxed whitespace-pre-line text-[#3f444a]">{String(q.terms)}</p>
        </section>
      )}
      <footer className="mt-14 grid grid-cols-2 gap-16 text-[11px]">
        <div className="border-t border-[#111315] pt-2">For {data.company.company_name}<br /><span className="text-[#6f747b]">{String(q.employee_name ?? "")}</span></div>
        <div className="border-t border-[#111315] pt-2">Customer acceptance<br /><span className="text-[#6f747b]">Name, signature & date</span></div>
      </footer>
    </article>
  );
}
