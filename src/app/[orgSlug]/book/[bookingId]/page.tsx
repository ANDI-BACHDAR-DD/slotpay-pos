import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PaymentPanel } from "@/components/payment-panel";
import { getBookingStatus } from "@/lib/booking/public";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Booking kamu", robots: { index: false } };

export default async function BookingPage({ params }: PageProps<"/[orgSlug]/book/[bookingId]">) {
  const { orgSlug, bookingId } = await params;
  const status = z.uuid().safeParse(bookingId).success ? await getBookingStatus(bookingId) : null;
  if (!status || status.business.slug !== orgSlug) notFound();
  return (
    <>
      <header className="bg-pine text-white">
        <div className="mx-auto max-w-2xl px-4 py-7 sm:px-6">
          <p className="text-[#c5e0d4]">{status.business.name}</p>
          <h1 className="mt-1 text-3xl font-extrabold">Booking kamu</h1>
        </div>
      </header>
      <main className="mx-auto max-w-2xl px-4 py-8 sm:px-6">
        <PaymentPanel initial={status} />
      </main>
    </>
  );
}
