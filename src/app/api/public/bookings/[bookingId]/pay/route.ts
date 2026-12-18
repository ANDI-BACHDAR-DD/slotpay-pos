import { z } from "zod";
import { preparePayment } from "@/lib/booking/public";
import { notFound } from "@/lib/errors";
import { route } from "@/lib/http";
import { clientIp, rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export const POST = route("public.pay", async (request, { params }: RouteContext<"/api/public/bookings/[bookingId]/pay">) => {
  await rateLimit("pay", clientIp(request.headers), 30, 600);
  const { bookingId } = await params;
  if (!z.uuid().safeParse(bookingId).success) throw notFound("Booking");
  return preparePayment(bookingId);
});
