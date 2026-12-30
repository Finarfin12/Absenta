# 03 · Implementation Plan — Absenta v1

**Tanggal:** 30 Desember 2026  
**Penyusun:** Cloud Opustine (Koordinator)  
**Lokasi Proyek:** `C:\Absenta`  
**Status Saat Ini:** Folder `C:\Absenta` saat ini hanya berisi prototipe HTML lama (`index.html`, `server.cjs`, `docs` lama dari 28 Des 2026) dan belum memiliki repositori Git, proyek Tauri 2, maupun skema Supabase. Seluruh kode lama akan diarsipkan/diganti bersih pada Fase 0.

Setiap fase di bawah berdiri sendiri, memiliki kriteria lulus jelas, dan **didelegasikan satu fase per satu persetujuan user**.

---

## Fase 0 · Fondasi Proyek, Design System & Database Supabase
**Status saat ini:** Selesai (lokal + Supabase 5 `absenta` / `ergirrjijqalrgpdudct`)  
**Tujuan:** Menyiapkan fondasi teknis `C:\Absenta` (Tauri 2 + React + TS + Tailwind), token visual sesuai PDF `01 Fondasi`, serta skema database Supabase + RLS + fungsi hitung saldo.

**Tugas utama:**
1. Inisialisasi proyek Git di `C:\Absenta` dan arsipkan file prototipe lama (`index.html`, `server.cjs`, `start.ps1`) agar tidak mengganggu build baru.
2. Scaffold aplikasi **Tauri 2 + Rust + React + TypeScript + Tailwind CSS** (konfigurasi ikon, nama aplikasi `Absenta`, target desktop Windows `1440×900` dan responsif Android `390×844`).
3. Implementasikan Design Tokens **Mode Terang & Mode Gelap** (`Inter`, grid `8 px`, radius `12 px`, tema `Terang`/`Gelap`/`Ikuti sistem`) dan komponen inti reusable (`Button`, `Card`, `InputField` dengan `*` & pesan error inline, `Modal`, `Badge`, `Toast`, `ThemeToggle`, serta kerangka navigasi termasuk **Menu Pengaturan**).
4. Buat migrasi SQL lengkap di `supabase/migrations/` untuk seluruh 13 tabel (tanpa tabel multi-jenis cuti karena khusus Cuti Tahunan), view `v_calendar_events`, fungsi `fn_calculate_working_days`, `fn_build_approval_chain`, transaksi saldo atomik, dan seluruh policy RLS.
5. Siapkan unit test (`vitest`) untuk rumus hari kerja, setengah hari `0,5`, dan matriks penyetuju 6 peran. *(Pemasangan migrasi ke cloud Supabase menunggu pilihan slot proyek Supabase dari user karena ke-4 akun Supabase saat ini penuh 2/2 proyek aktif.)*

**Kriteria lulus Fase 0:**
- `npm run build` dan `cargo check` (Tauri) lulus tanpa error.
- Seluruh tabel, fungsi RPC, dan policy RLS terpasang di Supabase tanpa error dan lulus uji akses RLS (anon tidak bisa baca `employees` atau `leave_balance_ledger`).

---

## Fase 1 · Beranda Publik (Cek Sisa Cuti + OTP), Autentikasi & Halaman Profil
**Status saat ini:** Selesai (lokal commit `5a51de6` + migrasi `absenta_accounts` & Edge Function `public-balance-check` aktif di Supabase 5)  
**Tujuan:** Menyelesaikan pintu masuk aplikasi (publik & login) serta halaman Profil lengkap dengan jalur penyetuju otomatis 3 vs 4 pihak.

**Tugas utama:**
1. Bangun Beranda Publik (`Cek sisa cuti`) sesuai gaya layout terpilih + Edge Function `public-balance-check` (validasi Nama + ID + kirim/verifikasi OTP email).
2. Bangun halaman `Masuk` (satu pintu untuk semua peran) dan alur `Lupa kata sandi` (OTP + set sandi baru).
3. Bangun halaman `Profil & Pengaturan` (Desktop & Android):
   - Kartu Identitas baca-saja (`Nama`, `ID Karyawan`, `Jabatan`, `Bisnis Unit / Departemen`).
   - Kartu `Jalur Penyetuju Saya` otomatis (3 pihak Non-Admin vs 4 pihak Admin, melewati peran diri sendiri).
   - Ubah email OTP, ubah kata sandi, pengaturan notifikasi, daftar perangkat aktif (`device_tokens`), dan tombol `Keluar`.

