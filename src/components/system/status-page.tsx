import type { ReactNode } from "react";

export function StatusPage({ code, title, children, action }: { code: string; title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex min-h-[70dvh] flex-col items-center justify-center px-6 text-center">
      <p className="font-display text-6xl font-medium text-gold">{code}</p>
      <div className="my-5 h-px w-16 bg-gold/60" />
      <h1 className="text-xl font-bold text-ink">{title}</h1>
      <div className="mt-2 max-w-md text-sm text-ink-3">{children}</div>
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}
