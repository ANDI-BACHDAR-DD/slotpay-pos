# SlotPay POS

Booking online, kasir, dan pembagian komisi untuk bisnis jasa dengan banyak cabang, seperti barbershop, klinik, atau studio. Proyek portofolio back end oleh **Andi Bachdar DD**.

Inti proyek ini ada di database. PostgreSQL sendiri yang menolak dua booking bertumpuk untuk barber yang sama, memisahkan data tiap bisnis, dan menjaga buku besar komisi agar tidak bisa diubah diam-diam.

**Status:** Fase 1 selesai (skema, keamanan, login, dashboard ringkasan, demo 1 klik). Fase 2 (halaman booking publik dan Midtrans) sedang dikerjakan.

## Coba demo

Buka halaman depan lalu tekan **Coba demo tanpa daftar**. Kamu masuk sebagai pemilik *Klasik Cut & Grooming Barbershop*: 2 cabang (Jakarta Selatan dan Yogyakarta), 4 barber, 6 layanan, jadwal hari ini, tiga minggu transaksi, dan komisi yang belum dibayar. Datanya dibuat ulang mengikuti tanggal hari ini.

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
src/app/dashboard/    ringkasan: jadwal per barber, penjualan, komisi belum dibayar
test/                 tes terhadap PostgreSQL
```
