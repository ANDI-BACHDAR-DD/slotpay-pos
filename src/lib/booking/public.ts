import "server-only";
import { and, asc, eq, gt, inArray, lt, or, sql } from "drizzle-orm";
import { asServer, pgCode, type Tx } from "../db/client";
import { bookings, branches, organizations, services, staff, transactionItems, transactions } from "../db/schema";
import { appUrl } from "../env";
import { AppError, notFound } from "../errors";
import { log } from "../log";
import { createSnapToken, midtransConfig, snapScriptUrl } from "../midtrans";
import { insertPayment } from "../sales";
import { addDays, atLocal } from "../time";
import { bookingInput, slotQuery, type BookingInput } from "./schemas";
import { HOLD_MINUTES, isBookableDate, isValidStart, slotsFor } from "./slots";

/** What anyone may see about a business: no owner, no money, no customers. */
export async function getPublicBusiness(slug: string) {
  return asServer(async (tx) => {
    const [org] = await tx.select({ id: organizations.id, name: organizations.name, slug: organizations.slug, isDemo: organizations.isDemo })
      .from(organizations).where(eq(organizations.slug, slug));
    if (!org) return null;
    const [branchRows, serviceRows, staffRows] = await Promise.all([
      tx.select({ id: branches.id, name: branches.name, address: branches.address, timezone: branches.timezone, openTime: branches.openTime, closeTime: branches.closeTime })
        .from(branches).where(eq(branches.organizationId, org.id)).orderBy(asc(branches.name)),
      tx.select({ id: services.id, name: services.name, description: services.description, durationMinutes: services.durationMinutes, priceIdr: services.priceIdr })
        .from(services).where(and(eq(services.organizationId, org.id), eq(services.isActive, true))).orderBy(asc(services.priceIdr)),
      tx.select({ id: staff.id, branchId: staff.branchId, name: staff.name, roleTitle: staff.roleTitle, workingDays: staff.workingDays })
        .from(staff).where(and(eq(staff.organizationId, org.id), eq(staff.isActive, true))).orderBy(asc(staff.name)),
    ]);
    return { ...org, branches: branchRows, services: serviceRows, staff: staffRows };
  });
}
export type PublicBusiness = NonNullable<Awaited<ReturnType<typeof getPublicBusiness>>>;

/** Branch, service and barber of one business, checked to belong together. */
async function loadChoice(tx: Tx, slug: string, ids: { branchId: string; serviceId: string; staffId: string }) {
  const [row] = await tx.select({ org: organizations, branch: branches, service: services, person: staff })
    .from(organizations)
    .innerJoin(branches, and(eq(branches.organizationId, organizations.id), eq(branches.id, ids.branchId)))
    .innerJoin(services, and(eq(services.organizationId, organizations.id), eq(services.id, ids.serviceId), eq(services.isActive, true)))
    .innerJoin(staff, and(eq(staff.organizationId, organizations.id), eq(staff.id, ids.staffId), eq(staff.branchId, ids.branchId), eq(staff.isActive, true)))
    .where(eq(organizations.slug, slug));
  if (!row) throw notFound("Pilihan cabang, layanan, atau barber");
  return row;
}

/** Bookings of one barber that still hold their slot in a time range. Unpaid holds count until they expire. */
function holdingBookings(tx: Tx, staffId: string, from: Date, to: Date) {
  return tx.select({ start: bookings.startTime, end: bookings.endTime }).from(bookings).where(and(
    eq(bookings.staffId, staffId), lt(bookings.startTime, to), gt(bookings.endTime, from),
    or(inArray(bookings.status, ["CONFIRMED", "COMPLETED"]), and(eq(bookings.status, "PENDING_PAYMENT"), gt(bookings.expiresAt, sql`now()`))),
  ));
}

/**
 * Unpaid holds older than 15 minutes become EXPIRED, with their payment. The exclusion constraint still counts a
 * PENDING_PAYMENT row however old it is, so this must run before a new booking is inserted for the same barber.
 */
