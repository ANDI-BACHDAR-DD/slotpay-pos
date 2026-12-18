import { handleNotification } from "@/lib/payments";
import { route } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Midtrans calls this after each payment status change. Anything other than 2xx makes it try again later. */
export const POST = route("webhook.midtrans", async (request) => {
  const body = await request.text();
  if (body.length > 64 * 1024) return new Response(null, { status: 413 });
  return handleNotification(body);
});
