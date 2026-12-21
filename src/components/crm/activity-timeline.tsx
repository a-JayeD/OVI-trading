import { CalendarCheck, Car, Clock, Footprints, GitBranch, Mail, MessageCircle, Phone, StickyNote, Users } from "lucide-react";
import { CompleteFollowUpButton } from "@/app/(app)/crm/crm-client";
import { completeFollowUp } from "@/app/(app)/crm/actions";
import { fmtDateTime, humanize, relative } from "@/lib/format";
import type { ActivityRow } from "@/server/queries/crm";
import { Badge, cn, EmptyState } from "../ui/primitives";

const ICON: Record<string, typeof Phone> = {
  call: Phone, whatsapp: MessageCircle, email: Mail, sms: MessageCircle, meeting: Users, showroom_visit: Footprints,
  test_drive: Car, note: StickyNote, follow_up: CalendarCheck, stage_change: GitBranch, assignment: GitBranch,
};

export function ActivityTimeline({ items, path, showLead = false }: { items: ActivityRow[]; path: string; showLead?: boolean }) {
  if (items.length === 0) return <EmptyState title="No activity yet" description="Log calls, visits and notes so the whole team has the history." />;
  const now = new Date();
  return (
    <ol className="space-y-1">
      {items.map((a) => {
        const Icon = ICON[a.activity_type] ?? StickyNote;
        const isTask = a.activity_type === "follow_up";
        const open = isTask && !a.completed_at;
        const overdue = open && a.due_at && new Date(a.due_at) < now;
        const system = a.activity_type === "stage_change" || a.activity_type === "assignment";
        return (
          <li key={a.id} className={cn("flex gap-3 rounded-lg px-2 py-2.5", open && "bg-surface-2")}>
            <span className={cn(
              "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
              system ? "bg-surface-3 text-ink-4" : open ? (overdue ? "bg-[var(--tone-danger-bg)] text-[var(--tone-danger)]" : "bg-gold-soft text-gold-ink") : "bg-surface-3 text-ink-2",
            )}>
              {open ? <Clock className="h-3.5 w-3.5" /> : <Icon className="h-3.5 w-3.5" />}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <p className={cn("text-[13px]", system ? "text-ink-3" : "font-semibold text-ink")}>{a.summary}</p>
                {isTask && (open
                  ? <Badge tone={overdue ? "danger" : "accent"}>{overdue ? `Overdue ${relative(a.due_at)}` : `Due ${fmtDateTime(a.due_at)}`}</Badge>
                  : <Badge tone="success">Done</Badge>)}
              </div>
              {a.outcome && <p className="mt-0.5 text-[13px] text-ink-2">→ {a.outcome}</p>}
              <p className="mt-0.5 text-[11px] text-ink-4">
                {system ? "" : humanize(a.activity_type) + (a.direction ? ` · ${a.direction}` : "") + " · "}
                {fmtDateTime(isTask ? (a.completed_at ?? a.due_at) : a.occurred_at)}
                {a.employee_name ? ` · ${a.employee_name}` : ""}
                {showLead && a.lead_no ? ` · ${a.lead_no}` : ""}
              </p>
            </div>
            {open && <CompleteFollowUpButton action={completeFollowUp.bind(null, a.id, path)} />}
          </li>
        );
      })}
    </ol>
  );
}

/** Click-to-call / click-to-WhatsApp. WhatsApp opens the official wa.me link — no unofficial automation. */
export function ContactLinks({ phone, name }: { phone: string; name: string }) {
  const digits = phone.replace(/\D/g, "");
  const intl = digits.startsWith("880") ? digits : digits.startsWith("0") ? "88" + digits : digits;
  const text = encodeURIComponent(`Assalamu Alaikum ${name.split(" ")[0]}, `);
  return (
    <div className="flex flex-wrap gap-2">
      <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-[13px] font-semibold text-ink hover:bg-surface-2">
        <Phone className="h-3.5 w-3.5" /> Call
      </a>
      <a href={`https://wa.me/${intl}?text=${text}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-[13px] font-semibold text-ink hover:bg-surface-2">
        <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
      </a>
    </div>
  );
}
