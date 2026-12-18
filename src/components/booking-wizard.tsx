"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { api, ApiError } from "@/lib/api-client";
import type { PublicBusiness } from "@/lib/booking/public";
import type { Slot } from "@/lib/booking/slots";
import { formatRupiah } from "@/lib/money";
import { addDays, isoWeekday, ZONE_NAMES } from "@/lib/time";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import { Field, FormMessage, Input } from "./ui/field";

const dayName = new Intl.DateTimeFormat("id-ID", { weekday: "short", timeZone: "UTC" });
const dayDate = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", timeZone: "UTC" });
const longDate = new Intl.DateTimeFormat("id-ID", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const asDate = (date: string) => new Date(`${date}T00:00:00Z`);
const duration = (minutes: number) => (minutes % 60 === 0 ? `${minutes / 60} jam` : minutes > 60 ? `${Math.floor(minutes / 60)} jam ${minutes % 60} menit` : `${minutes} menit`);

/** A radio input dressed as a card. Native radios keep the keyboard and screen reader behaviour for free. */
function Choice({ name, value, checked, disabled, onChange, children }: { name: string; value: string; checked: boolean; disabled?: boolean; onChange: () => void; children: ReactNode }) {
  return (
    <label className={cn("relative flex cursor-pointer flex-col rounded-lg border bg-paper px-4 py-3 transition-colors hover:border-brand has-checked:border-brand has-checked:bg-pass-soft has-checked:ring-1 has-checked:ring-brand has-focus-visible:outline-3 has-focus-visible:outline-ink", disabled && "cursor-not-allowed opacity-50 hover:border-line")}>
      <input type="radio" name={name} value={value} checked={checked} disabled={disabled} onChange={onChange} className="sr-only" />
      {children}
    </label>
  );
}

function Step({ title, children, done }: { title: string; children: ReactNode; done?: ReactNode }) {
  return (
    <fieldset className="min-w-0 rounded-lg bg-paper p-5 sm:p-6">
      <legend className="sr-only">{title}</legend>
      <div className="mb-4 flex items-baseline justify-between gap-4">
        <h2 aria-hidden className="text-xl font-bold">{title}</h2>
        {done && <span className="text-sm text-muted">{done}</span>}
      </div>
      {children}
    </fieldset>
  );
}

export function BookingWizard({ business, today }: { business: PublicBusiness; today: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [branchId, setBranchId] = useState(business.branches.length === 1 ? business.branches[0]!.id : "");
  const [serviceId, setServiceId] = useState("");
  const [staffId, setStaffId] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [customer, setCustomer] = useState({ name: "", phone: "", email: "" });

  const branch = business.branches.find((b) => b.id === branchId);
  const service = business.services.find((s) => s.id === serviceId);
  const team = business.staff.filter((s) => s.branchId === branchId);
  const person = team.find((s) => s.id === staffId);
  const days = Array.from({ length: 14 }, (_, i) => addDays(today, i));

  const slotKey = ["slots", business.slug, branchId, serviceId, staffId, date] as const;
  const slots = useQuery({
    queryKey: slotKey,
    queryFn: () => api<Slot[]>(`/api/public/${business.slug}/slots?${new URLSearchParams({ branchId, serviceId, staffId, date })}`),
    enabled: Boolean(branchId && serviceId && staffId && date),
    // Other customers book while this page is open. A fresh list every 15 seconds keeps taken slots from looking free.
    refetchInterval: 15_000,
  });

  const book = useMutation({
    mutationFn: () => api<{ bookingId: string }>(`/api/public/${business.slug}/bookings`, { method: "POST", body: { branchId, serviceId, staffId, date, time, ...customer } }),
    onSuccess: ({ bookingId }) => router.push(`/${business.slug}/book/${bookingId}`),
    onError: (error) => {
      if (error instanceof ApiError && (error.code === "SLOT_TAKEN" || error.code === "SLOT_UNAVAILABLE")) {
        setTime("");
        void queryClient.invalidateQueries({ queryKey: slotKey });
      }
    },
  });
  const failure = book.error instanceof ApiError ? book.error : book.error ? new ApiError(0, "UNKNOWN", "Booking belum tersimpan. Coba lagi.") : null;
  const chosenSlotTaken = time !== "" && slots.data?.some((s) => s.time === time && !s.available);

  const pickBranch = (id: string) => { setBranchId(id); setStaffId(""); setTime(""); };
  const pickService = (id: string) => { setServiceId(id); setTime(""); };
  const pickStaff = (id: string) => {
    setStaffId(id);
    setTime("");
    const workingDays = team.find((s) => s.id === id)?.workingDays ?? [];
    if (!date || !workingDays.includes(isoWeekday(date))) setDate(days.find((d) => workingDays.includes(isoWeekday(d))) ?? "");
  };

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <form
        className="min-w-0 space-y-5"
        noValidate
        onSubmit={(event) => { event.preventDefault(); if (!book.isPending) book.mutate(); }}
      >
        {business.branches.length > 1 && (
          <Step title="Cabang" done={branch?.name}>
            <div className="grid gap-3 sm:grid-cols-2">
              {business.branches.map((b) => (
                <Choice key={b.id} name="branch" value={b.id} checked={b.id === branchId} onChange={() => pickBranch(b.id)}>
                  <span className="font-semibold">{b.name}</span>
                  <span className="text-sm text-muted">{b.address}</span>
                  <span className="mt-1 text-sm text-muted">Buka {b.openTime.slice(0, 5).replace(":", ".")}–{b.closeTime.slice(0, 5).replace(":", ".")}</span>
                </Choice>
              ))}
            </div>
          </Step>
        )}

        {branch && (
          <Step title="Layanan" done={service && formatRupiah(service.priceIdr)}>
            <div className="grid gap-3 sm:grid-cols-2">
              {business.services.map((s) => (
                <Choice key={s.id} name="service" value={s.id} checked={s.id === serviceId} onChange={() => pickService(s.id)}>
                  <span className="flex items-baseline justify-between gap-3"><span className="font-semibold">{s.name}</span><span className="money shrink-0 font-semibold">{formatRupiah(s.priceIdr)}</span></span>
                  {s.description && <span className="text-sm text-muted">{s.description}</span>}
                  <span className="mt-1 text-sm text-muted">{duration(s.durationMinutes)}</span>
                </Choice>
              ))}
            </div>
          </Step>
        )}

        {branch && service && (
          <Step title="Barber">
            <div className="grid gap-3 sm:grid-cols-2">
              {team.map((s) => (
                <Choice key={s.id} name="staff" value={s.id} checked={s.id === staffId} onChange={() => pickStaff(s.id)}>
                  <span className="font-semibold">{s.name}</span>
                  <span className="text-sm text-muted">{s.roleTitle}</span>
                </Choice>
              ))}
            </div>
          </Step>
        )}

        {person && service && branch && (
          <Step title="Tanggal dan jam" done={time && date ? `${longDate.format(asDate(date))}, ${time.replace(":", ".")}` : undefined}>
            <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-2" role="radiogroup" aria-label="Tanggal">
              {days.map((d) => {
                const off = !person.workingDays.includes(isoWeekday(d));
                return (
                  <label key={d} className={cn("relative flex w-16 shrink-0 cursor-pointer flex-col items-center rounded-lg border bg-paper py-2 has-checked:border-brand has-checked:bg-pass-soft has-checked:ring-1 has-checked:ring-brand has-focus-visible:outline-3 has-focus-visible:outline-ink", off && "cursor-not-allowed opacity-45")}>
                    <input type="radio" name="date" value={d} checked={d === date} disabled={off} onChange={() => { setDate(d); setTime(""); }} className="sr-only" />
                    <span className="text-xs text-muted">{d === today ? "Hari ini" : dayName.format(asDate(d))}</span>
                    <span className="font-semibold">{dayDate.format(asDate(d))}</span>
                    {off && <span className="text-[0.6875rem] text-muted">Libur</span>}
                  </label>
                );
              })}
            </div>

            <div className="mt-4" aria-live="polite">
              {!date ? <p className="text-muted">Pilih tanggal dulu.</p>
                : slots.isPending ? <p className="flex items-center gap-2 text-muted"><LoaderCircle className="size-4 animate-spin" aria-hidden />Memeriksa jam yang kosong</p>
                : slots.isError ? <FormMessage>{slots.error instanceof ApiError ? slots.error.message : "Jadwal belum bisa dimuat."}</FormMessage>
                : !slots.data.some((s) => s.available) ? <p className="text-muted">Tidak ada jam kosong di tanggal ini. Coba tanggal lain.</p>
                : (
                  <div className="grid grid-cols-4 gap-2 sm:grid-cols-6" role="radiogroup" aria-label="Jam mulai">
                    {slots.data.map((s) => (
                      <label key={s.time} className={cn("relative cursor-pointer rounded-md border bg-paper py-2 text-center font-semibold tabular-nums hover:border-brand has-checked:border-brand has-checked:bg-brand has-checked:text-white has-focus-visible:outline-3 has-focus-visible:outline-ink", !s.available && "cursor-not-allowed bg-mist font-normal text-muted line-through hover:border-line")}>
                        <input type="radio" name="time" value={s.time} checked={s.time === time} disabled={!s.available} onChange={() => setTime(s.time)} className="sr-only" />
                        <span className="sr-only">{s.available ? "Tersedia, " : "Sudah terisi, "}</span>{s.time.replace(":", ".")}
                      </label>
                    ))}
                  </div>
                )}
              {chosenSlotTaken && <p role="alert" className="mt-3 font-medium text-fail">Jam {time.replace(":", ".")} baru saja diambil orang lain. Pilih jam lain.</p>}
            </div>
          </Step>
        )}

        {time && !chosenSlotTaken && (
          <Step title="Data pemesan">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Field id="name" label="Nama" error={failure?.fields.name}>{(p) => <Input value={customer.name} onChange={(e) => setCustomer({ ...customer, name: e.target.value })} autoComplete="name" required {...p} />}</Field>
              </div>
              <Field id="phone" label="Nomor WhatsApp" hint="Untuk konfirmasi booking." error={failure?.fields.phone}>{(p) => <Input type="tel" inputMode="tel" value={customer.phone} onChange={(e) => setCustomer({ ...customer, phone: e.target.value })} autoComplete="tel" placeholder="0812 3456 7890" {...p} />}</Field>
              <Field id="email" label="Email" hint="Boleh dikosongkan jika WhatsApp diisi." error={failure?.fields.email}>{(p) => <Input type="email" value={customer.email} onChange={(e) => setCustomer({ ...customer, email: e.target.value })} autoComplete="email" {...p} />}</Field>
            </div>
            {failure && !Object.keys(failure.fields).length && <div className="mt-4"><FormMessage>{failure.message}</FormMessage></div>}
            {failure && Object.keys(failure.fields).length > 0 && failure.code !== "INVALID_INPUT" && <div className="mt-4"><FormMessage>{failure.message}</FormMessage></div>}
            <Button type="submit" size="lg" className="mt-5 w-full sm:w-auto" disabled={book.isPending}>
              {book.isPending ? <><LoaderCircle className="animate-spin" aria-hidden />Menahan slot</> : "Tahan slot dan lanjut bayar"}
            </Button>
          </Step>
        )}
      </form>

      <aside aria-label="Ringkasan booking" className="rounded-lg border-t-4 border-brand bg-paper p-5 lg:sticky lg:top-6">
        <h2 className="text-lg font-bold">Ringkasan</h2>
        <dl className="mt-3 space-y-2 text-sm">
          <Row label="Cabang" value={branch?.name} />
          <Row label="Layanan" value={service?.name} />
          <Row label="Barber" value={person?.name} />
          <Row label="Waktu" value={time && date ? `${longDate.format(asDate(date))}, ${time.replace(":", ".")} ${ZONE_NAMES[branch?.timezone ?? ""] ?? ""}` : undefined} />
        </dl>
        <div className="mt-4 flex items-baseline justify-between border-t pt-3">
          <span className="font-medium">Total</span>
          <span className="money text-xl font-extrabold">{service ? formatRupiah(service.priceIdr) : "–"}</span>
        </div>
      </aside>
    </div>
  );
}

const Row = ({ label, value }: { label: string; value: string | undefined }) => (
  <div className="flex justify-between gap-4"><dt className="text-muted">{label}</dt><dd className="text-right font-medium">{value ?? "–"}</dd></div>
);
