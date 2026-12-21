import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { resolveContext } from "@/server/context";
import { env, isDemo } from "@/server/env";
import { withSystem } from "@/server/db";
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from "@/lib/demo";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage() {
  const r = await resolveContext();
  if (r.status === "ok") redirect("/dashboard");

  const [company] = await withSystem((sql) => sql<{ product_name: string; product_tagline: string | null; company_name: string }[]>`
    select product_name, product_tagline, company_name from public.company_settings where id`);
  const demo = isDemo() && env().AUTH_MODE === "local" ? { password: DEMO_PASSWORD, accounts: DEMO_ACCOUNTS } : null;

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <section className="relative hidden overflow-hidden bg-[#111315] lg:flex lg:flex-col lg:justify-between lg:p-14">
        <div aria-hidden className="pointer-events-none absolute inset-0">
          <div className="absolute -top-40 -right-40 h-[520px] w-[520px] rounded-full border border-[#c4a46c]/15" />
          <div className="absolute -top-20 -right-20 h-[380px] w-[380px] rounded-full border border-[#c4a46c]/10" />
          <svg className="absolute bottom-0 left-0 w-full text-[#c4a46c]/10" viewBox="0 0 800 200" fill="none">
            <path d="M0 160 C 200 120, 400 190, 800 110" stroke="currentColor" strokeWidth="1.5" />
            <path d="M0 180 C 220 150, 420 200, 800 140" stroke="currentColor" strokeWidth="1" />
          </svg>
        </div>
        <div className="relative flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#c4a46c]/50 bg-[#1b1d20]">
            <span className="font-display text-[26px] leading-none font-semibold text-[#c4a46c]">O</span>
          </span>
          <div>
            <p className="text-[15px] font-extrabold tracking-[0.28em] text-[#f4f2ed]">{(company?.product_name ?? "OVI DRIVE").toUpperCase()}</p>
            <p className="text-xs text-[#8e9196]">Dealership Intelligence &amp; Management System</p>
          </div>
        </div>
        <div className="relative max-w-lg">
          <div className="mb-6 h-px w-24 bg-[#c4a46c]" />
          <h1 className="font-display text-[52px] leading-[1.05] font-medium text-[#f4f2ed]">
            {company?.product_tagline ?? "One Platform. Complete Business Control."}
          </h1>
          <p className="mt-6 text-[15px] leading-relaxed text-[#a9acb1]">
            Every vehicle, customer, deal and transaction — connected from sourcing to delivery, with the controls
            and visibility management needs.
          </p>
        </div>
        <p className="relative text-xs text-[#6d7076]">{company?.company_name} · Internal system — authorised employees only</p>
      </section>

      <section className="flex items-center justify-center bg-canvas px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <p className="text-sm font-extrabold tracking-[0.28em] text-ink">{(company?.product_name ?? "OVI DRIVE").toUpperCase()}</p>
            <p className="text-xs text-ink-3">{company?.company_name}</p>
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-ink">Sign in</h2>
          <p className="mt-1 text-sm text-ink-3">Use the account your administrator created for you.</p>
          <LoginForm demo={demo} />
        </div>
      </section>
    </div>
  );
}
