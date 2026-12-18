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

## 9. Kenapa hold yang kedaluwarsa harus diubah statusnya sebelum insert?

**Petunjuk:** baca lagi `WHERE` di constraint `bookings_no_overlap`. Apakah ia melihat kolom `expires_at`?

<details><summary>Jawaban</summary>

Tidak. Constraint hanya melihat status. Booking `PENDING_PAYMENT` yang sudah lewat 15 menit tetap menahan slot di mata PostgreSQL sampai statusnya diubah. Karena itu `createBooking` memanggil `expireStaleHolds` untuk barber itu di transaksi yang sama, tepat sebelum insert. Predikat constraint tidak boleh memakai `now()` karena hasilnya harus tetap sama setiap kali diperiksa.
</details>

## 10. Kenapa webhook mengunci baris transaksi dulu?

**Petunjuk:** dua salinan notifikasi settlement tiba bersamaan. Tanpa kunci, apa yang bisa terjadi di antara "cek sudah diproses" dan "catat komisi"?

<details><summary>Jawaban</summary>

`SELECT … FOR UPDATE` membuat salinan kedua menunggu sampai transaksi pertama selesai. Setelah itu insert `webhook_events`-nya bentrok dengan indeks unik dan ia berhenti dengan jawaban `duplicate`. Indeks unik `ledger_entries.transaction_id` menjadi pengaman terakhir. Tes "lima salinan bersamaan" membuktikan hanya ada satu catatan komisi.
</details>

## 11. Untuk apa savepoint saat mengonfirmasi booking?

**Petunjuk:** pelanggan membayar tepat saat hold-nya habis, dan jam itu sudah diambil orang lain. Apa yang terjadi kalau `UPDATE bookings SET status = 'CONFIRMED'` gagal dengan 23P01 di tengah transaksi?

<details><summary>Jawaban</summary>

Tanpa savepoint, seluruh transaksi batal, termasuk pencatatan bahwa uangnya sudah masuk. Midtrans akan terus mengulang dan selalu gagal. Dengan savepoint (`tx.transaction` di dalam transaksi), hanya langkah konfirmasi yang dibatalkan. Pembayaran dan komisi tetap tercatat, dan kejadian ini ditulis di log sebagai `paid_after_slot_lost` untuk ditindaklanjuti (refund atau jadwal ulang). Kasus ini jarang karena popup Midtrans ditutup 1 menit sebelum hold habis.
</details>

## 12. Kenapa tombol simulasi tidak boleh ada di bisnis sungguhan?

**Petunjuk:** siapa yang bisa menekan tombol itu, dan apa akibatnya?

<details><summary>Jawaban</summary>

Halaman pembayaran bisa dibuka siapa saja yang punya tautannya. Kalau simulator aktif di semua bisnis, pelanggan bisa menandai booking-nya sendiri lunas tanpa membayar, dan barber mendapat komisi dari uang yang tidak pernah masuk. Karena itu `simulateSettlement` menolak jika bisnisnya bukan demo atau `MIDTRANS_IS_PRODUCTION` bernilai true.
</details>

## 13. Kenapa komisi tidak dihitung dari total struk?

**Petunjuk:** pelanggan potong rambut Rp 120.000 dan membeli pomade Rp 85.000. Apakah barber ikut berjasa menjual pomade?

<details><summary>Jawaban</summary>

Komisi adalah upah atas jasa. Produk adalah barang dagangan pemilik. Karena itu setiap pembayaran menyimpan `service_amount` di samping `gross_amount`, dan `splitRevenue` menghitung komisi dari `service_amount`. Contoh di atas: komisi 40% × 120.000 = 48.000, pemilik 157.000. Tesnya ada di `test/pos.test.ts`.
</details>

## 14. Apa itu constraint trigger yang deferrable?

**Petunjuk:** pembayaran disimpan dulu, baru baris-baris struknya. Kalau pengecekan "jumlah baris = total" dijalankan setelah baris pertama, apa hasilnya?

<details><summary>Jawaban</summary>

Pengecekan akan gagal, karena baris kedua belum masuk. `DEFERRABLE INITIALLY DEFERRED` menunda pemeriksaan sampai `COMMIT`, saat semua baris sudah ada. Kalau jumlahnya tidak cocok, seluruh transaksi dibatalkan dengan kode `23514`.
</details>

## 15. Bagaimana pembayaran komisi dicegah terjadi dua kali?

**Petunjuk:** pemilik menekan tombol dua kali dengan cepat. Lihat `markPaidOut` di `src/lib/payroll.ts`: apa yang dikunci, dan apa yang terjadi pada permintaan kedua setelah kuncinya lepas?

<details><summary>Jawaban</summary>

Permintaan pertama mengunci catatan `UNPAID` milik barber itu dengan `SELECT … FOR UPDATE`. Permintaan kedua menunggu. Setelah yang pertama commit, PostgreSQL membaca ulang baris yang ditunggu. Statusnya sudah `PAID_OUT`, jadi tidak lagi cocok dengan `WHERE payout_status = 'UNPAID'`. Permintaan kedua tidak mendapat baris apa pun dan dijawab "sudah dibayar semua". Selain itu, jumlah yang dilihat pemilik ikut dikirim. Kalau ada komisi baru masuk di antaranya, pembayaran ditolak supaya pemilik tidak membayar jumlah yang belum ia lihat.
</details>

## 16. Kalau aplikasi sudah memeriksa peran, kenapa RLS masih perlu?

**Petunjuk:** bayangkan ada bug yang membuat kasir dikira pemilik, misalnya karena salah membaca data membership. Siapa yang masih menghalangi?

<details><summary>Jawaban</summary>

Pemeriksaan di aplikasi bisa salah atau terlewat di satu endpoint. Karena penulisan katalog berjalan sebagai `slotpay_member`, kebijakan `owner_write` di PostgreSQL tetap memeriksa `is_owner(organization_id)` dari tabel membership yang sebenarnya. Tes "kasir ditolak, bahkan jika pemeriksaan peran di aplikasi dilewati" membuktikannya: insert ditolak dengan `42501`, dan update tidak menemukan baris sehingga data tidak berubah. Ini disebut pertahanan berlapis (defense in depth).
</details>

## 17. Kenapa layanan dan barber dinonaktifkan, bukan dihapus?

**Petunjuk:** apa yang terjadi pada booking bulan lalu kalau layanan yang dipesannya dihapus?

<details><summary>Jawaban</summary>

Booking, struk, dan catatan komisi lama menunjuk ke layanan dan barber lewat foreign key. Menghapusnya akan ditolak database, atau kalau dipaksa, riwayat keuangan kehilangan konteks. Dengan `is_active = false`, data itu hilang dari halaman booking dan kasir, tetapi laporan lama tetap utuh. Nama dan harga di struk juga disalin saat transaksi terjadi, jadi mengubah harga hari ini tidak mengubah struk kemarin.
</details>
