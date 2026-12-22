import "server-only";
import { createServerClient } from "@supabase/ssr";
import { jwtVerify, SignJWT } from "jose";
import { cookies, headers } from "next/headers";
import { withSystem } from "../db";
import { env, ownsPasswords } from "../env";

/**
 * Authentication.
 *
 *  • AUTH_MODE=supabase (production): Supabase Auth issues and refreshes the
 *    session; employees are invite-only (disable public sign-ups in the
 *    Supabase dashboard). Optional MFA is configured in Supabase.
 *  • AUTH_MODE=password (production on plain Postgres, e.g. Neon): passwords
 *    are verified against the bcrypt hashes in auth.users and an HS256-signed,
 *    httpOnly session cookie is issued. Accounts are created by an administrator.
 *  • AUTH_MODE=local (demo / development only, enforced by env validation):
 *    the same mechanism with demo accounts.
 *
 * Either way the app only ever receives a verified user id, which it passes
 * to Postgres as the JWT `sub` claim so that RLS identifies the user.
 */

const LOCAL_COOKIE = "ovi_session";
const SESSION_HOURS = 8;

function localKey() {
  const e = env();
  return new TextEncoder().encode(e.AUTH_MODE === "password" ? e.AUTH_SECRET! : e.LOCAL_AUTH_SECRET!);
}

export async function supabaseServer() {
  const e = env();
  const store = await cookies();
  return createServerClient(e.NEXT_PUBLIC_SUPABASE_URL!, e.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // Called from a Server Component: the proxy refreshes the cookies instead.
        }
      },
    },
  });
}

/** The verified auth user id for this request, or null. */
export async function getSessionUserId(): Promise<string | null> {
  if (ownsPasswords()) {
    const token = (await cookies()).get(LOCAL_COOKIE)?.value;
    if (!token) return null;
    try {
      const { payload } = await jwtVerify(token, localKey(), { algorithms: ["HS256"], issuer: "ovi-drive" });
      return typeof payload.sub === "string" ? payload.sub : null;
    } catch {
      return null;
    }
  }
  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) return null;
  return data.claims.sub;
}

export async function requestMeta() {
  const h = await headers();
  return {
    ip: (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "unknown",
    userAgent: (h.get("user-agent") ?? "").slice(0, 200),
  };
}

async function logSecurity(action: string, userId: string | null, context: Record<string, unknown>) {
  await withSystem((sql) =>
    sql`select audit.log_security_event(${action}, ${userId}::uuid, ${sql.json(context as never)})`,
  ).catch((err) => console.error("security audit failed", err));
}

export type SignInResult = { ok: true; mustChangePassword: boolean } | { ok: false; error: string };

export async function signIn(email: string, password: string): Promise<SignInResult> {
  const meta = await requestMeta();
  const normalized = email.trim().toLowerCase();
  let userId: string | null = null;
  let mustChangePassword = false;

  if (ownsPasswords()) {
    const rows = await withSystem((sql) => sql<{ id: string; must_change: boolean }[]>`
      select id, coalesce((raw_app_meta_data ->> 'must_change_password')::boolean, false) as must_change
      from auth.users
      where lower(email) = ${normalized}
        and encrypted_password is not null
        and encrypted_password = extensions.crypt(${password}, encrypted_password)
        and (banned_until is null or banned_until < now())`);
    userId = rows[0]?.id ?? null;
    mustChangePassword = rows[0]?.must_change ?? false;
  } else {
    const supabase = await supabaseServer();
    const { data, error } = await supabase.auth.signInWithPassword({ email: normalized, password });
    userId = error ? null : (data.user?.id ?? null);
  }

  if (!userId) {
    await logSecurity("auth.sign_in_failed", null, { email: normalized, ...meta });
    return { ok: false, error: "Incorrect email or password." };
  }

  const [employee] = await withSystem((sql) => sql<{ id: string; account_status: string }[]>`
    select id, account_status from public.employees where user_id = ${userId}`);
  if (!employee || employee.account_status !== "active") {
    await logSecurity("auth.sign_in_blocked", userId, { reason: employee?.account_status ?? "no_employee", ...meta });
    if (env().AUTH_MODE === "supabase") await (await supabaseServer()).auth.signOut();
    return { ok: false, error: "Your account is not active. Please contact your administrator." };
  }

  if (ownsPasswords()) {
    const token = await new SignJWT({ role: "authenticated" })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(userId)
      .setIssuer("ovi-drive")
      .setIssuedAt()
      .setExpirationTime(`${SESSION_HOURS}h`)
      .sign(localKey());
    (await cookies()).set(LOCAL_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: env().NODE_ENV === "production" && (Boolean(process.env.VERCEL) || (env().APP_URL ?? "").startsWith("https")),
      path: "/",
      maxAge: SESSION_HOURS * 3600,
    });
  }

  await withSystem((sql) => sql`
    update public.employees set last_login_at = now() where id = ${employee.id}`);
  await logSecurity("auth.sign_in", userId, meta);
  return { ok: true, mustChangePassword };
}

export async function signOut(): Promise<void> {
  const userId = await getSessionUserId();
  if (ownsPasswords()) {
    (await cookies()).delete(LOCAL_COOKIE);
  } else {
    await (await supabaseServer()).auth.signOut();
  }
  if (userId) await logSecurity("auth.sign_out", userId, await requestMeta());
}
