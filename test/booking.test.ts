import { describe, expect, it } from "vitest";
import { pgCode } from "@/lib/db/client";
import { book, shop } from "./support/fixtures";

const fail = (promise: Promise<unknown>) => promise.then(() => undefined, (error: unknown) => ({ code: pgCode(error), message: String((error as { cause?: Error }).cause?.message ?? error) }));

describe("anti double booking (EXCLUDE USING gist)", () => {
  it("menolak booking yang jamnya bertumpuk untuk barber yang sama", async () => {
    const s = await shop();
    await book(s, "10:00");
    const error = await fail(book(s, "10:15"));
    expect(error?.code).toBe("23P01");
    expect(error?.message).toContain("bookings_no_overlap");
  });

  it("mengizinkan booking yang bersambung, karena rentangnya [mulai, selesai)", async () => {
    const s = await shop();
    await book(s, "10:00");
    await expect(book(s, "11:00")).resolves.toBeDefined();
    await expect(book(s, "09:00")).resolves.toBeDefined();
  });

  it("booking yang menunggu pembayaran ikut menahan slot", async () => {
    const s = await shop();
    await book(s, "13:00", 60, "PENDING_PAYMENT");
    expect((await fail(book(s, "13:30")))?.code).toBe("23P01");
  });

  it("booking yang dibatalkan atau kedaluwarsa tidak menahan slot", async () => {
    const s = await shop();
    await book(s, "10:00", 60, "CANCELLED");
    await book(s, "10:00", 60, "EXPIRED");
    await expect(book(s, "10:00")).resolves.toBeDefined();
  });

  it("barber lain di jam yang sama tetap boleh", async () => {
    const a = await shop();
    const b = await shop();
    await book(a, "10:00");
    await expect(book(b, "10:00")).resolves.toBeDefined();
  });

  it("dari 10 permintaan serentak untuk slot yang sama, tepat satu berhasil", async () => {
    const s = await shop();
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => book(s, "15:00")));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(rejected.map((r) => pgCode(r.reason))).toEqual(Array(9).fill("23P01"));
  });

  it("menolak booking yang selesai sebelum mulai atau lebih dari 8 jam", async () => {
    const s = await shop();
    expect((await fail(book(s, "10:00", 0)))?.code).toBe("23514");
    expect((await fail(book(s, "08:00", 9 * 60)))?.code).toBe("23514");
  });
});