export async function expireStaleHolds(tx: Tx, staffId?: string): Promise<number> {
  const expired = await tx.update(bookings).set({ status: "EXPIRED" })
    .where(and(eq(bookings.status, "PENDING_PAYMENT"), lt(bookings.expiresAt, sql`now()`), staffId ? eq(bookings.staffId, staffId) : undefined))
    .returning({ id: bookings.id });
  if (expired.length) {
    await tx.update(transactions).set({ status: "EXPIRE" })
      .where(and(inArray(transactions.bookingId, expired.map((b) => b.id)), eq(transactions.status, "PENDING")));
  }
  return expired.length;
}

export async function getSlots(slug: string, query: unknown, now = new Date()) {
  const q = slotQuery.parse(query);
  return asServer(async (tx) => {
    const { branch, service, person } = await loadChoice(tx, slug, q);
    if (!isBookableDate(q.date, now, branch.timezone)) return [];
    const dayStart = atLocal(q.date, "00:00", branch.timezone);
    const busy = await holdingBookings(tx, person.id, dayStart, atLocal(addDays(q.date, 1), "00:00", branch.timezone));
    return slotsFor({ date: q.date, branch, durationMinutes: service.durationMinutes, workingDays: person.workingDays, busy, now });
  });
}

/**
 * Holds a slot for 15 minutes as PENDING_PAYMENT, together with its payment, in one transaction. Two customers who
 * press the button for the same slot at the same moment both get this far; PostgreSQL lets one insert through and
 * refuses the other with 23P01, which becomes a 409 asking the customer to pick another time.
 */
export async function createBooking(slug: string, raw: BookingInput, now = new Date()) {
  const input = bookingInput.parse(raw);
  let created: { bookingId: string };
  try {
    created = await asServer(async (tx) => {
      const { org, branch, service, person } = await loadChoice(tx, slug, input);
      const rules = { date: input.date, branch, durationMinutes: service.durationMinutes, workingDays: person.workingDays, now };
      if (!isValidStart(rules, input.time)) {
        throw new AppError(422, "SLOT_UNAVAILABLE", "Jam itu di luar jadwal barber. Pilih jam lain.", { time: "Pilih jam yang tersedia." });
      }
      await expireStaleHolds(tx, person.id);
      const startTime = atLocal(input.date, input.time, branch.timezone);
      const [booking] = await tx.insert(bookings).values({
        organizationId: org.id, branchId: branch.id, serviceId: service.id, staffId: person.id,
        customerName: input.name, customerPhone: input.phone || null, customerEmail: input.email.toLowerCase() || null,
        startTime, endTime: new Date(startTime.getTime() + service.durationMinutes * 60_000),
        status: "PENDING_PAYMENT", source: "ONLINE", expiresAt: sql`now() + make_interval(mins => ${HOLD_MINUTES})`,
      }).returning({ id: bookings.id });
      await insertPayment(tx, {
        organizationId: org.id, branchId: branch.id, bookingId: booking!.id, method: "MIDTRANS_SNAP",
        lines: [{ kind: "SERVICE", serviceId: service.id, name: service.name, unitPrice: service.priceIdr, quantity: 1 }],
      });
      return { bookingId: booking!.id };
    });
  } catch (error) {
    if (pgCode(error) === "23P01") throw new AppError(409, "SLOT_TAKEN", "Jam ini baru saja diambil pelanggan lain. Silakan pilih jam lain.");
    throw error;
  }
  // The slot is held whether or not Midtrans answers. If it does not, the payment page offers to try again.
  await preparePayment(created.bookingId).catch((error: unknown) => log("warn", "booking.snap_deferred", { bookingId: created.bookingId, error }));
  return created;
}

async function loadBooking(tx: Tx, bookingId: string, onlineOnly = true) {
  const [row] = await tx.select({ booking: bookings, transaction: transactions, org: organizations, branch: branches, service: services, person: staff })
    .from(bookings)
    .innerJoin(transactions, eq(transactions.bookingId, bookings.id))
    .innerJoin(organizations, eq(organizations.id, bookings.organizationId))
    .innerJoin(branches, eq(branches.id, bookings.branchId))
    .innerJoin(services, eq(services.id, bookings.serviceId))
    .innerJoin(staff, eq(staff.id, bookings.staffId))
    .where(and(eq(bookings.id, bookingId), onlineOnly ? eq(bookings.source, "ONLINE") : undefined));
  return row;
}

