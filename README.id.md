# Absenta

Absenta adalah aplikasi cuti tahunan untuk Windows dan Android. Aplikasi mendukung cek saldo publik, login karyawan, Profil, dan Pengaturan. Setelah masuk, karyawan dapat mengajukan cuti sehari penuh atau setengah hari, mengubah atau membatalkan pengajuan yang memenuhi syarat, melihat buku besar saldo, dan memantau cuti serta hari libur di kalender.

Fase 3 menambahkan antrean dan keputusan peninjau, master serta pengelolaan saldo HR, delegasi, ambil alih darurat, ringkasan cuti GM, dan laporan HR. Periode laporan memakai tanggal mulai cuti dan menjumlahkan hari kerja yang tersimpan pada pengajuan hasil filter. Unduh Excel atau PDF dari pratinjau. Tauri membuka pemilih file native dan browser memakai unduhan bawaan. Data karyawan yang ditambahkan HR perlu ditautkan ke Supabase Auth oleh administrator sebelum karyawan bisa masuk.

Migrasi `0006_absenta_super_admin.sql` memberi Admin Aplikasi Utama yang aktif akses ke data master, pembatalan, pencatatan dan saldo cuti, laporan, serta pengaturan aplikasi. Administrator database tepercaya atau `service_role` menetapkan `employees.is_super_admin`. Peran, jabatan, bisnis unit, dan jalur persetujuan cuti reguler tetap mengikuti data kepegawaian. Aplikasi membaca flag akun yang sedang masuk melalui `fn_my_super_admin()`. Query API karyawan menyebut kolom secara eksplisit. ID karyawan bebas memakai format unik seperti `KON-001` atau `OPS-001`.

Migrasi `0009_flexible_approver_routing.sql` mendukung penunjukan PM unit bisnis dari akun `pm`, `hr`, atau `gm`, Atasan Fungsional Default per jabatan (`am` atau `pm`, misalnya Marketing Manager), deduplikasi otomatis rantai persetujuan agar satu orang cukup menyetujui satu kali per pengajuan, serta label jabatan dinamis di linimasa persetujuan dan bukti cuti PDF.

Rilis `0.1.7` menambahkan cache profil lokal 30 hari (`absenta.account-cache.v1`) agar sesi langsung pulih tanpa meminta login ulang saat aplikasi ditutup dan dibuka lagi, penyegaran token otomatis sebelum logout saat token akses kedaluwarsa, ketahanan terhadap gangguan jaringan sesaat, serta perbaikan relasi `employees_job_title_id_fkey` saat memuat profil.

Rilis `0.1.8` (dengan migrasi `0010_clear_read_notifications.sql`) menambahkan deep-link klik/tap penuh untuk notifikasi pembaruan (`#/pengaturan`) dan pengumuman libur (`#/beranda`) di Pusat Notifikasi, Push Android, dan Toast Windows, deduplikasi badge notifikasi pembaruan, tombol Hapus yang dibaca, banner status offline halus, perluasan pencarian karyawan HR (jabatan, bisnis unit, peran), serta perbaikan typo teks loading.

Rilis `0.1.9` memperbaiki error penguncian System Tray saat auto-update Windows (`set_allow_close`), mengalihkan unduh lampiran di Cuti saya ke native file picker Android/Windows (`downloadBlob`), menambahkan sinkronisasi realtime `DELETE` untuk Pusat Notifikasi, menambahkan cek pembaruan berkala tiap 6 jam dan saat kembali online, menambahkan filter status di Cuti saya, pencarian cepat di Antrean persetujuan, tombol Keluar di halaman Profil, perbaikan typo loading delegasi, serta menaikkan Push Notifikasi Android ke kanal `absenta_alerts_v2` berprioritas tinggi dengan nada dering sistem dan getar.

