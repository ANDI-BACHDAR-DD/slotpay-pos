import "server-only";
import { and, asc, eq, gte, inArray, lt, ne, sql } from "drizzle-orm";
import { z } from "zod";
import type { Context } from "./action";
import { expireStaleHolds, preparePayment } from "./booking/public";
import { HOLD_MINUTES } from "./booking/slots";
import { asServer, asUser, pgCode } from "./db/client";
import { bookings, branches, products, services, staff, transactionItems, transactions } from "./db/schema";
import { AppError, notFound } from "./errors";
import { midtransConfig } from "./midtrans";
import { insertPayment, recordCommission, type Line } from "./sales";
import { addDays, atLocal, formatClock, localDate, minutesOf } from "./time";

/** A cashier works at one branch. An owner may pick any branch of the business. */
export function allowedBranch(ctx: Context, branchId: string) {
  if (ctx.org.role === "CASHIER" && ctx.org.branchId !== branchId) throw new AppError(403, "OTHER_BRANCH", "Kamu hanya bisa melayani cabangmu sendiri.");
}

/** Everything the cashier's screen shows for one branch today, read under row-level security. */
export async function getPosDay(ctx: Context, requestedBranch?: string, now = new Date()) {
  return asUser(ctx.user.id, async (tx) => {
    const visible = await tx.select().from(branches).where(eq(branches.organizationId, ctx.org.id)).orderBy(asc(branches.name));
    const choices = ctx.org.role === "OWNER" ? visible : visible.filter((b) => b.id === ctx.org.branchId);
    const branch = choices.find((b) => b.id === requestedBranch) ?? choices[0];
    if (!branch) throw notFound("Cabang");
    const today = localDate(now, branch.timezone);
    const from = atLocal(today, "00:00", branch.timezone);
    const to = atLocal(addDays(today, 1), "00:00", branch.timezone);

    const [dayBookings, team, catalog, shelf] = await Promise.all([
      tx.select({
        id: bookings.id, staffId: bookings.staffId, startTime: bookings.startTime, endTime: bookings.endTime, status: bookings.status, source: bookings.source,
        customerName: bookings.customerName, customerPhone: bookings.customerPhone, expiresAt: bookings.expiresAt,
        serviceName: services.name, amount: transactions.grossAmount, paymentMethod: transactions.paymentMethod, paymentStatus: transactions.status,
      }).from(bookings)
        .innerJoin(services, eq(services.id, bookings.serviceId))
        .innerJoin(transactions, eq(transactions.bookingId, bookings.id))
        .where(and(eq(bookings.branchId, branch.id), gte(bookings.startTime, from), lt(bookings.startTime, to), ne(bookings.status, "EXPIRED")))
        .orderBy(asc(bookings.startTime)),
      tx.select({ id: staff.id, name: staff.name, roleTitle: staff.roleTitle, commissionPercent: staff.commissionPercent, workingDays: staff.workingDays })
        .from(staff).where(and(eq(staff.branchId, branch.id), eq(staff.isActive, true))).orderBy(asc(staff.name)),
      tx.select({ id: services.id, name: services.name, durationMinutes: services.durationMinutes, priceIdr: services.priceIdr, commissionPercent: services.commissionPercent })
        .from(services).where(and(eq(services.organizationId, ctx.org.id), eq(services.isActive, true))).orderBy(asc(services.priceIdr)),
      tx.select({ id: products.id, name: products.name, priceIdr: products.priceIdr })
        .from(products).where(and(eq(products.organizationId, ctx.org.id), eq(products.isActive, true))).orderBy(asc(products.priceIdr)),
    ]);

    const holding = (b: (typeof dayBookings)[number]) => b.status === "CONFIRMED" || b.status === "COMPLETED" || (b.status === "PENDING_PAYMENT" && b.expiresAt !== null && b.expiresAt > now);
    const busyUntil = (staffId: string) => dayBookings.find((b) => b.staffId === staffId && holding(b) && b.startTime <= now && b.endTime > now)?.endTime ?? null;
    const nextBooking = (staffId: string) => dayBookings.find((b) => b.staffId === staffId && holding(b) && b.startTime > now)?.startTime ?? null;
    return {
      now, today, branch, branches: choices, services: catalog, products: shelf, online: midtransConfig() !== null,
      bookings: dayBookings.map((b) => ({ ...b, staffName: team.find((s) => s.id === b.staffId)?.name ?? "" })),
      staff: team.map((s) => ({ ...s, busyUntil: busyUntil(s.id), nextBooking: nextBooking(s.id) })),
    };
  });
}
export type PosDay = Awaited<ReturnType<typeof getPosDay>>;

