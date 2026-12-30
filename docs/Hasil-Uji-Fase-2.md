# Hasil Uji Fase 2 Absenta

Baseline Fase 1 adalah `5a51de6`. Semua pengujian berjalan lokal. Database uji memakai akun `@example.test`. Jumlah email terkirim adalah 0.

## Implementasi

- **Ajukan cuti** mendukung Cuti Tahunan sehari penuh atau setengah hari dengan sesi pagi dan siang. RPC menghitung hari kerja, reservasi dan estimasi per tahun, serta bentrok se-unit. Lampiran PDF, JPG, atau PNG dibatasi hingga 5 MiB. HR dan GM langsung tercatat disetujui melalui transaksi persetujuan dan pemotongan saldo.
- **Cuti saya** menampilkan pengajuan milik pengguna, linimasa persetujuan, dan unduhan lampiran. Edit pengajuan menunggu mempertahankan penugasan dan mode persetujuan awal, memulai ulang keputusan dengan ID persetujuan baru, dan mencatat keputusan sebelumnya di audit. Permohonan pembatalan pengajuan disetujui tetap muncul di kalender sampai HR menyetujuinya.
- **Riwayat saldo** menampilkan Kuota, Terpakai, Menunggu, Sisa tersedia, serta mutasi dengan filter tahun. Saldo tersedia dihitung dari saldo akhir ledger dikurangi reservasi pengajuan menunggu tahun tersebut.
- **Kalender** menerima nomor revisi lewat Realtime dan memuat ulang proyeksi tanggal, durasi, status, nama, serta unit. Perubahan alasan dan lampiran berada dalam data pengajuan dengan RLS yang terpisah. [Supabase Postgres Changes](https://supabase.com/docs/guides/realtime/postgres-changes)
- **Storage** menggunakan bucket privat `leave-attachments`, dengan akses baca untuk pemilik atau peran yang berhak membaca pengajuannya. Pembatasan tipe dan ukuran terpasang di konfigurasi bucket, sementara formulir juga memeriksa awalan isi file. [Supabase Storage Access Control](https://supabase.com/docs/guides/storage/security/access-control)

## Hasil verifikasi

| Pemeriksaan | Hasil |
|---|---|
| `npm run typecheck` dan `npm run build` | Lulus |
| `npm test` | 24 uji Vitest lulus, termasuk 6 uji baru Fase 2 |
| `cargo +stable-x86_64-pc-windows-gnu check --locked --manifest-path src-tauri/Cargo.toml` | Lulus dengan cache `E:\BuildCache\absenta-target` dan toolchain GNU yang digunakan proyek |
| `npm run test:sql` pada PGlite 0.5.17 | 17 kelompok lulus, PostgreSQL 18.7 WASM |
| `npm run test:sql` pada PostgreSQL native | 19 kelompok lulus, PostgreSQL 18.4 Windows. Termasuk persetujuan simultan dan pembacaan stream `pgoutput` |
| Playwright Fase 2 | Empat kombinasi lulus pada desktop 1440×900 dan Android 390×844, tema Terang dan Gelap. Lima layar per kombinasi lolos axe WCAG AA dengan 0 temuan dan 0 gulir horizontal. |
| Playwright regresi Fase 1 | T-01, T-02, dan T-03 lulus pada empat kombinasi viewport dan tema dengan mock HTTP. Pemeriksaan axe dan lebar halaman lulus. |

### Cakupan skenario

| Skenario | SQL dan hasil yang diperiksa |
|---|---|
| T-04 | Tiga hari kerja melewati akhir pekan dan libur, kedua sesi setengah hari, pengajuan dengan dan tanpa lampiran, info bentrok, serta penolakan tanggal lampau, terbalik, libur, alasan kosong, file yang belum tersimpan, dan saldo kurang. HR/GM langsung approved dengan satu mutasi `−0,5` dan `info_notice` per pengajuan satu tahun. |
| T-05 | `fn_update_leave` khusus pemilik, validasi status dan versi edit, reset keputusan, ID persetujuan lama ditolak, pembatalan pending melepas reservasi, serta pembatalan approved mengembalikan saldo 12 hari dan menghasilkan tepat satu refund `+0,5`. |
| T-06 | Saldo ledger sama dengan jumlah delta, ledger menolak perubahan langsung, saldo tersedia sesuai reservasi per tahun, pemakaian lintas tahun, dan penyesuaian HR `+1` serta `−0,5` dengan keterangan. |
| T-07 | Filter `Semua`, `Unit saya`, `Cuti saya`, hari libur, status kalender, akses akun nonaktif, dan batas kolom. Akun staf lain menerima 0 baris untuk pengajuan dan file yang diuji. Pengguna anon ditolak untuk tabel privat dan RPC kalender. Native `pgoutput` menerbitkan perubahan revisi saat kirim, edit, dan batal. Tidak ada alasan atau path lampiran di frame tersebut. |

## Bukti pembersihan fixture SQL

Runner menjalankan `SELECT count(*)::int` pada setiap tabel setelah pembersihan dalam database uji terisolasi. Setelah query, cluster native dihentikan dan direktori temporer dihapus. PGlite menutup database in-memory.

| Tabel | PostgreSQL 18.4 | PGlite |
|---|---:|---:|
| `public.public_otp_codes` | 0 | 0 |
| `public.device_tokens` | 0 | 0 |
| `public.notifications` | 0 | 0 |
| `public.audit_logs` | 0 | 0 |
| `public.leave_balance_ledger` | 0 | 0 |
| `public.leave_approvals` | 0 | 0 |
| `public.leave_requests` | 0 | 0 |
| `public.approver_delegations` | 0 | 0 |
| `public.holidays` | 0 | 0 |
| `public.employees` | 0 | 0 |
| `public.business_units` | 0 | 0 |
| `public.job_titles` | 0 | 0 |
| `auth.users` | 0 | 0 |
| `auth.sessions` | 0 | 0 |
| `storage.objects` | 0 | 0 |

## Tangkapan layar

Playwright membuka dua konteks browser terpisah dan memeriksa pembaruan kalender ketika pengajuan dikirim, diubah, disetujui, dan dibatalkan. Pengujian memutus koneksi konteks pengamat, memastikan banner muncul sementara agenda sebelumnya tetap tersedia, lalu menekan Muat ulang dan memeriksa agenda terbaru. Setelah setiap kombinasi, fixture pengajuan dan lampiran mock dibersihkan dengan hitungan 0.

Direktori bukti `C:\Users\atrione\OpenBot\Shared\Absenta\screenshots\fase-2\`. Nama file memakai pola `f2-{desktop|android}-{layar}-{light|dark}.png`. Setiap layar memiliki empat kombinasi ukuran dan tema.

| Layar | Bagian nama file |
|---|---|
| Kalender dan agenda | `kalender` |
| Form pengajuan lintas tahun | `pengajuan` |
| Detail dan linimasa pengajuan | `detail` |
| Ringkasan saldo dan tabel mutasi | `saldo` |
| Banner setelah koneksi Realtime putus | `koneksi-terputus` |

## Status integrasi

Migrasi `0003_absenta_leave_calendar.sql` tersedia di repo lokal. Penerapan Supabase 5 dan verifikasi layanan Storage serta Realtime di proyek tersebut menunggu Cloud Opustine. Uji browser memakai Supabase HTTP dan WebSocket mock. Uji SQL memeriksa policy pada skema Storage fixture. Pemeriksaan Android dilakukan pada viewport emulasi Chromium, sedangkan pemeriksaan Windows native mencakup kompilasi `cargo check`. APK dan installer tidak dibuat untuk sesi ini.
