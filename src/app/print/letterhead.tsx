import type { ReactNode } from "react";

export interface Company {
  company_name: string; legal_name: string | null; address: string | null; phone: string | null; email: string | null;
  website: string | null; company_slogan: string | null; details_verified: boolean;
}

export function Letterhead({ company, title, number, meta }: { company: Company; title: string; number: string; meta: [string, ReactNode][] }) {
  return (
    <header>
      <div className="flex items-start justify-between gap-6 border-b-2 border-[#111315] pb-5">
        <div>
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-lg border border-[#c4a46c] bg-[#111315]">
              <span className="font-display text-2xl leading-none text-[#c4a46c]">{company.company_name.charAt(0)}</span>
            </span>
            <div>
              <p className="text-xl font-extrabold tracking-[0.12em] uppercase">{company.company_name}</p>
              {company.company_slogan && <p className="text-[11px] tracking-[0.2em] text-[#85693a] uppercase">{company.company_slogan}</p>}
            </div>
          </div>
          <p className="mt-3 max-w-xs text-[11px] leading-relaxed text-[#4a4f55]">
            {company.legal_name && <>{company.legal_name}<br /></>}
            {company.address}<br />
            {[company.phone, company.email, company.website].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="text-right">
          <p className="font-display text-3xl font-semibold">{title}</p>
          <p className="mt-1 font-mono text-sm">{number}</p>
          <dl className="mt-3 space-y-0.5 text-[11px]">
            {meta.map(([k, v]) => (
              <div key={k} className="flex justify-end gap-2"><dt className="text-[#6f747b]">{k}</dt><dd className="font-semibold">{v}</dd></div>
            ))}
          </dl>
        </div>
      </div>
      {!company.details_verified && (
        <p className="no-print mt-2 rounded bg-[#fbf0db] px-3 py-1.5 text-[11px] text-[#9a6512]">
          Company details have not yet been verified by management (Settings → Company). This notice is not printed.
        </p>
      )}
    </header>
  );
}

export async function loadCompany(sql: import("@/server/db").Sql): Promise<Company> {
  const [c] = await sql<Company[]>`
    select company_name, legal_name, address, phone, email, website, company_slogan, details_verified from public.company_settings where id`;
  return c!;
}
