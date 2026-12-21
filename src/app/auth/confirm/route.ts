import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { supabaseServer } from "@/server/auth/session";
import { env } from "@/server/env";

/** Landing point for Supabase invitation and password-reset emails (AUTH_MODE=supabase). */
export async function GET(req: Request) {
  const url = new URL(req.url);
  if (env().AUTH_MODE !== "supabase") return NextResponse.redirect(new URL("/login", url));
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;
  if (tokenHash && type && ["invite", "recovery", "email", "signup"].includes(type)) {
    const supabase = await supabaseServer();
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (!error) return NextResponse.redirect(new URL("/auth/set-password", url));
  }
  return NextResponse.redirect(new URL("/login?error=link", url));
}