**Kriteria lulus Fase 1:**
- Alur cek saldo publik (sukses, tidak cocok, OTP salah/kedaluwarsa), login 5 peran, lupa sandi, dan Profil Non-Admin vs Admin berjalan end-to-end dengan data uji `TEST-ABS-*`.
- Screenshot Desktop (`1440×900`) dan Android (`390×844`) cocok dengan PDF acuan (`HomeDesktop`, `HomeAndroid`, `Profil · Staf Non-Admin`).

---

## Fase 2 · Pengajuan Cuti, Setengah Hari, Batal/Ubah, Buku Besar Saldo & Kalender Realtime
**Status saat ini:** Selesai (lokal commit `5c21259` + migrasi `0003_absenta_leave_calendar`, Storage `leave-attachments` & Realtime `leave_calendar_revision` aktif di Supabase 5)  
**Tujuan:** Menyelesaikan seluruh alur harian karyawan dari pengajuan hingga pantauan kalender realtime dan riwayat saldo.

**Tugas utama:**
1. Bangun form `Ajukan cuti` khusus **Cuti Tahunan**: `Sehari penuh` / `Setengah hari` (`Sesi pagi` / `Sesi siang` = `0,5 hari`), hitung hari kerja otomatis dari `holidays`, unggah `Lampiran` opsional (surat dokter/bukti lain) ke Supabase Storage, dan info bentrok ringan.
2. Bangun `Detail Pengajuan`: status `Menunggu` (`Ubah pengajuan` & `Batalkan pengajuan`), status `Disetujui` (`Ajukan pembatalan` dengan alasan wajib), status `Selesai` (read-only).
3. Bangun halaman `Riwayat Saldo (Buku Besar Cuti)` lengkap dengan 4 kartu ringkasan angka, filter tahun, dan tabel mutasi ledger.
4. Bangun `Kalender Cuti & Libur Realtime` di Beranda (Desktop 2 kolom & Android kalender ringkas + agenda bawah) tersambung ke Supabase Realtime (`Langsung` + banner putus koneksi), filter cakupan, dan batas privasi staf.

**Kriteria lulus Fase 2:**
- Seluruh skenario pengajuan, setengah hari `0,5`, izin non-potong, batal/ubah, buku besar saldo, dan update kalender realtime tanpa refresh lulus uji.
- Invarian angka saldo dan privasi kalender terverifikasi 100%.

---

## Fase 3 · Ruang Kerja Peninjau (`PM`, `AM`, `HR`, `GM`), Delegasi, Override & Laporan HR
**Status saat ini:** Selesai (lokal commit `99cd334` + migrasi `0004_absenta_approvals_hr` aktif di Supabase 5)  
**Tujuan:** Menyelesaikan seluruh alur persetujuan 3 & 4 pihak, administrasi master HR, delegasi, override darurat, dan ekspor laporan.

**Tugas utama:**
1. Bangun antrean & detail persetujuan untuk `PM` (unitnya: Non-Admin + Admin), `AM` (khusus Admin), `HR` (semua unit), dan `GM` (eksekutif + `Ringkasan cuti`), termasuk aksi `Setujui`, `Tolak` (alasan wajib), dan cegah klik ganda.
2. Bangun menu administrasi HR: Master `Bisnis Unit / Departemen` (beserta PM unit), Master `Jabatan` (penanda Admin), `Karyawan`, `Kalender Libur`, `Catat Manual`, `Sesuaikan Saldo`, dan persetujuan permintaan pembatalan cuti.
3. Bangun fitur `Delegasi persetujuan` di Profil `PM`/`AM` (badge delegasi & jejak keputusan) serta `Ambil alih keputusan` (Override Darurat) di HR/GM lengkap dengan `audit_logs`.
4. Bangun halaman `Laporan` HR dengan filter, pratinjau tabel, dan ekspor file nyata **Excel (`.xlsx`)**, **CSV**, dan **PDF**.

