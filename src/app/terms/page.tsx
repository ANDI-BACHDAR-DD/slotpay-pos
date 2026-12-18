import type { Metadata } from "next";
import Link from "next/link";
import { CONTACT_URL, LegalPage } from "@/components/legal-page";

export const metadata: Metadata = { title: "Ketentuan Layanan" };

export default function TermsPage() {
  return (
    <LegalPage title="Ketentuan Layanan" updated="18 Desember 2026">
      <section>
        <p>SlotPay POS adalah proyek portofolio, bukan layanan komersial. Dengan memakainya, kamu setuju dengan ketentuan di bawah.</p>
      </section>
      <section>
        <h2>Untuk uji coba</h2>
        <ul>
          <li>Pembayaran berjalan di sandbox Midtrans. Tidak ada transaksi atau komisi yang bernilai uang sungguhan.</li>
          <li>Jangan memakai SlotPay untuk menjalankan bisnis nyata atau menyimpan data penting.</li>
          <li>Layanan bisa berubah, berhenti, atau datanya dihapus tanpa pemberitahuan.</li>
        </ul>
      </section>
      <section>
        <h2>Pemakaian yang wajar</h2>
        <p>Jangan mencoba membobol data bisnis lain, membanjiri server dengan permintaan, atau mengisi konten yang melanggar hukum. Akun yang melakukannya bisa dihapus.</p>
      </section>
      <section>
        <h2>Tanpa jaminan</h2>
        <p>SlotPay disediakan apa adanya, tanpa jaminan apa pun. Pembuatnya tidak bertanggung jawab atas kerugian dari pemakaian aplikasi ini.</p>
      </section>
      <section>
        <h2>Data</h2>
        <p>Cara data disimpan dijelaskan di <Link href="/privacy" className="font-medium underline underline-offset-4">Kebijakan Privasi</Link>. Pertanyaan bisa dikirim lewat <a href={CONTACT_URL} target="_blank" rel="noopener noreferrer" className="font-medium underline underline-offset-4">LinkedIn</a>.</p>
      </section>
    </LegalPage>
  );
}
