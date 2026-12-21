"use client";

import { Car, FileText, Loader2, Search, User, KanbanSquare, KeyRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { Dialog as RDialog } from "radix-ui";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { globalSearch, type SearchHit } from "@/app/(app)/shell-actions";
import { cn } from "../ui/primitives";

const KIND_ICON = { vehicle: Car, customer: User, lead: KanbanSquare, quotation: FileText, sale: KeyRound };
const KIND_LABEL = { vehicle: "Vehicle", customer: "Customer", lead: "Lead", quotation: "Quotation", sale: "Sale" };

export function CommandSearch({ trigger }: { trigger: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [active, setActive] = useState(0);
  const [pending, start] = useTransition();
  const router = useRouter();
  const seq = useRef(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    const id = ++seq.current;
    const t = setTimeout(() => {
      start(async () => {
        const result = await globalSearch(q);
        if (id === seq.current) {
          setHits(result);
          setActive(0);
        }
      });
    }, 180);
    return () => clearTimeout(t);
  }, [query]);

  // Results only apply to a meaningful query; shorter input shows the hint instead.
  const visible = query.trim().length < 2 ? [] : hits;

  const go = (hit: SearchHit) => {
    setOpen(false);
    setQuery("");
    router.push(hit.href);
  };

  return (
    <RDialog.Root open={open} onOpenChange={setOpen}>
      <RDialog.Trigger asChild>{trigger}</RDialog.Trigger>
      <RDialog.Portal>
        <RDialog.Overlay className="fixed inset-0 z-50 bg-[#111315]/45 backdrop-blur-[2px]" />
        <RDialog.Content className="fixed top-[12vh] left-1/2 z-50 w-[min(92vw,620px)] -translate-x-1/2 overflow-hidden rounded-2xl border border-line bg-surface shadow-[var(--shadow-pop)]">
          <RDialog.Title className="sr-only">Search</RDialog.Title>
          <RDialog.Description className="sr-only">Search vehicles, customers, leads, quotations and sales</RDialog.Description>
          <div className="flex items-center gap-3 border-b border-line px-4">
            {pending ? <Loader2 className="h-4 w-4 animate-spin text-ink-3" /> : <Search className="h-4 w-4 text-ink-3" />}
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, visible.length - 1)); }
                if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
                if (e.key === "Enter" && visible[active]) go(visible[active]);
              }}
              placeholder="Stock no., chassis, model, customer name or phone, lead or quotation no."
              className="h-14 flex-1 bg-transparent text-[15px] text-ink placeholder:text-ink-4 focus:outline-none"
              aria-label="Search"
            />
          </div>
          <div className="max-h-[50vh] overflow-y-auto p-2">
            {query.trim().length < 2 ? (
              <p className="px-3 py-8 text-center text-[13px] text-ink-3">Type at least two characters. Results respect your access permissions.</p>
            ) : visible.length === 0 && !pending ? (
              <p className="px-3 py-8 text-center text-[13px] text-ink-3">No matching records.</p>
            ) : (
              <ul role="listbox">
                {visible.map((h, i) => {
                  const Icon = KIND_ICON[h.kind];
                  return (
                    <li key={h.kind + h.href} role="option" aria-selected={i === active}>
                      <button
                        onMouseEnter={() => setActive(i)}
                        onClick={() => go(h)}
                        className={cn("flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left", i === active && "bg-surface-3")}
                      >
                        <Icon className="h-4 w-4 shrink-0 text-ink-3" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-ink">{h.title}</span>
                          <span className="block truncate text-xs text-ink-3">{h.subtitle}</span>
                        </span>
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-4">{KIND_LABEL[h.kind]}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}
