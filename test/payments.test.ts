import { createHash, randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createBooking, getBookingStatus, getSlots, preparePayment } from "@/lib/booking/public";
import { asServer } from "@/lib/db/client";
import { bookings, ledger, organizations, transactions, webhookEvents } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import { signatureFor, verifySignature } from "@/lib/midtrans";
import { handleNotification, outcomeOf, simulateSettlement } from "@/lib/payments";
import { addDays, isoWeekday, localDate } from "@/lib/time";
import { shop } from "./support/fixtures";

const KEY = "SB-Mid-server-test-key";
// The next Monday, a working day for the test barber, well in the future so every slot is bookable.
const monday = (() => {
  let d = addDays(localDate(new Date()), 1);
  while (isoWeekday(d) !== 1) d = addDays(d, 1);
  return d;
})();

const customer = { name: "Budi Santoso", phone: "081234567890", email: "" };
const input = (s: Awaited<ReturnType<typeof shop>>, time = "10:00") =>
  ({ branchId: s.owner.branchId, serviceId: s.service.id, staffId: s.barber.id, date: monday, time, ...customer });

const caught = (promise: Promise<unknown>) => promise.then(() => undefined, (error: unknown) => error as AppError);

let snapCalls = 0;
beforeEach(() => {
  snapCalls = 0;
  vi.stubGlobal("fetch", vi.fn(async () => {
    snapCalls += 1;
    return Response.json({ token: `snap-${randomUUID()}`, redirect_url: "https://app.sandbox.midtrans.com/snap/v4/redirection/x" }, { status: 201 });
  }));
});
afterEach(() => vi.unstubAllGlobals());

async function orderOf(bookingId: string) {
  const [t] = await asServer((tx) => tx.select().from(transactions).where(eq(transactions.bookingId, bookingId)));
  return t!;
}

/** A notification exactly as Midtrans would send it, signed with the server key. */
function notification(orderId: string, status: string, gross: number, extra: Record<string, string> = {}) {
  const statusCode = status === "settlement" ? "200" : status === "pending" ? "201" : "202";
  const grossAmount = `${gross}.00`;
  return JSON.stringify({
    order_id: orderId, status_code: statusCode, gross_amount: grossAmount, transaction_status: status,
    transaction_id: extra.transaction_id ?? `trx-${orderId}`, fraud_status: "accept", payment_type: "qris",
    signature_key: signatureFor(orderId, statusCode, grossAmount, KEY), ...extra,
  });
}

