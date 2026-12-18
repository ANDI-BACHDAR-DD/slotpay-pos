# SlotPay POS

Booking online, kasir, dan pembagian komisi untuk bisnis jasa dengan banyak cabang, seperti barbershop, klinik, atau studio. Proyek portofolio back end oleh **Andi Bachdar DD**.

Inti proyek ini ada di database. PostgreSQL sendiri yang menolak dua booking bertumpuk untuk barber yang sama, memisahkan data tiap bisnis, dan menjaga buku besar komisi agar tidak bisa diubah diam-diam.

**Live:** https://slotpay-pos.vercel.app

**Status:** keempat fase selesai.

| Fase | Isi |
| --- | --- |
| 1 | Skema dengan `btree_gist`, RLS, login, dashboard ringkasan, demo 1 klik |
| 2 | Halaman booking publik, Midtrans Snap (sandbox), webhook idempoten, simulator pembayaran demo |
| 3 | Terminal kasir dengan walk-in dan produk tambahan, buku besar komisi, pembayaran komisi |
| 4 | Pengaturan cabang, layanan, barber, produk, dan nama bisnis; login Google (opsional) |

## Coba demo

**Sebagai pelanggan:** buka `/klasik-cut/book`, pilih cabang, layanan, barber, dan jam, lalu isi nama dan WhatsApp. Slot ditahan 15 menit. Di halaman berikutnya, bayar lewat sandbox Midtrans (QRIS atau Virtual Account) atau tekan **Simulasikan pembayaran lunas**.

**Sebagai pemilik:** buka halaman depan lalu tekan **Coba demo tanpa daftar**. Dari situ:

- **Kasir** (`/dashboard/pos`): tandai booking hari ini selesai, atau layani pelanggan yang datang langsung. Pilih barber yang kosong, layanan, dan produk tambahan, lalu terima tunai atau buat QRIS.
- **Komisi** (`/dashboard/payroll`): lihat komisi yang belum dibayar per barber, lalu tandai dibayar. Semua catatannya dikelompokkan dalam satu bukti pembayaran.
- **Pengaturan** (`/dashboard/settings`): ubah cabang, layanan, barber, dan produk. Perubahannya langsung terlihat di halaman booking dan kasir.

Semua yang diubah pengunjung bisa dikembalikan dengan tombol **Kembalikan data demo**. Kamu masuk sebagai pemilik *Klasik Cut & Grooming Barbershop*: 2 cabang (Jakarta Selatan dan Yogyakarta), 4 barber, 6 layanan, jadwal hari ini, tiga minggu transaksi, dan komisi yang belum dibayar. Datanya dibuat ulang mengikuti tanggal hari ini.

## Teknologi

| Bagian | Pilihan |
| --- | --- |
| Web | Next.js 16 (App Router), React 19, TypeScript strict, Tailwind CSS 4, komponen Radix |
| Database | PostgreSQL 17 di Supabase, `btree_gist`, row-level security, Drizzle ORM |
| Login | Supabase Auth (email, Google opsional) |
| Tes | Vitest terhadap PostgreSQL sungguhan, GitHub Actions |
| Hosting | Vercel (region Singapura) |

## Arsitektur

```mermaid
flowchart LR
  Browser -->|cookie sesi| Next[Next.js di Vercel]
  Next -->|getClaims, cek tanda tangan JWT| Auth[Supabase Auth]
  Next -->|role slotpay_app lewat pooler| PG[(PostgreSQL)]
  subgraph PG [PostgreSQL]
    direction TB
    App[slotpay_app<br/>server] -->|SET LOCAL ROLE| Member[slotpay_member<br/>dibatasi RLS]
    Member --> Tables[slotpay.*]
    App --> Tables
  end
```

Setiap query untuk orang yang sedang login berjalan di dalam transaksi yang memanggil `set_config('app.user_id', …)` lalu `SET LOCAL ROLE slotpay_member`. Kebijakan RLS membaca `app.user_id`, jadi query yang lupa menyaring `organization_id` pun tetap tidak bisa membaca bisnis lain. Role `anon` dan `authenticated` milik Supabase tidak diberi akses apa pun ke skema ini.