**Kriteria lulus Fase 3:**
- Kasus kontras Non-Admin (3 penyetuju) dan Admin (4 penyetuju: `AM, PM Unit, HR, GM`) berjalan penuh hingga saldo terpotong tepat sekali di Buku Besar.
- Delegasi, Override Darurat, dan ekspor `.xlsx`/`.csv`/`.pdf` lulus verifikasi isi & angka.

---

## Fase 4 · Pusat Notifikasi, Windows System Tray & Android Push Notification (FCM) + Build `.exe`/`.apk`
**Status saat ini:** Build Windows (`.exe` + installer NSIS) & Android (`.apk` debug `aarch64`) + migrasi `0005` + Edge Function `send-push-fcm` di Supabase 5 sudah selesai; tinggal konfigurasi Firebase (`google-services.json` + secret/webhook Supabase 5) & uji fisik di HP Android + instalasi NSIS Windows  
**Tujuan:** Menghadirkan notifikasi realtime di seluruh perangkat sejak v1 serta menghasilkan installer Windows dan APK Android siap uji di HP fisik.

**Tugas utama:**
1. Bangun Pusat Notifikasi (lonceng header berbadge, filter `Semua`/`Belum dibaca`, `Tandai semua dibaca`, klik menuju detail).
2. Implementasikan **Windows System Tray** + native Windows Toast Notification di Rust (`src-tauri`) yang aktif saat aplikasi diminimalkan ke tray.
3. Implementasikan Edge Function `send-push-fcm` (Firebase Cloud Messaging HTTP v1) + registrasi `device_tokens` di target Android Tauri 2 + deep link saat notifikasi diketuk.
4. Build Windows `.exe` / installer dan Android `.apk`, lalu verifikasi di Windows lokal dan HP Android fisik via USB.

**Kriteria lulus Fase 4:**
- Notifikasi masuk di in-app, Windows Toast (app di tray), dan Android Lock Screen (app ditutup), serta ketukan membuka detail pengajuan yang benar.

---

## Pembaruan Pra-Fase 5 · Admin Aplikasi Utama (`is_super_admin`)
**Status saat ini:** Selesai (commit `e59e56a` + migrasi `0006_absenta_super_admin` aktif di Supabase 5)  
**Tujuan:** Memisahkan hak kelola aplikasi (`is_super_admin`) dari peran kepegawaian `HR` sehingga pemilik/admin sistem tetap tampil dengan jabatan & alur cuti aslinya (`PM → HR → GM`), tidak menjadi penyetuju HR, namun tetap dapat mengelola Administrasi Master, Laporan, dan Pengaturan Aplikasi dari satu akun.

**Tugas utama:**
1. Tambahkan migrasi `0006_absenta_super_admin.sql`: kolom `employees.is_super_admin boolean not null default false`, helper `absenta_private.can_manage_admin()` (`role = 'hr' or is_super_admin`), pembaruan policy RLS & RPC administrasi/pengaturan/laporan agar mengizinkan `is_super_admin`, sambil menjaga `fn_build_approval_chain` & antrean persetujuan tetap murni berdasarkan `role` dan melindungi kolom `is_super_admin` dari eskalasi oleh user biasa/HR.
2. Perbarui frontend: tampilkan menu Administrasi, Laporan, dan Pengaturan Aplikasi bila `role === 'hr' || is_super_admin`, tanpa menampilkan badge/label `HR` atau `Super Admin` di profil publik/kalender dan tanpa mengubah jalur penyetuju cuti pribadinya.
3. Uji SQL (PostgreSQL 18.4 + PGlite) dan Playwright/Vitest untuk `T-14` (`is_super_admin` dengan `role = 'staff'`).

---

## Fase 5 · MCP Absenta (Hybrid Remote HTTP + Lokal `stdio` · Baca + Cuti Pribadi)
**Status saat ini:** Selesai (lokal commit `20938e7` + migrasi `0007_absenta_mcp` & Edge Function `absenta-mcp` aktif di Supabase 5; Hosted OAuth untuk Claude.ai/ChatGPT web opsional menyusul)  
**Tujuan:** Menyediakan MCP Absenta dalam mode **Hybrid** — Remote MCP (`Streamable HTTP` di Supabase 5 Edge Function) untuk AI web & klien modern plus server lokal `stdio` (`C:\Absenta\mcp-server`) — agar karyawan pengguna AI dapat mengecek jadwal/saldo serta mengajukan atau membatalkan cuti pribadinya dengan aman, dan HR/PM/GM dapat memantau antrean serta rekap bulanan.

