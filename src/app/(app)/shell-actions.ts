"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { signOut } from "@/server/auth/session";
import { resolveContext } from "@/server/context";

export interface SearchHit {
  kind: "vehicle" | "customer" | "lead" | "quotation" | "sale";
  title: string;
  subtitle: string;
  href: string;
}

/** Global search. Runs as the user, so RLS limits results to what they may see. */
export async function globalSearch(query: string): Promise<SearchHit[]> {
  const r = await resolveContext();
  if (r.status !== "ok") return [];
  const q = query.trim().slice(0, 80);
  if (q.length < 2) return [];
  const like = `%${q.replace(/[%_\\]/g, (c) => "\\" + c)}%`;
  const digits = q.replace(/\D/g, "");

  return r.ctx.db(async (sql) => {
    const hits: SearchHit[] = [];
    if (r.ctx.can("inventory.view")) {
      const vehicles = await sql<{ id: string; stock_no: string; title: string; status_label: string; chassis_no: string | null }[]>`
        select id, stock_no, concat_ws(' ', model_year, brand_name, model_name, variant) as title, status_label, chassis_no
        from public.v_inventory
        where stock_no ilike ${like} or chassis_no ilike ${like} or vin ilike ${like}
           or concat_ws(' ', brand_name, model_name, variant, model_year) ilike ${like}
        order by created_at desc limit 6`;
      hits.push(...vehicles.map((v) => ({
        kind: "vehicle" as const, title: v.title, subtitle: `${v.stock_no} · ${v.status_label}${v.chassis_no ? " · " + v.chassis_no : ""}`,
        href: `/inventory/${v.id}`,
      })));
    }
    const customers = await sql<{ id: string; full_name: string; phone: string; customer_no: string; company_name: string | null }[]>`
      select id, full_name, phone, customer_no, company_name from public.customers
      where merged_into_id is null and (full_name ilike ${like} or company_name ilike ${like} or customer_no ilike ${like}
        or (${digits.length >= 4} and phone_key like ${"%" + digits.replace(/^880/, "0") + "%"}))
      order by updated_at desc limit 5`;
    hits.push(...customers.map((c) => ({
      kind: "customer" as const, title: c.full_name, subtitle: [c.customer_no, c.phone, c.company_name].filter(Boolean).join(" · "),
      href: `/crm/customers/${c.id}`,
    })));
    const leads = await sql<{ id: string; lead_no: string; full_name: string; stage: string }[]>`
      select l.id, l.lead_no, c.full_name, s.label as stage from public.leads l
      join public.customers c on c.id = l.customer_id join public.lead_stages s on s.code = l.stage
      where l.lead_no ilike ${like} or c.full_name ilike ${like}
      order by l.updated_at desc limit 4`;
    hits.push(...leads.map((l) => ({ kind: "lead" as const, title: `${l.lead_no} — ${l.full_name}`, subtitle: l.stage, href: `/crm/leads/${l.id}` })));
    const quotes = await sql<{ id: string; quotation_no: string; revision: number; status: string }[]>`
      select id, quotation_no, revision, status from public.quotations where quotation_no ilike ${like}
      order by created_at desc limit 4`;
    hits.push(...quotes.map((x) => ({
      kind: "quotation" as const, title: `${x.quotation_no} rev ${x.revision}`, subtitle: x.status.replace(/_/g, " "),
      href: `/sales/quotations/${x.id}`,
    })));
    const sales = await sql<{ id: string; sale_no: string; status: string }[]>`
      select id, sale_no, status from public.sales where sale_no ilike ${like} order by created_at desc limit 4`;
    hits.push(...sales.map((x) => ({ kind: "sale" as const, title: x.sale_no, subtitle: x.status.replace(/_/g, " "), href: `/sales/deals/${x.id}` })));
    return hits;
  });
}

export async function markAllNotificationsRead(): Promise<void> {
  const r = await resolveContext();
  if (r.status !== "ok") return;
  await r.ctx.db((sql) => sql`
    update public.notifications set read_at = now() where employee_id = app.me() and read_at is null`);
  revalidatePath("/", "layout");
}

export async function signOutAction(): Promise<void> {
  await signOut();
  redirect("/login");
}
