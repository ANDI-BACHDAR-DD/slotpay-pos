import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BookingWizard } from "@/components/booking-wizard";
import { getPublicBusiness } from "@/lib/booking/public";
import { localDate } from "@/lib/time";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps<"/[orgSlug]/book">): Promise<Metadata> {
  const business = await getPublicBusiness((await params).orgSlug);
  return { title: business ? `Booking ${business.name}` : "Bisnis tidak ditemukan" };
}

export default async function BookPage({ params }: PageProps<"/[orgSlug]/book">) {
  const business = await getPublicBusiness((await params).orgSlug);
  if (!business) notFound();
  return (
    <>
      <header className="bg-pine text-white">
        <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-10">
          <h1 className="text-3xl font-extrabold sm:text-4xl">{business.name}</h1>
          <p className="mt-2 text-lg text-[#c5e0d4]">Pilih layanan, barber, dan jam. Slotmu ditahan 15 menit sampai pembayaran lunas.</p>
        </div>
      </header>
      {business.isDemo && (
        <p className="border-b bg-wait-soft">
          <span className="mx-auto block max-w-5xl px-4 py-2.5 text-sm sm:px-6">Ini bisnis demo. Setelah booking, kamu bisa membayar di sandbox Midtrans atau menekan tombol simulasi pembayaran. Tidak ada uang sungguhan.</span>
        </p>
      )}
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        {business.branches.length && business.services.length && business.staff.length ? (
          <BookingWizard business={business} today={localDate(new Date())} />
        ) : (
          <p className="rounded-lg bg-paper p-6 text-lg">Bisnis ini belum membuka booking online.</p>
        )}
      </main>
    </>
  );
}
