"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { CircleCheck, LoaderCircle, Minus, Plus, QrCode, Wallet } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { cancelWalkInAction, completeAction, payWalkInAction, walkInAction, walkInStatusAction } from "@/app/dashboard/pos/actions";
import type { Result } from "@/lib/action";
import { commissionFor, formatRupiah, splitRevenue } from "@/lib/money";
import type { PosDay } from "@/lib/pos";
import { loadSnap } from "@/lib/snap-client";
import { formatClock } from "@/lib/time";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import { Field, FormMessage, Input } from "./ui/field";

type Booking = PosDay["bookings"][number];
type Sale = Extract<Awaited<ReturnType<typeof walkInAction>>, { ok: true }>["data"];

/** Server actions answer with a result object. This turns a failure into an error React Query can show. */
async function unwrap<T>(promise: Promise<Result<T>>): Promise<T> {
  const result = await promise;
  if (!result.ok) throw new Error(result.message);
  return result.data;
}

const statusLook: Record<Booking["status"], [string, string]> = {
  PENDING_PAYMENT: ["Menunggu bayar", "bg-wait-soft text-wait"],
  CONFIRMED: ["Lunas, belum dilayani", "bg-pass-soft text-pass"],
  COMPLETED: ["Selesai", "bg-done-soft text-done"],
  CANCELLED: ["Dibatalkan", "bg-fail-soft text-fail"],
  EXPIRED: ["Kedaluwarsa", "bg-mist text-muted"],
};

export function PosTerminal({ day, isDemo }: { day: PosDay; isDemo: boolean }) {
  const zone = day.branch.timezone;
  const clock = (iso: Date | string) => formatClock(new Date(iso), zone);
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold">Kasir {day.branch.name}</h1>
          <p className="mt-1 text-muted">Pukul {clock(day.now)} · buka {day.branch.openTime.slice(0, 5).replace(":", ".")}–{day.branch.closeTime.slice(0, 5).replace(":", ".")}</p>
        </div>
        {day.branches.length > 1 && (
          <nav aria-label="Pilih cabang" className="flex rounded-lg border bg-paper p-1">
            {day.branches.map((b) => (
              <Link key={b.id} href={`/dashboard/pos?branch=${b.id}`} aria-current={b.id === day.branch.id ? "page" : undefined}
                className={cn("rounded-md px-4 py-2 font-semibold text-muted hover:text-ink", b.id === day.branch.id && "bg-pine text-white hover:text-white")}>{b.name}</Link>
            ))}
          </nav>
        )}
      </div>

      <div className="mt-6 grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
        <TodayList bookings={day.bookings} clock={clock} now={day.now} />
        <WalkIn day={day} isDemo={isDemo} clock={clock} />
      </div>
    </>
  );
}

