import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PayoutButton } from "@/components/payout-button";
import { requireOrg } from "@/lib/auth";
import { formatRupiah } from "@/lib/money";
import { getPayroll } from "@/lib/payroll";
import { branchLabel, formatDate, formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Komisi" };

export default async function PayrollPage() {
  const ctx = await requireOrg();
  if (ctx.org.role !== "OWNER") redirect("/dashboard");
  const payroll = await getPayroll(ctx);
  const total = payroll.staff.reduce((sum, s) => sum + s.amount, 0);

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold">Komisi barber</h1>
          <p className="mt-1 max-w-2xl text-muted">Jumlah di bawah adalah komisi yang sudah tercatat di buku besar sampai {formatDateTime(payroll.asOf)}. Tandai dibayar setelah uangnya kamu serahkan.</p>
        </div>
        <p className="text-right"><span className="block text-sm text-muted">Belum dibayar</span><span className="money text-2xl font-extrabold">{formatRupiah(total)}</span></p>
      </div>

      <section aria-labelledby="open" className="mt-6 rounded-lg bg-paper p-5 sm:p-6">
        <h2 id="open" className="sr-only">Komisi yang belum dibayar</h2>
        <ul className="divide-y">
          {payroll.staff.map((s) => (
            <li key={s.id} className="grid items-center gap-x-6 gap-y-2 py-4 sm:grid-cols-[1fr_auto_auto]">
              <div>
                <p className="text-lg font-semibold">{s.name}</p>
                <p className="text-sm text-muted">{s.roleTitle} · {branchLabel(s.branchName)}</p>
              </div>
              <p className="text-sm text-muted sm:text-right">{s.count ? <>{s.count} transaksi sejak {formatDate(s.since!)}<br />dari penjualan <span className="money">{formatRupiah(s.gross)}</span></> : "Tidak ada komisi terbuka"}</p>
              <div className="flex items-center gap-4 sm:justify-end">
                <span className="money text-xl font-bold">{formatRupiah(s.amount)}</span>
                <PayoutButton staffId={s.id} name={s.name} amount={s.amount} count={s.count} asOf={payroll.asOf} />
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="history" className="mt-8 rounded-lg bg-paper p-5 sm:p-6">
        <h2 id="history" className="text-xl font-bold">Riwayat pembayaran</h2>
        {payroll.history.length ? (
          <table className="mt-4 w-full text-left">
            <thead className="text-sm text-muted"><tr className="border-b"><th scope="col" className="py-2 font-medium">Tanggal</th><th scope="col" className="py-2 font-medium">Barber</th><th scope="col" className="hidden py-2 font-medium md:table-cell">Catatan</th><th scope="col" className="py-2 text-right font-medium">Jumlah</th></tr></thead>
            <tbody className="divide-y">
              {payroll.history.map((h) => (
                <tr key={h.id}>
                  <td className="py-2.5">{formatDate(h.paidAt)}</td>
                  <td className="py-2.5 font-medium">{h.staffName}<span className="block text-sm font-normal text-muted">{h.entries} transaksi</span></td>
                  <td className="hidden py-2.5 text-muted md:table-cell">{h.notes}</td>
                  <td className="money py-2.5 text-right font-semibold">{formatRupiah(h.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="mt-2 text-muted">Belum ada pembayaran komisi.</p>}
      </section>
    </>
  );
}