describe("booking publik", () => {
  it("menahan slot 15 menit sebagai PENDING_PAYMENT dan membuat token Snap", async () => {
    const s = await shop();
    const { bookingId } = await createBooking(s.slug, input(s));
    const [booking] = await asServer((tx) => tx.select({ b: bookings, minutes: sql<number>`extract(epoch from ${bookings.expiresAt} - now()) / 60`.mapWith(Number) }).from(bookings).where(eq(bookings.id, bookingId)));
    expect(booking!.b.status).toBe("PENDING_PAYMENT");
    expect(booking!.b.customerPhone).toBe("+6281234567890");
    expect(booking!.minutes).toBeGreaterThan(14);
    expect(booking!.minutes).toBeLessThanOrEqual(15);
    const t = await orderOf(bookingId);
    expect(t.grossAmount).toBe(120_000);
    expect(t.midtransOrderId).toMatch(/^SP-\d{8}-[0-9A-F]{8}$/);
    expect(t.snapToken).toMatch(/^snap-/);
    expect(snapCalls).toBe(1);
  });

  it("jam yang sudah ditahan muncul terisi di daftar slot", async () => {
    const s = await shop();
    await createBooking(s.slug, input(s, "10:00"));
    const slots = await getSlots(s.slug, { branchId: s.owner.branchId, serviceId: s.service.id, staffId: s.barber.id, date: monday });
    const taken = slots.filter((x) => !x.available).map((x) => x.time);
    expect(taken).toEqual(["09:30", "10:00", "10:30"]);
  });

  it("menjawab 409 jika slot diambil orang lain", async () => {
    const s = await shop();
    await createBooking(s.slug, input(s, "10:00"));
    const error = await caught(createBooking(s.slug, { ...input(s, "10:30"), name: "Sari" }));
    expect(error).toBeInstanceOf(AppError);
    expect([error!.status, error!.code]).toEqual([409, "SLOT_TAKEN"]);
  });

  it("dari 10 pelanggan yang menekan tombol bersamaan, satu mendapat slot dan sembilan mendapat 409", async () => {
    const s = await shop();
    const results = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => createBooking(s.slug, { ...input(s, "14:00"), name: `Pelanggan ${i}` })));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r): r is PromiseRejectedResult => r.status === "rejected").map((r) => (r.reason as AppError).status)).toEqual(Array(9).fill(409));
  });

  it("hold yang lewat 15 menit dilepas, lalu jamnya bisa dipesan lagi", async () => {
    const s = await shop();
    const first = await createBooking(s.slug, input(s, "10:00"));
    await asServer((tx) => tx.update(bookings).set({ expiresAt: sql`now() - interval '1 minute'` }).where(eq(bookings.id, first.bookingId)));
    const second = await createBooking(s.slug, { ...input(s, "10:00"), name: "Sari" });
    const [old] = await asServer((tx) => tx.select().from(bookings).where(eq(bookings.id, first.bookingId)));
    expect(old!.status).toBe("EXPIRED");
    expect((await orderOf(first.bookingId)).status).toBe("EXPIRE");
    expect(second.bookingId).not.toBe(first.bookingId);
  });

  it("menolak jam di luar jadwal, barber cabang lain, dan data kontak kosong", async () => {
    const s = await shop();
    expect((await caught(createBooking(s.slug, input(s, "10:15"))))?.code).toBe("SLOT_UNAVAILABLE");
    expect((await caught(createBooking(s.slug, input(s, "20:30"))))?.code).toBe("SLOT_UNAVAILABLE");
    expect((await caught(createBooking(s.slug, { ...input(s), date: addDays(monday, 6) })))?.code).toBe("SLOT_UNAVAILABLE");
    const other = await shop();
    expect((await caught(createBooking(s.slug, { ...input(s), staffId: other.barber.id })))?.status).toBe(404);
    const noContact = await caught(createBooking(s.slug, { ...input(s), phone: "", email: "" }));
    expect(noContact).toBeDefined();
  });

  it("tetap menahan slot jika Midtrans sedang tidak bisa dihubungi", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed"); }));
    const s = await shop();
    const { bookingId } = await createBooking(s.slug, input(s));
    expect((await orderOf(bookingId)).snapToken).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ token: "snap-retry" }, { status: 201 })));
    expect((await preparePayment(bookingId)).token).toBe("snap-retry");
    expect((await preparePayment(bookingId)).token).toBe("snap-retry");
  });
});

describe("tanda tangan Midtrans", () => {
  it("cocok dengan rumus SHA512(order_id + status_code + gross_amount + server_key)", () => {
    // Written out by hand with the same formula as Midtrans' documentation.
    expect(signatureFor("SP-1", "200", "120000.00", KEY)).toBe(createHash("sha512").update(`SP-1200120000.00${KEY}`).digest("hex"));
    const signature = signatureFor("SP-1", "200", "120000.00", KEY);
    expect(verifySignature({ orderId: "SP-1", statusCode: "200", grossAmount: "120000.00", signature }, KEY)).toBe(true);
    expect(verifySignature({ orderId: "SP-1", statusCode: "200", grossAmount: "1.00", signature }, KEY)).toBe(false);
    expect(verifySignature({ orderId: "SP-1", statusCode: "200", grossAmount: "120000.00", signature: "abc" }, KEY)).toBe(false);
    expect(verifySignature({ orderId: "SP-1", statusCode: "200", grossAmount: "120000.00", signature }, "kunci-lain")).toBe(false);
  });

  it("memetakan status Midtrans", () => {
    expect(outcomeOf("settlement")).toBe("SETTLEMENT");
    expect(outcomeOf("capture", "accept")).toBe("SETTLEMENT");
    expect(outcomeOf("capture", "challenge")).toBe("PENDING");
    expect(outcomeOf("deny")).toBe("CANCEL");
    expect(outcomeOf("refund")).toBeNull();
  });
});

