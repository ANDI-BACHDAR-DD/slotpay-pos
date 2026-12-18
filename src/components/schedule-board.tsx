import type { BoardBooking } from "@/lib/dashboard";
import { clockOf, formatClock, isoWeekday, minutesOf } from "@/lib/time";
import { cn } from "@/lib/utils";

type Props = {
  branch: { name: string; openTime: string; closeTime: string; timezone: string };
  staff: { id: string; name: string; roleTitle: string; workingDays: number[] }[];
  bookings: BoardBooking[];
  date: string;
  now: Date;
};

const looks = {
  PENDING_PAYMENT: "border-wait bg-wait-soft hold-stripes text-wait",
  CONFIRMED: "border-pass bg-pass-soft text-pass",
  COMPLETED: "border-done/40 bg-done-soft text-done",
} as const;
const words = { PENDING_PAYMENT: "menunggu pembayaran", CONFIRMED: "terkonfirmasi", COMPLETED: "selesai" } as const;

// Minutes since local midnight. Branches are in Indonesia, where the offset never changes.
const localMinutes = (at: Date, zone: string) => {
  const [h, m] = formatClock(at, zone).split(".").map(Number);
  return h! * 60 + m!;
};

/** One row per barber, one block per booking, laid out on the hours the branch is open. */
export function ScheduleBoard({ branch, staff, bookings, date, now }: Props) {
  const open = minutesOf(branch.openTime);
  const close = minutesOf(branch.closeTime);
  const span = close - open;
  const at = (minutes: number) => `${((minutes - open) / span) * 100}%`;
  const hours = Array.from({ length: Math.floor(span / 60) + 1 }, (_, i) => open + i * 60).filter((m) => m <= close);
  const nowMinutes = localMinutes(now, branch.timezone);
  const showNow = nowMinutes >= open && nowMinutes <= close;
  const weekday = isoWeekday(date);

  return (
    <div className="overflow-x-auto">
      <div className="min-w-[56rem]">
        <div className="relative ml-36 h-6 text-xs text-muted" aria-hidden>
          {hours.map((m, i) => <span key={m} className={cn("absolute tabular-nums", i === hours.length - 1 ? "-translate-x-full" : i === 0 ? "" : "-translate-x-1/2")} style={{ left: at(m) }}>{clockOf(m).replace(":", ".")}</span>)}
        </div>
        <ul className="divide-y border-y">
          {staff.map((person) => {
            const own = bookings.filter((b) => b.staffId === person.id);
            const off = !person.workingDays.includes(weekday);
            return (
              <li key={person.id} className="flex items-stretch">
                <div className="w-36 shrink-0 py-2.5 pr-3">
                  <p className="truncate font-semibold">{person.name}</p>
                  <p className="text-xs text-muted">{off ? "Libur hari ini" : `${own.length} booking`}</p>
                </div>
                <div className={cn("relative h-16 flex-1", off && "bg-[repeating-linear-gradient(-45deg,transparent_0_8px,var(--color-mist)_8px_16px)]")}>
                  {hours.map((m) => <span key={m} aria-hidden className="absolute inset-y-0 border-l border-line/70" style={{ left: at(m) }} />)}
                  <ol aria-label={`Jadwal ${person.name}`}>
                    {own.map((b) => {
                      const start = localMinutes(b.startTime, branch.timezone);
                      const end = localMinutes(b.endTime, branch.timezone);
                      const status = b.status as keyof typeof looks;
                      const label = `${formatClock(b.startTime, branch.timezone)}–${formatClock(b.endTime, branch.timezone)}, ${b.serviceName}, ${b.customerName}, ${words[status]}${b.source === "WALK_IN" ? ", datang langsung" : ""}`;
                      return (
                        <li key={b.id} title={label} className={cn("absolute inset-y-1.5 overflow-hidden rounded-md border-l-4 px-2 py-1 text-xs leading-tight", looks[status])} style={{ left: `calc(${at(start)} + 2px)`, width: `calc(${at(end + open - start)} - 4px)` }}>
                          <span className="sr-only">{label}</span>
                          <span aria-hidden className="block truncate font-semibold">{b.customerName.split(" ")[0]}</span>
                          <span aria-hidden className="block truncate opacity-80">{b.serviceName}</span>
                        </li>
                      );
                    })}
                  </ol>
                  {showNow && <span aria-hidden className="absolute -inset-y-px w-0.5 bg-now" style={{ left: at(nowMinutes) }}><span className="absolute -top-1 -left-1 size-2.5 rounded-full bg-now" /></span>}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

export const BoardLegend = () => (
  <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
    <li className="flex items-center gap-2"><span className="size-3.5 rounded-sm border-l-4 border-pass bg-pass-soft" />Terkonfirmasi</li>
    <li className="flex items-center gap-2"><span className="hold-stripes size-3.5 rounded-sm border-l-4 border-wait bg-wait-soft" />Menunggu pembayaran, slot ditahan 15 menit</li>
    <li className="flex items-center gap-2"><span className="size-3.5 rounded-sm border-l-4 border-done/40 bg-done-soft" />Selesai</li>
    <li className="flex items-center gap-2"><span className="h-3.5 w-0.5 bg-now" />Sekarang</li>
  </ul>
);