function TodayList({ bookings, clock, now }: { bookings: Booking[]; clock: (d: Date | string) => string; now: Date }) {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const act = useMutation({
    mutationFn: ({ kind, id }: { kind: "complete" | "cancel"; id: string }) => unwrap(kind === "complete" ? completeAction(id) : cancelWalkInAction(id)),
    onSuccess: () => { setError(undefined); router.refresh(); },
    onError: (e) => setError(e.message),
  });
  const waiting = bookings.filter((b) => b.status === "CONFIRMED").length;
  return (
    <section aria-labelledby="today" className="rounded-lg bg-paper p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 id="today" className="text-xl font-bold">Booking hari ini</h2>
        <p className="text-sm text-muted">{waiting} menunggu dilayani dari {bookings.length}</p>
      </div>
      {error && <div className="mt-3"><FormMessage>{error}</FormMessage></div>}
      {bookings.length === 0 ? <p className="mt-4 text-muted">Belum ada booking hari ini.</p> : (
        <ol className="mt-4 divide-y border-y">
          {bookings.map((b) => {
            const [label, look] = statusLook[b.status];
            const late = b.status === "CONFIRMED" && new Date(b.endTime) < now;
            const busy = act.isPending && act.variables?.id === b.id;
            return (
              <li key={b.id} className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-2 py-3 sm:grid-cols-[6rem_minmax(0,1fr)_auto] sm:items-center">
                <time dateTime={new Date(b.startTime).toISOString()} className="font-semibold tabular-nums">{clock(b.startTime)}–{clock(b.endTime)}</time>
                <div className="min-w-0">
                  <p className="truncate font-semibold">{b.customerName}{b.source === "WALK_IN" && <span className="ml-2 text-sm font-normal text-muted">walk-in</span>}</p>
                  <p className="truncate text-sm text-muted">{b.serviceName} · {b.staffName} · <span className="money">{formatRupiah(b.amount)}</span> {b.paymentMethod === "CASH" ? "tunai" : "QRIS/VA"}</p>
                </div>
                <div className="col-start-2 flex flex-wrap items-center gap-2 sm:col-start-auto sm:justify-end">
                  <span className={cn("rounded-full px-2.5 py-1 text-sm font-semibold whitespace-nowrap", late ? "bg-wait-soft text-wait" : look)}>{late ? "Lewat jadwal" : label}</span>
                  {b.status === "CONFIRMED" && (
                    <Button size="sm" onClick={() => act.mutate({ kind: "complete", id: b.id })} disabled={act.isPending}>
                      {busy ? <LoaderCircle className="animate-spin" aria-hidden /> : <CircleCheck aria-hidden />}Selesai
                    </Button>
                  )}
                  {b.status === "PENDING_PAYMENT" && b.source === "WALK_IN" && (
                    <Button size="sm" variant="outline" onClick={() => act.mutate({ kind: "cancel", id: b.id })} disabled={act.isPending}>Batalkan</Button>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

function Stepper({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  return (
    <div className="flex items-center gap-1" role="group" aria-label={`Jumlah ${label}`}>
      <Button type="button" size="sm" variant="outline" className="size-9 px-0" onClick={() => onChange(Math.max(0, value - 1))} disabled={value === 0} aria-label={`Kurangi ${label}`}><Minus aria-hidden /></Button>
      <span className="w-7 text-center font-semibold tabular-nums" aria-live="polite">{value}</span>
      <Button type="button" size="sm" variant="outline" className="size-9 px-0" onClick={() => onChange(Math.min(20, value + 1))} aria-label={`Tambah ${label}`}><Plus aria-hidden /></Button>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <fieldset className="min-w-0"><legend className="mb-2 font-semibold">{title}</legend>{children}</fieldset>;
}

function WalkIn({ day, isDemo, clock }: { day: PosDay; isDemo: boolean; clock: (d: Date | string) => string }) {
  const router = useRouter();
  const [staffId, setStaffId] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [cart, setCart] = useState<Record<string, number>>({});
  const [customerName, setCustomerName] = useState("");
  const [payment, setPayment] = useState<"CASH" | "QRIS">("CASH");
  const [sale, setSale] = useState<(Sale & { payment: "CASH" | "QRIS" }) | null>(null);

  const person = day.staff.find((s) => s.id === staffId);
  const service = day.services.find((s) => s.id === serviceId);
  const productTotal = day.products.reduce((sum, p) => sum + p.priceIdr * (cart[p.id] ?? 0), 0);
  const gross = (service?.priceIdr ?? 0) + productTotal;
  const split = person && service ? splitRevenue({ grossAmount: gross, servicePrice: service.priceIdr, commissionPercent: commissionFor(person.commissionPercent, service.commissionPercent) }) : null;

  const submit = useMutation({
    mutationFn: () => unwrap(walkInAction({
      branchId: day.branch.id, staffId, serviceId, payment, customerName,
      products: Object.entries(cart).filter(([, q]) => q > 0).map(([productId, quantity]) => ({ productId, quantity })),
    })),
    onSuccess: (data) => { setSale({ ...data, payment }); router.refresh(); },
  });
  const reset = () => { setSale(null); setStaffId(""); setServiceId(""); setCart({}); setCustomerName(""); setPayment("CASH"); submit.reset(); };

  if (sale) return <SaleResult sale={sale} isDemo={isDemo} onDone={reset} />;

  return (
    <section aria-labelledby="walk-in" className="rounded-lg border-t-4 border-brand bg-paper p-5 sm:p-6">
      <h2 id="walk-in" className="text-xl font-bold">Pelanggan datang langsung</h2>
      <form className="mt-4 space-y-5" noValidate onSubmit={(e) => { e.preventDefault(); if (!submit.isPending) submit.mutate(); }}>
        <Section title="Barber">
          <div className="grid gap-2 sm:grid-cols-2">
            {day.staff.map((s) => {
              const off = !s.workingDays.includes(new Date(`${day.today}T00:00:00Z`).getUTCDay() || 7);
              const busy = s.busyUntil !== null;
              return (
                <label key={s.id} className={cn("relative flex cursor-pointer flex-col rounded-lg border px-3 py-2.5 has-checked:border-brand has-checked:bg-pass-soft has-checked:ring-1 has-checked:ring-brand has-focus-visible:outline-3 has-focus-visible:outline-ink", (busy || off) && "opacity-60")}>
                  <input type="radio" name="staff" value={s.id} checked={s.id === staffId} onChange={() => setStaffId(s.id)} className="sr-only" />
                  <span className="font-semibold">{s.name}</span>
                  <span className={cn("text-sm", busy ? "text-wait" : "text-muted")}>
                    {off ? "Libur hari ini" : busy ? `Melayani sampai ${clock(s.busyUntil!)}` : s.nextBooking ? `Kosong, booking berikutnya ${clock(s.nextBooking)}` : "Kosong"}
                  </span>
                </label>
              );
            })}
          </div>
        </Section>

        <Section title="Layanan">
          <div className="grid gap-2">
            {day.services.map((s) => (
              <label key={s.id} className="relative flex cursor-pointer items-baseline justify-between gap-3 rounded-lg border px-3 py-2.5 has-checked:border-brand has-checked:bg-pass-soft has-checked:ring-1 has-checked:ring-brand has-focus-visible:outline-3 has-focus-visible:outline-ink">
                <input type="radio" name="service" value={s.id} checked={s.id === serviceId} onChange={() => setServiceId(s.id)} className="sr-only" />
                <span><span className="font-semibold">{s.name}</span> <span className="text-sm text-muted">{s.durationMinutes} menit</span></span>
                <span className="money shrink-0 font-semibold">{formatRupiah(s.priceIdr)}</span>
              </label>
            ))}
          </div>
        </Section>

        {day.products.length > 0 && (
          <Section title="Produk tambahan">
            <ul className="divide-y rounded-lg border">
              {day.products.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span className="min-w-0"><span className="block truncate font-medium">{p.name}</span><span className="money text-sm text-muted">{formatRupiah(p.priceIdr)}</span></span>
                  <Stepper label={p.name} value={cart[p.id] ?? 0} onChange={(n) => setCart({ ...cart, [p.id]: n })} />
                </li>
              ))}
            </ul>
          </Section>
        )}

        <Field id="customer" label="Nama pelanggan" hint="Boleh dikosongkan.">{(p) => <Input value={customerName} onChange={(e) => setCustomerName(e.target.value)} maxLength={80} {...p} />}</Field>

        <Section title="Pembayaran">
          <div className="grid grid-cols-2 gap-2">
            {([["CASH", "Tunai", Wallet], ["QRIS", "QRIS", QrCode]] as const).map(([value, label, Icon]) => (
              <label key={value} className={cn("relative flex cursor-pointer items-center justify-center gap-2 rounded-lg border px-3 py-3 font-semibold has-checked:border-brand has-checked:bg-pass-soft has-checked:ring-1 has-checked:ring-brand has-focus-visible:outline-3 has-focus-visible:outline-ink", value === "QRIS" && !day.online && "cursor-not-allowed opacity-50")}>
                <input type="radio" name="payment" value={value} checked={payment === value} disabled={value === "QRIS" && !day.online} onChange={() => setPayment(value)} className="sr-only" />
                <Icon className="size-5" aria-hidden />{label}
              </label>
            ))}
          </div>
          {!day.online && <p className="mt-2 text-sm text-muted">QRIS aktif setelah kunci Midtrans dipasang.</p>}
        </Section>

        <dl className="space-y-1.5 rounded-lg bg-mist p-4 text-sm">
          <div className="flex justify-between"><dt>Layanan</dt><dd className="money">{formatRupiah(service?.priceIdr ?? 0)}</dd></div>
          <div className="flex justify-between"><dt>Produk</dt><dd className="money">{formatRupiah(productTotal)}</dd></div>
          <div className="flex justify-between border-t border-line pt-2 text-base font-bold"><dt>Total</dt><dd className="money">{formatRupiah(gross)}</dd></div>
          {split && (
            <div className="flex justify-between pt-1 text-muted">
              <dt>Komisi {person!.name.split(" ")[0]} {split.commissionPercent}% dari layanan</dt>
              <dd className="money">{formatRupiah(split.staffAmount)}</dd>
            </div>
          )}
        </dl>

        {submit.error && <FormMessage>{submit.error.message}</FormMessage>}
        <Button type="submit" size="lg" className="w-full" disabled={!person || !service || submit.isPending}>
          {submit.isPending ? <><LoaderCircle className="animate-spin" aria-hidden />Memproses</> : payment === "CASH" ? `Terima tunai ${formatRupiah(gross)}` : `Buat QRIS ${formatRupiah(gross)}`}
        </Button>
      </form>
    </section>
  );
}

function Receipt({ sale }: { sale: Sale }) {
  return (
    <dl className="money space-y-1.5">
      {sale.lines.map((l) => (
        <div key={l.name} className="flex justify-between gap-4"><dt>{l.name}{l.quantity > 1 && ` × ${l.quantity}`}</dt><dd>{formatRupiah(l.unitPrice * l.quantity)}</dd></div>
      ))}
      <div className="flex justify-between gap-4 border-t pt-2 text-lg font-bold"><dt>Total</dt><dd>{formatRupiah(sale.grossAmount)}</dd></div>
    </dl>
  );
}

function SaleResult({ sale, isDemo, onDone }: { sale: Sale & { payment: "CASH" | "QRIS" }; isDemo: boolean; onDone: () => void }) {
  const router = useRouter();
  const qris = sale.payment === "QRIS";
  const status = useQuery({
    queryKey: ["walk-in", sale.bookingId],
    queryFn: () => unwrap(walkInStatusAction(sale.bookingId)),
    enabled: qris,
    refetchInterval: (q) => (q.state.data?.paymentStatus === "PENDING" ? 3000 : false),
  });
  const paid = !qris || status.data?.paymentStatus === "SETTLEMENT";
  const pay = useMutation({
    mutationFn: async () => {
      const { token, clientKey, scriptUrl } = await unwrap(payWalkInAction(sale.bookingId));
      await loadSnap(scriptUrl, clientKey);
      window.snap!.pay(token, { onSuccess: () => void status.refetch(), onPending: () => void status.refetch(), onClose: () => void status.refetch() });
    },
  });
  const simulate = useMutation({
    mutationFn: async () => {
      const response = await fetch(`/api/public/bookings/${sale.bookingId}/simulate`, { method: "POST" });
      const body = (await response.json()) as { ok: boolean; error?: { message: string } };
      if (!body.ok) throw new Error(body.error?.message ?? "Simulasi gagal.");
    },
    onSettled: () => { void status.refetch(); router.refresh(); },
  });
  const ended = qris && status.data && status.data.paymentStatus !== "PENDING" && status.data.paymentStatus !== "SETTLEMENT";
  const error = pay.error ?? simulate.error;

  return (
    <section aria-labelledby="sale" className={cn("rounded-lg border-t-4 bg-paper p-5 sm:p-6", paid ? "border-pass" : ended ? "border-fail" : "border-wait")}>
      <h2 id="sale" className="flex items-center gap-2 text-xl font-bold">
        {paid ? <><CircleCheck className="size-5 text-pass" aria-hidden />Lunas</> : ended ? "Pembayaran tidak selesai" : <><QrCode className="size-5 text-wait" aria-hidden />Menunggu QRIS</>}
      </h2>
      <p className="mt-1 text-muted">{sale.staffName} melayani sekarang.{sale.orderId && ` Pesanan ${sale.orderId}.`}</p>
      <div className="mt-4"><Receipt sale={sale} /></div>
      {paid && sale.split && (
        <p className="mt-3 rounded-md bg-pass-soft px-3 py-2 text-sm">Dicatat ke buku besar: komisi {sale.staffName.split(" ")[0]} <span className="money font-semibold">{formatRupiah(sale.split.staffAmount)}</span>, bagian pemilik <span className="money font-semibold">{formatRupiah(sale.split.ownerAmount)}</span>.</p>
      )}
      {paid && qris && <p className="mt-3 rounded-md bg-pass-soft px-3 py-2 text-sm">Webhook Midtrans sudah diterima dan komisi sudah dicatat ke buku besar.</p>}
      {error && <div className="mt-3"><FormMessage>{error.message}</FormMessage></div>}
      {qris && !paid && !ended && (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button onClick={() => pay.mutate()} disabled={pay.isPending}>{pay.isPending ? <LoaderCircle className="animate-spin" aria-hidden /> : <QrCode aria-hidden />}Tampilkan QRIS</Button>
          {isDemo && <Button variant="outline" onClick={() => simulate.mutate()} disabled={simulate.isPending}>{simulate.isPending && <LoaderCircle className="animate-spin" aria-hidden />}Simulasikan lunas</Button>}
        </div>
      )}
      <Button variant={paid || ended ? "default" : "ghost"} className="mt-4 w-full" onClick={onDone}>{paid || ended ? "Transaksi baru" : "Kembali, biarkan menunggu"}</Button>
    </section>
  );
}
