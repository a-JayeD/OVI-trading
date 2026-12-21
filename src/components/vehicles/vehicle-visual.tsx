/* eslint-disable @next/next/no-img-element -- images are streamed through an authorised route */
import { cn } from "../ui/primitives";

const SILHOUETTES: Record<string, string> = {
  suv: "M30 118 L36 88 Q40 74 56 70 L104 64 Q118 44 142 40 L232 38 Q252 38 266 52 L292 68 L338 74 Q362 78 368 96 L370 118",
  mpv: "M30 118 L34 84 Q38 66 58 60 L96 56 Q114 34 146 32 L250 32 Q276 32 290 50 L310 72 L344 78 Q364 82 368 100 L370 118",
  sedan: "M28 118 L32 98 Q36 86 54 84 L104 78 Q132 52 168 48 L232 48 Q258 50 276 68 L300 84 L344 88 Q364 92 368 106 L370 118",
  pickup: "M28 118 L32 90 Q36 78 54 76 L100 72 Q118 50 142 48 L196 48 L210 76 L360 80 Q368 84 370 100 L370 118",
  coupe: "M28 118 L32 100 Q38 88 60 86 L118 80 Q150 56 186 54 L236 56 Q262 62 284 80 L344 90 Q364 94 368 108 L370 118",
  hatchback: "M34 118 L38 92 Q42 80 60 78 L110 72 Q132 48 164 46 L248 46 Q266 48 276 62 L300 92 L350 96 Q364 100 366 110 L366 118",
};

/** Elegant line-art placeholder used until real photographs are uploaded. */
export function VehiclePlaceholder({ body, label, className }: { body?: string | null; label?: string; className?: string }) {
  const d = SILHOUETTES[body ?? ""] ?? SILHOUETTES.suv!;
  return (
    <div className={cn("relative flex items-center justify-center overflow-hidden bg-gradient-to-br from-surface-3 to-surface-2", className)}>
      <svg viewBox="0 0 400 160" className="w-[78%] max-w-[420px] text-ink-4/70" fill="none" aria-hidden>
        <path d={d} stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        <line x1="20" y1="119" x2="380" y2="119" stroke="currentColor" strokeWidth="1" opacity="0.5" />
        <circle cx="104" cy="118" r="20" stroke="currentColor" strokeWidth="2.2" className="fill-[var(--surface-2)]" />
        <circle cx="104" cy="118" r="8" stroke="currentColor" strokeWidth="1.5" />
        <circle cx="300" cy="118" r="20" stroke="currentColor" strokeWidth="2.2" className="fill-[var(--surface-2)]" />
        <circle cx="300" cy="118" r="8" stroke="currentColor" strokeWidth="1.5" />
        <path d="M160 64 L160 40 M150 66 L240 62" stroke="var(--gold)" strokeWidth="1.2" opacity="0.6" />
      </svg>
      {label && (
        <span className="absolute bottom-2 left-3 text-[10px] font-semibold uppercase tracking-[0.18em] text-ink-4">{label}</span>
      )}
    </div>
  );
}

export function VehicleImage({
  imageId,
  body,
  alt,
  className,
  placeholderLabel,
}: {
  imageId: string | null | undefined;
  body?: string | null;
  alt: string;
  className?: string;
  placeholderLabel?: string;
}) {
  if (!imageId) return <VehiclePlaceholder body={body} label={placeholderLabel} className={className} />;
  return (
    <div className={cn("overflow-hidden bg-surface-3", className)}>
      <img src={`/api/files/vehicle-image/${imageId}`} alt={alt} loading="lazy" className="h-full w-full object-cover" />
    </div>
  );
}
