import type { Metadata } from "next";
import Link from "next/link";
import { BoardLegend, ScheduleBoard } from "@/components/schedule-board";
import { requireOrg } from "@/lib/auth";
import { getOverview } from "@/lib/dashboard";
import { formatRupiah } from "@/lib/money";
import { branchLabel, formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Ringkasan" };

const dayFormat = new Intl.DateTimeFormat("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Jakarta" });

export default async function DashboardPage() {
  const { user, org } = await requireOrg();
  const data = await getOverview(user.id, org.id);
  const owner = org.role === "OWNER";
  const branches = owner ? data.branches : data.branches.filter((b) => b.id === org.branchId);
  const unpaidTotal = data.unpaid.reduce((sum, row) => sum + row.amount, 0);

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <h1 className="text-3xl font-extrabold">Hari ini, {dayFormat.format(data.now)}</h1>
        <p>Halaman booking pelanggan: <Link href={`/${org.slug}/book`} className="font-semibold underline underline-offset-4" target="_blank">/{org.slug}/book</Link></p>
      </div>
      <dl className="mt-6 grid gap-px overflow-hidden rounded-lg border bg-line sm:grid-cols-2 lg:grid-cols-4">
        <Figure label="Booking hari ini" value={String(data.today.length)} note={`${data.today.filter((b) => b.status === "COMPLETED").length} sudah selesai`} />
        <Figure label="Menunggu pembayaran" value={String(data.pendingPayments)} note="Slotnya ditahan sampai lunas atau 15 menit lewat" />
        <Figure label="Penjualan lunas, 30 hari" value={formatRupiah(data.revenue.value)} note={`${data.revenue.count} transaksi`} />
        {owner && <Figure label="Bagian pemilik, 30 hari" value={formatRupiah(data.ownerShare)} note="Setelah komisi barber" />}
      </dl>

      {branches.map((branch) => (
        <section key={branch.id} aria-labelledby={`branch-${branch.id}`} className="mt-8 rounded-lg bg-paper p-5 sm:p-6">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
            <h2 id={`branch-${branch.id}`} className="text-xl font-bold">{branchLabel(branch.name)}</h2>
            <p className="text-sm text-muted">Buka {branch.openTime.slice(0, 5).replace(":", ".")}–{branch.closeTime.slice(0, 5).replace(":", ".")} WIB{branch.address ? ` · ${branch.address}` : ""}</p>
          </div>
          <ScheduleBoard branch={branch} staff={data.staff.filter((s) => s.branchId === branch.id)} bookings={data.today.filter((b) => b.branchId === branch.id)} date={data.date} now={data.now} />
        </section>
      ))}
      <div className="mt-3"><BoardLegend /></div>

      <section aria-labelledby="unpaid" className="mt-8 rounded-lg bg-paper p-5 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <h2 id="unpaid" className="text-xl font-bold">{owner ? "Komisi yang belum dibayar" : "Komisimu yang belum dibayar"}</h2>
          <p className="money text-lg font-bold">{formatRupiah(unpaidTotal)}</p>
        </div>
        {data.unpaid.length ? (
          <table className="mt-4 w-full text-left">
            <thead className="text-sm text-muted"><tr className="border-b"><th scope="col" className="py-2 font-medium">Barber</th><th scope="col" className="py-2 font-medium">Transaksi</th><th scope="col" className="hidden py-2 font-medium sm:table-cell">Sejak</th><th scope="col" className="py-2 text-right font-medium">Komisi</th></tr></thead>
            <tbody className="divide-y">
              {data.unpaid.map((row) => (
                <tr key={row.staffId}><td className="py-2.5 font-medium">{row.name}</td><td className="py-2.5">{row.count}</td><td className="hidden py-2.5 sm:table-cell">{formatDate(row.since)}</td><td className="money py-2.5 text-right font-semibold">{formatRupiah(row.amount)}</td></tr>
              ))}
            </tbody>
          </table>
        ) : <p className="mt-2 text-muted">Semua komisi sudah dibayar.</p>}
        <p className="mt-4 text-sm text-muted">Setiap pembayaran lunas langsung dicatat di buku besar: bagian barber dihitung dari harga layanan, sisanya bagian pemilik. Pemilik membayarnya dari halaman Komisi.</p>
      </section>
    </>
  );
}

const Figure = ({ label, value, note }: { label: string; value: string; note: string }) => (
  <div className="bg-paper p-5">
    <dt className="text-sm font-medium text-muted">{label}</dt>
    <dd className="money mt-1 text-2xl font-extrabold">{value}</dd>
    <dd className="mt-0.5 text-sm text-muted">{note}</dd>
  </div>
);
