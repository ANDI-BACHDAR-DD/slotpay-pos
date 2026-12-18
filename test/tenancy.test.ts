import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { asServer, asUser, pgCode } from "@/lib/db/client";
import { bookings, branches, ledger, members, organizations, services, staff, transactions, webhookEvents } from "@/lib/db/schema";
import { splitRevenue } from "@/lib/money";
import { admin, at, book, shop, signUp } from "./support/fixtures";

const fail = (promise: Promise<unknown>) => promise.then(() => undefined, (error: unknown) => pgCode(error));

/** A paid booking and its ledger entry, as the webhook will write them in phase 2. */
async function paid(s: Awaited<ReturnType<typeof shop>>, start: string, staffId = s.barber.id) {
  const booking = await book(s, start);
  return asServer(async (tx) => {
    const [t] = await tx.insert(transactions).values({ organizationId: s.owner.organizationId, branchId: s.owner.branchId, bookingId: booking.id, paymentMethod: "CASH", grossAmount: 120_000, serviceAmount: 120_000, status: "SETTLEMENT", paidAt: new Date() }).returning();
    const [entry] = await tx.insert(ledger).values({ organizationId: s.owner.organizationId, branchId: s.owner.branchId, transactionId: t!.id, staffId, ...splitRevenue({ grossAmount: 120_000, servicePrice: 120_000, commissionPercent: 40 }) }).returning();
    return entry!;
  });
}

describe("akun baru", () => {
  it("membuat profil, bisnis, dan cabang pertama sekali saja", async () => {
    const owner = await signUp("Salon Melati");
    const again = await asServer(async (tx) => (await tx.execute<{ id: string }>(sql`select slotpay_private.ensure_account(${owner.id}, ${owner.email}, ${"x"}, ${"Lain"}) as id`))[0]!.id);
    expect(again).toBe(owner.organizationId);
    const [org] = await asServer((tx) => tx.select().from(organizations).where(eq(organizations.id, owner.organizationId)));
    expect(org!.slug).toBe("salon-melati");
    expect(await asServer((tx) => tx.select().from(branches).where(eq(branches.organizationId, owner.organizationId)))).toHaveLength(1);
  });

  it("nama yang sudah dipakai atau dicadangkan mendapat akhiran acak", async () => {
    const a = await signUp("Kedai Rambut");
    const b = await signUp("Kedai Rambut");
    const c = await signUp("Dashboard");
    const slugs = await asServer((tx) => tx.select({ id: organizations.id, slug: organizations.slug }).from(organizations));
    const slugOf = (id: string) => slugs.find((o) => o.id === id)!.slug;
    expect(slugOf(a.organizationId)).toBe("kedai-rambut");
    expect(slugOf(b.organizationId)).toMatch(/^kedai-rambut-[a-z0-9]{5}$/);
    expect(slugOf(c.organizationId)).toMatch(/^dashboard-[a-z0-9]{5}$/);
  });

  it("panggilan serentak untuk satu pengguna tetap menghasilkan satu bisnis", async () => {
    const owner = await signUp("Serentak");
    const ids = await Promise.all(Array.from({ length: 5 }, () => asServer(async (tx) => (await tx.execute<{ id: string }>(sql`select slotpay_private.ensure_account(${owner.id}, ${owner.email}, ${"x"}, ${"Serentak"}) as id`))[0]!.id)));
    expect(new Set(ids)).toEqual(new Set([owner.organizationId]));
  });

  it("akun demo tidak mendapat bisnis sendiri", async () => {
    const demo = await signUp("Demo", { demo: true, app: "slotpay" });
    expect(demo.organizationId).toBe("");
  });
});

