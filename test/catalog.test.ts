import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import type { Context } from "@/lib/action";
import { asServer } from "@/lib/db/client";
import { branches, members, organizations, services, staff } from "@/lib/db/schema";
import { getCatalog, renameBusiness, saveBranch, saveProduct, saveService, saveStaff } from "@/lib/catalog";
import { AppError } from "@/lib/errors";
import { book, shop, signUp } from "./support/fixtures";

type Shop = Awaited<ReturnType<typeof shop>>;
const caught = (promise: Promise<unknown>) => promise.then(() => undefined, (error: unknown) => error as AppError);
const ownerOf = (s: Shop, isDemo = false): Context => ({
  user: { id: s.owner.id, email: s.owner.email, name: "Pemilik", business: "", isDemo: false },
  org: { id: s.owner.organizationId, name: "Uji", slug: s.slug, isDemo, role: "OWNER", branchId: null },
});
const serviceValues = { name: "Potong Kilat", description: "", durationMinutes: 30, priceIdr: 50_000, commissionPercent: 40, isActive: true };

describe("pengaturan katalog", () => {
  it("pemilik menambah dan mengubah cabang, layanan, barber, dan produk", async () => {
    const s = await shop();
    const ctx = ownerOf(s);
    const branchId = await saveBranch(ctx, { name: "Cabang Kota Baru", address: "Jl. Uji 1", openTime: "08:00", closeTime: "20:00" });
    const again = await saveBranch(ctx, { name: "Cabang Kota Baru", address: "", openTime: "08:00", closeTime: "20:00" });
    const slugs = (await asServer((tx) => tx.select({ slug: branches.slug }).from(branches).where(eq(branches.organizationId, s.owner.organizationId)))).map((b) => b.slug);
    expect(slugs).toEqual(expect.arrayContaining(["cabang-kota-baru", "cabang-kota-baru-2"]));
    expect(again).not.toBe(branchId);

    const serviceId = await saveService(ctx, serviceValues);
    await saveService(ctx, { ...serviceValues, id: serviceId, priceIdr: 55_000 });
    const staffId = await saveStaff(ctx, { branchId, name: "Barber Baru", roleTitle: "Barber", commissionPercent: null, workingDays: [6, 1, 1], isActive: true });
    await saveProduct(ctx, { name: "Pomade", priceIdr: 80_000, isActive: true });

    const catalog = await getCatalog(ctx);
    expect(catalog.services.find((x) => x.id === serviceId)?.priceIdr).toBe(55_000);
    expect(catalog.staff.find((x) => x.id === staffId)?.workingDays).toEqual([1, 6]);
    expect(catalog.products).toHaveLength(1);
  });

  it("menolak isian di luar aturan dengan pesan per kolom", async () => {
    const s = await shop();
    const ctx = ownerOf(s);
    expect((await caught(saveService(ctx, { ...serviceValues, durationMinutes: 20 })))).toBeDefined();
    expect((await caught(saveBranch(ctx, { name: "Malam", address: "", openTime: "21:00", closeTime: "09:00" })))).toBeDefined();
    expect((await caught(saveStaff(ctx, { branchId: s.owner.branchId, name: "Tanpa Hari", roleTitle: "Barber", commissionPercent: null, workingDays: [], isActive: true })))).toBeDefined();
  });

  it("barber dengan booking mendatang tidak bisa dinonaktifkan atau dipindah cabang", async () => {
    const s = await shop();
    const ctx = ownerOf(s);
    await book(s, "10:00");
    const values = { id: s.barber.id, branchId: s.owner.branchId, name: s.barber.name, roleTitle: "Barber", commissionPercent: null, workingDays: [1, 2, 3, 4, 5, 6], isActive: false };
    expect((await caught(saveStaff(ctx, values)))?.code).toBe("HAS_BOOKINGS");
    const other = await saveBranch(ctx, { name: "Cabang Dua", address: "", openTime: "09:00", closeTime: "21:00" });
    expect((await caught(saveStaff(ctx, { ...values, isActive: true, branchId: other })))?.code).toBe("HAS_BOOKINGS");
    // Changing only the name is fine.
    await expect(saveStaff(ctx, { ...values, isActive: true, name: "Nama Baru" })).resolves.toBe(s.barber.id);
  });

  it("nama bisnis demo terkunci, bisnis biasa bisa diganti", async () => {
    const s = await shop();
    expect((await caught(renameBusiness(ownerOf(s, true), { name: "Nama Lain" })))?.code).toBe("DEMO");
    await renameBusiness(ownerOf(s), { name: "Barbershop Ganti Nama" });
    const [org] = await asServer((tx) => tx.select({ name: organizations.name }).from(organizations).where(eq(organizations.id, s.owner.organizationId)));
    expect(org!.name).toBe("Barbershop Ganti Nama");
  });

  it("kasir ditolak, bahkan jika pemeriksaan peran di aplikasi dilewati: RLS yang memutuskan", async () => {
    const s = await shop();
    const cashier = await signUp("Kasir", { demo: true });
    await asServer((tx) => tx.insert(members).values({ organizationId: s.owner.organizationId, userId: cashier.id, role: "CASHIER", branchId: s.owner.branchId }));
    const honest: Context = { user: { id: cashier.id, email: cashier.email, name: "Kasir", business: "", isDemo: false }, org: { ...ownerOf(s).org, role: "CASHIER", branchId: s.owner.branchId } };
    expect((await caught(saveService(honest, serviceValues)))?.status).toBe(403);

    // A context that lies about the role: the database still says no.
    const forged: Context = { ...honest, org: { ...honest.org, role: "OWNER" } };
    expect((await caught(saveService(forged, serviceValues)))?.status).toBe(403);
    expect((await caught(saveService(forged, { ...serviceValues, id: s.service.id, priceIdr: 1 })))?.status).toBe(404);
    const [unchanged] = await asServer((tx) => tx.select({ price: services.priceIdr }).from(services).where(eq(services.id, s.service.id)));
    expect(unchanged!.price).toBe(120_000);
  });

  it("pemilik bisnis lain tidak bisa mengubah data bisnis ini", async () => {
    const mine = await shop();
    const theirs = await shop();
    const intruder: Context = { ...ownerOf(theirs), org: { ...ownerOf(theirs).org, id: mine.owner.organizationId } };
    expect((await caught(saveStaff(intruder, { id: mine.barber.id, branchId: mine.owner.branchId, name: "Diambil Alih", roleTitle: "Barber", commissionPercent: 0, workingDays: [1], isActive: true })))?.status).toBe(404);
    const [person] = await asServer((tx) => tx.select({ name: staff.name }).from(staff).where(eq(staff.id, mine.barber.id)));
    expect(person!.name).toBe("Barber Uji");
  });
});