**Tugas utama:**
1. Bangun inti 7 tool MCP (`absenta_get_calendar`, `absenta_get_employee_balance`, `absenta_list_pending_approvals`, `absenta_get_monthly_summary`, `absenta_preview_leave`, `absenta_submit_leave`, `absenta_cancel_leave` dengan wajib `confirm: true`).
2. Sediakan **2 transport**: Edge Function `absenta-mcp` (`Streamable HTTP` + OAuth 2.1 / Bearer token per akun di Supabase 5) dan wrapper/server lokal `stdio` di `C:\Absenta\mcp-server`, keduanya mematuhi RLS penuh serta melewati RPC `fn_submit_leave` & `fn_request_leave_cancellation` tanpa aksi approval/override/edit master.
3. Uji pemanggilan seluruh 7 tool pada kedua transport (termasuk penolakan `confirm: false` dan isolasi antar-akun) serta dokumentasikan cara pasang untuk AI web (Claude.ai, ChatGPT) dan klien lokal (OpenBot, Claude Code, Codex, Antigravity) di `C:\Absenta\mcp-server\README.md`.

**Kriteria lulus Fase 5:**
- Kedua transport (`Streamable HTTP` dan `stdio`) mengembalikan data akurat sesuai peran/RLS, dan alur pratinjau → ajukan → batalkan cuti pribadi berjalan penuh tanpa bisa menyentuh pengajuan orang lain atau mengeksekusi approval.

---

## Pembaruan Pasca-Fase 5 · Hari Peringatan Non-Libur di Kalender (`is_observance`)
**Status saat ini:** Selesai (commit `ad8889c` + migrasi `0008_absenta_observances` & 23 Hari Peringatan Nasional 2026–2027 aktif di Supabase 5)  
**Tujuan:** Menampilkan **Hari Peringatan Nasional Non-Libur** (mis. Hari Kartini, Hari Pendidikan Nasional, Hari Sumpah Pemuda, Hari Pahlawan, Hari Guru, dll.) pada Kalender Realtime sebagai penanda info tanpa mengganggu perhitungan hari kerja cuti.

**Tugas utama:**
1. Tambahkan migrasi `0008_absenta_observances.sql`: kolom `holidays.is_observance boolean not null default false` (dengan constraint bahwa `is_joint_leave` dan `is_observance` tidak keduanya `true`), perbarui seluruh fungsi hitung hari kerja (`working_days_by_year`, `fn_mcp_monthly_summary`, dll.) agar hanya mengecualikan `not is_observance`, dan kembalikan `is_observance` di payload `fn_leave_calendar`.
2. Perbarui UI Kalender Realtime (Desktop & Android, Terang & Gelap) untuk menampilkan badge/penanda Hari Peringatan yang jelas dibedakan dari Hari Libur Nasional/Cuti Bersama, serta tambahkan pilihan kategori (`Libur nasional` / `Cuti bersama` / `Hari peringatan`) di menu **Administrasi → Kalender Libur**.
3. Verifikasi `T-15` (hari peringatan tampil di kalender, namun pengajuan cuti pada tanggal tersebut tetap dihitung sebagai `1` hari kerja, bukan ditolak sebagai hari libur).

---

## Fase 6 (Final) · Perbaikan Navigasi Sesi & Auto-Update Lintas Platform (Windows + Android)
**Status saat ini:** Selesai (fix navigasi `Cek sisa cuti`, `tauri-plugin-updater` Windows + Android In-App Update Checker, skrip `latest.json`, & workflow GitHub Actions rilis)  
**Tujuan:** Menutup bug navigasi tombol `Cek sisa cuti` saat sudah login serta melengkapi aplikasi Windows dan Android dengan mekanisme **Auto-Update gratis berbasis GitHub Releases (`latest.json`)** agar rilis mendatang otomatis diterima seluruh perangkat.

**Tugas utama:**
1. **Perbaikan Navigasi Sesi:**
   - Ubah tombol `Cek sisa cuti` di Beranda (`LeavePages.tsx`) agar mengarah langsung ke `#/riwayat-saldo` (atau hapus duplikasi tombol publik), dan arahkan otomatis pengguna yang sudah login dari `#/` ke `#/beranda` di `App.tsx`.
