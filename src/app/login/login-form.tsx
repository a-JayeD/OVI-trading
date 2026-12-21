"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Loader2, LockKeyhole } from "lucide-react";
import { Input } from "@/components/ui/fields";
import { Button, Notice } from "@/components/ui/primitives";
import type { ActionResult } from "@/lib/action-result";
import { signInAction } from "./actions";

function Submit() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="primary" size="lg" className="w-full" disabled={pending}>
      {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <LockKeyhole className="h-4 w-4" />}
      {pending ? "Signing in…" : "Sign in"}
    </Button>
  );
}

export function LoginForm({ demo }: { demo: { password: string; accounts: { role: string; email: string }[] } | null }) {
  const [state, action] = useActionState(signInAction, { ok: true } as ActionResult);
  const fill = (email: string) => {
    const form = document.getElementById("login-form") as HTMLFormElement | null;
    if (!form) return;
    (form.elements.namedItem("email") as HTMLInputElement).value = email;
    (form.elements.namedItem("password") as HTMLInputElement).value = demo?.password ?? "";
  };
  return (
    <>
      <form id="login-form" action={action} className="mt-8 space-y-4">
        {!state.ok && <Notice tone="danger">{state.error}</Notice>}
        <div>
          <label htmlFor="email" className="mb-1.5 block text-[13px] font-semibold text-ink-2">Work email</label>
          <Input id="email" name="email" type="email" autoComplete="username" required autoFocus />
        </div>
        <div>
          <label htmlFor="password" className="mb-1.5 block text-[13px] font-semibold text-ink-2">Password</label>
          <Input id="password" name="password" type="password" autoComplete="current-password" required />
        </div>
        <Submit />
        <p className="text-center text-xs text-ink-3">
          Forgot your password? Ask an administrator to send a reset link.
        </p>
      </form>
      {demo && (
        <div className="mt-8 rounded-xl border border-dashed border-line-strong bg-surface p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-gold-ink">Demo accounts</p>
          <p className="mt-1 text-xs text-ink-3">Synthetic users for the demonstration environment. Click to fill.</p>
          <div className="mt-3 grid gap-1">
            {demo.accounts.map((a) => (
              <button
                key={a.email}
                type="button"
                onClick={() => fill(a.email)}
                className="flex items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[13px] hover:bg-surface-3"
              >
                <span className="font-semibold text-ink">{a.role}</span>
                <span className="truncate pl-3 text-xs text-ink-3">{a.email}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
