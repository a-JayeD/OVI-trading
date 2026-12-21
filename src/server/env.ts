import "server-only";
import { z } from "zod";

/**
 * Server environment, validated once at startup. Secrets never use the
 * NEXT_PUBLIC_ prefix, so they cannot be bundled into client code.
 */
const schema = z
  .object({
    NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
    DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
    DB_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),
    /** Set to "false" when connecting through Supabase's transaction pooler (port 6543). */
    DB_PREPARE: z.enum(["true", "false"]).default("true"),
    /** "supabase" for production; "local" only for demo/development databases. */
    AUTH_MODE: z.enum(["supabase", "local"]).default("supabase"),
    DEMO_MODE: z.enum(["true", "false"]).default("false"),
    LOCAL_AUTH_SECRET: z.string().optional(),
    NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional(),
    NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().optional(),
    SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
    STORAGE_DRIVER: z.enum(["supabase", "local"]).default("supabase"),
    SUPABASE_STORAGE_BUCKET: z.string().default("ovi-private"),
    LOCAL_STORAGE_DIR: z.string().default(".data/storage"),
    CRON_SECRET: z.string().optional(),
    APP_URL: z.string().url().optional(),
    /** Comma-separated origins allowed to call the public catalogue API. */
    PUBLIC_API_ALLOWED_ORIGINS: z.string().optional(),
    /** Built-in public showroom at /showroom (published vehicles + enquiry form). */
    PUBLIC_SHOWROOM: z.enum(["true", "false"]).default("true"),
  })
  .superRefine((env, ctx) => {
    if (env.AUTH_MODE === "local") {
      if (env.DEMO_MODE !== "true") {
        ctx.addIssue({
          code: "custom",
          message: "AUTH_MODE=local is only permitted together with DEMO_MODE=true (demo or development databases).",
        });
      }
      if (!env.LOCAL_AUTH_SECRET || env.LOCAL_AUTH_SECRET.length < 32) {
        ctx.addIssue({ code: "custom", message: "LOCAL_AUTH_SECRET must be at least 32 characters." });
      }
    } else if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
      ctx.addIssue({
        code: "custom",
        message: "NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY are required when AUTH_MODE=supabase.",
      });
    }
    if (env.STORAGE_DRIVER === "supabase" && (!env.NEXT_PUBLIC_SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY)) {
      ctx.addIssue({
        code: "custom",
        message: "STORAGE_DRIVER=supabase requires NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.",
      });
    }
  });

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

export function env(): Env {
  if (!cached) {
    // Treat empty values (e.g. `NEXT_PUBLIC_SUPABASE_URL=`) as unset.
    const raw = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== undefined && v.trim() !== ""));
    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => `  • ${i.path.join(".") || "config"}: ${i.message}`).join("\n");
      throw new Error(`Invalid OVI DRIVE server configuration:\n${issues}`);
    }
    cached = parsed.data;
  }
  return cached;
}

export const isDemo = () => env().DEMO_MODE === "true";