## Alur pembayaran

```mermaid
sequenceDiagram
  actor P as Pelanggan
  participant W as Next.js
  participant DB as PostgreSQL
  participant M as Midtrans
  P->>W: POST /api/public/{slug}/bookings
  W->>DB: BEGIN, expire hold lama barber ini, INSERT booking PENDING_PAYMENT (+15 menit) dan transaksi
  alt jam bertumpuk
    DB-->>W: 23P01 bookings_no_overlap
    W-->>P: 409 SLOT_TAKEN, pilih jam lain
  else slot kosong
    DB-->>W: COMMIT
    W->>M: Snap transactions (order_id, gross_amount, expiry 14 menit)
    M-->>W: token
    W-->>P: 201, halaman pembayaran
    P->>M: bayar QRIS / VA di popup Snap
    M->>W: POST /api/webhooks/midtrans (signature_key)
    W->>W: cek SHA512(order_id + status_code + gross_amount + Signature Secret Key)
    W->>DB: BEGIN, kunci transaksi FOR UPDATE, INSERT webhook_events
    alt sudah pernah diproses
      DB-->>W: konflik unik, jawab 200 duplicate
    else baru
      W->>DB: transaksi SETTLEMENT, booking CONFIRMED, INSERT ledger_entries, COMMIT
    end
    W-->>M: 200
  end
```

Hal yang sering ditanyakan:

- **Kapan slot dilepas?** Hold yang lewat 15 menit diubah menjadi `EXPIRED` setiap kali jadwal barber itu dibaca atau dipesan, di dalam transaksi yang sama dengan insert. Cron harian di `/api/cron/expire-holds` hanya merapikan sisanya. Popup Midtrans diberi batas 14 menit, jadi pelanggan tidak bisa membayar slot yang sudah dilepas.
- **Kalau Midtrans sedang gangguan?** Booking tetap tersimpan dan slot tetap ditahan. Halaman pembayaran meminta token lagi saat tombol Bayar ditekan.
- **Kalau notifikasi datang dua kali bersamaan?** Baris transaksi dikunci `FOR UPDATE`, jadi salinan kedua menunggu, lalu ditolak oleh indeks unik `webhook_events`. Tesnya mengirim 5 salinan serentak dan memastikan hanya ada 1 catatan komisi.
- **Simulator pembayaran.** Tombol ini membuat notifikasi seperti dari Midtrans, menandatanganinya dengan server key, lalu memprosesnya lewat fungsi webhook yang sama, termasuk pengecekan tanda tangan. Tombol ini hanya hidup untuk bisnis demo dan hanya di sandbox, karena di bisnis sungguhan ia sama saja dengan menandai booking sendiri lunas.

## Kasir dan komisi

- **Walk-in memakai constraint yang sama.** Booking walk-in dimulai menit ini dengan durasi layanannya. Kalau barber sedang melayani atau punya booking online yang beririsan, PostgreSQL menolaknya dengan 23P01 dan kasir diminta memilih barber lain.
- **Komisi hanya dari jasa.** Satu pembayaran bisa berisi layanan dan produk. Kolom `transactions.service_amount` menyimpan porsi layanan, dan komisi dihitung dari porsi itu. Hasil penjualan produk seluruhnya untuk pemilik.
- **Struk harus berjumlah benar.** `transaction_items` menyimpan nama dan harga saat transaksi terjadi. Trigger `check_receipt` (deferrable, diperiksa saat commit) menolak struk yang totalnya tidak sama dengan pembayarannya.
- **Bayar komisi tepat sekali.** Tombol "Tandai dibayar" mengirim waktu halaman dibuka dan jumlah yang dilihat pemilik. Server mengunci catatan `UNPAID` sampai waktu itu dengan `FOR UPDATE`. Kalau jumlahnya berbeda, tidak ada yang dibayar. Klik ganda atau dua pemilik bersamaan hanya menghasilkan satu `payout_batches`.

## Pengaturan katalog

