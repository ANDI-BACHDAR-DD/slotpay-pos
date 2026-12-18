import "server-only";
import { and, asc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { asUser } from "./db/client";
import { bookings, branches, ledger, services, staff, transactions, type BookingStatus } from "./db/schema";
import { addDays, atLocal, localDate } from "./time";

const HOLDING: BookingStatus[] = ["PENDING_PAYMENT", "CONFIRMED", "COMPLETED"];
const total = (column: Parameters<typeof sql>[1]) => sql<number>`coalesce(sum(${column}), 0)`.mapWith(Number);

export type Overview = Awaited<ReturnType<typeof getOverview>>;
export type BoardBooking = Overview["today"][number];

/**
 * Everything on the overview, read as the signed-in person. Row-level security narrows it by itself: a cashier
 * gets only their branch's bookings and money, and only their own commission; an owner gets everything.
 */
export function getOverview(userId: string, organizationId: string, now = new Date()) {
  const today = localDate(now);
  const dayStart = atLocal(today, "00:00");
  const dayEnd = atLocal(addDays(today, 1), "00:00");
  const monthAgo = new Date(now.getTime() - 30 * 86_400_000);

  return asUser(userId, async (tx) => {
    const [branchRows, staffRows, today_, [revenue], [ownerShare], unpaid, [pending]] = await Promise.all([
      tx.select().from(branches).where(eq(branches.organizationId, organizationId)).orderBy(asc(branches.name)),
      tx.select({ id: staff.id, branchId: staff.branchId, name: staff.name, roleTitle: staff.roleTitle, workingDays: staff.workingDays })
        .from(staff).where(and(eq(staff.organizationId, organizationId), eq(staff.isActive, true))).orderBy(asc(staff.name)),
      tx.select({
        id: bookings.id, branchId: bookings.branchId, staffId: bookings.staffId, startTime: bookings.startTime, endTime: bookings.endTime,
        status: bookings.status, source: bookings.source, customerName: bookings.customerName, serviceName: services.name, expiresAt: bookings.expiresAt,
      }).from(bookings).innerJoin(services, eq(services.id, bookings.serviceId))
        .where(and(eq(bookings.organizationId, organizationId), gte(bookings.startTime, dayStart), lt(bookings.startTime, dayEnd), inArray(bookings.status, HOLDING)))
        .orderBy(asc(bookings.startTime)),
      tx.select({ value: total(transactions.grossAmount), count: sql<number>`count(*)`.mapWith(Number) }).from(transactions)
        .where(and(eq(transactions.organizationId, organizationId), eq(transactions.status, "SETTLEMENT"), gte(transactions.paidAt, monthAgo))),
      tx.select({ value: total(ledger.ownerAmount) }).from(ledger).where(and(eq(ledger.organizationId, organizationId), gte(ledger.createdAt, monthAgo))),
      tx.select({ staffId: ledger.staffId, name: staff.name, amount: total(ledger.staffAmount), count: sql<number>`count(*)`.mapWith(Number), since: sql<Date>`min(${ledger.createdAt})`.mapWith((v: string) => new Date(v)) })
        .from(ledger).innerJoin(staff, eq(staff.id, ledger.staffId))
        .where(and(eq(ledger.organizationId, organizationId), eq(ledger.payoutStatus, "UNPAID"))).groupBy(ledger.staffId, staff.name).orderBy(asc(staff.name)),
      tx.select({ count: sql<number>`count(*)`.mapWith(Number) }).from(bookings)
        .where(and(eq(bookings.organizationId, organizationId), eq(bookings.status, "PENDING_PAYMENT"), gte(bookings.expiresAt, now))),
    ]);
    return { now, today: today_, branches: branchRows, staff: staffRows, revenue: revenue!, ownerShare: ownerShare!.value, unpaid, pendingPayments: pending!.count, date: today };
  });
}
