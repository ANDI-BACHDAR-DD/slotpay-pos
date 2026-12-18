# Catatan belajar SlotPay POS

Pertanyaan yang mungkin muncul saat wawancara, dengan petunjuk dulu dan jawabannya di bawah. Coba jawab sendiri sebelum membuka jawabannya.

## 1. Kenapa double booking dicegah di database, bukan di kode?

**Petunjuk:** bayangkan dua pelanggan menekan "Bayar" untuk jam yang sama pada waktu yang sama. Apa yang terjadi kalau kode memeriksa dulu (`select`) lalu menyimpan (`insert`)?

<details><summary>Jawaban</summary>

Pemeriksaan lalu penyimpanan adalah dua langkah. Di antara keduanya, permintaan lain bisa lolos pemeriksaan yang sama, dan keduanya tersimpan. Ini disebut race condition. Constraint `EXCLUDE USING gist` diperiksa PostgreSQL saat menyimpan, dengan kunci internal, sehingga hanya satu yang berhasil. Yang lain mendapat error `23P01` dan aplikasi cukup menjawab "slot sudah diambil". Tes `dari 10 permintaan serentak … tepat satu berhasil` membuktikannya.
</details>

## 2. Kenapa butuh ekstensi `btree_gist`?

**Petunjuk:** constraint itu membandingkan dua hal sekaligus: `staff_id` dengan `=` dan rentang waktu dengan `&&`. Indeks jenis apa yang paham operator `&&` untuk rentang? Apakah indeks itu paham `=` untuk uuid?

<details><summary>Jawaban</summary>

Constraint EXCLUDE butuh satu indeks yang mendukung semua operatornya. Indeks GiST paham `&&` (tumpang tindih) untuk `tstzrange`, tetapi bawaannya tidak paham `=` untuk tipe biasa seperti uuid. `btree_gist` menambahkan dukungan itu, sehingga `staff_id WITH =` dan `tstzrange(...) WITH &&` bisa berada dalam satu constraint.
</details>

## 3. Kenapa 10.00–10.30 dan 10.30–11.00 tidak dianggap bertumpuk?

**Petunjuk:** lihat bentuk rentang bawaan `tstzrange(a, b)`. Apakah ujung kanannya termasuk?

<details><summary>Jawaban</summary>

Bawaannya `[a, b)`: awal termasuk, akhir tidak. Jadi 10.30 milik booking kedua saja, dan dua booking yang bersambung tidak beririsan.
</details>

## 4. Kenapa booking yang belum dibayar ikut menahan slot?

**Petunjuk:** apa yang terjadi kalau slot baru ditahan setelah pembayaran berhasil, sementara dua orang sedang membayar?

<details><summary>Jawaban</summary>

Dua orang bisa sama-sama membayar untuk jam yang sama, lalu salah satunya harus direfund. Karena itu `PENDING_PAYMENT` termasuk status yang menahan slot, dengan `expires_at` 15 menit. Setelah lewat, booking diubah menjadi `EXPIRED` dan tidak lagi masuk ke `WHERE` constraint, sehingga slotnya terbuka lagi.
</details>

## 5. Kenapa uang disimpan sebagai `bigint`, bukan `numeric` atau `float`?

**Petunjuk:** coba `0.1 + 0.2` di JavaScript. Lalu pikirkan: apakah rupiah punya sen?

<details><summary>Jawaban</summary>

Float tidak bisa menyimpan semua pecahan desimal dengan tepat, jadi jumlahnya bisa meleset. Rupiah tidak memakai sen, jadi bilangan bulat sudah cukup dan selalu tepat. Saat membagi komisi, hasil bagi dibulatkan sekali, lalu bagian pemilik dihitung sebagai sisa (`total - komisi`). Dengan begitu jumlah keduanya pasti sama dengan total.
</details>

## 6. Kenapa tidak memakai service role key dari Supabase?

**Petunjuk:** apa yang bisa dilakukan seseorang yang mendapat kunci itu? Bandingkan dengan role `slotpay_app`.

<details><summary>Jawaban</summary>

Service role key melewati semua RLS dan bisa melakukan apa saja di semua tabel, termasuk milik aplikasi lain di proyek yang sama. Role `slotpay_app` hanya punya hak yang ditulis di `0003_security.sql`: misalnya di buku besar hanya boleh `insert` dan mengubah kolom `payout_status`. Kalau kata sandinya bocor, kerusakannya terbatas.
</details>

## 7. Bagaimana kasir hanya melihat cabangnya sendiri?

**Petunjuk:** buka kebijakan `branch_read` di tabel `bookings` dan fungsi `can_see_branch`.

<details><summary>Jawaban</summary>

Server menjalankan query sebagai `slotpay_member` setelah mengisi `app.user_id`. Kebijakan `branch_read` memanggil `can_see_branch(organization_id, branch_id)`, yang bernilai benar untuk pemilik atau kasir yang `branch_id`-nya sama. Fungsi itu `SECURITY DEFINER` supaya bisa membaca `organization_members` tanpa memicu kebijakan tabel itu sendiri secara berulang.
</details>

## 8. Kenapa kunci idempoten webhook memakai status juga?

**Petunjuk:** Midtrans mengirim berapa notifikasi untuk satu pembayaran QRIS yang berhasil?

<details><summary>Jawaban</summary>

Biasanya dua: `pending` saat QR dibuat, lalu `settlement` saat dibayar. Keduanya punya `transaction_id` yang sama. Kalau kuncinya hanya `transaction_id`, notifikasi `settlement` akan dianggap duplikat dan booking tidak pernah terkonfirmasi. Dengan `(transaction_id, status)`, ulangan dari status yang sama ditolak tetapi status berikutnya tetap diproses.
</details>