2. **Auto-Update Windows (`tauri-plugin-updater` + `tauri-plugin-process`):**
   - Pasang `tauri-plugin-updater` & `tauri-plugin-process` (Rust + JS), konfigurasikan `createUpdaterArtifacts: true` dan endpoint `https://github.com/Finarfin12/Absenta/releases/latest/download/latest.json` (dengan placeholder/env untuk public key signing Tauri yang aman).
   - Tambahkan banner pembaruan non-intrusif di UI serta bagian **Versi & Pembaruan** di menu **Pengaturan** (`Periksa pembaruan`, progres unduh, tombol `Perbarui & mulai ulang`).
3. **Auto-Update Android (In-App Update Checker):**
   - Cek versi terbaru terhadap `latest.json` GitHub Releases (membandingkan semver dengan `package.json`/app version), validasi URL HTTPS host GitHub (`github.com` / `objects.githubusercontent.com`), dan tampilkan banner/tombol `Unduh pembaruan` di UI & menu **Pengaturan**.
4. **Skrip & Workflow Rilis:**
   - Tambahkan skrip pembantu pembuatan `latest.json` (mencakup platform `windows-x86_64` + `android_apk_url`) serta dokumentasi rilis & template `.github/workflows/release.yml` (tanpa hardcode secret).

**Kriteria lulus Fase 6:**
- Uji `T-16`: tombol saldo di Beranda & redirect `#/` saat login berjalan mulus; logika semver/updater (termasuk mock respons `latest.json` ada update, sudah terbaru, URL tidak aman ditolak, dan error jaringan tidak memblokir app) lulus Vitest, typecheck, `npm run build`, `cargo check`, dan Playwright Desktop/Android (Terang & Gelap).

---

## Fase 6.1 · Sinkronisasi Otomatis Libur Nasional (`v0.1.1`)
**Status saat ini:** Disiapkan untuk implementasi  
**Tujuan:** Menyediakan tombol **`Sinkronkan libur nasional`** di **Administrasi → Kalender Libur** agar HR / Admin Aplikasi Utama tidak perlu menginput manual tanggal libur tiap ganti tahun, sekaligus menjaga `public.holidays` tetap menjadi sumber kebenaran tunggal perhitungan cuti.

**Tugas utama:**
1. **Supabase Edge Function `supabase/functions/sync-holidays/index.ts`** (+ helper parser iCal & klasifikasi yang bisa di-unit test):
   - Validasi JWT caller via Supabase Auth + verifikasi profil pemanggil adalah `role = 'hr'` atau `is_super_admin = true` (401 jika tidak login, 403 jika Staf/PM/AM/GM non-admin).
   - Validasi input `{ year: number (2024..2035), dry_run?: boolean }`.
   - Ambil data dari Google Calendar Public iCal Indonesia (`id.indonesian#holiday@group.v.calendar.google.com`) dengan fallback ke Nager.Date `ID`, klasifikasikan `is_joint_leave` (Cuti Bersama) dan `is_observance` (Hari Peringatan Non-Libur, tidak pernah keduanya `true`).
   - Bandingkan terhadap baris `public.holidays` yang sudah ada untuk tahun tersebut; bila `dry_run` adalah `false`, lakukan `upsert` aman tanpa menghapus entri custom perusahaan, lalu kembalikan `{ year, source, total_fetched, inserted, updated, unchanged }`.
2. **UI Administrasi → Kalender Libur (`src/features/hr/HrAdmin.tsx` & `src/lib/holidaySync.ts`):**
   - Tambahkan kontrol pemilihan tahun + tombol **`Sinkronkan libur nasional`** di panel Kalender Libur (hanya muncul untuk HR & Admin Aplikasi Utama), dengan indikator loading, pesan ringkasan hasil sinkronisasi, dan refresh daftar kalender otomatis.
   - Naikkan versi aplikasi di `package.json`, `src-tauri/tauri.conf.json`, dan `src-tauri/Cargo.toml` ke `0.1.1` untuk uji rilis Auto-Update `v0.1.0` → `v0.1.1`.
3. **Verifikasi `T-17`:** Unit test parser iCal & klasifikasi (`Libur Nasional` / `Cuti Bersama` / `Hari Peringatan`) + fallback + guard peran, typecheck, `npm run build`, Vitest, dan `cargo check`.

