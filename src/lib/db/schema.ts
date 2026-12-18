import { sql } from "drizzle-orm";
import { bigint, boolean, integer, jsonb, pgSchema, primaryKey, smallint, text, time, timestamp, uuid } from "drizzle-orm/pg-core";

// The SQL migrations in supabase/migrations are the source of truth, including what Drizzle cannot express:
// the exclusion constraint against double booking, the ledger guard and the row-level security policies.
export const slotpay = pgSchema("slotpay");

export const memberRole = slotpay.enum("member_role", ["OWNER", "CASHIER"]);
export const bookingStatus = slotpay.enum("booking_status", ["PENDING_PAYMENT", "CONFIRMED", "COMPLETED", "CANCELLED", "EXPIRED"]);
export const bookingSource = slotpay.enum("booking_source", ["ONLINE", "WALK_IN"]);
export const paymentMethod = slotpay.enum("payment_method", ["MIDTRANS_SNAP", "CASH"]);
export const transactionStatus = slotpay.enum("transaction_status", ["PENDING", "SETTLEMENT", "EXPIRE", "CANCEL"]);
export const payoutStatus = slotpay.enum("payout_status", ["UNPAID", "PAID_OUT"]);

export type BookingStatus = (typeof bookingStatus.enumValues)[number];
export type MemberRole = (typeof memberRole.enumValues)[number];

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
// Rupiah fit comfortably in a JavaScript number (up to 9 quadrillion), and the database caps every amount far lower.
const rupiah = (name: string) => bigint(name, { mode: "number" });

export const profiles = slotpay.table("profiles", {
  id: uuid("id").primaryKey(),
  email: text("email").notNull(),
  fullName: text("full_name").notNull(),
  createdAt: createdAt(),
});

export const organizations = slotpay.table("organizations", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  ownerId: uuid("owner_id").notNull(),
  isDemo: boolean("is_demo").notNull().default(false),
  demoResetAt: timestamp("demo_reset_at", { withTimezone: true }),
  createdAt: createdAt(),
});

export const branches = slotpay.table("branches", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  address: text("address").notNull().default(""),
  timezone: text("timezone").notNull().default("Asia/Jakarta"),
  openTime: time("open_time").notNull(),
  closeTime: time("close_time").notNull(),
  createdAt: createdAt(),
});

export const members = slotpay.table("organization_members", {
  organizationId: uuid("organization_id").notNull(),
  userId: uuid("user_id").notNull(),
  role: memberRole("role").notNull(),
  branchId: uuid("branch_id"),
  createdAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.organizationId, t.userId] })]);

export const staff = slotpay.table("staff_members", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  userId: uuid("user_id"),
  name: text("name").notNull(),
  roleTitle: text("role_title").notNull().default("Barber"),
  commissionPercent: smallint("commission_percent"),
  workingDays: smallint("working_days").array().notNull().default(sql`'{1,2,3,4,5,6}'`),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
});

export const services = slotpay.table("services", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  durationMinutes: integer("duration_minutes").notNull(),
  priceIdr: rupiah("price_idr").notNull(),
  commissionPercent: smallint("commission_percent").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
});

export const bookings = slotpay.table("bookings", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  serviceId: uuid("service_id").notNull(),
  staffId: uuid("staff_id").notNull(),
  customerName: text("customer_name").notNull(),
  customerPhone: text("customer_phone"),
  customerEmail: text("customer_email"),
  startTime: timestamp("start_time", { withTimezone: true }).notNull(),
  endTime: timestamp("end_time", { withTimezone: true }).notNull(),
  status: bookingStatus("status").notNull(),
  source: bookingSource("source").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  createdAt: createdAt(),
});

export const transactions = slotpay.table("transactions", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  bookingId: uuid("booking_id").notNull().unique(),
  midtransOrderId: text("midtrans_order_id").unique(),
  paymentMethod: paymentMethod("payment_method").notNull(),
  grossAmount: rupiah("gross_amount").notNull(),
  // The part of grossAmount that pays for the service. Commission is a share of this; products stay with the owner.
  serviceAmount: rupiah("service_amount").notNull(),
  status: transactionStatus("status").notNull().default("PENDING"),
  snapToken: text("snap_token"),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  createdAt: createdAt(),
});

export const products = slotpay.table("products", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  name: text("name").notNull(),
  priceIdr: rupiah("price_idr").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: createdAt(),
});

export const transactionItems = slotpay.table("transaction_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  transactionId: uuid("transaction_id").notNull(),
  kind: text("kind", { enum: ["SERVICE", "PRODUCT"] }).notNull(),
  serviceId: uuid("service_id"),
  productId: uuid("product_id"),
  name: text("name").notNull(),
  unitPrice: rupiah("unit_price").notNull(),
  quantity: integer("quantity").notNull(),
  lineTotal: rupiah("line_total").generatedAlwaysAs(sql`unit_price * quantity`),
});

export const webhookEvents = slotpay.table("webhook_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  provider: text("provider").notNull().default("MIDTRANS"),
  externalTransactionId: text("external_transaction_id").notNull(),
  transactionStatus: text("transaction_status").notNull(),
  orderId: text("order_id").notNull(),
  payload: jsonb("payload").notNull(),
  processedAt: timestamp("processed_at", { withTimezone: true }).notNull().defaultNow(),
});

export const payoutBatches = slotpay.table("payout_batches", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  staffId: uuid("staff_id").notNull(),
  totalAmount: rupiah("total_amount").notNull(),
  notes: text("notes").notNull().default(""),
  paidBy: uuid("paid_by"),
  paidAt: timestamp("paid_at", { withTimezone: true }).notNull().defaultNow(),
});

export const ledger = slotpay.table("ledger_entries", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  branchId: uuid("branch_id").notNull(),
  transactionId: uuid("transaction_id").notNull().unique(),
  staffId: uuid("staff_id").notNull(),
  grossAmount: rupiah("gross_amount").notNull(),
  ownerAmount: rupiah("owner_amount").notNull(),
  staffAmount: rupiah("staff_amount").notNull(),
  commissionPercent: smallint("commission_percent").notNull(),
  payoutStatus: payoutStatus("payout_status").notNull().default("UNPAID"),
  payoutBatchId: uuid("payout_batch_id"),
  createdAt: createdAt(),
});
