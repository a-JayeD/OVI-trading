import { Clock, Mail, MapPin, MessageCircle, Phone } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { env, isDemo } from "@/server/env";
import { companyProfile, phoneDigits } from "@/server/queries/showroom";

// Live stock and company details: render per request, never at build time
// (the build has no database).
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const company = await companyProfile();
  const name = company?.company_name ?? "Showroom";
  return {
    title: { default: `${name} · Vehicles for sale`, template: `%s · ${name}` },
    description: company?.slogan ?? `Vehicles currently available from ${name}.`,
    // Search engines may index the showroom only once management has
    // confirmed the company details shown on it.
    robots: company?.details_verified && !isDemo() ? { index: true, follow: true } : { index: false, follow: false },
  };
}

export default async function ShowroomLayout({ children }: { children: React.ReactNode }) {
  if (env().PUBLIC_SHOWROOM !== "true") notFound();
  const company = await companyProfile();
  const name = company?.company_name ?? "Showroom";
  const tel = phoneDigits(company?.phone);
  const wa = phoneDigits(company?.whatsapp_number);

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      {isDemo() && (
        <div className="bg-[var(--tone-warning-bg)] px-4 py-1.5 text-center text-xs font-semibold text-[var(--tone-warning)]">
          Demonstration environment: vehicles, prices and enquiries are sample data.
        </div>
      )}
      {!isDemo() && company && !company.details_verified && (
        <div className="bg-surface-3 px-4 py-1.5 text-center text-xs font-semibold text-ink-3">
          Preview: company details are awaiting confirmation by management.
        </div>
      )}
      <header className="bg-[#111315] text-[#f4f2ed]">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <Link href="/showroom" className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#c4a46c]/50 bg-[#1b1d20]">
              <span className="font-display text-[24px] leading-none font-semibold text-[#c4a46c]">{name.charAt(0)}</span>
            </span>
            <span>
              <span className="block text-[15px] font-extrabold tracking-[0.2em]">{name.toUpperCase()}</span>
              {company?.slogan && <span className="block text-xs text-[#8e9196]">{company.slogan}</span>}
            </span>
          </Link>
          <nav className="flex items-center gap-2 text-sm">
            <Link href="/showroom" className="hidden rounded-lg px-3 py-2 font-semibold text-[#d9d6cf] hover:bg-white/5 sm:inline">Vehicles</Link>
            {wa && (
              <a href={`https://wa.me/${wa.replace(/^\+/, "")}`} target="_blank" rel="noopener noreferrer"
                className="hidden items-center gap-2 rounded-lg px-3 py-2 font-semibold text-[#d9d6cf] hover:bg-white/5 md:inline-flex">
                <MessageCircle className="h-4 w-4" /> WhatsApp
              </a>
            )}
            {tel && (
              <a href={`tel:${tel}`} className="inline-flex items-center gap-2 rounded-lg bg-[#c4a46c] px-3.5 py-2 font-semibold text-[#111315] hover:brightness-95">
                <Phone className="h-4 w-4" /> <span className="hidden sm:inline">{company?.phone}</span><span className="sm:hidden">Call</span>
              </a>
            )}
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-5 py-8 sm:px-8 sm:py-10">{children}</main>

      <footer className="border-t border-line bg-surface">
        <div className="mx-auto grid max-w-7xl gap-6 px-5 py-8 text-sm text-ink-3 sm:grid-cols-3 sm:px-8">
          <div>
            <p className="font-semibold text-ink">{name}</p>
            {company?.slogan && <p className="mt-1">{company.slogan}</p>}
          </div>
          <ul className="space-y-1.5">
            {company?.address && <li className="flex gap-2"><MapPin className="mt-0.5 h-4 w-4 shrink-0" /> {company.address}</li>}
            {company?.opening_hours && <li className="flex gap-2"><Clock className="mt-0.5 h-4 w-4 shrink-0" /> {company.opening_hours}</li>}
          </ul>
          <ul className="space-y-1.5">
            {tel && <li className="flex gap-2"><Phone className="mt-0.5 h-4 w-4 shrink-0" /> <a href={`tel:${tel}`} className="hover:text-ink">{company?.phone}</a></li>}
            {company?.email && <li className="flex gap-2"><Mail className="mt-0.5 h-4 w-4 shrink-0" /> <a href={`mailto:${company.email}`} className="hover:text-ink">{company.email}</a></li>}
          </ul>
        </div>
        <p className="border-t border-line px-5 py-3 text-center text-xs text-ink-4">
          Prices are in Bangladeshi Taka and may change without notice. Availability is confirmed when you contact us.
        </p>
      </footer>
    </div>
  );
}
