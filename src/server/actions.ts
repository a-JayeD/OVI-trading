import "server-only";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";

/**
 * Shared plumbing for Server Actions: a uniform result type, validation of
 * FormData with zod, and translation of database errors into messages a
 * business user can act on (never raw SQL errors).
 */

import type { ActionResult } from "@/lib/action-result";
export type { ActionResult };

export const initialAction: ActionResult = { ok: true };

const UNIQUE_MESSAGES: Record<string, string> = {
  vehicles_chassis_uq: "A vehicle with this chassis number already exists.",
  vehicles_vin_uq: "A vehicle with this VIN already exists.",
  customers_phone_uq: "A customer with this phone number already exists. Search for the existing customer instead.",
  employees_email_uq: "An employee with this email already exists.",
  employees_employee_code_key: "This employee ID is already in use.",
  reservations_one_live_per_vehicle: "This vehicle is already reserved.",
  sales_one_per_vehicle: "This vehicle has already been sold.",
  sales_one_per_quotation: "A sale has already been recorded for this quotation.",
  approval_requests_one_pending: "An approval request is already pending for this record.",
  vehicle_brands_name_uq: "This brand already exists.",
  vehicle_models_name_uq: "This model already exists for the brand.",
  financial_accounts_name_uq: "An account with this name already exists.",
  roles_code_key: "A role with this code already exists.",
  purchase_order_items_vehicle_id_key: "This vehicle is already on a purchase order.",
  shipment_vehicles_vehicle_id_key: "This vehicle is already assigned to a shipment.",
  lookups_pkey: "This value already exists.",
  documents_one_successor: "Someone has just uploaded a newer version of this document. Refresh to see it.",
};

const EXCLUSION_MESSAGES: Record<string, string> = {
  appointments_employee_no_overlap: "The salesperson already has an appointment at this time.",
  appointments_vehicle_no_overlap: "The vehicle is already booked for a test drive at this time.",
};

interface PgError {
  code?: string;
  message?: string;
  constraint_name?: string;
  constraint?: string;
}

export function friendlyDbError(error: unknown): string {
  const e = error as PgError;
  const constraint = e.constraint_name ?? e.constraint ?? "";
  switch (e.code) {
    case "P0001":
      return e.message ?? "The operation was not allowed.";
    case "42501":
      if (e.message?.startsWith("Permission denied:")) return "You do not have permission to do this. " + e.message.replace("Permission denied: ", "Required: ");
      if (e.message && !/permission denied for|row-level security/i.test(e.message)) return e.message;
      return "You do not have permission to make this change.";
    case "23505":
      return UNIQUE_MESSAGES[constraint] ?? "This record already exists.";
    case "23P01":
      return EXCLUSION_MESSAGES[constraint] ?? "This conflicts with an existing booking.";
    case "23503":
      return "One of the selected values is not valid or no longer exists.";
    case "23514":
      return "Some values are outside the allowed range. Please review the form.";
    case "23502":
      return "A required value is missing.";
    case "22P02":
    case "22007":
    case "22008":
      return "One of the values has an invalid format.";
    default:
      console.error("Unexpected database error", error);
      return "Something went wrong while saving. Please try again or contact your administrator.";
  }
}

export async function runAction(fn: () => Promise<ActionResult>): Promise<ActionResult> {
  try {
    return await fn();
  } catch (error) {
    unstable_rethrow(error); // let Next.js redirects / notFound propagate
    if (error instanceof z.ZodError) {
      return { ok: false, error: "Please correct the highlighted fields.", fieldErrors: zodFieldErrors(error) };
    }
    return { ok: false, error: friendlyDbError(error) };
  }
}

export function zodFieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".");
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

/** FormData → plain object; empty strings become undefined. */
export function formObject(fd: FormData): Record<string, string | string[] | undefined> {
  const out: Record<string, string | string[] | undefined> = {};
  for (const key of new Set(fd.keys())) {
    if (key.startsWith("$ACTION")) continue;
    const all = fd.getAll(key).filter((v): v is string => typeof v === "string");
    const values = all.map((v) => v.trim()).filter((v) => v !== "");
    out[key] = key.endsWith("[]") ? values : values[0];
  }
  return out;
}

// Reusable zod field helpers
export const zf = {
  text: (max = 500) => z.string().trim().max(max).optional(),
  required: (label: string, max = 500) => z.string({ error: `${label} is required` }).trim().min(1, `${label} is required`).max(max),
  uuid: () => z.string().uuid().optional(),
  requiredUuid: (label: string) => z.string({ error: `${label} is required` }).uuid(`${label} is required`),
  money: () => z.coerce.number().min(0, "Must be zero or more").max(99_999_999_999).optional(),
  requiredMoney: (label: string) => z.coerce.number({ error: `${label} is required` }).positive(`${label} must be greater than zero`).max(99_999_999_999),
  int: (min = 0, max = 1_000_000) => z.coerce.number().int().min(min).max(max).optional(),
  date: () => z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date").optional(),
  requiredDate: (label: string) => z.string({ error: `${label} is required` }).regex(/^\d{4}-\d{2}-\d{2}$/, `${label} is required`),
  bool: () => z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean()),
  currency: () => z.string().regex(/^[A-Z]{3}$/, "Use a 3-letter currency code").default("BDT"),
};