/** A booking whose service is done. Only a paid booking can be completed: an unpaid one has not earned anything. */
export async function completeBooking(ctx: Context, bookingId: string) {
  const [visible] = await asUser(ctx.user.id, (tx) => tx.select({ id: bookings.id, branchId: bookings.branchId, status: bookings.status }).from(bookings).where(eq(bookings.id, bookingId)));
  if (!visible) throw notFound("Booking");
  allowedBranch(ctx, visible.branchId);
  if (visible.status === "PENDING_PAYMENT") throw new AppError(409, "UNPAID", "Booking ini belum dibayar.");
  if (visible.status !== "CONFIRMED") throw new AppError(409, "NOT_ACTIVE", "Booking ini sudah tidak aktif.");
  const [done] = await asServer((tx) => tx.update(bookings).set({ status: "COMPLETED" })
    .where(and(eq(bookings.id, bookingId), eq(bookings.status, "CONFIRMED"))).returning({ id: bookings.id }));
  if (!done) throw new AppError(409, "NOT_ACTIVE", "Booking ini sudah tidak aktif.");
}

/** A walk-in waiting for QRIS who changed their mind. Paid bookings are never cancelled here: that needs a refund. */
export async function cancelPendingWalkIn(ctx: Context, bookingId: string) {
  const [visible] = await asUser(ctx.user.id, (tx) => tx.select({ branchId: bookings.branchId, source: bookings.source }).from(bookings).where(eq(bookings.id, bookingId)));
  if (!visible || visible.source !== "WALK_IN") throw notFound("Booking");
  allowedBranch(ctx, visible.branchId);
  await asServer(async (tx) => {
    const [cancelled] = await tx.update(bookings).set({ status: "CANCELLED" })
      .where(and(eq(bookings.id, bookingId), eq(bookings.status, "PENDING_PAYMENT"))).returning({ id: bookings.id });
    if (!cancelled) throw new AppError(409, "NOT_PENDING", "Booking ini sudah dibayar atau sudah tidak aktif.");
    await tx.update(transactions).set({ status: "CANCEL" }).where(and(eq(transactions.bookingId, bookingId), eq(transactions.status, "PENDING")));
  });
}

export const walkInInput = z.object({
  branchId: z.uuid(),
  staffId: z.uuid("Pilih barber."),
  serviceId: z.uuid("Pilih layanan."),
  products: z.array(z.object({ productId: z.uuid(), quantity: z.number().int().min(1).max(20) })).max(10).default([]),
  payment: z.enum(["CASH", "QRIS"]),
  customerName: z.string().trim().max(80).default(""),
});
export type WalkInInput = z.input<typeof walkInInput>;

/**
 * A customer at the counter, served now. The booking starts this minute, so the same exclusion constraint that guards
 * online slots refuses a barber who is already busy. Cash settles on the spot with its ledger entry in the same
 * transaction; QRIS holds the chair for 15 minutes like an online booking and waits for the webhook.
 */