Penulisan katalog berjalan sebagai `slotpay_member`, jadi kebijakan RLS `owner_write` yang memutuskan boleh tidaknya, bukan hanya kode aplikasi. Tes `test/catalog.test.ts` memalsukan konteks kasir yang mengaku pemilik: database tetap menolak (insert `42501`, update tidak menemukan baris).

Layanan, barber, dan produk tidak pernah dihapus, hanya dinonaktifkan, karena booking dan struk lama masih menunjuk ke sana. Barber yang masih punya booking mendatang tidak bisa dinonaktifkan atau dipindah cabang sampai booking itu selesai.

## Model data

```mermaid
erDiagram
  organizations ||--o{ branches : punya
  organizations ||--o{ organization_members : "pemilik dan kasir"
  organizations ||--o{ services : menjual
  branches ||--o{ staff_members : "tempat kerja"
  staff_members ||--o{ bookings : melayani
  services ||--o{ bookings : dipesan
  bookings ||--o| transactions : dibayar
  transactions ||--o| ledger_entries : dibagi
  transactions ||--|{ transaction_items : "baris struk"
  products ||--o{ transaction_items : dijual
  staff_members ||--o{ payout_batches : menerima
  payout_batches ||--o{ ledger_entries : melunasi
```

## Aturan yang dijaga database

**Anti double booking.** Tabel `bookings` punya constraint:

```sql
constraint bookings_no_overlap exclude using gist (staff_id with =, tstzrange(start_time, end_time) with &&)
  where (status in ('PENDING_PAYMENT', 'CONFIRMED', 'COMPLETED'))
```

Dua booking untuk barber yang sama dengan rentang waktu bertumpuk ditolak dengan kode `23P01`, termasuk jika keduanya datang di milidetik yang sama. Rentang `[mulai, selesai)` membuat 10.00–10.30 dan 10.30–11.00 boleh bersebelahan. Booking yang dibatalkan atau kedaluwarsa tidak lagi menahan slot. Tesnya mengirim 10 insert serentak untuk slot yang sama dan memastikan tepat satu berhasil.

**Data tidak bisa tercampur antarbisnis.** Foreign key memakai pasangan `(id, organization_id)`, jadi booking tidak mungkin menunjuk layanan milik bisnis lain.

**Uang dalam rupiah bulat.** Semua nominal `bigint`. Komisi barber dihitung `(harga × persen + 50) / 100` dengan BigInt, dan sisanya bagian pemilik, sehingga keduanya selalu berjumlah sama dengan total. Constraint `owner_amount + staff_amount = gross_amount` memeriksanya sekali lagi.

**Buku besar append-only.** Trigger `guard_ledger` menolak perubahan apa pun pada catatan komisi kecuali dari `UNPAID` ke `PAID_OUT`. Menghapus hanya boleh untuk bisnis demo.

**Webhook idempoten.** `webhook_events` unik pada `(provider, external_transaction_id, transaction_status)`. Midtrans mengirim notifikasi yang sama berulang kali, dan untuk satu transaksi mengirim `pending` lalu `settlement`. Kuncinya menyertakan status supaya ulangan ditolak, tetapi status berikutnya tetap diproses.

## Perbedaan dari PRD

- **Tanpa `SUPABASE_SERVICE_ROLE_KEY`.** Kunci itu melewati semua RLS. Server memakai role `slotpay_app` yang hak aksesnya ditulis di migrasi, misalnya hanya boleh mengubah kolom `payout_status` di buku besar.
- **Kunci idempoten webhook menyertakan status**, alasannya di atas.
- **Tanpa trigger di `auth.users` untuk pendaftaran.** Supabase Auth proyek ini dipakai bersama aplikasi lain, jadi profil, bisnis, dan cabang pertama dibuat oleh `slotpay_private.ensure_account()` saat dashboard pertama kali dibuka.
- **Next.js 16**, versi stabil terbaru yang memenuhi syarat "15+".
- **Slot diperbarui dengan polling** (TanStack Query, tiap 15 detik), bukan Supabase Realtime. Realtime membutuhkan tabel booking terbuka untuk role browser, padahal skema ini sengaja tidak memberi akses apa pun ke `anon`. Tabrakan tetap mustahil karena constraint, dan jawaban 409 langsung memuat ulang daftar slot.

