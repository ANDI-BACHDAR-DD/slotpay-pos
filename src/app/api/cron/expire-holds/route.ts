import { timingSafeEqual } from "node:crypto";
import { expireStaleHolds } from "@/lib/booking/public";
import { asServer } from "@/lib/db/client";
import { env } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { route } from "@/lib/http";

export const dynamic = "force-dynamic";

/**
 * Tidies up unpaid holds in one sweep. It is not what frees a slot on time: every slot query skips expired holds and
 * every new booking expires them first. This keeps the stored statuses honest for reports.
 */
export const GET = route("cron.expire_holds", async (request) => {
  const secret = env().CRON_SECRET;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret ?? ""}`);
  if (!secret || given.length !== expected.length || !timingSafeEqual(given, expected)) throw new AppError(401, "UNAUTHORIZED", "Tidak diizinkan.");
  return { expired: await asServer((tx) => expireStaleHolds(tx)) };
});
