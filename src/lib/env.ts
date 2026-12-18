import { z } from "zod";

const optional = z.string().trim().min(1).optional().or(z.literal("").transform(() => undefined));

const schema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
  // Role slotpay_app. Never the postgres superuser, and no service role key: the database decides what the app may do.
  DATABASE_URL: z.string().min(1),
  APP_URL: optional,
  DEMO_PASSWORD: optional,
  // Midtrans. Without the server key, bookings can still be made but cannot be paid online.
  MIDTRANS_SERVER_KEY: optional,
  // Since 28 October 2026 Midtrans signs notifications with a separate Signature Secret Key. Older accounts can leave
  // it empty: their Signature Secret Key has the same value as the Server Key.
  MIDTRANS_SIGNATURE_KEY: optional,
  NEXT_PUBLIC_MIDTRANS_CLIENT_KEY: optional,
  MIDTRANS_IS_PRODUCTION: z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
  // Vercel sends it with its cron requests.
  CRON_SECRET: optional,
});

export type Env = z.infer<typeof schema>;
let cached: Env | undefined;

/** Read on first use, not at import, so `next build` needs no secrets. */
export function env(): Env {
  if (cached) return cached;
  // Values copied from a .env example often arrive with their quotes.
  const unquoted = Object.fromEntries(Object.entries(process.env).map(([key, value]) => [key, value?.trim().replace(/^(["'])(.*)\1$/s, "$2")]));
  const result = schema.safeParse(unquoted);
  if (!result.success) {
    throw new Error(`Missing or invalid environment variables: ${result.error.issues.map((i) => i.path.join(".")).join(", ")}`);
  }
  return (cached = result.data);
}

/** Never built from the Host header: an attacker could point emailed links at their own site. */
export function appUrl(path = ""): string {
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const base = env().APP_URL ?? (vercel ? `https://${vercel}` : "http://localhost:3000");
  return base.replace(/\/$/, "") + path;
}