---

## Fase 6.2 · Perbaikan Safe-Area Android & Panel Integrasi AI (MCP) di Pengaturan (`v0.1.2`)
**Status saat ini:** Disiapkan untuk implementasi setelah rilis `v0.1.1` terbit  
**Tujuan:** Memperbaiki header atas Android agar tidak menabrak status bar pada perangkat *edge-to-edge* (Android 15+) serta menghadirkan kartu **`Integrasi AI (MCP)`** di menu **Pengaturan** agar pengguna tahu dan mudah menyambungkan Absenta ke klien AI.

**Tugas utama:**
1. **Perbaikan Safe-Area Android:**
   - Perbarui `src-tauri/gen/android/app/src/main/java/id/absenta/app/MainActivity.kt` dengan `ViewCompat.setOnApplyWindowInsetsListener` untuk `WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()` agar padding atas/bawah/kiri/kanan WebView selalu aman terhadap status bar dan gesture bar.
   - Pastikan `index.html` memakai `viewport-fit=cover` dan `src/styles.css` memberi padding safe-area fallback (`env(safe-area-inset-top)` & `env(safe-area-inset-bottom)`) tanpa menggeser tampilan Desktop.
2. **Panel `Integrasi AI (MCP)` di Pengaturan (`src/features/settings/SettingsPage.tsx` & `src/lib/mcpConfig.ts`):**
   - Tambahkan helper murni `src/lib/mcpConfig.ts` untuk menyusun URL endpoint `absenta-mcp` dan snippet JSON konfigurasi **Remote HTTP** maupun **Lokal `stdio`** (tanpa menyisipkan token asli ke snippet).
   - Tambahkan kartu **`Integrasi AI (MCP)`** di halaman **Pengaturan** (untuk semua peran yang sudah login): ringkasan kemampuan MCP, URL endpoint + tombol **`Salin URL`**, tab **Remote HTTP** / **Lokal (`stdio`)** + tombol **`Salin konfigurasi`**, serta tombol **`Salin token sesi`** (mengambil `access_token` aktif ke clipboard saat diklik, tidak ditampilkan terbuka di DOM, dengan pengingat singkat agar tidak dibagikan).
3. **Naikkan versi ke `0.1.2`** di `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, dan `src-tauri/Cargo.lock`.
4. **Verifikasi `T-18`:** Unit test Vitest untuk `src/lib/mcpConfig.ts`, `tsc --noEmit`, `npm run build`, `cargo check`, dan verifikasi tampilan Pengaturan (Desktop & Android, Terang & Gelap).

---

## Fase 6.3 · Peningkatan Produktivitas Harian & Uji Auto-Update (`v0.1.3`)
**Status saat ini:** Disiapkan untuk implementasi setelah rilis `v0.1.2` terbit  
**Tujuan:** Menghadirkan 4 fitur produktivitas harian yang langsung terasa oleh karyawan & penyetuju sekaligus menjadi rilis uji nyata Auto-Update `v0.1.2 → v0.1.3` di Windows dan Android.

**Tugas utama:**
1. **Kartu `Cuti Hari Ini & Libur Terdekat` di Beranda (`src/features/leave/LeavePages.tsx` + helper murni `src/lib/dailySummary.ts`):**
   - Ambil jadwal dari `fn_leave_calendar` (bulan ini + bulan berikutnya) dan tampilkan rekan yang sedang cuti hari ini (hanya nama & unit, tanpa alasan) + tanggal & hitung mundur hari libur nasional/cuti bersama terdekat (tidak memasukkan `is_observance`).
2. **Unduh Bukti Persetujuan Cuti (PDF) (`src/lib/leaveReceiptPdf.ts` + detail pengajuan):**
   - Tambahkan tombol **`Unduh bukti cuti`** pada pengajuan berstatus `approved` untuk menghasilkan PDF resmi berisi identitas karyawan, periode cuti, durasi hari kerja, status, dan jejak penyetuju (`PM`/`AM`/`HR`/`GM`) menggunakan `jspdf` dan mekanisme simpan file yang sudah kompatibel dengan Tauri Windows & Android.
3. **Filter Bisnis Unit & Pencarian Nama di Kalender (`src/features/calendar/Calendar.tsx`):**
   - Tambahkan filter dropdown Bisnis Unit (`Semua unit` + daftar unit dari data kalender) dan input pencarian nama karyawan secara langsung, dengan tombol reset filter bila aktif.
4. **Lencana `Menunggu > 48 jam` di Antrean Persetujuan (`src/features/review/...` + `src/lib/dailySummary.ts`):**
   - Tampilkan lencana kontras tinggi **`Menunggu > 48 jam`** untuk item antrean persetujuan yang berumur lebih dari 48 jam sejak dibuat.
5. **Naikkan versi ke `0.1.3`** di `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, dan `src-tauri/Cargo.lock`.
6. **Verifikasi `T-19`:** Unit test Vitest untuk `dailySummary.ts` (cuti hari ini, libur terdekat melewati `is_observance`, filter unit/nama kalender, dan deteksi `> 48 jam`), `tsc --noEmit`, `npm run build`, semua tes Vitest, dan `cargo check --offline`.

