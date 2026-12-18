import { randomUUID } from "node:crypto";
import { commissionFor, splitRevenue } from "@/lib/money";
import { addDays, atLocal, clockOf, isoWeekday, localDate, minutesOf } from "@/lib/time";

export const DEMO_EMAIL = "demo@slotpay.id";
export const DEMO_SLUG = "klasik-cut";
export const DEMO_NAME = "Klasik Cut & Grooming Barbershop";

// Every person and phone number here is made up. Phone numbers use the 0800 range, which no mobile phone has.
const BRANCHES = [
  { key: "jkt", name: "Jakarta Selatan", slug: "jakarta-selatan", address: "Jl. Kemang Raya No. 18, Mampang Prapatan, Jakarta Selatan", open: "10:00", close: "21:00" },
  { key: "yog", name: "Yogyakarta", slug: "yogyakarta", address: "Jl. Kaliurang Km 5,6 No. 21, Caturtunggal, Sleman", open: "09:00", close: "20:00" },
] as const;

const STAFF = [
  { key: "rizky", branch: "jkt", name: "Rizky Pratama", title: "Senior Barber", commission: 45, days: [1, 2, 3, 4, 5, 6] },
  { key: "dimas", branch: "jkt", name: "Dimas Saputra", title: "Barber", commission: null, days: [2, 3, 4, 5, 6, 7] },
  { key: "bagus", branch: "yog", name: "Bagus Wicaksono", title: "Senior Barber", commission: 45, days: [1, 2, 3, 4, 5, 6] },
  { key: "fajar", branch: "yog", name: "Fajar Nugroho", title: "Barber", commission: null, days: [1, 3, 4, 5, 6, 7] },
] as const;

/** `weight` is how often the service is chosen in the generated history. */
const SERVICES = [
  { name: "Potong Rambut Klasik", description: "Konsultasi gaya, potong, dan rapikan tengkuk.", minutes: 45, price: 85_000, commission: 40, weight: 34 },
  { name: "Potong + Cuci + Styling", description: "Potong rambut, keramas, lalu ditata dengan pomade.", minutes: 60, price: 120_000, commission: 40, weight: 20 },
  { name: "Cukur Jenggot & Hot Towel", description: "Cukur dengan pisau dan handuk hangat.", minutes: 30, price: 60_000, commission: 40, weight: 15 },
  { name: "Hair Coloring", description: "Pewarnaan satu warna, termasuk keramas.", minutes: 90, price: 250_000, commission: 35, weight: 7 },
  { name: "Creambath & Pijat Kepala", description: "Perawatan rambut dan pijat kepala serta bahu.", minutes: 60, price: 110_000, commission: 35, weight: 10 },
  { name: "Potong Rambut Anak", description: "Untuk anak di bawah 12 tahun.", minutes: 30, price: 60_000, commission: 40, weight: 14 },
] as const;

/** Sold at the counter with a walk-in service. */
const PRODUCTS = [
  { name: "Pomade Water Based 100 g", price: 85_000 },
  { name: "Hair Tonic 150 ml", price: 65_000 },
  { name: "Beard Oil 30 ml", price: 95_000 },
  { name: "Sisir Saku Kayu", price: 35_000 },
] as const;

const FIRST = ["Andi", "Budi", "Citra", "Dewi", "Eko", "Fikri", "Gilang", "Hendra", "Indra", "Joko", "Kevin", "Lukman", "Made", "Nanda", "Oki", "Putra", "Raka", "Sandi", "Teguh", "Umar", "Wahyu", "Yoga", "Zaki", "Arif", "Bayu", "Galih"];
const LAST = ["Santoso", "Wijaya", "Hidayat", "Saputra", "Kurniawan", "Setiawan", "Pratama", "Siregar", "Nasution", "Gunawan", "Lubis", "Firmansyah", "Ramadhan", "Hakim"];

/** A small seeded generator, so every reset gives the same shape of history, moved to the current date. */
function generator(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  const pick = <T>(items: readonly T[]) => items[Math.floor(next() * items.length)]!;
  return { next, int, pick };
}

export type DemoData = ReturnType<typeof buildDemo>;