## Environment variables

| Nama | Wajib | Keterangan |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | ya | Proyek Supabase (kunci publishable) |
| `DATABASE_URL` | ya | Role `slotpay_app` lewat transaction pooler (port 6543) |
| `DEMO_PASSWORD` | untuk demo | Kata sandi `demo@slotpay.id` |
| `MIDTRANS_SERVER_KEY`, `NEXT_PUBLIC_MIDTRANS_CLIENT_KEY` | untuk bayar online | Dari Midtrans Dashboard > Settings > Access Keys (sandbox) |
| `MIDTRANS_SIGNATURE_KEY` | untuk bayar online | Signature Secret Key, dipakai memeriksa `signature_key` notifikasi. Sejak 28 Oktober 2026 Midtrans memisahkannya dari Server Key. Jika kosong, Server Key yang dipakai |
| `MIDTRANS_IS_PRODUCTION` | tidak | `false` (bawaan) untuk sandbox |
| `CRON_SECRET` | tidak | Dikirim Vercel ke cron pembersih hold |
| `APP_URL` | tidak | Alamat publik. Di Vercel, domain produksi dipakai jika kosong |
| `NEXT_PUBLIC_GOOGLE_LOGIN` | tidak | `true` untuk menampilkan tombol login Google, setelah provider Google aktif di Supabase |

Di Midtrans Dashboard, isi **Payment Notification URL** dengan `https://<domain>/api/webhooks/midtrans`.

## Login Google (opsional)

Tombolnya sudah ada di halaman masuk dan daftar, tetapi tersembunyi sampai `NEXT_PUBLIC_GOOGLE_LOGIN=true`.

1. Google Cloud Console > APIs & Services > Credentials > **Create OAuth client ID** (Web application).
2. Authorized redirect URI: `https://<ref proyek>.supabase.co/auth/v1/callback`.
3. Supabase > Authentication > Sign In / Providers > **Google**: aktifkan, isi Client ID dan Client Secret.
4. Pastikan `https://<domain>/auth/callback` ada di Redirect URLs Supabase.
5. Isi `NEXT_PUBLIC_GOOGLE_LOGIN=true` di Vercel, lalu redeploy.

Pengguna Google baru mendapat bisnis bernama "Bisnis <nama>" dan bisa menggantinya di Pengaturan.

## Menjalankan secara lokal

```bash
npm install
cp .env.example .env.local   # isi nilainya
# Terapkan supabase/migrations/*.sql berurutan, lalu supabase/demo.sql
npm run dev
```

Tes membutuhkan PostgreSQL 16 atau lebih baru dengan ekstensi `btree_gist` (sudah ada di image Docker `postgres`):

```bash
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/slotpay_test npm test
```

Tes membuat ulang database `slotpay_test` dari migrasi yang sama dengan produksi, jadi yang diuji adalah constraint dan kebijakan RLS yang sesungguhnya.

## Struktur

```
supabase/migrations/  skema, trigger buku besar, role dan RLS, pembuatan akun
src/lib/db/           koneksi (asServer, asUser) dan skema Drizzle
src/lib/money.ts      pembagian komisi dalam rupiah bulat
src/lib/demo/         generator data demo dan reset
src/lib/booking/      mesin slot, validasi, booking publik
src/lib/payments.ts   webhook Midtrans dan simulator demo
src/lib/sales.ts      mencatat pembayaran, baris struk, dan komisi (dipakai booking, webhook, kasir)
src/lib/pos.ts        terminal kasir: walk-in, selesai, batal
src/lib/payroll.ts    rekap dan pembayaran komisi
src/lib/catalog.ts    pengaturan cabang, layanan, barber, produk
src/app/[orgSlug]/book/  wizard booking dan halaman pembayaran
src/app/dashboard/    ringkasan, kasir (pos), komisi (payroll), pengaturan (settings)
test/                 tes terhadap PostgreSQL
```