describe("pemisahan antar bisnis", () => {
  it("foreign key gabungan menolak data yang mencampur dua bisnis", async () => {
    const a = await shop();
    const b = await shop();
    const code = await fail(asServer((tx) => tx.insert(bookings).values({
      organizationId: a.owner.organizationId, branchId: a.owner.branchId, serviceId: b.service.id, staffId: a.barber.id,
      customerName: "Pelanggan", customerPhone: "+628001234567", startTime: at("10:00"), endTime: at("11:00"), status: "CONFIRMED", source: "ONLINE",
    })));
    expect(code).toBe("23503");
  });

  it("pemilik hanya melihat datanya sendiri, dan tidak bisa menulis ke bisnis lain", async () => {
    const a = await shop();
    const b = await shop();
    await book(a, "10:00");
    await book(b, "10:00");
    const seen = await asUser(a.owner.id, (tx) => tx.select({ org: bookings.organizationId }).from(bookings));
    expect(new Set(seen.map((r) => r.org))).toEqual(new Set([a.owner.organizationId]));
    expect(await fail(asUser(a.owner.id, (tx) => tx.insert(services).values({ organizationId: b.owner.organizationId, name: "Susupan", durationMinutes: 30, priceIdr: 1, commissionPercent: 40 })))).toBe("42501");
  });

  it("kasir hanya melihat cabangnya dan tidak bisa mengubah layanan", async () => {
    const s = await shop();
    const cashier = await signUp("Kasir", { demo: true });
    const [second] = await asServer((tx) => tx.insert(branches).values({ organizationId: s.owner.organizationId, name: "Kedua", slug: "kedua", address: "Jl. Uji", openTime: "09:00", closeTime: "20:00" }).returning());
    await asServer((tx) => tx.insert(members).values({ organizationId: s.owner.organizationId, userId: cashier.id, role: "CASHIER", branchId: second!.id }));
    await book(s, "10:00");
    expect(await asUser(cashier.id, (tx) => tx.select().from(bookings))).toHaveLength(0);
    expect(await asUser(cashier.id, (tx) => tx.select().from(branches))).toHaveLength(2);
    const changed = await asUser(cashier.id, (tx) => tx.update(services).set({ priceIdr: 1 }).where(eq(services.id, s.service.id)).returning());
    expect(changed).toHaveLength(0);
  });

  it("barber yang punya akun hanya melihat komisinya sendiri", async () => {
    const s = await shop();
    const user = await signUp("Barber", { demo: true });
    const [mine] = await asServer((tx) => tx.insert(staff).values({ organizationId: s.owner.organizationId, branchId: s.owner.branchId, name: "Barber Berakun", userId: user.id }).returning());
    await asServer((tx) => tx.insert(members).values({ organizationId: s.owner.organizationId, userId: user.id, role: "CASHIER", branchId: s.owner.branchId }));
    await paid(s, "10:00");
    const s2 = { ...s, barber: mine! };
    await paid(s2, "12:00");
    const entries = await asUser(user.id, (tx) => tx.select({ staffId: ledger.staffId }).from(ledger));
    expect(entries).toEqual([{ staffId: mine!.id }]);
    expect(await asUser(s.owner.id, (tx) => tx.select().from(ledger))).toHaveLength(2);
  });

  it("role anon dan authenticated dari Supabase tidak punya akses sama sekali", async () => {
    for (const role of ["anon", "authenticated"]) {
      const error = await admin.begin(async (tx) => { await tx.unsafe(`set local role ${role}`); await tx`select 1 from slotpay.bookings limit 1`; }).catch((e: { code?: string }) => e.code);
      expect(error).toBe("42501");
    }
  });
});

describe("buku besar", () => {
  it("tidak bisa diubah atau dihapus, hanya ditandai sudah dibayarkan", async () => {
    const s = await shop();
    const entry = await paid(s, "10:00");
    expect(await fail(asServer((tx) => tx.update(ledger).set({ staffAmount: 1, ownerAmount: 119_999 }).where(eq(ledger.id, entry.id))))).toBeDefined();
    expect(await fail(asServer((tx) => tx.delete(ledger).where(eq(ledger.id, entry.id))))).toBeDefined();
    expect(await fail(admin`update slotpay.ledger_entries set gross_amount = 1 where id = ${entry.id}`)).toBeDefined();
  });

  it("menolak catatan yang bagiannya tidak berjumlah sama dengan total", async () => {
    const s = await shop();
    const entry = await paid(s, "10:00");
    const code = await fail(asServer((tx) => tx.insert(ledger).values({ organizationId: s.owner.organizationId, branchId: s.owner.branchId, transactionId: entry.transactionId, staffId: s.barber.id, grossAmount: 120_000, staffAmount: 48_000, ownerAmount: 70_000, commissionPercent: 40 })));
    expect(code).toBe("23514");
  });
});

describe("log webhook", () => {
  it("server tidak bisa menghapus atau mengubah event milik bisnis biasa", async () => {
    const s = await shop();
    const booking = await book(s, "10:00");
    const orderId = "KC-20270301-UJI1";
    await asServer(async (tx) => {
      await tx.insert(transactions).values({ organizationId: s.owner.organizationId, branchId: s.owner.branchId, bookingId: booking.id, midtransOrderId: orderId, paymentMethod: "MIDTRANS_SNAP", grossAmount: 120_000, serviceAmount: 120_000, status: "PENDING" });
      await tx.insert(webhookEvents).values({ externalTransactionId: "trx-uji-1", transactionStatus: "settlement", orderId, payload: {} });
    });
    const deleted = await asServer((tx) => tx.delete(webhookEvents).where(eq(webhookEvents.orderId, orderId)).returning());
    expect(deleted).toHaveLength(0);
    expect(await fail(asServer((tx) => tx.update(webhookEvents).set({ payload: { ubah: true } }).where(eq(webhookEvents.orderId, orderId))))).toBe("42501");
    expect(await fail(asServer((tx) => tx.insert(webhookEvents).values({ externalTransactionId: "trx-uji-1", transactionStatus: "settlement", orderId, payload: {} })))).toBe("23505");
  });
});
