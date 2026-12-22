import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { TextField } from "@/components/ui/fields";
import { ActionForm, SubmitButton } from "@/components/ui/interactive";
import type { ActionResult } from "@/lib/action-result";
import { strongPassword } from "@/lib/password";
import { changePassword } from "@/server/auth/accounts";
import { rateLimit } from "@/server/auth/rate-limit";
import { getSessionUserId, supabaseServer } from "@/server/auth/session";
import { isDemo, ownsPasswords } from "@/server/env";

export const metadata: Metadata = { title: "Set your password" };
export const dynamic = "force-dynamic";

async function setPassword(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  "use server";
  const password = String(fd.get("password") ?? "");
  const confirm = String(fd.get("confirm") ?? "");
  const parsed = strongPassword.safeParse(password);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]!.message, fieldErrors: { password: parsed.error.issues[0]!.message } };
  if (password !== confirm) return { ok: false, error: "Passwords do not match.", fieldErrors: { confirm: "Does not match" } };

  if (ownsPasswords()) {
    const userId = await getSessionUserId();
    if (!userId || isDemo()) return { ok: false, error: "Please sign in again." };
    const limit = await rateLimit(`password-change:${userId}`, 5, 15 * 60_000);
    if (!limit.allowed) return { ok: false, error: "Too many attempts. Please try again in 15 minutes." };
    const current = String(fd.get("current") ?? "");
    if (password === current) return { ok: false, error: "Choose a password that differs from the current one.", fieldErrors: { password: "Must be different" } };
    if (!(await changePassword(userId, current, password))) {
      return { ok: false, error: "Your current password is not correct.", fieldErrors: { current: "Incorrect password" } };
    }
  } else {
    const supabase = await supabaseServer();
    const { error } = await supabase.auth.updateUser({ password });
    if (error) return { ok: false, error: error.message };
  }
  return { ok: true, message: "Password set", redirectTo: "/dashboard" };
}

export default async function SetPasswordPage() {
  const own = ownsPasswords();
  if (own && isDemo()) redirect("/login"); // demo accounts are shared
  if (!(await getSessionUserId())) redirect(own ? "/login" : "/login?error=link");
  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas px-6">
      <div className="w-full max-w-sm">
        <h1 className="text-2xl font-bold text-ink">Set your password</h1>
        <p className="mt-1 text-sm text-ink-3">Choose a strong password for your OVI DRIVE account.</p>
        <ActionForm action={setPassword} className="mt-6 space-y-4">
          {own && <TextField label="Current or temporary password" name="current" type="password" autoComplete="current-password" required />}
          <TextField label="New password" name="password" type="password" autoComplete="new-password" required />
          <TextField label="Confirm password" name="confirm" type="password" autoComplete="new-password" required />
          <SubmitButton className="w-full">Save password</SubmitButton>
        </ActionForm>
      </div>
    </div>
  );
}
