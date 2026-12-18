import { splitRevenue, formatRupiah } from "@/lib/money";

const slots = ["10.00", "10.30", "11.00", "11.30", "12.00", "12.30"];
const split = splitRevenue({ grossAmount: 120_000, servicePrice: 120_000, commissionPercent: 40 });

/** The two promises of the product, drawn with real numbers: one slot cannot be sold twice, and every rupiah is split. */
export function LandingVisual() {
  return (
    <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
      <figure className="rounded-xl bg-paper p-5 text-ink shadow-[0_24px_60px_-30px_rgb(0_0_0/0.6)] sm:p-6">
        <figcaption className="flex items-baseline justify-between gap-4">
          <span className="font-bold">Rizky Pratama · Sabtu</span>
          <span className="text-sm text-muted">Cabang Jakarta Selatan</span>
        </figcaption>
        <ol className="mt-4 grid grid-cols-6 gap-1.5" aria-label="Slot 30 menit">
          {slots.map((slot, i) => (
            <li key={slot} className="text-center">
              <span className="text-xs text-muted tabular-nums">{slot}</span>
              <span className={`mt-1 block h-14 rounded-md ${i === 1 || i === 2 ? "border-l-4 border-pass bg-pass-soft" : i === 4 ? "hold-stripes border-l-4 border-wait bg-wait-soft" : "bg-mist"}`} />
            </li>
          ))}
        </ol>
        <div className="mt-4 space-y-2 text-sm">
          <p className="flex gap-3 rounded-md bg-pass-soft px-3 py-2 text-pass"><span className="font-bold">Dipesan</span><span className="text-ink">Budi, Potong + Cuci + Styling, 10.30–11.30, lunas lewat QRIS</span></p>
          <p className="flex gap-3 rounded-md bg-wait-soft px-3 py-2 text-wait"><span className="font-bold">Ditahan</span><span className="text-ink">12.00 menunggu pembayaran. Kalau tidak lunas dalam 15 menit, slot dilepas lagi.</span></p>
          <p className="flex gap-3 rounded-md bg-fail-soft px-3 py-2 text-fail"><span className="font-bold">Ditolak</span><span className="text-ink">Sari mencoba 11.00 di detik yang sama. Database menolaknya, jadi slot tidak pernah terjual dua kali.</span></p>
        </div>
      </figure>

      <figure className="rounded-xl bg-paper p-5 text-ink shadow-[0_24px_60px_-30px_rgb(0_0_0/0.6)] sm:p-6">
        <figcaption className="font-bold">Struk KC-20261219-4F2A</figcaption>
        <dl className="money mt-4 space-y-2">
          <div className="flex justify-between border-b pb-2"><dt>Potong + Cuci + Styling</dt><dd className="font-semibold">{formatRupiah(split.grossAmount)}</dd></div>
          <div className="flex justify-between text-muted"><dt>Komisi barber, {split.commissionPercent}%</dt><dd>{formatRupiah(split.staffAmount)}</dd></div>
          <div className="flex justify-between text-muted"><dt>Bagian pemilik</dt><dd>{formatRupiah(split.ownerAmount)}</dd></div>
        </dl>
        <div className="mt-4 flex h-3 overflow-hidden rounded-full" aria-hidden>
          <span className="bg-brand" style={{ width: `${split.commissionPercent}%` }} />
          <span className="flex-1 bg-pine" />
        </div>
        <p className="mt-4 text-sm text-muted">Dicatat ke buku besar saat pembayaran lunas. Catatannya tidak bisa diubah, hanya ditandai sudah dibayarkan.</p>
      </figure>
    </div>
  );
}
