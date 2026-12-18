import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { asServer } from "@/lib/db/client";
import { bookings, branches, ledger, organizations, services, staff, transactions } from "@/lib/db/schema";
import { buildDemo } from "@/lib/demo/data";
import { resetDemo } from "@/lib/demo/reset";
import { getOverview } from "@/lib/dashboard";
import { signUp } from "./support/fixtures";

describe("data demo", () => {
  it("bentuknya sama untuk seed yang sama dan tidak ada booking yang bertumpuk", () => {
    const now = new Date("2026-12-18T05:00:00Z");
    const a = buildDemo(now, "00000000-0000-0000-0000-000000000001");
    const b = buildDemo(now, "00000000-0000-0000-0000-000000000001");
    expect(a.bookings.map((x) => [x.startTime, x.status])).toEqual(b.bookings.map((x) => [x.startTime, x.status]));
    expect(a.branches).toHaveLength(2);
    expect(a.staff).toHaveLength(4);
    expect(a.services).toHaveLength(6);
    for (const person of a.staff) {
      const own = a.bookings.filter((x) => x.staffId === person.id && !["CANCELLED", "EXPIRED"].includes(x.status)).sort((x, y) => +x.startTime - +y.startTime);
      own.slice(1).forEach((x, i) => expect(+x.startTime).toBeGreaterThanOrEqual(+own[i]!.endTime));
    }
  });

  it("reset mengisi bisnis demo, bisa diulang, dan bisa dibaca lewat RLS", async () => {
    const demo = await signUp("Demo", { demo: true, app: "slotpay" });
    expect(await resetDemo({ ownerId: demo.id })).toBe(true);
    expect(await resetDemo({ ownerId: demo.id, olderThanHours: 6 })).toBe(false);
    expect(await resetDemo({ ownerId: demo.id })).toBe(true);

    const [org] = await asServer((tx) => tx.select().from(organizations).where(eq(organizations.isDemo, true)));
    const count = (table: typeof bookings | typeof branches | typeof staff | typeof services) =>
      asServer(async (tx) => (await tx.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(table).where(eq(table.organizationId, org!.id)))[0]!.n);
    expect([await count(branches), await count(staff), await count(services)]).toEqual([2, 4, 6]);
    expect(await count(bookings)).toBeGreaterThan(150);

    const [sums] = await asServer((tx) => tx.select({
      mismatched: sql<number>`count(*) filter (where ${ledger.staffAmount} + ${ledger.ownerAmount} <> ${ledger.grossAmount})`.mapWith(Number),
      unpaid: sql<number>`count(*) filter (where ${ledger.payoutStatus} = 'UNPAID')`.mapWith(Number),
      paidOut: sql<number>`count(*) filter (where ${ledger.payoutStatus} = 'PAID_OUT')`.mapWith(Number),
    }).from(ledger).where(eq(ledger.organizationId, org!.id)));
    expect(sums!.mismatched).toBe(0);
    expect(sums!.unpaid).toBeGreaterThan(0);
    expect(sums!.paidOut).toBeGreaterThan(0);

    // Counted for the demo business only: other test files add payments of their own to the same database.
    const [settled] = await asServer((tx) => tx.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(transactions).where(and(eq(transactions.organizationId, org!.id), eq(transactions.status, "SETTLEMENT"))));
    const [entries] = await asServer((tx) => tx.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(ledger).where(eq(ledger.organizationId, org!.id)));
    expect(entries!.n).toBe(settled!.n);

    const overview = await getOverview(demo.id, org!.id);
    expect(overview.branches).toHaveLength(2);
    expect(overview.unpaid.length).toBeGreaterThan(0);
    expect(overview.revenue.value).toBeGreaterThan(0);
  });
});