Rilis `0.1.10` (dengan migrasi `0011_absenta_mcp_v2.sql` dan `0012_annual_quota_bulk.sql`) memperluas MCP Absenta menjadi sembilan tool (`absenta_list_my_leaves` dan `absenta_decide_approval` dengan `approval_id` pada antrean persetujuan), menambahkan distribusi kuota tahunan massal 1 klik untuk seluruh karyawan aktif (`fn_grant_annual_quota`), menampilkan rincian tahun kalender dan kekurangan saldo di form Ajukan Cuti, serta menambahkan tombol cepat Koreksi balik untuk penyesuaian saldo HR tanpa mengubah sifat buku besar *append-only*.

Rilis `0.1.11` (dengan migrasi `0013_csv_import_and_approval_reminders.sql`) menambahkan ekspor dan impor karyawan massal untuk HR lengkap dengan unduh template dan validasi per baris (`fn_import_employees_csv`), menambahkan pengingat persetujuan otomatis dan manual untuk antrean tertunda lebih dari 48 jam (`fn_send_overdue_approval_reminders` dengan jadwal `pg_cron` dan deep-link `approval_reminder`), serta memungkinkan unduh draf dan ringkasan cuti dalam format PDF langsung dari form pengajuan maupun halaman detail untuk semua status.

Rilis `0.1.12` menyeragamkan seluruh ekspor karyawan, impor massal, template impor, dan laporan HR ke format Microsoft Excel (`.xlsx`) menggunakan `write-excel-file` dan `read-excel-file`, serta menghapus tombol CSV dari Master Karyawan dan Laporan HR.

Fase 5 menambahkan MCP Absenta dengan sembilan tool untuk membaca data cuti, mengelola cuti pribadi, dan memproses persetujuan. Kontrak yang sama tersedia melalui Streamable HTTP dan stdio lokal. Lihat [panduan MCP](mcp-server/README.md) untuk pemasangan dan prasyarat OAuth.

## Jalankan secara lokal

```powershell
cd C:\Absenta
npm ci
if (-not (Test-Path .env.local)) { Copy-Item .env.example .env.local }
npm run dev
```

Isi `VITE_SUPABASE_URL` dan `VITE_SUPABASE_PUBLISHABLE_KEY` di `.env.local` sebelum membuka `http://127.0.0.1:1420`. Terapkan migrasi dan seed, lalu deploy `public-balance-check` dengan konfigurasi di `supabase/config.toml`. Atur `RESEND_API_KEY` dan `ABSENTA_MAIL_FROM` sebagai secret Edge Function untuk pengiriman OTP. Hubungkan setiap karyawan ke pengguna Supabase Auth dengan email terverifikasi.

Untuk lingkungan uji terisolasi, Edge Function dapat memakai `ABSENTA_TEST_DELIVERY_KEY`. Kode dikembalikan tanpa mengirim email hanya jika header `x-absenta-test` cocok serta ID dan email memakai awalan uji yang ditentukan. Kosongkan secret ini di Production dan simpan di luar file env frontend.

Tema tersimpan di perangkat. Preferensi notifikasi, sesi perangkat, dan pengaturan aplikasi HR tersimpan di Supabase. Fase 4 menambahkan Pusat Notifikasi, Windows System Tray dan toast, serta push Android melalui Firebase Cloud Messaging. Saat kanal Dalam aplikasi dimatikan, badge lonceng disembunyikan dan riwayat tetap dapat dibuka.

