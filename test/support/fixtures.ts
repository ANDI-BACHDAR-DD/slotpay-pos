import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import postgres from "postgres";
import { asServer } from "@/lib/db/client";
import { bookings, branches, organizations, services, staff } from "@/lib/db/schema";

/** Superuser connection, for what Supabase Auth or a person at the console would do. */
export const admin = postgres(process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/slotpay_test", { max: 4, onnotice: () => {} });

/** A new auth user, then what the dashboard does on their first visit. */
export async function signUp(business = "Barbershop Uji", appMeta: Record<string, unknown> = {}) {
  const id = randomUUID();
  const email = `${id}@example.com`;
  await admin`insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values (${id}, ${email}, ${admin.json({ full_name: "Pemilik Uji", business_name: business })}, ${admin.json(appMeta as postgres.JSONValue)})`;
  const organizationId = await asServer(async (tx) => (await tx.execute<{ id: string | null }>(sql`select slotpay_private.ensure_account(${id}, ${email}, ${"Pemilik Uji"}, ${business}) as id`))[0]!.id);
  const [branch] = organizationId ? await asServer((tx) => tx.select().from(branches).where(eq(branches.organizationId, organizationId))) : [];
  return { id, email, organizationId: organizationId ?? "", branchId: branch?.id ?? "" };
}

/** One barber and one 60-minute service in the owner's first branch. */
export async function shop(business = "Barbershop Uji") {
  const owner = await signUp(business);
  const [barber] = await asServer((tx) => tx.insert(staff).values({ organizationId: owner.organizationId, branchId: owner.branchId, name: "Barber Uji", roleTitle: "Barber" }).returning());
  const [service] = await asServer((tx) => tx.insert(services).values({ organizationId: owner.organizationId, name: "Potong", durationMinutes: 60, priceIdr: 120_000, commissionPercent: 40 }).returning());
  const [org] = await asServer((tx) => tx.select({ slug: organizations.slug }).from(organizations).where(eq(organizations.id, owner.organizationId)));
  return { owner, slug: org!.slug, barber: barber!, service: service! };
}

type Shop = Awaited<ReturnType<typeof shop>>;
export const at = (clock: string, date = "2027-03-01") => new Date(`${date}T${clock}:00+07:00`);

/** A booking for the shop's barber. Status defaults to confirmed, which holds its slot. */
export function book(s: Shop, start: string, minutes = 60, status: "PENDING_PAYMENT" | "CONFIRMED" | "COMPLETED" | "CANCELLED" | "EXPIRED" = "CONFIRMED") {
  const startTime = at(start);
  return asServer(async (tx) => (await tx.insert(bookings).values({
    organizationId: s.owner.organizationId, branchId: s.owner.branchId, serviceId: s.service.id, staffId: s.barber.id,
    customerName: "Pelanggan", customerPhone: "+628001234567", startTime, endTime: new Date(startTime.getTime() + minutes * 60_000),
    status, source: "ONLINE", expiresAt: status === "PENDING_PAYMENT" ? new Date(Date.now() + 15 * 60_000) : null,
  }).returning())[0]!);
}
