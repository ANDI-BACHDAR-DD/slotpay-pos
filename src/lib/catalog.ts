import "server-only";
import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Context } from "./action";
import { asUser, pgCode, type Tx } from "./db/client";
import { bookings, branches, organizations, products, services, staff } from "./db/schema";
import { AppError, notFound } from "./errors";

/*
 * The owner's catalog. Every write here runs as slotpay_member, so the row-level security policy owner_write is
 * what decides: a cashier, or an owner of another business, simply gets no row back. The checks in this file only
 * turn that into a clear message.
 */

const ownerOnly = (ctx: Context) => {
  if (ctx.org.role !== "OWNER") throw new AppError(403, "OWNER_ONLY", "Hanya pemilik yang bisa mengubah pengaturan.");
};

/** Errors from PostgreSQL that the person can act on. */
async function guarded<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const code = pgCode(error);
    if (code === "42501") throw new AppError(403, "OWNER_ONLY", "Hanya pemilik yang bisa mengubah pengaturan.");
    if (code === "23514") throw new AppError(422, "INVALID_VALUE", "Ada nilai yang di luar batas. Periksa lagi isiannya.");
    if (code === "23503") throw new AppError(409, "IN_USE", "Data ini masih dipakai oleh data lain.");
    throw error;
  }
}

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Format jam HH:MM.");
const rupiah = z.number({ error: "Isi dengan angka." }).int("Tanpa desimal.").min(0, "Tidak boleh negatif.");
const percent = z.number({ error: "Isi dengan angka." }).int("Tanpa desimal.").min(0, "Minimal 0.").max(100, "Maksimal 100.");
const id = z.uuid().optional();

export const businessInput = z.object({ name: z.string().trim().min(2, "Minimal 2 huruf.").max(80, "Maksimal 80 huruf.") });
export const branchInput = z.object({
  id,
  name: z.string().trim().min(2, "Minimal 2 huruf.").max(60, "Maksimal 60 huruf."),
  address: z.string().trim().max(200, "Maksimal 200 huruf."),
  openTime: clock,
  closeTime: clock,
}).refine((b) => b.openTime < b.closeTime, { path: ["closeTime"], message: "Jam tutup harus setelah jam buka." });
export const serviceInput = z.object({
  id,
  name: z.string().trim().min(2, "Minimal 2 huruf.").max(80, "Maksimal 80 huruf."),
  description: z.string().trim().max(300, "Maksimal 300 huruf."),
  durationMinutes: z.number().int().min(15, "Minimal 15 menit.").max(480, "Maksimal 8 jam.").multipleOf(15, "Kelipatan 15 menit."),
  priceIdr: rupiah.max(100_000_000, "Terlalu besar."),
  commissionPercent: percent,
  isActive: z.boolean(),
});
export const staffInput = z.object({
  id,
  branchId: z.uuid("Pilih cabang."),
  name: z.string().trim().min(2, "Minimal 2 huruf.").max(60, "Maksimal 60 huruf."),
  roleTitle: z.string().trim().min(2, "Minimal 2 huruf.").max(40, "Maksimal 40 huruf."),
  // Empty means: take the rate of each service.
  commissionPercent: percent.nullable(),
  workingDays: z.array(z.number().int().min(1).max(7)).min(1, "Pilih minimal satu hari kerja.").max(7),
  isActive: z.boolean(),
});
export const productInput = z.object({
  id,
  name: z.string().trim().min(2, "Minimal 2 huruf.").max(80, "Maksimal 80 huruf."),
  priceIdr: rupiah.min(1, "Minimal Rp 1.").max(10_000_000, "Terlalu besar."),
  isActive: z.boolean(),
});

export async function getCatalog(ctx: Context) {
  ownerOnly(ctx);
  return asUser(ctx.user.id, async (tx) => {
    const [org] = await tx.select({ name: organizations.name, isDemo: organizations.isDemo }).from(organizations).where(eq(organizations.id, ctx.org.id));
    const [branchRows, serviceRows, staffRows, productRows] = await Promise.all([
      tx.select().from(branches).where(eq(branches.organizationId, ctx.org.id)).orderBy(asc(branches.name)),
      tx.select().from(services).where(eq(services.organizationId, ctx.org.id)).orderBy(asc(services.priceIdr)),
      tx.select().from(staff).where(eq(staff.organizationId, ctx.org.id)).orderBy(asc(staff.name)),
      tx.select().from(products).where(eq(products.organizationId, ctx.org.id)).orderBy(asc(products.priceIdr)),
    ]);
    return { name: org!.name, isDemo: org!.isDemo, branches: branchRows, services: serviceRows, staff: staffRows, products: productRows };
  });
}
export type Catalog = Awaited<ReturnType<typeof getCatalog>>;

