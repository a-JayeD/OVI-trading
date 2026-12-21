import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { bdt, fmtDate, money } from "@/lib/format";
import { requireContext } from "@/server/context";
import { Letterhead, loadCompany } from "../../letterhead";

export const metadata: Metadata = { title: "Payment receipt" };

/** Money receipt for a confirmed incoming payment (RLS decides visibility). */
export default async function PrintReceipt({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireContext();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const data = await ctx.db(async (sql) => {
    const [p] = await sql<Record<string, unknown>[]>`
      select p.*, c.full_name as customer_name, c.phone as customer_phone, lk.label as method_label, cb.full_name as confirmed_by_name,
             s.sale_no, r.reservation_no, coalesce(sv.stock_no, rv.stock_no) as stock_no
      from public.payments p
      left join public.customers c on c.id = p.customer_id
      left join public.lookups lk on lk.category = 'payment_method' and lk.code = p.method
      left join public.employees cb on cb.id = p.confirmed_by
      left join public.sales s on s.id = p.sale_id left join public.vehicles sv on sv.id = s.vehicle_id
      left join public.reservations r on r.id = p.reservation_id left join public.vehicles rv on rv.id = r.vehicle_id
      where p.id = ${id} and p.status = 'confirmed' and p.direction = 'in'`;
    return p ? { p, company: await loadCompany(sql) } : null;
  });
  if (!data) notFound();
  const { p } = data;
  return (
    <article className="text-[13px]">
      <Letterhead company={data.company} title="Money Receipt" number={String(p.payment_no)} meta={[
        ["Date", fmtDate(p.paid_on as string)], ["Received via", String(p.method_label)], ["Reference", String(p.reference_no ?? "—")],
      ]} />
      <section className="mt-8 space-y-3 text-[14px]">
        <p>Received with thanks from <span className="font-bold">{String(p.customer_name)}</span> ({String(p.customer_phone ?? "")})</p>
        <p>the sum of <span className="text-xl font-bold">{money(p.amount as string, String(p.currency))}</span>
          {p.currency !== "BDT" && <> (≈ {bdt(p.amount_bdt as string)})</>}</p>
        <p>towards {p.payment_type === "reservation_deposit" ? `reservation ${p.reservation_no}` : `sale ${p.sale_no}`} for vehicle stock no. {String(p.stock_no ?? "—")}.</p>
      </section>
      <footer className="mt-20 grid grid-cols-2 gap-16 text-[11px]">
        <div className="border-t border-[#111315] pt-2">Verified by {String(p.confirmed_by_name ?? "")}</div>
        <div className="border-t border-[#111315] pt-2">Authorised signature — {data.company.company_name}</div>
      </footer>
    </article>
  );
}
