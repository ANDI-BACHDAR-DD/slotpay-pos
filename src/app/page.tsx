import Link from "next/link";
import { DemoButton } from "@/components/auth-forms";
import { LandingVisual } from "@/components/landing-visual";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { DEMO_SLUG } from "@/lib/demo/data";

const flow = [
  ["Pelanggan memilih slot", "Lewat halaman booking cabang: layanan, barber, lalu jam yang masih kosong."],
  ["Slot ditahan 15 menit", "Selama pembayaran Midtrans belum lunas, tidak ada orang lain yang bisa mengambil jam itu. Lewat 15 menit, slot dilepas lagi."],
  ["Lunas, lalu dibagi", "Webhook Midtrans mengonfirmasi booking dan mencatat bagian barber serta pemilik ke buku besar."],
];

const safeguards = [
  ["Anti double booking di database", "Constraint EXCLUDE dengan btree_gist menolak dua booking yang jamnya bertumpuk untuk barber yang sama, bahkan jika keduanya datang di milidetik yang sama."],
  ["Data tiap bisnis terpisah", "Row-level security PostgreSQL memastikan kasir hanya melihat cabangnya dan barber hanya melihat komisinya sendiri."],
  ["Uang dalam rupiah bulat", "Semua nominal disimpan sebagai bilangan bulat. Bagian barber dan pemilik selalu berjumlah persis sama dengan total transaksi."],
];

export default function HomePage() {
  return (
    <>
      <div className="on-pine bg-pine text-white">
        <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
          <Logo light />
          <nav aria-label="Utama" className="-mr-3 flex">
            <Button asChild variant="ghost" size="sm" className="text-white hover:bg-pine-soft"><a href="#tentang">Tentang</a></Button>
            <Button asChild variant="ghost" size="sm" className="text-white hover:bg-pine-soft"><Link href="/login">Masuk</Link></Button>
          </nav>
        </header>
        <section className="mx-auto max-w-6xl px-4 pt-10 pb-16 sm:px-6 sm:pt-16 sm:pb-24">
          <h1 className="max-w-3xl text-4xl leading-[1.06] font-extrabold sm:text-6xl">Satu jam, satu pelanggan, satu struk yang langsung terbagi</h1>
          <p className="mt-5 max-w-2xl text-xl text-[#c5e0d4]">SlotPay mengurus booking online, kasir, dan komisi barber untuk bisnis jasa dengan banyak cabang.</p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <DemoButton size="lg" className="bg-[#34c27f] text-pine hover:bg-[#5fd49b]" />
            <Button asChild size="lg" variant="ghost" className="border border-[#5d8f7e] text-white hover:bg-pine-soft"><Link href={`/${DEMO_SLUG}/book`}>Booking sebagai pelanggan</Link></Button>
          </div>
          <p className="mt-4 max-w-2xl text-[#c5e0d4]">Demo pemilik membuka Klasik Cut & Grooming: 2 cabang, 4 barber, dan tiga minggu transaksi. Sebagai pelanggan, kamu bisa memesan jam lalu menyelesaikan pembayaran dengan tombol simulasi.</p>
          <div className="mt-14"><LandingVisual /></div>
        </section>
      </div>

      <main>
        <section className="bg-paper">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
            <h2 className="text-3xl font-extrabold sm:text-4xl">Dari booking sampai komisi</h2>
            <ol className="mt-10 grid gap-x-10 gap-y-8 md:grid-cols-3">
              {flow.map(([title, text], i) => (
                <li key={title} className="border-t-4 border-brand pt-5">
                  <h3 className="text-xl font-bold">{i + 1}. {title}</h3>
                  <p className="mt-2 text-lg text-muted">{text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="border-y bg-mist">
          <div className="mx-auto grid max-w-6xl gap-x-16 gap-y-10 px-4 py-20 sm:px-6 lg:grid-cols-[1fr_1.5fr]">
            <h2 className="text-3xl font-extrabold sm:text-4xl">Aturan pentingnya dijaga PostgreSQL, bukan hanya kode aplikasi</h2>
            <dl className="space-y-7">
              {safeguards.map(([title, text]) => (
                <div key={title}><dt className="text-xl font-bold">{title}</dt><dd className="mt-1 text-lg text-muted">{text}</dd></div>
              ))}
            </dl>
          </div>
        </section>

        <section id="tentang" className="scroll-mt-6 bg-paper">
          <div className="mx-auto grid max-w-6xl gap-x-16 gap-y-8 px-4 py-20 sm:px-6 lg:grid-cols-[1fr_1.5fr]">
            <div>
              <h2 className="text-lg text-muted">Tentang pembuat</h2>
              <p className="mt-1 text-3xl font-extrabold sm:text-4xl">ANDI BACHDAR DD</p>
              <p className="mt-2 text-lg text-muted">Back end developer, Yogyakarta</p>
            </div>
            <div className="space-y-4 text-lg leading-relaxed">
              <p>Saya mahasiswa Magister Teknologi Informasi di Universitas Gadjah Mada. Sebelumnya saya membangun API dan basis data sebagai back end developer freelance di PT Stechoq Robotika Indonesia.</p>
              <p>SlotPay adalah proyek portofolio saya tentang konkurensi di database, pembayaran dengan webhook, dan pencatatan keuangan yang tidak bisa diubah diam-diam.</p>
              <div className="flex flex-wrap gap-3 pt-2">
                <Button asChild><a href="https://www.linkedin.com/in/andi-bachdar-dd-62084a380" target="_blank" rel="me noopener noreferrer">Profil LinkedIn</a></Button>
                <Button asChild variant="outline"><a href="https://github.com/ANDI-BACHDAR-DD" target="_blank" rel="me noopener noreferrer">Profil GitHub</a></Button>
              </div>
            </div>
          </div>
        </section>
      </main>
      <footer className="border-t bg-paper">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-6 text-muted sm:px-6">
          <p>Proyek portofolio oleh Andi Bachdar DD. Semua orang, bisnis, dan transaksi di demo fiktif.</p>
          <nav aria-label="Kebijakan" className="flex gap-5">
            <Link href="/privacy" className="underline underline-offset-4">Kebijakan Privasi</Link>
            <Link href="/terms" className="underline underline-offset-4">Ketentuan Layanan</Link>
          </nav>
        </div>
      </footer>
    </>
  );
}
