import { submitEnquiry } from "@/server/enquiry";
import { clientIp, corsHeaders, json } from "@/server/public-api";

/**
 * Website enquiry → customer (matched by phone) + high-priority lead, and a
 * notification to everyone who assigns leads.
 *
 *   POST /api/public/enquiries
 *   { "name": "...", "phone": "...", "email": "...", "message": "...", "stockNo": "VH-2026-00012",
 *     "type": "price_request" | "general" | "showroom_visit" | "test_drive", "preferredDate": "2026-12-20", "website": "" }
 *
 * "website" is a honeypot field: real visitors leave it empty.
 */
export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json(req, { error: "Invalid JSON" }, { status: 400 });
  }
  const result = await submitEnquiry(body, clientIp(req));
  if (result.ok) return json(req, { ok: true, reference: result.reference }, { status: 201 });
  return json(req, { error: result.error, ...(result.fields ? { fields: Object.keys(result.fields) } : {}) }, { status: result.status });
}

export function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(req) });
}
