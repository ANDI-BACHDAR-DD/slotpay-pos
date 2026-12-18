// Every branch is in Indonesia, and Indonesia has no daylight saving time, so a branch's zone is a fixed offset.
const OFFSETS: Record<string, number> = { "Asia/Jakarta": 7, "Asia/Makassar": 8, "Asia/Jayapura": 9 };
export const ZONE_NAMES: Record<string, string> = { "Asia/Jakarta": "WIB", "Asia/Makassar": "WITA", "Asia/Jayapura": "WIT" };

const offsetOf = (zone: string) => {
  const hours = OFFSETS[zone];
  if (hours === undefined) throw new RangeError(`Unknown time zone ${zone}`);
  return hours * 3_600_000;
};

/** The date (YYYY-MM-DD) it is in that zone at a moment. */
export function localDate(at: Date, zone = "Asia/Jakarta"): string {
  return new Date(at.getTime() + offsetOf(zone)).toISOString().slice(0, 10);
}

/** A wall-clock time on a local date, as a moment. "10:30" or "10:30:00". */
export function atLocal(date: string, clock: string, zone = "Asia/Jakarta"): Date {
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || !/^\d\d:\d\d(:\d\d)?$/.test(clock)) throw new RangeError("Invalid date or time");
  return new Date(Date.parse(`${date}T${clock.slice(0, 5)}:00Z`) - offsetOf(zone));
}

/** Adds whole days to a local date. */
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** ISO weekday of a local date: 1 is Monday, 7 is Sunday. */
export function isoWeekday(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay() || 7;
}

/** Minutes since local midnight. */
export const minutesOf = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));
export const clockOf = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

const timeFormats = new Map<string, Intl.DateTimeFormat>();
/** "14.30" in the branch's zone, the way Indonesians write it. */
export function formatClock(at: Date, zone = "Asia/Jakarta"): string {
  let format = timeFormats.get(zone);
  if (!format) timeFormats.set(zone, (format = new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: zone })));
  return format.format(at);
}
