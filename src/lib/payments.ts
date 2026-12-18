import "server-only";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { asServer, pgCode } from "./db/client";
import { bookings, organizations, services, staff, transactions, webhookEvents } from "./db/schema";
import { AppError, notFound } from "./errors";
import { log } from "./log";
import { midtransConfig, signatureFor, verifySignature } from "./midtrans";
import { recordCommission } from "./sales";

const notification = z.object({
  // Real order ids are at most 50 characters, but Midtrans' own test notifications use longer ones.
  order_id: z.string().min(1).max(128),
  status_code: z.string().min(1).max(5),
  gross_amount: z.string().regex(/^\d+(\.\d{1,2})?$/),
  signature_key: z.string().min(1).max(256),
  transaction_id: z.string().min(1).max(100),
  transaction_status: z.string().min(1).max(40),
  fraud_status: z.string().max(40).optional(),
});

type Outcome = "SETTLEMENT" | "PENDING" | "EXPIRE" | "CANCEL" | null;

/** Midtrans statuses, reduced to what changes a booking. Refunds and the like are recorded but change nothing yet. */
export function outcomeOf(status: string, fraud?: string): Outcome {
  switch (status) {
    case "settlement": return "SETTLEMENT";
    // A card capture with a fraud challenge is not money yet: it waits for a later settlement.
    case "capture": return fraud === undefined || fraud === "accept" ? "SETTLEMENT" : "PENDING";
    case "pending": return "PENDING";
    case "expire": return "EXPIRE";
    case "cancel":
    case "deny": return "CANCEL";
    default: return null;
  }
}

export type WebhookResult = { result: "processed" | "duplicate" | "ignored"; orderId: string };

/**
 * One Midtrans notification, from raw body to ledger.
 * 1. The signature proves Midtrans sent it, with our server key, and nobody changed the order or the amount.
 * 2. The payment row is locked, so two copies of one notification are handled one after the other.
 * 3. The event is recorded under (transaction, status). A copy that was already handled stops there.
 * 4. Status, booking and ledger change in the same transaction as the record, so they happen together or not at all.
 */
