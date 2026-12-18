import { z } from "zod";
import { getBookingStatus } from "@/lib/booking/public";
import { notFound } from "@/lib/errors";
import { route } from "@/lib/http";

export const dynamic = "force-dynamic";

export const GET = route("public.booking_status", async (_request, { params }: RouteContext<"/api/public/bookings/[bookingId]">) => {
  const { bookingId } = await params;
  const status = z.uuid().safeParse(bookingId).success ? await getBookingStatus(bookingId) : null;
  if (!status) throw notFound("Booking");
  return status;
});
