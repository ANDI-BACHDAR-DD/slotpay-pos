import { addDays, atLocal, clockOf, isoWeekday, localDate, minutesOf } from "../time";

export const SLOT_MINUTES = 30;
export const HOLD_MINUTES = 15;
export const BOOKING_DAYS_AHEAD = 30;

export type Slot = { time: string; startsAt: string; available: boolean };
export type Busy = { start: Date; end: Date };

type Input = {
  date: string;
  branch: { openTime: string; closeTime: string; timezone: string };
  durationMinutes: number;
  workingDays: number[];
  busy: Busy[];
  now: Date;
};

/** Whether a booking may be asked for on this local date at all: not in the past and not too far ahead. */
export function isBookableDate(date: string, now: Date, zone: string): boolean {
  const today = localDate(now, zone);
  return date >= today && date <= addDays(today, BOOKING_DAYS_AHEAD);
}

/**
 * Every 30-minute start within opening hours where the whole service still fits before closing. A start is taken
 * when it is in the past, on the barber's day off, or overlaps a booking that holds its slot. Ranges are [start, end),
 * the same rule as the database constraint, so a slot right after another booking stays free.
 */
export function slotsFor({ date, branch, durationMinutes, workingDays, busy, now }: Input): Slot[] {
  if (!isBookableDate(date, now, branch.timezone)) return [];
  const working = workingDays.includes(isoWeekday(date));
  const open = minutesOf(branch.openTime);
  const close = minutesOf(branch.closeTime);
  const slots: Slot[] = [];
  for (let minute = open; minute + durationMinutes <= close; minute += SLOT_MINUTES) {
    const start = atLocal(date, clockOf(minute), branch.timezone);
    const end = new Date(start.getTime() + durationMinutes * 60_000);
    const free = working && start > now && !busy.some((b) => start < b.end && b.start < end);
    slots.push({ time: clockOf(minute), startsAt: start.toISOString(), available: free });
  }
  return slots;
}

/** The same rules for one start time the customer chose, so a forged request cannot book outside them. */
export function isValidStart(input: Omit<Input, "busy">, time: string): boolean {
  return slotsFor({ ...input, busy: [] }).some((slot) => slot.time === time && slot.available);
}
