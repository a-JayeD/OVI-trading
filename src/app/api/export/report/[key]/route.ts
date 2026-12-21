import { csvResponse, toCsv } from "@/lib/csv";
import { resolveContext } from "@/server/context";
import { findReport, parseRange } from "@/server/reports";

/** CSV export of a report — same definition (and RLS) as the on-screen table. */
export async function GET(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const r = await resolveContext();
  if (r.status !== "ok") return new Response("Unauthorized", { status: 401 });
  const report = findReport(key);
  if (!report) return new Response("Not found", { status: 404 });
  if (!r.ctx.can(report.permission)) return new Response("Forbidden", { status: 403 });
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const range = parseRange(sp);
  const rows = await r.ctx.db((sql) => report.run(sql, range));
  const csv = toCsv(report.columns.map((c) => c.label), rows.map((row) => report.columns.map((c) => row[c.key])));
  const suffix = report.dated ? `${range.from}_to_${range.to}` : new Date().toISOString().slice(0, 10);
  return csvResponse(`ovi-${report.key}-${suffix}.csv`, csv);
}