/**
 * Makes (once) and returns the Snap token of an unpaid booking. Walk-ins paying by QRIS at the counter use it too,
 * which is why the cashier's terminal passes `onlineOnly: false`.
 */
export async function preparePayment(bookingId: string, { onlineOnly = true } = {}) {
  const config = midtransConfig();
  if (!config) throw new AppError(503, "PAYMENT_DISABLED", "Pembayaran online belum diaktifkan untuk situs ini.");
  const row = await asServer(async (tx) => {
    const found = await loadBooking(tx, bookingId, onlineOnly);
    return found && { ...found, lines: await tx.select().from(transactionItems).where(eq(transactionItems.transactionId, found.transaction.id)) };
  });
  if (!row) throw notFound("Booking");
  const { booking, transaction, org, lines } = row;
  const remaining = booking.expiresAt ? Math.floor((booking.expiresAt.getTime() - Date.now()) / 60_000) - 1 : 0;
  if (booking.status !== "PENDING_PAYMENT" || transaction.status !== "PENDING" || remaining < 1) {
    throw new AppError(409, "NOT_PAYABLE", "Booking ini sudah tidak menunggu pembayaran.");
  }
  if (transaction.snapToken) return { token: transaction.snapToken, clientKey: config.clientKey, scriptUrl: snapScriptUrl(config.production) };

  const token = await createSnapToken(config, {
    orderId: transaction.midtransOrderId!, grossAmount: transaction.grossAmount, expiryMinutes: remaining,
    items: lines.map((l) => ({ id: l.serviceId ?? l.productId ?? l.id, name: l.name, price: l.unitPrice, quantity: l.quantity })),
    customer: { name: booking.customerName, phone: booking.customerPhone, email: booking.customerEmail },
    finishUrl: appUrl(`/${org.slug}/book/${booking.id}`),
  });
  // Two tabs may race here; the first token stored wins and both pages use it.
  const [stored] = await asServer((tx) => tx.update(transactions).set({ snapToken: sql`coalesce(${transactions.snapToken}, ${token})` })
    .where(eq(transactions.id, transaction.id)).returning({ token: transactions.snapToken }));
  return { token: stored!.token!, clientKey: config.clientKey, scriptUrl: snapScriptUrl(config.production) };
}

/** What the customer's own booking page shows. The id in the link is the key, so it holds no phone or email. */
export async function getBookingStatus(bookingId: string) {
  return asServer(async (tx) => {
    const first = await loadBooking(tx, bookingId);
    if (!first) return null;
    if (first.booking.status === "PENDING_PAYMENT" && first.booking.expiresAt && first.booking.expiresAt < new Date()) await expireStaleHolds(tx, first.booking.staffId);
    const { booking, transaction, org, branch, service, person } = (await loadBooking(tx, bookingId))!;
    const config = midtransConfig();
    return {
      id: booking.id, status: booking.status, startTime: booking.startTime.toISOString(), endTime: booking.endTime.toISOString(),
      expiresAt: booking.expiresAt?.toISOString() ?? null, customerFirstName: booking.customerName.split(" ")[0]!,
      business: { name: org.name, slug: org.slug, isDemo: org.isDemo },
      branch: { name: branch.name, address: branch.address, timezone: branch.timezone },
      service: service.name, staff: person.name,
      payment: { orderId: transaction.midtransOrderId, amount: transaction.grossAmount, status: transaction.status, paidAt: transaction.paidAt?.toISOString() ?? null },
      online: config !== null,
      canSimulate: config !== null && !config.production && org.isDemo,
    };
  });
}
export type BookingStatus = NonNullable<Awaited<ReturnType<typeof getBookingStatus>>>;