describe("webhook Midtrans", () => {
  it("settlement mengonfirmasi booking dan mencatat pembagian komisi", async () => {
    const s = await shop();
    const { bookingId } = await createBooking(s.slug, input(s));
    const t = await orderOf(bookingId);
    expect(await handleNotification(notification(t.midtransOrderId!, "settlement", 120_000))).toEqual({ result: "processed", orderId: t.midtransOrderId });
    const status = await getBookingStatus(bookingId);
    expect(status!.status).toBe("CONFIRMED");
    expect(status!.payment.status).toBe("SETTLEMENT");
    const entries = await asServer((tx) => tx.select().from(ledger).where(eq(ledger.transactionId, t.id)));
    expect(entries).toHaveLength(1);
    expect([entries[0]!.staffAmount, entries[0]!.ownerAmount, entries[0]!.commissionPercent]).toEqual([48_000, 72_000, 40]);
  });

  it("notifikasi yang sama dikirim ulang hanya diproses sekali", async () => {
    const s = await shop();
    const { bookingId } = await createBooking(s.slug, input(s));
    const t = await orderOf(bookingId);
    const body = notification(t.midtransOrderId!, "settlement", 120_000);
    expect((await handleNotification(body)).result).toBe("processed");
    expect((await handleNotification(body)).result).toBe("duplicate");
    expect(await asServer((tx) => tx.select().from(ledger).where(eq(ledger.transactionId, t.id)))).toHaveLength(1);
  });

  it("lima salinan yang datang bersamaan tetap menghasilkan satu catatan buku besar", async () => {
    const s = await shop();
    const { bookingId } = await createBooking(s.slug, input(s));
    const t = await orderOf(bookingId);
    const body = notification(t.midtransOrderId!, "settlement", 120_000);
    const results = await Promise.all(Array.from({ length: 5 }, () => handleNotification(body)));
    expect(results.filter((r) => r.result === "processed")).toHaveLength(1);
    expect(await asServer((tx) => tx.select().from(ledger).where(eq(ledger.transactionId, t.id)))).toHaveLength(1);
  });

  it("pending lalu settlement untuk transaksi yang sama sama-sama diproses", async () => {
    const s = await shop();
    const { bookingId } = await createBooking(s.slug, input(s));
    const t = await orderOf(bookingId);
    expect((await handleNotification(notification(t.midtransOrderId!, "pending", 120_000))).result).toBe("processed");
    expect((await getBookingStatus(bookingId))!.status).toBe("PENDING_PAYMENT");
    expect((await handleNotification(notification(t.midtransOrderId!, "settlement", 120_000))).result).toBe("processed");
    expect((await getBookingStatus(bookingId))!.status).toBe("CONFIRMED");
    expect(await asServer((tx) => tx.select().from(webhookEvents).where(eq(webhookEvents.orderId, t.midtransOrderId!)))).toHaveLength(2);
  });

  it("expire melepas slot, dan expire yang datang setelah lunas diabaikan", async () => {
    const s = await shop();
    const a = await createBooking(s.slug, input(s, "10:00"));
    const ta = await orderOf(a.bookingId);
    await handleNotification(notification(ta.midtransOrderId!, "expire", 120_000));
    expect((await getBookingStatus(a.bookingId))!.status).toBe("EXPIRED");
    const b = await createBooking(s.slug, { ...input(s, "10:00"), name: "Sari" });
    const tb = await orderOf(b.bookingId);
    await handleNotification(notification(tb.midtransOrderId!, "settlement", 120_000, { transaction_id: "trx-b" }));
    await handleNotification(notification(tb.midtransOrderId!, "expire", 120_000, { transaction_id: "trx-b" }));
    expect((await getBookingStatus(b.bookingId))!.status).toBe("CONFIRMED");
  });

  it("menolak tanda tangan palsu dan nominal yang diubah, tanpa mengubah apa pun", async () => {
    const s = await shop();
    const { bookingId } = await createBooking(s.slug, input(s));
    const t = await orderOf(bookingId);
    const forged = JSON.stringify({ ...JSON.parse(notification(t.midtransOrderId!, "settlement", 120_000)), signature_key: "0".repeat(128) });
    expect((await caught(handleNotification(forged)))?.status).toBe(401);
    // Signed correctly, but for a different amount than the bill.
    expect((await caught(handleNotification(notification(t.midtransOrderId!, "settlement", 1_000))))?.code).toBe("AMOUNT_MISMATCH");
    expect((await getBookingStatus(bookingId))!.status).toBe("PENDING_PAYMENT");
    expect(await asServer((tx) => tx.select().from(ledger).where(eq(ledger.transactionId, t.id)))).toHaveLength(0);
  });

  it("order yang tidak dikenal dijawab 'ignored' supaya Midtrans tidak mengulang", async () => {
    expect((await handleNotification(notification("TEST-UNKNOWN-1", "settlement", 10_000))).result).toBe("ignored");
  });
});

