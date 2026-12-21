import "server-only";
import { z } from "zod";
import { rateLimit } from "./auth/rate-limit";
import { withAnon } from "./db";

/**
 * Website enquiry → customer (matched by phone) + high-priority lead, and a
 * notification to everyone who assigns leads. Shared by the public JSON API
 * (/api/public/enquiries) and the built-in showroom's enquiry form.
 */
export const enquirySchema = z.object({
  name: z.string().trim().min(2, "Enter your name").max(120),
  phone: z.string().trim().min(8, "Enter a phone number we can call").max(30),
  email: z.string().trim().email("Enter a valid email").max(200).optional().or(z.literal("")),
  message: z.string().trim().max(2000).optional(),
  stockNo: z.string().trim().max(40).optional(),
  type: z.enum(["price_request", "general", "showroom_visit", "test_drive"]).default("general"),
  preferredDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date").optional(),
  /** Honeypot: real visitors leave it empty. */
  website: z.string().max(0).optional(),
});

export type EnquiryInput = z.infer<typeof enquirySchema>;

export type EnquiryResult =
  | { ok: true; reference: string }
  | { ok: false; status: number; error: string; fields?: Record<string, string> };

export async function submitEnquiry(raw: unknown, ip: string): Promise<EnquiryResult> {
  const limit = await rateLimit(`enquiry:${ip}`, 5, 60 * 60_000);
  if (!limit.allowed) return { ok: false, status: 429, error: "Too many enquiries. Please call us instead." };

  const parsed = enquirySchema.safeParse(raw);
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const i of parsed.error.issues) fields[i.path.join(".")] ??= i.message;
    return { ok: false, status: 422, error: "Please check your details.", fields };
  }
  const d = parsed.data;
  try {
    const [row] = await withAnon((sql) => sql<{ reference: string }[]>`
      select app.public_submit_enquiry(${d.name}, ${d.phone}, ${d.email || null}, ${d.message ?? null}, ${d.stockNo ?? null},
                                       ${d.type}, ${d.preferredDate ?? null}) as reference`);
    return { ok: true, reference: row!.reference };
  } catch (error) {
    const e = error as { code?: string; message?: string };
    if (e.code === "P0001") return { ok: false, status: 422, error: e.message ?? "Please check your details." };
    console.error("public enquiry failed", error);
    return { ok: false, status: 500, error: "Could not submit your enquiry. Please try again." };
  }
}
