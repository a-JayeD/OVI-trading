"use client";

import { GitCompare, X } from "lucide-react";
import Link from "next/link";
import { createContext, use, useState, type ReactNode } from "react";
import { buttonClass } from "../ui/primitives";

const Ctx = createContext<{ ids: string[]; toggle: (id: string) => void; clear: () => void } | null>(null);
const MAX = 3;

export function CompareProvider({ children }: { children: ReactNode }) {
  const [ids, setIds] = useState<string[]>([]);
  const toggle = (id: string) =>
    setIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : cur.length >= MAX ? cur : [...cur, id]));
  return (
    <Ctx value={{ ids, toggle, clear: () => setIds([]) }}>
      {children}
      {ids.length > 0 && (
        <div className="fixed inset-x-0 bottom-4 z-40 flex justify-center px-4">
          <div className="animate-fade-up flex items-center gap-3 rounded-xl border border-line bg-surface px-4 py-2.5 shadow-[var(--shadow-pop)]">
            <GitCompare className="h-4 w-4 text-gold-ink" />
            <span className="text-[13px] font-semibold text-ink">{ids.length} selected</span>
            <span className="text-xs text-ink-3">(up to {MAX})</span>
            <Link href={`/inventory/compare?ids=${ids.join(",")}`} className={buttonClass("primary", "sm")} aria-disabled={ids.length < 2}>
              Compare
            </Link>
            <button onClick={() => setIds([])} className="rounded-md p-1 text-ink-3 hover:bg-surface-3" aria-label="Clear selection">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </Ctx>
  );
}

export function CompareCheckbox({ id }: { id: string }) {
  const c = use(Ctx);
  if (!c) return null;
  const checked = c.ids.includes(id);
  return (
    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-surface/90 px-1.5 py-1 text-[11px] font-semibold text-ink-2 backdrop-blur" title="Add to comparison">
      <input type="checkbox" checked={checked} onChange={() => c.toggle(id)} className="h-3.5 w-3.5 accent-[#111315]" aria-label="Compare this vehicle" />
      <span className="hidden sm:inline">Compare</span>
    </label>
  );
}
