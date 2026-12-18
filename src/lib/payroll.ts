import "server-only";
import { and, asc, desc, eq, inArray, lte, sql } from "drizzle-orm";
import { z } from "zod";
import type { Context } from "./action";
import { asServer, asUser } from "./db/client";
import { branches, ledger, payoutBatches, staff } from "./db/schema";
import { AppError, notFound } from "./errors";

const ownerOnly = (ctx: Context) => {
  if (ctx.org.role !== "OWNER") throw new AppError(403, "OWNER_ONLY", "Hanya pemilik yang bisa membayar komisi.");
};

/** Unpaid commission per staff member and the latest payouts, as of one moment the payout button will refer to. */
export async function getPayroll(ctx: Context, asOf = new Date()) {
  ownerOnly(ctx);
  return asUser(ctx.user.id, async (tx) => {
    const team = await tx.select({ id: staff.id, name: staff.name, roleTitle: staff.roleTitle, branchName: branches.name })
      .from(staff).innerJoin(branches, eq(branches.id, staff.branchId)).where(eq(staff.organizationId, ctx.org.id)).orderBy(asc(branches.name), asc(staff.name));
    const unpaid = await tx.select({
      staffId: ledger.staffId, amount: sql<number>`coalesce(sum(${ledger.staffAmount}), 0)`.mapWith(Number),
      count: sql<number>`count(*)`.mapWith(Number), since: sql<string>`min(${ledger.createdAt})`, gross: sql<number>`coalesce(sum(${ledger.grossAmount}), 0)`.mapWith(Number),
    }).from(ledger).where(and(eq(ledger.organizationId, ctx.org.id), eq(ledger.payoutStatus, "UNPAID"), lte(ledger.createdAt, asOf))).groupBy(ledger.staffId);
    const history = await tx.select({ id: payoutBatches.id, staffName: staff.name, total: payoutBatches.totalAmount, notes: payoutBatches.notes, paidAt: payoutBatches.paidAt,
      entries: sql<number>`(select count(*) from slotpay.ledger_entries l where l.payout_batch_id = ${payoutBatches.id})`.mapWith(Number) })
      .from(payoutBatches).innerJoin(staff, eq(staff.id, payoutBatches.staffId))
      .where(eq(payoutBatches.organizationId, ctx.org.id)).orderBy(desc(payoutBatches.paidAt)).limit(12);
    return {
      asOf: asOf.toISOString(),
      staff: team.map((s) => {
        const u = unpaid.find((x) => x.staffId === s.id);
        return { ...s, amount: u?.amount ?? 0, count: u?.count ?? 0, gross: u?.gross ?? 0, since: u?.since ? new Date(u.since).toISOString() : null };
      }),
      history,
    };
  });
}
export type Payroll = Awaited<ReturnType<typeof getPayroll>>;

export const payoutInput = z.object({
  staffId: z.uuid(),
  asOf: z.iso.datetime({ offset: true }),
  expectedAmount: z.number().int().positive(),
  notes: z.string().trim().max(200).default(""),
});

/**
 * Pays out one staff member's unpaid commission up to the moment the owner was looking at. The rows are locked
 * FOR UPDATE, so two clicks (or two owners) cannot pay the same entries twice: the second finds nothing left. If the
 * sum is not what the owner saw on screen, nothing is paid and the page asks them to look again.
 */
export async function markPaidOut(ctx: Context, raw: z.input<typeof payoutInput>) {
  ownerOnly(ctx);
  const input = payoutInput.parse(raw);
  return asServer(async (tx) => {
    const [person] = await tx.select({ id: staff.id, name: staff.name }).from(staff).where(and(eq(staff.id, input.staffId), eq(staff.organizationId, ctx.org.id)));
    if (!person) throw notFound("Barber");
    const open = await tx.select({ id: ledger.id, amount: ledger.staffAmount }).from(ledger)
      .where(and(eq(ledger.organizationId, ctx.org.id), eq(ledger.staffId, person.id), eq(ledger.payoutStatus, "UNPAID"), lte(ledger.createdAt, new Date(input.asOf))))
      .for("update");
    const total = open.reduce((sum, e) => sum + e.amount, 0);
    if (!open.length || total === 0) throw new AppError(409, "NOTHING_TO_PAY", `Komisi ${person.name} sudah dibayar semua.`);
    if (total !== input.expectedAmount) throw new AppError(409, "AMOUNT_CHANGED", "Jumlah komisi berubah sejak halaman dibuka. Muat ulang lalu periksa lagi.");
    const [batch] = await tx.insert(payoutBatches).values({
      organizationId: ctx.org.id, staffId: person.id, totalAmount: total, paidBy: ctx.user.id,
      notes: input.notes || `Komisi ${person.name} sampai ${new Date(input.asOf).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Jakarta" })}`,
    }).returning();
    await tx.update(ledger).set({ payoutStatus: "PAID_OUT", payoutBatchId: batch!.id }).where(inArray(ledger.id, open.map((e) => e.id)));
    return { batchId: batch!.id, staffName: person.name, total, entries: open.length };
  });
}
