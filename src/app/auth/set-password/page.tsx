import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { z } from "zod";
import { TextField } from "@/components/ui/fields";
import { ActionForm, SubmitButton } from "@/components/ui/interactive";
import type { ActionResult } from "@/lib/action-result";
import { supabaseServer } from "@/server/auth/session";
import { env } from "@/server/env";

export const metadata: Metadata = { title: "Set your password" };
export const dynamic = "force-dynamic";

const strong = z.string()
  .min(10, "Use at least 10 characters")
  .regex(/[a-z]/, "Include a lowercase letter")
  .regex(/[A-Z]/, "Include an uppercase letter")
  .regex(/\d/, "Include a number");

async function setPassword(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  "use server";
  const password = String(fd.get("password") ?? "");
  const confirm = String(fd.get("confirm") ?? "");
  const parsed = strong.safeParse(password);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]!.message, fieldErrors: { password: parsed.error.issues[0]!.message } };
  if (password !== confirm) return { ok: false, error: "Passwords do not match.", fieldErrors: { confirm: "Does not match" } };
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { ok: false, error: error.message };
  return { ok: true, message: "Password set", redirectTo: "/dashboard" };
}

export default async function SetPasswordPage() {
  if (env().AUTH_MODE !== "supabase") redirect("/login");
  const supabase = await supabaseServer();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) redirect("/login?error=link");
  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas px-6">
      <div className="w-full max-w-sm">
        <h1 className="text-2xl font-bold text-ink">Set your password</h1>
        <p className="mt-1 text-sm text-ink-3">Choose a strong password for your OVI DRIVE account.</p>
        <ActionForm action={setPassword} className="mt-6 space-y-4">
          <TextField label="New password" name="password" type="password" autoComplete="new-password" required />
          <TextField label="Confirm password" name="confirm" type="password" autoComplete="new-password" required />
          <SubmitButton className="w-full">Save password</SubmitButton>
        </ActionForm>
      </div>
    </div>
  );
}
