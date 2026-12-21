import { Plus, Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FilterInput, FilterSelect, Pagination } from "@/components/ui/list-tools";
import { Badge, Button, buttonClass, Card, EmptyState, PageHeader, Table, Td, Th, Tr } from "@/components/ui/primitives";
import { relative } from "@/lib/format";
import { requirePermission } from "@/server/context";
import { listCustomers } from "@/server/queries/crm";
import { employeesList, lookups } from "@/server/queries/reference";
import { createCustomer } from "../actions";
import { CustomerModal } from "../crm-client";

export const metadata: Metadata = { title: "Customers" };
type SP = Record<string, string | undefined>;

export default async function CustomersPage({ searchParams }: { searchParams: Promise<SP> }) {
  const ctx = await requirePermission("crm.manage", "crm.view_all");
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page ?? 1) || 1);
  const data = await ctx.db(async (sql) => ({
    rows: await listCustomers(sql, { q: sp.q, type: sp.type, assigned: sp.assigned, page }),
    lk: await lookups(sql, ["lead_source", "communication_channel"]),
    employees: ctx.can("crm.view_all") ? await employeesList(sql) : [],
  }));
  const total = data.rows[0]?.total ?? 0;
  const empOpts = data.employees.map((e) => ({ value: e.id, label: e.full_name }));

  return (
    <div className="animate-fade-up">
      <PageHeader
        title="Customers"
        description={ctx.can("crm.view_all") ? "All customers." : "Customers assigned to you or linked to your leads."}
        actions={ctx.can("crm.manage") && (
          <CustomerModal action={createCustomer} title="New customer" channels={data.lk.communication_channel!} sources={data.lk.lead_source!}
            employees={ctx.can("crm.assign") ? empOpts : undefined}
            trigger={<Button variant="primary"><Plus className="h-4 w-4" /> New customer</Button>} />
        )}
      />
      <Card>
        <form method="get" className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-ink-4" />
            <FilterInput name="q" defaultValue={sp.q} placeholder="Name, company, phone, email, customer no." className="w-full pl-8" />
          </div>
          <FilterSelect name="type" value={sp.type} placeholder="All types" options={[{ value: "individual", label: "Individual" }, { value: "corporate", label: "Corporate" }]} />
          {empOpts.length > 0 && <FilterSelect name="assigned" value={sp.assigned} placeholder="All salespeople" options={empOpts} />}
          <button className={buttonClass("primary", "sm", "h-9")}>Search</button>
        </form>
        {data.rows.length === 0 ? (
          <EmptyState title="No customers found" />
        ) : (
          <Table>
            <thead><tr><Th>Customer</Th><Th>Phone</Th><Th>Type</Th><Th>Source</Th><Th>Assigned</Th><Th align="right">Open leads</Th><Th align="right">Purchases</Th><Th>Last activity</Th></tr></thead>
            <tbody>
              {data.rows.map((c) => (
                <Tr key={c.id}>
                  <Td>
                    <Link href={`/crm/customers/${c.id}`} className="font-semibold text-ink hover:underline">{c.full_name}</Link>
                    <span className="block text-xs text-ink-3">{c.company_name ? `${c.company_name} · ` : ""}<span className="font-mono">{c.customer_no}</span></span>
                  </Td>
                  <Td className="whitespace-nowrap">{c.phone}</Td>
                  <Td><Badge tone={c.customer_type === "corporate" ? "progress" : "neutral"}>{c.customer_type}</Badge></Td>
                  <Td>{c.source_label ?? "—"}</Td>
                  <Td>{c.assigned_name ?? "—"}</Td>
                  <Td align="right">{c.open_leads}</Td>
                  <Td align="right">{c.purchases > 0 ? <Badge tone="success">{c.purchases}</Badge> : "0"}</Td>
                  <Td className="whitespace-nowrap text-xs">{c.last_activity ? relative(c.last_activity) : "—"}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
        <Pagination base="/crm/customers" params={sp} page={page} total={total} pageSize={30} />
      </Card>
    </div>
  );
}
