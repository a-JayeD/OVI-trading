import { Clock, Mail, MapPin, MessageCircle, Phone } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ThemeToggle } from "@/components/ui/theme-toggle";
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

/** Public website. Defaults to light theme and follows the saved light/dark preference on <html>. */
export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  if (env().PUBLIC_SHOWROOM !== "true") redirect("/login");
  const company = await companyProfile();
  const name = company?.company_name ?? "Showroom";
  const tel = phoneDigits(company?.phone);
  const wa = phoneDigits(company?.whatsapp_number);
  const navLink = "rounded-lg px-2 py-2 font-semibold text-ink-2 transition-colors hover:text-gold-ink sm:px-3";

  return (
    <div className="flex min-h-dvh flex-col bg-canvas text-ink">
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
        <div className="mx-auto flex h-[72px] max-w-7xl items-center justify-between gap-2 px-4 sm:gap-4 sm:px-8">
          <Link href="/" className="flex min-w-0 items-center gap-2 sm:gap-3">
            <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-gold-ink/35 bg-gold-soft/70 dark:border-gold/60 dark:bg-transparent sm:h-10 sm:w-10">
              <span className="font-display text-[21px] leading-none font-semibold text-gold-ink dark:text-gold sm:text-[24px]">{name.charAt(0)}</span>
            </span>
            <span className="truncate font-display text-[20px] leading-none font-semibold tracking-wide sm:text-[24px]">{name}</span>
          </Link>
          <nav aria-label="Main" className="flex shrink-0 items-center gap-1 text-sm">
            <Link href="/showroom" className={navLink}>Vehicles</Link>
            <Link href="/#visit" className={`${navLink} hidden md:inline`}>Visit us</Link>
            <Link href="/login" className={`${navLink} hidden md:inline`}>Staff sign in</Link>
            <ThemeToggle variant="pill" className="ml-0.5 sm:ml-1" />
            {tel && (
              <a href={`tel:${tel}`} aria-label={`Call ${company?.phone}`} className="ml-1 inline-flex h-9 w-9 items-center justify-center gap-2 rounded-full bg-gold font-semibold text-[#111315] shadow-sm transition hover:brightness-95 dark:hover:brightness-110 sm:h-10 sm:w-auto sm:px-4">
                <Phone className="h-4 w-4" /> <span className="hidden sm:inline">{company?.phone}</span>
              </a>
            )}
          </nav>
        </div>
      </header>

      <main className="flex-1">{children}</main>

      <footer className="border-t border-line bg-surface-2 dark:bg-[#090a0b]">
        <div className="mx-auto grid max-w-7xl gap-10 px-5 py-14 text-sm text-ink-3 sm:px-8 md:grid-cols-[1.3fr_1fr_1fr]">
          <div>
            <p className="font-display text-3xl font-semibold text-ink">{name}</p>
            {company?.slogan && <p className="mt-2">{company.slogan}</p>}
          </div>
          <ul className="space-y-3">
            {company?.address && <li className="flex gap-2.5"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-gold-ink dark:text-gold" /> {company.address}</li>}
            {company?.opening_hours && <li className="flex gap-2.5"><Clock className="mt-0.5 h-4 w-4 shrink-0 text-gold-ink dark:text-gold" /> {company.opening_hours}</li>}
          </ul>
          <ul className="space-y-3">
            {tel && <li><a href={`tel:${tel}`} className="flex gap-2.5 hover:text-ink"><Phone className="mt-0.5 h-4 w-4 shrink-0 text-gold-ink dark:text-gold" /> {company?.phone}</a></li>}
            {wa && <li><a href={`https://wa.me/${wa.replace(/^\+/, "")}`} target="_blank" rel="noopener noreferrer" className="flex gap-2.5 hover:text-ink"><MessageCircle className="mt-0.5 h-4 w-4 shrink-0 text-gold-ink dark:text-gold" /> WhatsApp</a></li>}
            {company?.email && <li><a href={`mailto:${company.email}`} className="flex gap-2.5 break-all hover:text-ink"><Mail className="mt-0.5 h-4 w-4 shrink-0 text-gold-ink dark:text-gold" /> {company.email}</a></li>}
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
