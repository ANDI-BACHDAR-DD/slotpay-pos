import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Context } from "@/lib/action";
import { asServer, pgCode } from "@/lib/db/client";
import { bookings, ledger, members, payoutBatches, products, transactionItems, transactions } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import { signatureFor } from "@/lib/midtrans";
import { handleNotification } from "@/lib/payments";
import { getPayroll, markPaidOut } from "@/lib/payroll";
import { cancelPendingWalkIn, completeBooking, createWalkIn, getPosDay } from "@/lib/pos";
import { at, book, shop, signUp } from "./support/fixtures";

type Shop = Awaited<ReturnType<typeof shop>>;
const caught = (promise: Promise<unknown>) => promise.then(() => undefined, (error: unknown) => error as AppError);

const ownerOf = (s: Shop): Context => ({
  user: { id: s.owner.id, email: s.owner.email, name: "Pemilik Uji", business: "", isDemo: false },
  org: { id: s.owner.organizationId, name: "Uji", slug: s.slug, isDemo: false, role: "OWNER", branchId: null },
});

async function cashierOf(s: Shop, branchId = s.owner.branchId): Promise<Context> {
  const user = await signUp("Kasir", { demo: true });
  await asServer((tx) => tx.insert(members).values({ organizationId: s.owner.organizationId, userId: user.id, role: "CASHIER", branchId }));
  return { user: { id: user.id, email: user.email, name: "Kasir", business: "", isDemo: false }, org: { ...ownerOf(s).org, role: "CASHIER", branchId } };
}

const pomade = async (s: Shop) => (await asServer((tx) => tx.insert(products).values({ organizationId: s.owner.organizationId, name: "Pomade", priceIdr: 85_000 }).returning()))[0]!;

let snapBodies: { transaction_details: { gross_amount: number }; item_details: { price: number; quantity: number }[] }[] = [];
beforeEach(() => {
  snapBodies = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: { body: string }) => {
    snapBodies.push(JSON.parse(init.body));
    return Response.json({ token: `snap-${randomUUID()}` }, { status: 201 });
  }));
});
afterEach(() => vi.unstubAllGlobals());

