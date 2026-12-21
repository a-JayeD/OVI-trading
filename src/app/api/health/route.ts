import { withSystem } from "@/server/db";

/** Liveness/readiness probe for the hosting platform (no data exposed). */
export async function GET() {
  try {
    await withSystem((sql) => sql`select 1`);
    return Response.json({ status: "ok" }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ status: "database_unavailable" }, { status: 503 });
  }
}