export async function createWalkIn(ctx: Context, raw: WalkInInput, now = new Date()) {
  const input = walkInInput.parse(raw);
  allowedBranch(ctx, input.branchId);
  if (input.payment === "QRIS" && !midtransConfig()) throw new AppError(503, "PAYMENT_DISABLED", "QRIS belum diaktifkan. Terima pembayaran tunai.");
  const quantities = new Map<string, number>();
  for (const p of input.products) quantities.set(p.productId, (quantities.get(p.productId) ?? 0) + p.quantity);

  let result;
  try {
    result = await asServer(async (tx) => {
      const [row] = await tx.select({ branch: branches, person: staff, service: services }).from(branches)
        .innerJoin(staff, and(eq(staff.branchId, branches.id), eq(staff.id, input.staffId), eq(staff.isActive, true)))
        .innerJoin(services, and(eq(services.organizationId, branches.organizationId), eq(services.id, input.serviceId), eq(services.isActive, true)))
        .where(and(eq(branches.id, input.branchId), eq(branches.organizationId, ctx.org.id)));
      if (!row) throw notFound("Barber atau layanan");
      const { branch, person, service } = row;
      const shelf = quantities.size ? await tx.select().from(products)
        .where(and(eq(products.organizationId, ctx.org.id), eq(products.isActive, true), inArray(products.id, [...quantities.keys()]))) : [];
      if (shelf.length !== quantities.size) throw notFound("Produk");

      const minute = minutesOf(formatClock(now, branch.timezone).replace(".", ":"));
      if (minute < minutesOf(branch.openTime) || minute >= minutesOf(branch.closeTime)) {
        throw new AppError(422, "CLOSED", `Cabang ${branch.name} sedang tutup.`);
      }
      await expireStaleHolds(tx, person.id);
      const startTime = new Date(Math.floor(now.getTime() / 60_000) * 60_000);
      const cash = input.payment === "CASH";
      const [booking] = await tx.insert(bookings).values({
        organizationId: ctx.org.id, branchId: branch.id, serviceId: service.id, staffId: person.id,
        customerName: input.customerName.length >= 2 ? input.customerName : "Pelanggan walk-in",
        startTime, endTime: new Date(startTime.getTime() + service.durationMinutes * 60_000),
        status: cash ? "CONFIRMED" : "PENDING_PAYMENT", source: "WALK_IN",
        expiresAt: cash ? null : sql`now() + make_interval(mins => ${HOLD_MINUTES})`,
      }).returning({ id: bookings.id });
      const lines: Line[] = [
        { kind: "SERVICE", serviceId: service.id, name: service.name, unitPrice: service.priceIdr, quantity: 1 },
        ...shelf.map((p): Line => ({ kind: "PRODUCT", productId: p.id, name: p.name, unitPrice: p.priceIdr, quantity: quantities.get(p.id)! })),
      ];
      const transaction = await insertPayment(tx, { organizationId: ctx.org.id, branchId: branch.id, bookingId: booking!.id, method: cash ? "CASH" : "MIDTRANS_SNAP", lines });
      const split = cash ? await recordCommission(tx, transaction, person, service.commissionPercent) : null;
      return { bookingId: booking!.id, staffName: person.name, lines, grossAmount: transaction.grossAmount, split, orderId: transaction.midtransOrderId };
    });
  } catch (error) {
    if (pgCode(error) === "23P01") throw new AppError(409, "STAFF_BUSY", "Barber ini sedang melayani atau sudah dipesan dalam waktu layanan ini. Pilih barber lain.");
    throw error;
  }
  return result;
}

/** The Snap token for a walk-in paying by QRIS at the counter, made once. */
export async function payWalkIn(ctx: Context, bookingId: string) {
  const [visible] = await asUser(ctx.user.id, (tx) => tx.select({ branchId: bookings.branchId }).from(bookings).where(and(eq(bookings.id, bookingId), eq(bookings.source, "WALK_IN"))));
  if (!visible) throw notFound("Booking");
  allowedBranch(ctx, visible.branchId);
  return preparePayment(bookingId, { onlineOnly: false });
}

/** Where a walk-in's QRIS payment stands, polled by the terminal until the webhook lands. */
export async function walkInStatus(ctx: Context, bookingId: string) {
  return asUser(ctx.user.id, async (tx) => {
    const [row] = await tx.select({ status: bookings.status, paymentStatus: transactions.status, transactionId: transactions.id, expiresAt: bookings.expiresAt })
      .from(bookings).innerJoin(transactions, eq(transactions.bookingId, bookings.id)).where(eq(bookings.id, bookingId));
    if (!row) throw notFound("Booking");
    const lines = await tx.select({ name: transactionItems.name, quantity: transactionItems.quantity, lineTotal: transactionItems.lineTotal })
      .from(transactionItems).where(eq(transactionItems.transactionId, row.transactionId));
    return { status: row.status, paymentStatus: row.paymentStatus, expiresAt: row.expiresAt?.toISOString() ?? null, lines };
  });
}
