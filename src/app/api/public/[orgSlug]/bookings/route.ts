import { createBooking } from "@/lib/booking/public";
import { bookingInput } from "@/lib/booking/schemas";
import { readJson, route } from "@/lib/http";
import { clientIp, rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export const POST = route("public.booking", async (request, { params }: RouteContext<"/api/public/[orgSlug]/bookings">) => {
  // A booking holds a real slot for 15 minutes, so one address may not hold many.
  await rateLimit("booking", clientIp(request.headers), 10, 3600);
  const { orgSlug } = await params;
  const input = await readJson(request, bookingInput);
  const created = await createBooking(orgSlug, input);
  return Response.json({ ok: true, data: created }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
});