Jendela Windows dikonfigurasi untuk 1440×900 piksel logis. Frontend juga diuji pada 390×844. Siapkan [prasyarat Tauri](https://v2.tauri.app/start/prerequisites/) sebelum menjalankan `npm run tauri -- dev`. **Cache Rust Windows memakai `E:\BuildCache\absenta-target`** melalui `.cargo/config.toml`. Jika drive itu tidak tersedia, tentukan lokasi lain lewat `CARGO_TARGET_DIR`. Proyek Android ada di `src-tauri/gen/android`. Siapkan Android SDK, NDK, JDK, dan target Rust Android. Letakkan konfigurasi Firebase untuk `id.absenta.app` di `src-tauri/gen/android/app/google-services.json` dan siapkan penandatanganan sebelum APK rilis didistribusikan.

Bangun installer Windows NSIS dengan `npm run tauri -- build --bundles nsis` dan APK Android dengan `npm run tauri -- android build --apk`.

## Pengiriman notifikasi

Terapkan migrasi `0005_absenta_notifications_push.sql` dan deploy `send-push-fcm`. Simpan `ABSENTA_PUSH_WEBHOOK_SECRET` sebagai secret Edge Function. Buat Database Webhook untuk event insert di `public.notifications` yang mengarah ke fungsi tersebut. Isi header `x-absenta-webhook-secret` dengan secret yang sama. Fungsi memakai ID baris dari webhook dan memeriksa penerima serta perangkat yang memenuhi syarat di server.

Simpan `FCM_SERVICE_ACCOUNT_JSON` di Edge Function Secrets. `ABSENTA_FCM_MODE=mock` melaporkan jumlah perangkat yang memenuhi syarat dan mengirim 0 pesan. Mode `test` membatasi satu event ke sepuluh perangkat. Gunakan data uji terisolasi dan batasi seluruh sesi pengiriman nyata hingga sepuluh pesan. Aktifkan `live` setelah uji perangkat. Pasang installer Windows NSIS saat menguji toast agar aplikasi memakai identitas Start menu yang terdaftar.

Untuk pengumuman rilis otomatis, terapkan migrasi `0014_announced_releases.sql`, deploy `notify-app-update` (`verify_jwt = false`), dan simpan `ABSENTA_RELEASE_WEBHOOK_SECRET` di Edge Function Secrets Supabase serta repository secrets GitHub Actions. Setiap kali GitHub Release (bukan draft maupun prerelease) dipublikasikan—atau dijalankan manual lewat `workflow_dispatch`—workflow `.github/workflows/notify-release.yml` mengirim `POST` bertanda secret ke `notify-app-update`. Fungsi memvalidasi format semver, menormalkan catatan rilis menjadi teks ringkas (maksimal 280 karakter dengan fallback default), lalu memanggil `public.fn_announce_app_update` agar setiap versi tercatat atomik di `public.announced_releases` dan dikirim tepat satu kali ke karyawan aktif (`app_update` di Pusat Notifikasi, push Android FCM lewat Database Webhook, dan toast Realtime Windows).

## Verifikasi

```powershell
npm run typecheck
npm run build
npm test
npm run test:sql
cargo check --locked --manifest-path src-tauri/Cargo.toml
npx playwright install chromium
node scripts/check-ui.mjs
node scripts/check-ui.mjs .qa/screenshots/fase-2 --phase2
node scripts/check-ui.mjs .qa/screenshots/fase-3 --phase3
node scripts/check-ui.mjs .qa/screenshots/fase-4 --phase4
node scripts/check-ui.mjs .qa/screenshots/super-admin --super-admin
deno check supabase/functions/send-push-fcm/index.ts supabase/functions/send-push-fcm/index_test.ts
deno test supabase/functions/send-push-fcm/index_test.ts
```

Uji SQL memakai PGlite dalam memori. Isi `$env:ABSENTA_PG_BIN` dengan path folder `bin` PostgreSQL 18 untuk menguji persetujuan serentak dan publication kalender dan notifikasi pada PostgreSQL native. Runner membuat cluster sementara di loopback, memeriksa sisa data uji, dan menghentikan cluster. Playwright menjalankan build frontend dengan mock HTTP dan WebSocket Supabase, memeriksa WCAG AA lewat axe, dan menyimpan tangkapan layar ke `.qa/screenshots`. Sertakan path sebagai argumen pertama untuk mengganti tujuan. Pengujian ini mengirim 0 email.

## File utama

| Path | Isi |
|---|---|
| `src/app`, `src/features` | Navigasi, Beranda Terpusat, tema, dan Pengaturan |
| `src/components/ui.tsx`, `src/styles.css` | Komponen aksesibel, warna semantik, grid 8 px, dan radius kartu 12 px |
| `src/lib/leave.ts` | Validasi hari kerja, setengah hari, dan matriks penyetuju |
| `src-tauri` | Entry point Rust, konfigurasi jendela Windows, dan ikon |
| `supabase/migrations/0001_absenta_core.sql` | 13 tabel, proyeksi kalender, RLS, dan RPC transaksi cuti |
| `supabase/migrations/0002_absenta_accounts.sql` | Preferensi akun, pencabutan sesi perangkat, dan RPC saldo khusus service role |
| `supabase/migrations/0003_absenta_leave_calendar.sql` | Ubah pengajuan menunggu, RPC pratinjau dan saldo, kebijakan lampiran privat, serta revisi kalender Realtime |
| `supabase/migrations/0004_absenta_approvals_hr.sql` | Antrean, delegasi, ambil alih, pencatatan cuti manual, ringkasan eksekutif, dan laporan HR |
| `supabase/migrations/0006_absenta_super_admin.sql` | Hak Admin Aplikasi Utama, flag privat, dan pengelolaan pembatalan |
| `supabase/migrations/0008_absenta_observances.sql` | Hari peringatan non-libur di kalender dan perhitungan hari kerja |
| `supabase/functions/public-balance-check/index.ts` | Cek saldo publik, login ID karyawan, dan pemulihan kata sandi |
| `supabase/seed.sql` | Satu baris pengaturan perusahaan dengan mode Paralel, OTP saldo publik aktif, dan kuota 12 hari |
| `_legacy_prototype` | Arsip prototipe awal |

## Kontrak database

Isi baris tunggal pengaturan sebelum menerima pengajuan. Perusahaan dapat menetapkan AM bawaan dan memilih HR serta GM penanggung jawab. Jika HR atau GM belum ditetapkan, jalur hanya dibentuk bila ada tepat satu karyawan aktif yang memenuhi peran tersebut. Konfigurasi penyetuju yang kurang atau ambigu memblokir pengajuan. Setiap pengajuan menyimpan mode dan daftar penyetuju saat dikirim. Pengajuan lintas tahun mereservasi dan memotong hari kerja berdasarkan tahun kalender masing-masing. Status verifikasi cloud tersedia di laporan uji.

Fase 2 membutuhkan migrasi `0003_absenta_leave_calendar.sql` pada database Supabase dengan Storage. Migrasi menyiapkan bucket privat `leave-attachments` untuk PDF, JPEG, dan PNG hingga 5 MiB. Kalender berlangganan pembaruan revisi di `supabase_realtime`, lalu memuat tanggal dan nama sesuai filter melalui `fn_leave_calendar`. Jika project Supabase diganti untuk build Tauri, sesuaikan origin HTTPS dan WebSocket di `src-tauri/tauri.conf.json`.

[Design system](docs/Design-System.md) · [English README](README.md)

[Hasil Uji Fase 1](docs/Hasil-Uji-Fase-1.md) · [Hasil Uji Fase 2](docs/Hasil-Uji-Fase-2.md) ? [Laporan uji Fase 3](docs/Hasil-Uji-Fase-3.md)

[Hasil Uji Fase 4](docs/Hasil-Uji-Fase-4.md)

Terapkan migrasi 0008 sebelum menggunakan kalender yang diperbarui. Di Administrasi > Kalender Libur, HR dan Superadmin bisa memilih libur nasional, cuti bersama, atau hari peringatan. Hari peringatan tampil di Kalender Realtime dan tetap dihitung sebagai hari kerja jika jatuh pada Senin hingga Jumat.