export async function handleNotification(rawBody: string): Promise<WebhookResult> {
  const config = midtransConfig();
  if (!config) throw new AppError(503, "PAYMENT_DISABLED", "Pembayaran online belum diaktifkan.");
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    log("warn", "webhook.invalid_json", { length: rawBody.length });
    throw new AppError(400, "INVALID_JSON", "Format data tidak valid.");
  }
  const result = notification.safeParse(parsed);
  if (!result.success) {
    // Field names only, never values, so a rejected notification can be diagnosed from the logs.
    const fields = parsed && typeof parsed === "object" ? Object.keys(parsed) : [];
    log("warn", "webhook.invalid_notification", { fields, problems: result.error.issues.map((i) => i.path.join(".")) });
    throw new AppError(400, "INVALID_NOTIFICATION", "Notifikasi tidak lengkap.");
  }
  const n = result.data;
  if (!verifySignature({ orderId: n.order_id, statusCode: n.status_code, grossAmount: n.gross_amount, signature: n.signature_key }, config.signatureKey)) {
    log("warn", "webhook.bad_signature", { orderId: n.order_id });
    throw new AppError(401, "INVALID_SIGNATURE", "Tanda tangan notifikasi tidak cocok.");
  }
  const outcome = outcomeOf(n.transaction_status, n.fraud_status);

  return asServer(async (tx) => {
    // Locks the payment row first, so copies of one notification queue up here instead of racing.
    const [transaction] = await tx.select().from(transactions).where(eq(transactions.midtransOrderId, n.order_id)).for("update");
    // Midtrans also sends test notifications from its dashboard. Answering 200 stops it from retrying them.
    if (!transaction) {
      log("info", "webhook.unknown_order", { orderId: n.order_id, status: n.transaction_status });
      return { result: "ignored", orderId: n.order_id };
    }
    const [row] = await tx.select({ booking: bookings, service: services, person: staff }).from(bookings)
      .innerJoin(services, eq(services.id, bookings.serviceId))
      .innerJoin(staff, eq(staff.id, bookings.staffId))
      .where(eq(bookings.id, transaction.bookingId));
    const { booking, service, person } = row!;
    if (Number(n.gross_amount) !== transaction.grossAmount) {
      log("error", "webhook.amount_mismatch", { orderId: n.order_id, sent: n.gross_amount, expected: transaction.grossAmount });
      throw new AppError(400, "AMOUNT_MISMATCH", "Nominal notifikasi tidak sama dengan tagihan.");
    }

    const [event] = await tx.insert(webhookEvents)
      .values({ externalTransactionId: n.transaction_id, transactionStatus: n.transaction_status, orderId: n.order_id, payload: parsed as Record<string, unknown> })
      .onConflictDoNothing().returning({ id: webhookEvents.id });
    if (!event) return { result: "duplicate", orderId: n.order_id };

    if (outcome === "SETTLEMENT" && transaction.status !== "SETTLEMENT") {
      await tx.update(transactions).set({ status: "SETTLEMENT", paidAt: sql`now()` }).where(eq(transactions.id, transaction.id));
      if (booking.status !== "CONFIRMED" && booking.status !== "COMPLETED") {
        try {
          // A savepoint: if the slot was lost while the hold had lapsed, only this step is undone.
          await tx.transaction((sp) => sp.update(bookings).set({ status: "CONFIRMED", expiresAt: null }).where(eq(bookings.id, booking.id)));
        } catch (error) {
          if (pgCode(error) !== "23P01") throw error;
          log("error", "webhook.paid_after_slot_lost", { orderId: n.order_id, bookingId: booking.id });
        }
      }
      await recordCommission(tx, transaction, person, service.commissionPercent);
    } else if ((outcome === "EXPIRE" || outcome === "CANCEL") && transaction.status === "PENDING") {
      await tx.update(transactions).set({ status: outcome }).where(eq(transactions.id, transaction.id));
      if (booking.status === "PENDING_PAYMENT") {
        await tx.update(bookings).set({ status: outcome === "EXPIRE" ? "EXPIRED" : "CANCELLED" }).where(eq(bookings.id, booking.id));
      }
    }
    return { result: "processed", orderId: n.order_id };
  });
}

/**
 * The demo's "pay now" button. It writes the notification Midtrans would send, signs it with the server key, and
 * hands it to the same handler as the webhook route, signature check included. Only for the demo business and only
 * in sandbox: anywhere else it would let someone mark their own booking as paid.
 */
export async function simulateSettlement(bookingId: string): Promise<WebhookResult> {
  const config = midtransConfig();
  const [row] = await asServer((tx) => tx.select({ transaction: transactions, booking: bookings, isDemo: organizations.isDemo }).from(bookings)
    .innerJoin(transactions, eq(transactions.bookingId, bookings.id))
    .innerJoin(organizations, eq(organizations.id, bookings.organizationId))
    .where(eq(bookings.id, bookingId)));
  if (!row) throw notFound("Booking");
  if (!config || config.production || !row.isDemo) throw new AppError(403, "SIMULATOR_OFF", "Simulasi pembayaran hanya tersedia di bisnis demo.");
  if (row.transaction.status !== "PENDING" || row.booking.status !== "PENDING_PAYMENT") throw new AppError(409, "NOT_PAYABLE", "Booking ini sudah tidak menunggu pembayaran.");

  const orderId = row.transaction.midtransOrderId!;
  const grossAmount = `${row.transaction.grossAmount}.00`;
  const now = new Date(Date.now() + 7 * 3_600_000).toISOString().replace("T", " ").slice(0, 19);
  const payload = {
    transaction_time: now, settlement_time: now, transaction_status: "settlement", transaction_id: randomUUID(),
    status_message: "midtrans payment notification", status_code: "200", payment_type: "qris", issuer: "gopay", acquirer: "gopay",
    order_id: orderId, merchant_id: "SLOTPAY-SIMULATOR", gross_amount: grossAmount, fraud_status: "accept", currency: "IDR",
    signature_key: signatureFor(orderId, "200", grossAmount, config.signatureKey),
  };
  return handleNotification(JSON.stringify(payload));
}
