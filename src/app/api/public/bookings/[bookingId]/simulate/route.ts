import { z } from "zod";
import { notFound } from "@/lib/errors";
import { route } from "@/lib/http";
import { simulateSettlement } from "@/lib/payments";
import { clientIp, rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export const POST = route("public.simulate", async (request, { params }: RouteContext<"/api/public/bookings/[bookingId]/simulate">) => {
  await rateLimit("simulate", clientIp(request.headers), 20, 600);
  const { bookingId } = await params;
  if (!z.uuid().safeParse(bookingId).success) throw notFound("Booking");
  return simulateSettlement(bookingId);
});
