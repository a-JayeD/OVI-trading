"use client";

import { useTransition } from "react";

/** Compact "move to stage" control for pipeline cards; submits on change. */
export function StageSelect({
  action, stages, current,
}: { action: (fd: FormData) => Promise<void>; stages: { code: string; label: string }[]; current: string }) {
  const [pending, start] = useTransition();
  return (
    <select
      aria-label="Move to stage"
      defaultValue={current}
      disabled={pending}
      onChange={(e) => {
        const fd = new FormData();
        fd.set("stage", e.target.value);
        start(() => action(fd));
      }}
      className="h-7 max-w-[130px] rounded-md border border-line bg-surface-2 px-1.5 text-[11px] font-semibold text-ink-2 focus:border-gold focus:outline-none disabled:opacity-50"
    >
      {stages.map((s) => (
        <option key={s.code} value={s.code}>{s.code === current ? s.label : `→ ${s.label}`}</option>
      ))}
    </select>
  );
}