describe("walk-in di kasir", () => {
  it("tunai: lunas seketika, struk lengkap, dan komisi hanya dari harga layanan", async () => {
    const s = await shop();
    const product = await pomade(s);
    const sale = await createWalkIn(ownerOf(s), {
      branchId: s.owner.branchId, staffId: s.barber.id, serviceId: s.service.id, payment: "CASH",
      products: [{ productId: product.id, quantity: 2 }], customerName: "Andi",
    }, at("11:07"));
    expect(sale.grossAmount).toBe(120_000 + 170_000);
    expect(sale.split).toEqual({ grossAmount: 290_000, staffAmount: 48_000, ownerAmount: 242_000, commissionPercent: 40 });

    const [booking] = await asServer((tx) => tx.select().from(bookings).where(eq(bookings.id, sale.bookingId)));
    expect([booking!.status, booking!.source, booking!.startTime.toISOString()]).toEqual(["CONFIRMED", "WALK_IN", at("11:07").toISOString()]);
    const [t] = await asServer((tx) => tx.select().from(transactions).where(eq(transactions.bookingId, sale.bookingId)));
    expect([t!.status, t!.paymentMethod, t!.serviceAmount, t!.midtransOrderId]).toEqual(["SETTLEMENT", "CASH", 120_000, null]);
    const lines = await asServer((tx) => tx.select().from(transactionItems).where(eq(transactionItems.transactionId, t!.id)));
    expect(lines.map((l) => [l.kind, l.quantity, l.lineTotal])).toEqual(expect.arrayContaining([["SERVICE", 1, 120_000], ["PRODUCT", 2, 170_000]]));
  });

  it("barber yang sedang melayani ditolak dengan 409", async () => {
    const s = await shop();
    await book(s, "11:00");
    const error = await caught(createWalkIn(ownerOf(s), { branchId: s.owner.branchId, staffId: s.barber.id, serviceId: s.service.id, payment: "CASH" }, at("11:20")));
    expect([error?.status, error?.code]).toEqual([409, "STAFF_BUSY"]);
    // Right after that booking ends, the chair is free again.
    await expect(createWalkIn(ownerOf(s), { branchId: s.owner.branchId, staffId: s.barber.id, serviceId: s.service.id, payment: "CASH" }, at("12:00"))).resolves.toBeDefined();
  });

  it("menolak cabang yang sedang tutup dan cabang milik kasir lain", async () => {
    const s = await shop();
    expect((await caught(createWalkIn(ownerOf(s), { branchId: s.owner.branchId, staffId: s.barber.id, serviceId: s.service.id, payment: "CASH" }, at("22:00"))))?.code).toBe("CLOSED");
    const cashier = await cashierOf(s);
    const elsewhere = { ...cashier, org: { ...cashier.org, branchId: randomUUID() } };
    expect((await caught(createWalkIn(elsewhere, { branchId: s.owner.branchId, staffId: s.barber.id, serviceId: s.service.id, payment: "CASH" }, at("11:00"))))?.status).toBe(403);
  });

  it("QRIS: menahan kursi 15 menit, rincian Snap berjumlah sama, lalu webhook mencatat komisi dari layanan", async () => {
    const s = await shop();
    const product = await pomade(s);
    const sale = await createWalkIn(ownerOf(s), {
      branchId: s.owner.branchId, staffId: s.barber.id, serviceId: s.service.id, payment: "QRIS", products: [{ productId: product.id, quantity: 1 }],
    }, at("13:00"));
    const [t] = await asServer((tx) => tx.select().from(transactions).where(eq(transactions.bookingId, sale.bookingId)));
    expect(t!.status).toBe("PENDING");
    const { payWalkIn } = await import("@/lib/pos");
    await payWalkIn(ownerOf(s), sale.bookingId);
    const body = snapBodies.at(-1)!;
    expect(body.item_details.reduce((sum, i) => sum + i.price * i.quantity, 0)).toBe(body.transaction_details.gross_amount);
    expect(body.transaction_details.gross_amount).toBe(205_000);

    const gross = "205000.00";
    await handleNotification(JSON.stringify({
      order_id: t!.midtransOrderId, status_code: "200", gross_amount: gross, transaction_status: "settlement", transaction_id: `trx-${t!.id}`,
      fraud_status: "accept", signature_key: signatureFor(t!.midtransOrderId!, "200", gross, "SB-Mid-server-test-key"),
    }));
    const [entry] = await asServer((tx) => tx.select().from(ledger).where(eq(ledger.transactionId, t!.id)));
    expect([entry!.grossAmount, entry!.staffAmount, entry!.ownerAmount]).toEqual([205_000, 48_000, 157_000]);
  });

  it("walk-in QRIS yang batal melepas kursinya", async () => {
    const s = await shop();
    const sale = await createWalkIn(ownerOf(s), { branchId: s.owner.branchId, staffId: s.barber.id, serviceId: s.service.id, payment: "QRIS" }, at("14:00"));
    await cancelPendingWalkIn(ownerOf(s), sale.bookingId);
    const [t] = await asServer((tx) => tx.select().from(transactions).where(eq(transactions.bookingId, sale.bookingId)));
    expect(t!.status).toBe("CANCEL");
    await expect(createWalkIn(ownerOf(s), { branchId: s.owner.branchId, staffId: s.barber.id, serviceId: s.service.id, payment: "CASH" }, at("14:05"))).resolves.toBeDefined();
  });

  it("database menolak struk yang tidak berjumlah sama dengan pembayarannya", async () => {
    const s = await shop();
    const booking = await book(s, "16:00");
    const code = await asServer(async (tx) => {
      const [t] = await tx.insert(transactions).values({ organizationId: s.owner.organizationId, branchId: s.owner.branchId, bookingId: booking.id, paymentMethod: "CASH", grossAmount: 120_000, serviceAmount: 120_000, status: "PENDING" }).returning();
      await tx.insert(transactionItems).values({ organizationId: s.owner.organizationId, transactionId: t!.id, kind: "SERVICE", serviceId: s.service.id, name: "Potong", unitPrice: 100_000, quantity: 1 });
    }).then(() => null, (e: unknown) => pgCode(e));
    expect(code).toBe("23514");
  });
});

describe("booking hari ini di kasir", () => {
  it("menyelesaikan booking yang sudah lunas, tetapi tidak yang belum dibayar", async () => {
    const s = await shop();
    const paid = await book(s, "10:00");
    await asServer((tx) => tx.insert(transactions).values({ organizationId: s.owner.organizationId, branchId: s.owner.branchId, bookingId: paid.id, paymentMethod: "CASH", grossAmount: 120_000, serviceAmount: 120_000, status: "SETTLEMENT", paidAt: new Date() }));
    await completeBooking(ownerOf(s), paid.id);
    expect((await asServer((tx) => tx.select().from(bookings).where(eq(bookings.id, paid.id))))[0]!.status).toBe("COMPLETED");
    expect((await caught(completeBooking(ownerOf(s), paid.id)))?.code).toBe("NOT_ACTIVE");
    const unpaid = await book(s, "12:00", 60, "PENDING_PAYMENT");
    expect((await caught(completeBooking(ownerOf(s), unpaid.id)))?.code).toBe("UNPAID");
  });

  it("pemilik bisnis lain tidak bisa melihat atau menyelesaikan booking ini", async () => {
    const s = await shop();
    const other = await shop();
    const b = await book(s, "10:00");
    expect((await caught(completeBooking(ownerOf(other), b.id)))?.status).toBe(404);
  });

  it("kasir hanya mendapat cabangnya sendiri di layar kasir", async () => {
    const s = await shop();
    const cashier = await cashierOf(s);
    const day = await getPosDay(cashier, randomUUID(), at("11:00"));
    expect(day.branch.id).toBe(s.owner.branchId);
    expect(day.branches).toHaveLength(1);
  });
});