export async function renameBusiness(ctx: Context, raw: z.input<typeof businessInput>) {
  ownerOnly(ctx);
  const input = businessInput.parse(raw);
  if (ctx.org.isDemo) throw new AppError(409, "DEMO", "Nama bisnis demo tidak bisa diubah.");
  const rows = await guarded(() => asUser(ctx.user.id, (tx) => tx.update(organizations).set({ name: input.name }).where(eq(organizations.id, ctx.org.id)).returning({ id: organizations.id })));
  if (!rows.length) throw notFound("Bisnis");
}

/** A URL-safe name that is free inside this business, for the branch's part of the booking link. */
async function freeBranchSlug(tx: Tx, organizationId: string, name: string) {
  const base = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "cabang";
  const taken = new Set((await tx.select({ slug: branches.slug }).from(branches).where(eq(branches.organizationId, organizationId))).map((b) => b.slug));
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
}

export async function saveBranch(ctx: Context, raw: z.input<typeof branchInput>) {
  ownerOnly(ctx);
  const { id: branchId, ...values } = branchInput.parse(raw);
  return guarded(() => asUser(ctx.user.id, async (tx) => {
    if (!branchId) {
      const [row] = await tx.insert(branches).values({ ...values, organizationId: ctx.org.id, slug: await freeBranchSlug(tx, ctx.org.id, values.name) }).returning({ id: branches.id });
      return row!.id;
    }
    const [row] = await tx.update(branches).set(values).where(and(eq(branches.id, branchId), eq(branches.organizationId, ctx.org.id))).returning({ id: branches.id });
    if (!row) throw notFound("Cabang");
    return row.id;
  }));
}

export async function saveService(ctx: Context, raw: z.input<typeof serviceInput>) {
  ownerOnly(ctx);
  const { id: serviceId, ...values } = serviceInput.parse(raw);
  return guarded(() => asUser(ctx.user.id, async (tx) => {
    if (!serviceId) return (await tx.insert(services).values({ ...values, organizationId: ctx.org.id }).returning({ id: services.id }))[0]!.id;
    // Bookings already made keep their price: the payment row stores the amount, so a new price only applies from now.
    const [row] = await tx.update(services).set(values).where(and(eq(services.id, serviceId), eq(services.organizationId, ctx.org.id))).returning({ id: services.id });
    if (!row) throw notFound("Layanan");
    return row.id;
  }));
}

/** Bookings of a barber that still lie ahead and still hold their slot. */
const upcoming = (tx: Tx, staffId: string) =>
  tx.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(bookings)
    .where(and(eq(bookings.staffId, staffId), gt(bookings.endTime, sql`now()`), inArray(bookings.status, ["PENDING_PAYMENT", "CONFIRMED"])));

export async function saveStaff(ctx: Context, raw: z.input<typeof staffInput>) {
  ownerOnly(ctx);
  const { id: staffId, ...values } = staffInput.parse(raw);
  values.workingDays = [...new Set(values.workingDays)].sort();
  return guarded(() => asUser(ctx.user.id, async (tx) => {
    if (!staffId) return (await tx.insert(staff).values({ ...values, organizationId: ctx.org.id }).returning({ id: staff.id }))[0]!.id;
    const [current] = await tx.select().from(staff).where(and(eq(staff.id, staffId), eq(staff.organizationId, ctx.org.id)));
    if (!current) throw notFound("Barber");
    // Customers who already booked this barber must not lose them without the owner noticing.
    const moving = values.branchId !== current.branchId;
    const leaving = current.isActive && !values.isActive;
    if (moving || leaving) {
      const [{ n }] = (await upcoming(tx, staffId)) as [{ n: number }];
      if (n > 0) {
        throw new AppError(409, "HAS_BOOKINGS", `${current.name} masih punya ${n} booking mendatang. Selesaikan atau pindahkan booking itu dulu sebelum ${moving ? "memindah cabang" : "menonaktifkan"}.`);
      }
    }
    const [row] = await tx.update(staff).set(values).where(eq(staff.id, staffId)).returning({ id: staff.id });
    if (!row) throw notFound("Barber");
    return row.id;
  }));
}

export async function saveProduct(ctx: Context, raw: z.input<typeof productInput>) {
  ownerOnly(ctx);
  const { id: productId, ...values } = productInput.parse(raw);
  return guarded(() => asUser(ctx.user.id, async (tx) => {
    if (!productId) return (await tx.insert(products).values({ ...values, organizationId: ctx.org.id }).returning({ id: products.id }))[0]!.id;
    const [row] = await tx.update(products).set(values).where(and(eq(products.id, productId), eq(products.organizationId, ctx.org.id))).returning({ id: products.id });
    if (!row) throw notFound("Produk");
    return row.id;
  }));
}
