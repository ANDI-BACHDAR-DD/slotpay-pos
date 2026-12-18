import { describe, expect, it } from "vitest";
import { normalizePhone } from "@/lib/booking/schemas";
import { isValidStart, slotsFor } from "@/lib/booking/slots";

const branch = { openTime: "09:00:00", closeTime: "12:00:00", timezone: "Asia/Jakarta" };
const now = new Date("2027-03-01T00:00:00Z"); // Senin 1 Maret 2027, 07.00 WIB
const at = (clock: string) => new Date(`2027-03-01T${clock}:00+07:00`);
const base = { date: "2027-03-01", branch, durationMinutes: 60, workingDays: [1, 2, 3, 4, 5, 6], now };

describe("mesin slot", () => {
  it("membuat slot tiap 30 menit dan layanan harus selesai sebelum tutup", () => {
    expect(slotsFor({ ...base, busy: [] }).map((s) => s.time)).toEqual(["09:00", "09:30", "10:00", "10:30", "11:00"]);
  });

  it("menandai slot yang bertumpuk dengan booking lain, tapi slot yang bersambung tetap kosong", () => {
    const slots = slotsFor({ ...base, busy: [{ start: at("10:00"), end: at("11:00") }] });
    expect(slots.filter((s) => !s.available).map((s) => s.time)).toEqual(["09:30", "10:00", "10:30"]);
    expect(slots.find((s) => s.time === "09:00")!.available).toBe(true);
    expect(slots.find((s) => s.time === "11:00")!.available).toBe(true);
  });

  it("jam yang sudah lewat tidak bisa dipilih", () => {
    const slots = slotsFor({ ...base, busy: [], now: at("10:10") });
    expect(slots.filter((s) => s.available).map((s) => s.time)).toEqual(["10:30", "11:00"]);
  });

  it("hari libur barber tidak punya slot kosong", () => {
    expect(slotsFor({ ...base, busy: [], workingDays: [2, 3] }).some((s) => s.available)).toBe(false);
  });

  it("tanggal lampau atau lebih dari 30 hari ke depan tidak dilayani", () => {
    expect(slotsFor({ ...base, busy: [], date: "2027-02-28" })).toEqual([]);
    expect(slotsFor({ ...base, busy: [], date: "2027-04-15" })).toEqual([]);
  });

  it("jam di luar kelipatan 30 menit atau di luar jam buka ditolak", () => {
    expect(isValidStart(base, "10:00")).toBe(true);
    expect(isValidStart(base, "10:15")).toBe(false);
    expect(isValidStart(base, "11:30")).toBe(false);
    expect(isValidStart(base, "08:30")).toBe(false);
  });

  it("menyeragamkan nomor WhatsApp", () => {
    expect(normalizePhone("0812-3456-7890")).toBe("+6281234567890");
    expect(normalizePhone("62 812 3456 7890")).toBe("+6281234567890");
    expect(normalizePhone("+62 812 3456 7890")).toBe("+6281234567890");
  });
});

describe("branchLabel", () => {
  it("menambah kata Cabang hanya jika belum ada", async () => {
    const { branchLabel } = await import("@/lib/utils");
    expect(branchLabel("Yogyakarta")).toBe("Cabang Yogyakarta");
    expect(branchLabel("Cabang Utama")).toBe("Cabang Utama");
    expect(branchLabel("cabang timur")).toBe("cabang timur");
  });
});
