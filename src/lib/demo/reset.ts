import { and, eq, inArray, sql } from "drizzle-orm";
import { asServer, type Tx } from "@/lib/db/client";
import { bookings, branches, ledger, members, organizations, payoutBatches, products, services, staff, transactionItems, transactions, webhookEvents } from "@/lib/db/schema";
import { buildDemo, DEMO_NAME, DEMO_SLUG } from "./data";

/** Inserts in slices, so a large history never hits PostgreSQL's limit on parameters per statement. */
async function insertAll<T extends Record<string, unknown>>(tx: Tx, table: Parameters<Tx["insert"]>[0], rows: T[]) {
  for (let i = 0; i < rows.length; i += 400) await tx.insert(table).values(rows.slice(i, i + 400) as never);
}

/**
 * Rebuilds the demo business in one transaction, around the current date. With `olderThanHours` it only runs when
 * the last reset is older than that, so visitors arriving together share one reset. Returns whether it rebuilt.
 */
export async function resetDemo({ ownerId, olderThanHours }: { ownerId: string; olderThanHours?: number }): Promise<boolean> {
  return asServer(async (tx) => {
    let [org] = await tx.select().from(organizations).where(eq(organizations.isDemo, true)).for("update");
    if (!org) {
      [org] = await tx.insert(organizations).values({ name: DEMO_NAME, slug: DEMO_SLUG, ownerId, isDemo: true }).returning();
      await tx.insert(members).values({ organizationId: org!.id, userId: ownerId, role: "OWNER" });
    }
    const id = org!.id;
    // The demo login may have been recreated in Supabase Auth. Whoever signs in with it owns the demo business.
    await tx.insert(members).values({ organizationId: id, userId: ownerId, role: "OWNER" }).onConflictDoNothing();
    if (org!.ownerId !== ownerId) await tx.update(organizations).set({ ownerId }).where(eq(organizations.id, id));
    if (olderThanHours && org!.demoResetAt && Date.now() - org!.demoResetAt.getTime() < olderThanHours * 3_600_000) return false;

    // Children first. The ledger guard allows these deletes because the business is marked as the demo.
    await tx.delete(ledger).where(eq(ledger.organizationId, id));
    await tx.delete(payoutBatches).where(eq(payoutBatches.organizationId, id));
    await tx.delete(webhookEvents).where(inArray(webhookEvents.orderId,
      tx.select({ orderId: sql<string>`${transactions.midtransOrderId}` }).from(transactions).where(and(eq(transactions.organizationId, id), sql`${transactions.midtransOrderId} is not null`))));
    // Receipt lines go with their payment (on delete cascade).
    await tx.delete(transactions).where(eq(transactions.organizationId, id));
    await tx.delete(bookings).where(eq(bookings.organizationId, id));
    await tx.delete(members).where(and(eq(members.organizationId, id), eq(members.role, "CASHIER")));
    await tx.delete(staff).where(eq(staff.organizationId, id));
    await tx.delete(services).where(eq(services.organizationId, id));
    await tx.delete(products).where(eq(products.organizationId, id));
    await tx.delete(branches).where(eq(branches.organizationId, id));

    const data = buildDemo(new Date(), id);
    await insertAll(tx, branches, data.branches);
    await insertAll(tx, staff, data.staff);
    await insertAll(tx, services, data.services);
    await insertAll(tx, products, data.products);
    await insertAll(tx, bookings, data.bookings);
    await insertAll(tx, transactions, data.transactions);
    await insertAll(tx, transactionItems, data.items);
    await insertAll(tx, webhookEvents, data.webhookEvents);
    await insertAll(tx, payoutBatches, data.payoutBatches);
    await insertAll(tx, ledger, data.ledger);
    await tx.update(organizations).set({ demoResetAt: sql`now()`, name: DEMO_NAME }).where(eq(organizations.id, id));
    return true;
  });
}
