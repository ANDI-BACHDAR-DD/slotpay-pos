"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { CircleCheck, Clock, LoaderCircle, TimerOff } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import type { BookingStatus } from "@/lib/booking/public";
import { formatRupiah } from "@/lib/money";
import { formatClock, ZONE_NAMES } from "@/lib/time";
import { Button } from "./ui/button";
import { FormMessage } from "./ui/field";

type SnapCallbacks = { onSuccess?: () => void; onPending?: () => void; onError?: () => void; onClose?: () => void };
declare global {
  interface Window { snap?: { pay: (token: string, callbacks: SnapCallbacks) => void } }
}

const dateFormat = new Intl.DateTimeFormat("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Jakarta" });

/** Loads Midtrans' Snap script once, with the public client key it expects on the tag. */
function loadSnap(scriptUrl: string, clientKey: string): Promise<void> {
  if (window.snap) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = scriptUrl;
    script.dataset.clientKey = clientKey;
    script.onload = () => resolve();
    script.onerror = () => reject(new ApiError(0, "SNAP_LOAD", "Halaman pembayaran Midtrans tidak bisa dimuat. Coba lagi."));
    document.head.append(script);
  });
}

function useCountdown(until: string | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!until) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [until]);
  if (!until) return null;
  const left = Math.max(0, Math.floor((Date.parse(until) - now) / 1000));
  return { left, label: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` };
}

export function PaymentPanel({ initial }: { initial: BookingStatus }) {
  const status = useQuery({
    queryKey: ["booking", initial.id],
    queryFn: () => api<BookingStatus>(`/api/public/bookings/${initial.id}`),
    initialData: initial,
    // While unpaid, the page watches for the webhook to land, whichever way the customer paid.
    refetchInterval: (query) => (query.state.data?.status === "PENDING_PAYMENT" ? 4000 : false),
  });
  const booking = status.data;
  const countdown = useCountdown(booking.status === "PENDING_PAYMENT" ? booking.expiresAt : null);
  const expiredNow = countdown !== null && countdown.left === 0;
  useEffect(() => { if (expiredNow) void status.refetch(); }, [expiredNow, status]);

  const pay = useMutation({
    mutationFn: async () => {
      const { token, clientKey, scriptUrl } = await api<{ token: string; clientKey: string; scriptUrl: string }>(`/api/public/bookings/${booking.id}/pay`, { method: "POST" });
      await loadSnap(scriptUrl, clientKey);
      window.snap!.pay(token, { onSuccess: () => void status.refetch(), onPending: () => void status.refetch(), onClose: () => void status.refetch() });
    },
  });
  const simulate = useMutation({
    mutationFn: () => api(`/api/public/bookings/${booking.id}/simulate`, { method: "POST" }),
    onSettled: () => void status.refetch(),
  });
  const error = [pay.error, simulate.error].find(Boolean);
  const zone = ZONE_NAMES[booking.branch.timezone] ?? "";
  const start = new Date(booking.startTime);

  return (
    <div className="space-y-5">
      {booking.status === "PENDING_PAYMENT" && !expiredNow && (
        <section aria-labelledby="pay-title" className="rounded-lg border-l-4 border-wait bg-paper p-5 sm:p-6">
          <h2 id="pay-title" className="flex items-center gap-2 text-xl font-bold"><Clock className="size-5 text-wait" aria-hidden />Selesaikan pembayaran</h2>
          <p className="mt-2 text-lg">Slotmu ditahan selama <strong className="money" aria-live="off">{countdown?.label ?? "15:00"}</strong>. Lewat dari itu, jam ini dilepas untuk pelanggan lain.</p>
          {error && <div className="mt-4"><FormMessage>{error instanceof ApiError ? error.message : "Pembayaran belum bisa dimulai. Coba lagi."}</FormMessage></div>}
          {booking.online ? (
            <div className="mt-5 flex flex-wrap gap-3">
              <Button size="lg" onClick={() => pay.mutate()} disabled={pay.isPending || simulate.isPending}>
                {pay.isPending ? <><LoaderCircle className="animate-spin" aria-hidden />Membuka pembayaran</> : `Bayar ${formatRupiah(booking.payment.amount)}`}
              </Button>
              {booking.canSimulate && (
                <Button size="lg" variant="outline" onClick={() => simulate.mutate()} disabled={pay.isPending || simulate.isPending}>
                  {simulate.isPending ? <><LoaderCircle className="animate-spin" aria-hidden />Mengirim notifikasi</> : "Simulasikan pembayaran lunas"}
                </Button>
              )}
            </div>
          ) : (
            <p className="mt-4 rounded-md bg-mist px-3.5 py-2.5">Pembayaran online belum diaktifkan di situs ini. Slot tetap ditahan sampai waktunya habis.</p>
          )}
          {booking.canSimulate && <p className="mt-4 text-sm text-muted">Tombol simulasi hanya ada di bisnis demo. Ia membuat notifikasi seperti dari Midtrans, menandatanganinya dengan SHA-512, lalu memprosesnya lewat webhook yang sama.</p>}
        </section>
      )}

      {booking.status === "CONFIRMED" || booking.status === "COMPLETED" ? (
        <section aria-labelledby="done-title" className="rounded-lg border-l-4 border-pass bg-paper p-5 sm:p-6">
          <h2 id="done-title" className="flex items-center gap-2 text-xl font-bold"><CircleCheck className="size-5 text-pass" aria-hidden />Booking terkonfirmasi</h2>
          <p className="mt-2 text-lg">Terima kasih, {booking.customerFirstName}. Pembayaranmu sudah diterima. Datang 5 menit sebelum jadwal, ya.</p>
        </section>
      ) : (booking.status !== "PENDING_PAYMENT" || expiredNow) && (
        <section aria-labelledby="gone-title" className="rounded-lg border-l-4 border-fail bg-paper p-5 sm:p-6">
          <h2 id="gone-title" className="flex items-center gap-2 text-xl font-bold"><TimerOff className="size-5 text-fail" aria-hidden />{booking.status === "CANCELLED" ? "Booking dibatalkan" : "Waktu pembayaran habis"}</h2>
          <p className="mt-2 text-lg">Slot ini sudah dilepas. Kamu bisa memilih jam lain.</p>
          <Button asChild className="mt-4"><Link href={`/${booking.business.slug}/book`}>Booking ulang</Link></Button>
        </section>
      )}

      <section aria-labelledby="detail-title" className="rounded-lg bg-paper p-5 sm:p-6">
        <h2 id="detail-title" className="text-lg font-bold">Rincian</h2>
        <dl className="mt-3 space-y-2.5">
          <Row label="Layanan" value={booking.service} />
          <Row label="Barber" value={booking.staff} />
          <Row label="Waktu" value={`${dateFormat.format(start)}, ${formatClock(start, booking.branch.timezone)}–${formatClock(new Date(booking.endTime), booking.branch.timezone)} ${zone}`} />
          <Row label="Cabang" value={`${booking.branch.name}, ${booking.branch.address}`} />
          <Row label="Nomor pesanan" value={booking.payment.orderId ?? "–"} />
          <div className="flex items-baseline justify-between gap-4 border-t pt-3"><dt className="font-medium">Total</dt><dd className="money text-xl font-extrabold">{formatRupiah(booking.payment.amount)}</dd></div>
        </dl>
      </section>
    </div>
  );
}

const Row = ({ label, value }: { label: string; value: string }) => (
  <div className="grid gap-x-4 sm:grid-cols-[9rem_1fr]"><dt className="text-muted">{label}</dt><dd className="font-medium">{value}</dd></div>
);
