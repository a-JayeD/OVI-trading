"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { strongPassword } from "@/lib/password";
import { formObject, runAction, zf } from "@/server/actions";
import { createFirstOwner, setupAvailable, setupCodeMatches } from "@/server/auth/accounts";
import { rateLimit } from "@/server/auth/rate-limit";
import { requestMeta, signIn } from "@/server/auth/session";

const schema = z.object({
  code: zf.required("Setup code", 200),
  full_name: zf.required("Full name", 160).pipe(z.string().min(2, "Enter your full name")),
  email: z.string({ error: "Email is required" }).trim().toLowerCase().email("Enter a valid email").max(200),
});

export async function createOwner(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  return runAction(async (): Promise<ActionResult> => {
    const { ip } = await requestMeta();
    const limit = await rateLimit(`setup:${ip}`, 10, 15 * 60_000);
    if (!limit.allowed) return { ok: false, error: "Too many attempts. Please try again in 15 minutes." };
    if (!(await setupAvailable())) return { ok: false, error: "Setup is already complete. Please sign in." };

    const d = schema.parse(formObject(fd));
    if (!setupCodeMatches(d.code)) return { ok: false, error: "The setup code is not correct.", fieldErrors: { code: "Incorrect code" } };
    // Passwords are read untrimmed, exactly as typed.
    const password = String(fd.get("password") ?? "");
    const parsed = strongPassword.safeParse(password);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]!.message, fieldErrors: { password: parsed.error.issues[0]!.message } };
    if (password !== String(fd.get("confirm") ?? "")) return { ok: false, error: "Passwords do not match.", fieldErrors: { confirm: "Does not match" } };

    if (!(await createFirstOwner({ fullName: d.full_name, email: d.email, password }))) {
      return { ok: false, error: "Setup is already complete. Please sign in." };
    }
    const session = await signIn(d.email, password);
    redirect(session.ok ? "/dashboard" : "/login");
  });
}