---

## Fase 6.4 · Pengumuman Libur (HR/GM), Broadcast Rilis, Pratinjau Cuti & Ekspor `.ics` (`v0.1.5`)
**Status saat ini:** Disiapkan untuk implementasi setelah rilis `v0.1.4` terbit  
**Tujuan:** Menambahkan kanal pengumuman jadwal libur internal perusahaan (masuk Pusat Notifikasi + Push FCM Android), tombol broadcast rilis untuk Admin, pratinjau saldo & bentrok tim di form cuti, dan ekspor kalender `.ics`.

**Tugas utama:**
1. **Edge Function `supabase/functions/broadcast-announcement/index.ts`** (+ pendaftaran di `supabase/config.toml` `verify_jwt = false`):
   - Validasi JWT caller: hanya izinkan `role === 'hr' || role === 'gm' || is_super_admin === true` (401/403 untuk lainnya).
   - Validasi input `{ title: string (3..120), body: string (5..500), business_unit_id?: string | null }`.
   - Ambil seluruh karyawan aktif (difilter `business_unit_id` bila diisi), masukkan ke `public.notifications` (`type: 'holiday_announcement'`, `title`, `body`), dan kirim Push FCM Android ke `user_devices` (`platform = 'android'`) milik karyawan target.
   - Kembalikan `{ notified_employees, push_eligible, push_sent, push_failed }`.
2. **UI Panel `Kirim Pengumuman Libur`** (di Administrasi Kalender Libur + dapat diakses GM dari halaman Kalender/Persetujuan):
   - Form tenang: `Judul *`, `Pesan *`, `Tujuan` (`Semua karyawan` atau pilihan Bisnis Unit), tombol `Kirim pengumuman`, indikator loading, dan ringkasan hasil kirim.
3. **UI Tombol `Kirim pengumuman pembaruan`** di **Pengaturan → Versi & Pembaruan** (khusus HR & Admin Aplikasi Utama):
   - Memanggil `broadcast-release-push` dengan `{ version, notes }` versi terbaru yang terdeteksi (atau versi aplikasi saat ini) dan menampilkan ringkasan jumlah perangkat Android terkirim.
4. **Pratinjau Sisa Saldo & Bentrok Tim di Form Ajukan Cuti (`LeavePages.tsx` + helper murni `src/lib/leavePreview.ts`):**
   - Tampilkan kotak pratinjau otomatis saat tanggal valid dipilih: hari kerja terpotong, proyeksi sisa saldo, dan daftar nama rekan se-unit yang juga cuti di rentang tanggal tersebut (tanpa alasan).
5. **Ekspor Kalender `.ics` (`src/lib/calendarIcs.ts` + `Calendar.tsx` + `src-tauri/src/lib.rs` tambah MIME `text/calendar` untuk `.ics`):**
   - Tombol **`Ekspor kalender (.ics)`** di halaman Kalender mengunduh jadwal Libur Nasional, Cuti Bersama, dan cuti disetujui milik pengguna.
6. **Naikkan versi ke `0.1.5`** di `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, dan `src-tauri/Cargo.lock`.
7. **Verifikasi `T-20`:** Unit test Vitest untuk `leavePreview.ts` dan `calendarIcs.ts`, `tsc --noEmit`, `npm run build`, semua tes Vitest, dan `cargo check --offline`.
