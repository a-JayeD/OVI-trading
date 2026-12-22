import { Clock, Mail, MapPin, MessageCircle, Phone } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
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

/** Public website. Always dark: the "dark" class re-scopes the design tokens for everything inside. */
export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  if (env().PUBLIC_SHOWROOM !== "true") redirect("/login");
  const company = await companyProfile();
  const name = company?.company_name ?? "Showroom";
  const tel = phoneDigits(company?.phone);
  const wa = phoneDigits(company?.whatsapp_number);
  const navLink = "rounded-lg px-3 py-2 font-semibold text-ink-2 transition-colors hover:text-gold";

  return (
    <div className="dark flex min-h-dvh flex-col bg-canvas text-ink">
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
      <header className="sticky top-0 z-40 border-b border-line bg-canvas/90 backdrop-blur-md">
        <div className="mx-auto flex h-[72px] max-w-7xl items-center justify-between gap-4 px-5 sm:px-8">
          <Link href="/" className="flex min-w-0 items-center gap-3">
            <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-gold/60">
              <span className="font-display text-[24px] leading-none font-semibold text-gold">{name.charAt(0)}</span>
            </span>
            <span className="truncate font-display text-[24px] leading-none font-semibold tracking-wide">{name}</span>
          </Link>
          <nav aria-label="Main" className="flex shrink-0 items-center gap-1 text-sm">
            <Link href="/showroom" className={navLink}>Vehicles</Link>
            <Link href="/#visit" className={`${navLink} hidden md:inline`}>Visit us</Link>
            <Link href="/login" className={`${navLink} hidden md:inline`}>Staff sign in</Link>
            {tel && (
              <a href={`tel:${tel}`} aria-label={`Call ${company?.phone}`} className="ml-1 inline-flex h-10 items-center gap-2 rounded-full bg-gold px-3 font-semibold text-[#111315] transition hover:brightness-110 sm:px-4">
                <Phone className="h-4 w-4" /> <span className="hidden sm:inline">{company?.phone}</span>
              </a>
            )}
          </nav>
        </div>
      </header>

      <main className="flex-1">{children}</main>

      <footer className="border-t border-line bg-[#090a0b]">
        <div className="mx-auto grid max-w-7xl gap-10 px-5 py-14 text-sm text-ink-3 sm:px-8 md:grid-cols-[1.3fr_1fr_1fr]">
          <div>
            <p className="font-display text-3xl font-semibold text-ink">{name}</p>
            {company?.slogan && <p className="mt-2">{company.slogan}</p>}
          </div>
          <ul className="space-y-3">
            {company?.address && <li className="flex gap-2.5"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-gold" /> {company.address}</li>}
            {company?.opening_hours && <li className="flex gap-2.5"><Clock className="mt-0.5 h-4 w-4 shrink-0 text-gold" /> {company.opening_hours}</li>}
          </ul>
          <ul className="space-y-3">
            {tel && <li><a href={`tel:${tel}`} className="flex gap-2.5 hover:text-ink"><Phone className="mt-0.5 h-4 w-4 shrink-0 text-gold" /> {company?.phone}</a></li>}
            {wa && <li><a href={`https://wa.me/${wa.replace(/^\+/, "")}`} target="_blank" rel="noopener noreferrer" className="flex gap-2.5 hover:text-ink"><MessageCircle className="mt-0.5 h-4 w-4 shrink-0 text-gold" /> WhatsApp</a></li>}
            {company?.email && <li><a href={`mailto:${company.email}`} className="flex gap-2.5 break-all hover:text-ink"><Mail className="mt-0.5 h-4 w-4 shrink-0 text-gold" /> {company.email}</a></li>}
          </ul>
        </div>
        <div className="border-t border-line">
          <div className="mx-auto flex max-w-7xl flex-col gap-2 px-5 py-5 text-xs text-ink-3 sm:px-8 md:flex-row md:justify-between">
            <p>Prices are in Bangladeshi Taka and may change without notice. Photos may show the model rather than the exact car.</p>
            <Link href="/login" className="shrink-0 font-semibold hover:text-ink">Staff sign in</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
