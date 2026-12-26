"use client";
/* eslint-disable @next/next/no-img-element -- public photos are streamed through /api/public/images */

import { CheckCircle2, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { Field, Input, Select, Textarea } from "@/components/ui/fields";
import { Button, cn, Notice } from "@/components/ui/primitives";
import { VehiclePlaceholder } from "@/components/vehicles/vehicle-visual";
import type { EnquiryState } from "./actions";

export function Gallery({ imageIds, title, body, credits = {} }: { imageIds: string[]; title: string; body?: string; credits?: Record<string, string> }) {
  const [active, setActive] = useState(0);
  const n = imageIds.length;
  if (n === 0) {
    return <VehiclePlaceholder body={body} className="aspect-[16/10] w-full rounded-2xl" label="Photos coming soon" />;
  }
  const go = (d: number) => setActive((a) => (a + d + n) % n);
  const credit = credits[imageIds[active]!];
  const arrow = "absolute top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur transition hover:bg-gold hover:text-[#111315]";
  return (
    <div>
      <div className="relative aspect-[16/10] overflow-hidden rounded-2xl bg-surface-3">
        <img src={`/api/public/images/${imageIds[active]}`} alt={`${title}, photo ${active + 1} of ${n}`} className="h-full w-full object-cover" />
        {n > 1 && (
          <>
            <button type="button" onClick={() => go(-1)} aria-label="Previous photo" className={cn(arrow, "left-3")}><ChevronLeft className="h-5 w-5" /></button>
            <button type="button" onClick={() => go(1)} aria-label="Next photo" className={cn(arrow, "right-3")}><ChevronRight className="h-5 w-5" /></button>
            <span className="absolute right-3 bottom-3 rounded-full bg-black/60 px-3 py-1 text-xs font-semibold text-white tabular-nums backdrop-blur">{active + 1} / {n}</span>
          </>
        )}
      </div>
      {credit && <p className="mt-2 text-xs text-ink-3">Representative photo of this model. {credit}</p>}
      {n > 1 && (
        <div className="mt-3 grid grid-cols-4 gap-2 sm:grid-cols-6">
          {imageIds.map((id, i) => (
            <button key={id} type="button" onClick={() => setActive(i)} aria-label={`Show photo ${i + 1}`} aria-current={i === active}
              className={cn("aspect-[4/3] overflow-hidden rounded-lg border-2 bg-surface-3", i === active ? "border-gold-ink dark:border-gold" : "border-transparent opacity-70 hover:opacity-100")}>
              <img src={`/api/public/images/${id}`} alt="" loading="lazy" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Send() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="gold" size="lg" className="w-full" disabled={pending}>
      {pending && <Loader2 className="h-4 w-4 animate-spin" />} {pending ? "Sending…" : "Send enquiry"}
    </Button>
  );
}

const TYPES = [
  { value: "price_request", label: "Price and availability" },
  { value: "test_drive", label: "Book a test drive" },
  { value: "showroom_visit", label: "Visit the showroom" },
  { value: "general", label: "Something else" },
];

export function EnquiryForm({ action, vehicleTitle, defaultType = "price_request" }: {
  action: (prev: EnquiryState, fd: FormData) => Promise<EnquiryState>;
  vehicleTitle?: string;
  defaultType?: string;
}) {
  const [state, formAction] = useActionState(action, { status: "idle" } as EnquiryState);
  const [type, setType] = useState(defaultType);
  if (state.status === "sent") {
    return (
      <div className="rounded-2xl border border-line bg-surface p-6 text-center shadow-[var(--shadow-card)]">
        <CheckCircle2 className="mx-auto h-8 w-8 text-[var(--tone-success)]" />
        <p className="mt-3 font-semibold text-ink">Thank you. We have your enquiry.</p>
        <p className="mt-1 text-sm text-ink-3">A member of our sales team will contact you shortly. Your reference is <span className="font-mono font-semibold text-ink">{state.reference}</span>.</p>
      </div>
    );
  }
  const err = (k: string) => (state.status === "error" ? state.fields?.[k] : undefined);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <form action={formAction} className="relative space-y-4 rounded-2xl border border-line bg-surface p-5 shadow-[var(--shadow-card)] sm:p-6" noValidate>
      <div>
        <p className="text-lg font-semibold text-ink">{vehicleTitle ? "Ask about this car" : "Send us a message"}</p>
        {vehicleTitle && <p className="text-[13px] text-ink-3">{vehicleTitle}</p>}
      </div>
      {state.status === "error" && <Notice tone="danger">{state.error}</Notice>}
      <Field label="What would you like?" name="type">
        {(a) => <Select {...a} name="type" value={type} onChange={(e) => setType(e.target.value)}>{TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</Select>}
      </Field>
      <Field label="Your name" name="name" required error={err("name")}>
        {(a) => <Input {...a} name="name" required autoComplete="name" maxLength={120} />}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Phone" name="phone" required error={err("phone")}>
          {(a) => <Input {...a} name="phone" type="tel" required autoComplete="tel" maxLength={30} placeholder="01XXX-XXXXXX" />}
        </Field>
        <Field label="Email (optional)" name="email" error={err("email")}>
          {(a) => <Input {...a} name="email" type="email" autoComplete="email" maxLength={200} />}
        </Field>
      </div>
      {(type === "test_drive" || type === "showroom_visit") && (
        <Field label="Preferred date" name="preferredDate" error={err("preferredDate")}>
          {(a) => <Input {...a} name="preferredDate" type="date" min={today} />}
        </Field>
      )}
      <Field label="Message (optional)" name="message" error={err("message")}>
        {(a) => <Textarea {...a} name="message" rows={3} maxLength={2000} placeholder="Anything we should know, e.g. trade-in or financing questions" />}
      </Field>
      {/* Honeypot for bots; hidden from people and assistive technology. */}
      <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label>Website<input name="website" tabIndex={-1} autoComplete="off" defaultValue="" /></label>
      </div>
      <Send />
      <p className="text-xs text-ink-4">We use your details only to respond to this enquiry.</p>
    </form>
  );
}
