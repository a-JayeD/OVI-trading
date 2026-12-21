import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Keeps Supabase Auth sessions fresh by refreshing the auth cookies on each
 * request (AUTH_MODE=supabase only). This is an optimistic layer — every page,
 * action and route still verifies the session and permissions on the server,
 * and the database enforces RLS.
 */
export async function proxy(request: NextRequest) {
  if (process.env.AUTH_MODE !== "supabase") return NextResponse.next();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return NextResponse.next();

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        for (const { name, value } of list) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of list) response.cookies.set(name, value, options);
      },
    },
  });
  await supabase.auth.getClaims();
  return response;
}

export const config = {
  // Public pages and endpoints carry no employee session, so they skip the refresh.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/public|api/health|api/cron|showroom).*)"],
};
