import type { Metadata } from "next";
import { CONTACT_URL, LegalPage } from "@/components/legal-page";

export const metadata: Metadata = { title: "Kebijakan Privasi" };

export default function PrivacyPage() {
  return (
    <LegalPage title="Kebijakan Privasi" updated="18 Desember 2026">
      <section>
        <p>SlotPay POS adalah proyek portofolio buatan Andi Bachdar DD. Halaman ini menjelaskan data apa yang disimpan aplikasi ini dan untuk apa.</p>
      </section>
      <section>
        <h2>Data yang disimpan</h2>
        <ul>
          <li><strong>Akun:</strong> email dan nama. Jika masuk dengan Google, SlotPay hanya menerima nama, email, dan foto profil dari Google, tanpa akses ke Gmail, Drive, atau data Google lainnya.</li>
          <li><strong>Data bisnis:</strong> cabang, layanan, barber, produk, booking, transaksi, dan komisi yang dimasukkan pemilik atau kasir.</li>
          <li><strong>Data pelanggan booking:</strong> nama, serta nomor WhatsApp atau email yang diisi saat memesan.</li>
        </ul>
      </section>
      <section>
        <h2>Pembayaran</h2>
        <p>Pembayaran memakai Midtrans dalam mode sandbox (uji coba), jadi tidak ada uang sungguhan yang berpindah. Data kartu atau rekening diisi di halaman Midtrans dan tidak pernah disimpan SlotPay. SlotPay hanya menyimpan status pembayaran, metode, dan nominalnya.</p>
      </section>
      <section>
        <h2>Tempat penyimpanan</h2>
        <p>Data disimpan di database Supabase di Singapura dan aplikasinya berjalan di Vercel. Login SlotPay memakai sistem akun yang sama dengan proyek portofolio saya yang lain, HirePulse AI, sehingga mendaftar di SlotPay juga membuat profil dasar (nama dan email) di sana.</p>
      </section>
      <section>
        <h2>Cookie</h2>
        <p>SlotPay hanya memakai cookie sesi agar kamu tetap masuk. Tidak ada cookie iklan atau pelacak pihak ketiga.</p>
      </section>
      <section>
        <h2>Penggunaan data</h2>
        <p>Data hanya dipakai untuk menjalankan fitur aplikasi: menampilkan jadwal, mencatat transaksi, dan menghitung komisi. Data tidak dijual, tidak dibagikan untuk iklan, dan tidak dipakai melatih model AI.</p>
      </section>
      <section>
        <h2>Bisnis demo</h2>
        <p>Bisnis demo Klasik Cut & Grooming dipakai bersama semua pengunjung dan bisa dikembalikan ke kondisi awal kapan saja. Jangan isi data pribadi sungguhan di sana.</p>
      </section>
      <section>
        <h2>Menghapus data</h2>
        <p>Untuk menghapus akun dan data kamu, hubungi saya lewat <a href={CONTACT_URL} target="_blank" rel="noopener noreferrer" className="font-medium underline underline-offset-4">LinkedIn</a>. Permintaan diproses paling lambat 14 hari.</p>
      </section>
    </LegalPage>
  );
}