describe("pembayaran komisi", () => {
  async function earn(s: Shop, times: string[]) {
    for (const time of times) await createWalkIn(ownerOf(s), { branchId: s.owner.branchId, staffId: s.barber.id, serviceId: s.service.id, payment: "CASH" }, at(time));
  }

  it("membayar semua komisi terbuka sampai waktu yang dilihat pemilik, dalam satu bukti", async () => {
    const s = await shop();
    await earn(s, ["10:00", "11:00", "12:00"]);
    const payroll = await getPayroll(ownerOf(s));
    const row = payroll.staff.find((x) => x.id === s.barber.id)!;
    expect([row.amount, row.count]).toEqual([144_000, 3]);

    const paid = await markPaidOut(ownerOf(s), { staffId: s.barber.id, asOf: payroll.asOf, expectedAmount: row.amount });
    expect([paid.total, paid.entries]).toEqual([144_000, 3]);
    const entries = await asServer((tx) => tx.select().from(ledger).where(eq(ledger.staffId, s.barber.id)));
    expect(entries.every((e) => e.payoutStatus === "PAID_OUT" && e.payoutBatchId === paid.batchId)).toBe(true);
    const [batch] = await asServer((tx) => tx.select().from(payoutBatches).where(eq(payoutBatches.id, paid.batchId)));
    expect([batch!.totalAmount, batch!.paidBy]).toEqual([144_000, s.owner.id]);

    expect((await caught(markPaidOut(ownerOf(s), { staffId: s.barber.id, asOf: payroll.asOf, expectedAmount: 144_000 })))?.code).toBe("NOTHING_TO_PAY");
  });

  it("menolak jika jumlahnya berubah sejak halaman dibuka", async () => {
    const s = await shop();
    await earn(s, ["10:00"]);
    const { asOf } = await getPayroll(ownerOf(s));
    expect((await caught(markPaidOut(ownerOf(s), { staffId: s.barber.id, asOf, expectedAmount: 96_000 })))?.code).toBe("AMOUNT_CHANGED");
  });

  it("komisi yang masuk setelah halaman dibuka tetap terbuka untuk pembayaran berikutnya", async () => {
    const s = await shop();
    await earn(s, ["10:00"]);
    const { asOf } = await getPayroll(ownerOf(s));
    await new Promise((r) => setTimeout(r, 20));
    await earn(s, ["11:00"]);
    await markPaidOut(ownerOf(s), { staffId: s.barber.id, asOf, expectedAmount: 48_000 });
    const open = await asServer((tx) => tx.select().from(ledger).where(and(eq(ledger.staffId, s.barber.id), eq(ledger.payoutStatus, "UNPAID"))));
    expect(open).toHaveLength(1);
  });

  it("dua klik bersamaan hanya membayar sekali", async () => {
    const s = await shop();
    await earn(s, ["10:00", "11:00"]);
    const { asOf } = await getPayroll(ownerOf(s));
    const results = await Promise.allSettled([0, 1, 2].map(() => markPaidOut(ownerOf(s), { staffId: s.barber.id, asOf, expectedAmount: 96_000 })));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r): r is PromiseRejectedResult => r.status === "rejected").map((r) => (r.reason as AppError).code)).toEqual(["NOTHING_TO_PAY", "NOTHING_TO_PAY"]);
    expect(await asServer((tx) => tx.select().from(payoutBatches).where(eq(payoutBatches.staffId, s.barber.id)))).toHaveLength(1);
  });

  it("kasir tidak bisa membayar komisi", async () => {
    const s = await shop();
    const cashier = await cashierOf(s);
    expect((await caught(markPaidOut(cashier, { staffId: s.barber.id, asOf: new Date().toISOString(), expectedAmount: 1 })))?.status).toBe(403);
    expect((await caught(getPayroll(cashier)))?.status).toBe(403);
  });
});