describe("simulator pembayaran demo", () => {
  it("hanya berjalan untuk bisnis demo, lewat webhook yang sama", async () => {
    const s = await shop();
    const { bookingId } = await createBooking(s.slug, input(s));
    expect((await caught(simulateSettlement(bookingId)))?.code).toBe("SIMULATOR_OFF");

    await asServer((tx) => tx.update(organizations).set({ isDemo: false }).where(eq(organizations.isDemo, true)));
    await asServer((tx) => tx.update(organizations).set({ isDemo: true }).where(eq(organizations.id, s.owner.organizationId)));
    expect((await simulateSettlement(bookingId)).result).toBe("processed");
    expect((await getBookingStatus(bookingId))!.status).toBe("CONFIRMED");
    expect((await caught(simulateSettlement(bookingId)))?.code).toBe("NOT_PAYABLE");
    await asServer((tx) => tx.update(organizations).set({ isDemo: false }).where(eq(organizations.id, s.owner.organizationId)));
  });
});

describe("Signature Secret Key terpisah (akun Midtrans sejak 28 Oktober 2026)", () => {
  it("memakai MIDTRANS_SIGNATURE_KEY jika diisi, dan menolak tanda tangan dari server key", async () => {
    const s = await shop();
    const { bookingId } = await createBooking(s.slug, input(s));
    const t = await orderOf(bookingId);
    vi.stubEnv("MIDTRANS_SIGNATURE_KEY", "kunci-tanda-tangan-terpisah");
    // A fresh module graph, so env() reads the new variable instead of its cached copy.
    vi.resetModules();
    const fresh = await import("@/lib/payments");
    const withServerKey = notification(t.midtransOrderId!, "settlement", 120_000);
    expect((await caught(fresh.handleNotification(withServerKey)))?.status).toBe(401);
    const statusCode = "200";
    const signed = JSON.stringify({ ...JSON.parse(withServerKey), signature_key: signatureFor(t.midtransOrderId!, statusCode, "120000.00", "kunci-tanda-tangan-terpisah") });
    expect((await fresh.handleNotification(signed)).result).toBe("processed");
    vi.unstubAllEnvs();
    vi.resetModules();
  });
});

describe("notifikasi tes dari dashboard Midtrans", () => {
  it("nomor pesanan panjang yang tidak dikenal dijawab ignored, bukan ditolak", async () => {
    const orderId = "payment_notif_test_M748348825_1b86c706-1b29-431d-ab84-a7713330ab3c";
    expect((await handleNotification(notification(orderId, "settlement", 10_000))).result).toBe("ignored");
  });
});
