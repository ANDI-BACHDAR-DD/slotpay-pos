import "server-only";
import { randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import type { Tx } from "./db/client";
import { ledger, transactionItems, transactions } from "./db/schema";
import { commissionFor, splitRevenue } from "./money";
import { localDate } from "./time";

export type Line =
  | { kind: "SERVICE"; serviceId: string; name: string; unitPrice: number; quantity: number }
  | { kind: "PRODUCT"; productId: string; name: string; unitPrice: number; quantity: number };

export const newOrderId = (now = new Date()) => `SP-${localDate(now).replaceAll("-", "")}-${randomBytes(4).toString("hex").toUpperCase()}`;

/**
 * A payment and its receipt lines. The totals come from the lines, never from the browser, and the database checks
 * them again at commit (check_receipt). A cash sale is settled on the spot; an online one waits for Midtrans.
 */
export async function insertPayment(tx: Tx, input: { organizationId: string; branchId: string; bookingId: string; method: "CASH" | "MIDTRANS_SNAP"; lines: Line[] }) {
  const gross = input.lines.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0);
  const service = input.lines.filter((l) => l.kind === "SERVICE").reduce((sum, l) => sum + l.unitPrice * l.quantity, 0);
  const cash = input.method === "CASH";
  const [transaction] = await tx.insert(transactions).values({
    organizationId: input.organizationId, branchId: input.branchId, bookingId: input.bookingId,
    midtransOrderId: cash ? null : newOrderId(), paymentMethod: input.method, grossAmount: gross, serviceAmount: service,
    status: cash ? "SETTLEMENT" : "PENDING", paidAt: cash ? sql`now()` : null,
  }).returning();
  await tx.insert(transactionItems).values(input.lines.map((l) => ({
    organizationId: input.organizationId, transactionId: transaction!.id, kind: l.kind, name: l.name, unitPrice: l.unitPrice, quantity: l.quantity,
    serviceId: l.kind === "SERVICE" ? l.serviceId : null, productId: l.kind === "PRODUCT" ? l.productId : null,
  })));
  return transaction!;
}

/**
 * The ledger entry of a settled payment: the barber's share of the service part, the rest to the owner. The unique
 * transaction_id makes a second call for the same payment a no-op, so a retried webhook cannot pay twice.
 */
export async function recordCommission(tx: Tx, transaction: { id: string; organizationId: string; branchId: string; grossAmount: number; serviceAmount: number }, staff: { id: string; commissionPercent: number | null }, servicePercent: number) {
  const split = splitRevenue({ grossAmount: transaction.grossAmount, servicePrice: transaction.serviceAmount, commissionPercent: commissionFor(staff.commissionPercent, servicePercent) });
  await tx.insert(ledger).values({ organizationId: transaction.organizationId, branchId: transaction.branchId, transactionId: transaction.id, staffId: staff.id, ...split })
    .onConflictDoNothing({ target: ledger.transactionId });
  return split;
}
