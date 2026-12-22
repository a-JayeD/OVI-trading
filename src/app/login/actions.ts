"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { rateLimit } from "@/server/auth/rate-limit";
import { requestMeta, signIn } from "@/server/auth/session";

const schema = z.object({
  email: z.string().trim().email("Enter a valid email address").max(200),
  password: z.string().min(1, "Enter your password").max(200),
});

export async function signInAction(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const parsed = schema.safeParse({ email: formData.get("email"), password: formData.get("password") });
  if (!parsed.success) {
    return { ok: false, error: "Please enter your email and password.", fieldErrors: Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])) };
  }
  const { ip } = await requestMeta();
  const [perAccount, perIp] = await Promise.all([
    rateLimit(`login:${parsed.data.email.toLowerCase()}`, 5, 15 * 60_000),
    rateLimit(`login-ip:${ip}`, 30, 15 * 60_000),
  ]);
  if (!perAccount.allowed || !perIp.allowed) {
    const wait = Math.ceil(Math.max(perAccount.retryAfterSec, perIp.retryAfterSec) / 60);
    return { ok: false, error: `Too many sign-in attempts. Please try again in about ${wait} minute${wait === 1 ? "" : "s"}.` };
  }
  const result = await signIn(parsed.data.email, parsed.data.password);
  if (!result.ok) return { ok: false, error: result.error };
  redirect(result.mustChangePassword ? "/auth/set-password" : "/dashboard");
}
