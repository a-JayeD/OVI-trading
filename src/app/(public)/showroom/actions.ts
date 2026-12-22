"use server";

import { requestMeta } from "@/server/auth/session";
import { submitEnquiry } from "@/server/enquiry";

export type EnquiryState =
  | { status: "idle" }
  | { status: "sent"; reference: string }
  | { status: "error"; error: string; fields?: Record<string, string> };

const str = (fd: FormData, key: string) => {
  const v = fd.get(key);
  return typeof v === "string" && v.trim() !== "" ? v : undefined;
};

/** Showroom enquiry form → the same path as the public enquiry API (validation, rate limit, lead creation). */
export async function sendEnquiry(stockNo: string | null, _prev: EnquiryState, fd: FormData): Promise<EnquiryState> {
  const { ip } = await requestMeta();
  const result = await submitEnquiry({
    name: str(fd, "name"), phone: str(fd, "phone"), email: str(fd, "email") ?? "", message: str(fd, "message"),
    type: str(fd, "type"), preferredDate: str(fd, "preferredDate"), website: typeof fd.get("website") === "string" ? fd.get("website") : "",
    stockNo: stockNo ?? undefined,
  }, ip);
  if (result.ok) return { status: "sent", reference: result.reference };
  return { status: "error", error: result.error, fields: result.fields };
}