/** The whole demo business as rows, relative to `now`. Pure: it reads no clock and touches no database. */
export function buildDemo(now: Date, organizationId: string, seed = 20_261_218) {
  const rng = generator(seed);
  const today = localDate(now);

  const branchRows = BRANCHES.map((b) => ({ id: randomUUID(), organizationId, name: b.name, slug: b.slug, address: b.address, timezone: "Asia/Jakarta", openTime: b.open, closeTime: b.close, key: b.key }));
  const branchOf = (key: string) => branchRows.find((b) => b.key === key)!;
  const staffRows = STAFF.map((s) => ({ id: randomUUID(), organizationId, branchId: branchOf(s.branch).id, name: s.name, roleTitle: s.title, commissionPercent: s.commission, workingDays: [...s.days] as number[], key: s.key }));
  const serviceRows = SERVICES.map((s) => ({ id: randomUUID(), organizationId, name: s.name, description: s.description, durationMinutes: s.minutes, priceIdr: s.price, commissionPercent: s.commission }));
  const productRows = PRODUCTS.map((p) => ({ id: randomUUID(), organizationId, name: p.name, priceIdr: p.price }));
  const totalWeight = SERVICES.reduce((sum, s) => sum + s.weight, 0);
  const pickService = () => {
    let r = rng.next() * totalWeight;
    for (const [i, s] of SERVICES.entries()) if ((r -= s.weight) < 0) return serviceRows[i]!;
    return serviceRows[0]!;
  };

  type Booking = {
    id: string; organizationId: string; branchId: string; serviceId: string; staffId: string;
    customerName: string; customerPhone: string | null; customerEmail: string | null;
    startTime: Date; endTime: Date; status: "PENDING_PAYMENT" | "CONFIRMED" | "COMPLETED" | "CANCELLED" | "EXPIRED";
    source: "ONLINE" | "WALK_IN"; expiresAt: Date | null; createdAt: Date;
  };
  const bookings: Booking[] = [];
  const minute = 60_000;

  // Each barber's day is walked in 30-minute steps from opening time. A booking moves the walk past its end, so
  // no two bookings of one barber ever overlap: the same rule the database enforces.
  for (let day = -21; day <= 6; day++) {
    const date = addDays(today, day);
    for (const person of staffRows) {
      if (!person.workingDays.includes(isoWeekday(date))) continue;
      const branch = branchRows.find((b) => b.id === person.branchId)!;
      const close = minutesOf(branch.closeTime);
      const busy = day <= 0 ? 0.44 : Math.max(0.08, 0.4 - day * 0.05);
      for (let cursor = minutesOf(branch.openTime); cursor + 30 <= close;) {
        const service = pickService();
        if (rng.next() >= busy || cursor + service.durationMinutes > close) {
          cursor += 30;
          continue;
        }
        const startTime = atLocal(date, clockOf(cursor));
        const endTime = new Date(startTime.getTime() + service.durationMinutes * minute);
        cursor += Math.ceil(service.durationMinutes / 30) * 30;

        const walkIn = endTime <= now && rng.next() < 0.4;
        const roll = rng.next();
        // Walk-ins only exist once they have happened. Of the online bookings, a few were cancelled or never paid.
        const status: Booking["status"] = endTime > now ? "CONFIRMED" : walkIn ? "COMPLETED" : roll < 0.04 ? "CANCELLED" : roll < 0.07 ? "EXPIRED" : "COMPLETED";
        const name = `${rng.pick(FIRST)} ${rng.pick(LAST)}`;
        const createdAt = walkIn ? new Date(startTime.getTime() - rng.int(2, 15) * minute) : new Date(Math.min(startTime.getTime() - rng.int(60, 4_320) * minute, now.getTime() - 60 * minute));
        bookings.push({
          id: randomUUID(), organizationId, branchId: branch.id, serviceId: service.id, staffId: person.id,
          customerName: name,
          customerPhone: walkIn && rng.next() < 0.6 ? null : `+62800${String(rng.int(0, 99_999_999)).padStart(8, "0")}`,
          customerEmail: !walkIn && rng.next() < 0.35 ? `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@example.com` : null,
          startTime, endTime, status,
          source: walkIn ? "WALK_IN" : "ONLINE",
          expiresAt: status === "EXPIRED" ? new Date(createdAt.getTime() + 15 * minute) : null,
          createdAt,
        });
      }
    }
  }

  // A few online customers are paying right now, so the "waiting for payment" state is there to try.
  const upcoming = bookings.filter((b) => b.status === "CONFIRMED" && b.startTime.getTime() > now.getTime() + 20 * 3_600_000);
  for (const [i, booking] of upcoming.filter((_, i) => i % 23 === 5).slice(0, 3).entries()) {
    booking.status = "PENDING_PAYMENT";
    booking.createdAt = new Date(now.getTime() - (3 + i * 3) * minute);
    booking.expiresAt = new Date(booking.createdAt.getTime() + 15 * minute);
  }

  const serviceById = new Map<string, (typeof serviceRows)[number]>(serviceRows.map((s) => [s.id, s]));
  const staffById = new Map<string, (typeof staffRows)[number]>(staffRows.map((s) => [s.id, s]));
  const transactions = [];
  const items: { organizationId: string; transactionId: string; kind: "SERVICE" | "PRODUCT"; serviceId: string | null; productId: string | null; name: string; unitPrice: number; quantity: number }[] = [];
  const webhookEvents = [];
  const ledger = [];
  let counter = 0;

  for (const b of bookings) {
    const service = serviceById.get(b.serviceId)!;
    counter += 1;
    const cash = b.source === "WALK_IN" && rng.next() < 0.55;
    // About one walk-in in four buys something from the shelf.
    const product = b.source === "WALK_IN" && rng.next() < 0.25 ? rng.pick(productRows) : null;
    const gross = service.priceIdr + (product?.priceIdr ?? 0);
    const orderId = cash ? null : `KC-${localDate(b.createdAt).replaceAll("-", "")}-${counter.toString(36).toUpperCase().padStart(4, "0")}`;
    const status = ({ COMPLETED: "SETTLEMENT", CONFIRMED: "SETTLEMENT", PENDING_PAYMENT: "PENDING", EXPIRED: "EXPIRE", CANCELLED: "CANCEL" } as const)[b.status];
    // Online customers pay when they book. Walk-ins pay at the counter when the service is done.
    const paidAt = status !== "SETTLEMENT" ? null : b.source === "WALK_IN" ? new Date(b.endTime.getTime() + 2 * minute) : new Date(b.createdAt.getTime() + rng.int(1, 12) * minute);
    const transaction = {
      id: randomUUID(), organizationId, branchId: b.branchId, bookingId: b.id, midtransOrderId: orderId,
      paymentMethod: cash ? ("CASH" as const) : ("MIDTRANS_SNAP" as const), grossAmount: gross, serviceAmount: service.priceIdr, status, snapToken: null, paidAt,
      createdAt: b.source === "WALK_IN" ? new Date(b.endTime.getTime() + minute) : b.createdAt,
    };
    transactions.push(transaction);
    items.push({ organizationId, transactionId: transaction.id, kind: "SERVICE", serviceId: service.id, productId: null, name: service.name, unitPrice: service.priceIdr, quantity: 1 });
    if (product) items.push({ organizationId, transactionId: transaction.id, kind: "PRODUCT", serviceId: null, productId: product.id, name: product.name, unitPrice: product.priceIdr, quantity: 1 });

    if (paidAt && orderId) {
      const paymentType = rng.next() < 0.7 ? "qris" : "bank_transfer";
      webhookEvents.push({
        externalTransactionId: randomUUID(), transactionStatus: "settlement", orderId,
        payload: {
          order_id: orderId, transaction_status: "settlement", status_code: "200", gross_amount: `${gross}.00`,
          payment_type: paymentType, fraud_status: "accept", currency: "IDR",
          transaction_time: paidAt.toISOString(), settlement_time: paidAt.toISOString(),
          ...(paymentType === "bank_transfer" && { va_numbers: [{ bank: "bca", va_number: `12345${String(counter).padStart(6, "0")}` }] }),
        },
        processedAt: new Date(paidAt.getTime() + 2_000),
      });
    }
    if (paidAt) {
      const person = staffById.get(b.staffId)!;
      const split = splitRevenue({ grossAmount: gross, servicePrice: service.priceIdr, commissionPercent: commissionFor(person.commissionPercent, service.commissionPercent) });
      ledger.push({ id: randomUUID(), organizationId, branchId: b.branchId, transactionId: transaction.id, staffId: b.staffId, ...split, payoutStatus: "UNPAID" as "UNPAID" | "PAID_OUT", payoutBatchId: null as string | null, createdAt: paidAt });
    }
  }

  // Commission is paid weekly on Monday. Everything earned before last week's Monday has been paid; the last week
  // or two are still open, ready for someone to try the payout.
  const mondayThisWeek = addDays(today, 1 - isoWeekday(today));
  const cutoff = atLocal(addDays(mondayThisWeek, -7), "00:00");
  const payoutBatches = [];
  const weeks = new Map<string, typeof ledger>();
  for (const entry of ledger) {
    if (entry.createdAt >= cutoff) continue;
    const date = localDate(entry.createdAt);
    const key = `${entry.staffId}|${addDays(date, 1 - isoWeekday(date))}`;
    weeks.set(key, [...(weeks.get(key) ?? []), entry]);
  }
  for (const [key, entries] of weeks) {
    const [staffId, monday] = key.split("|") as [string, string];
    const id = randomUUID();
    const paidAt = new Date(Math.min(atLocal(addDays(monday, 7), "17:00").getTime(), now.getTime() - 3_600_000));
    payoutBatches.push({ id, organizationId, staffId, totalAmount: entries.reduce((sum, e) => sum + e.staffAmount, 0), notes: `Komisi minggu ${monday}`, paidAt });
    for (const e of entries) Object.assign(e, { payoutStatus: "PAID_OUT", payoutBatchId: id });
  }

  return {
    branches: branchRows.map(({ key, ...b }) => (void key, b)),
    staff: staffRows.map(({ key, ...s }) => (void key, s)),
    services: serviceRows,
    products: productRows,
    bookings, transactions, items, webhookEvents, payoutBatches, ledger,
  };
}
