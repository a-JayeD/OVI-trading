import { z } from "zod";

/** Password rules for people choosing their own password. */
export const strongPassword = z.string()
  .min(10, "Use at least 10 characters")
  .max(72, "Use at most 72 characters") // bcrypt ignores anything longer
  .regex(/[a-z]/, "Include a lowercase letter")
  .regex(/[A-Z]/, "Include an uppercase letter")
  .regex(/\d/, "Include a number");
