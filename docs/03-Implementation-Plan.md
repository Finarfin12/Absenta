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
**Status saat ini:** Sedang berjalan (didelegasikan ke Sonnettia)  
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
**Status saat ini:** Belum  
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
**Status saat ini:** Belum  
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
**Status saat ini:** Belum  
**Tujuan:** Menghadirkan notifikasi realtime di seluruh perangkat sejak v1 serta menghasilkan installer Windows dan APK Android siap uji di HP fisik.

**Tugas utama:**
1. Bangun Pusat Notifikasi (lonceng header berbadge, filter `Semua`/`Belum dibaca`, `Tandai semua dibaca`, klik menuju detail).
2. Implementasikan **Windows System Tray** + native Windows Toast Notification di Rust (`src-tauri`) yang aktif saat aplikasi diminimalkan ke tray.
3. Implementasikan Edge Function `send-push-fcm` (Firebase Cloud Messaging HTTP v1) + registrasi `device_tokens` di target Android Tauri 2 + deep link saat notifikasi diketuk.
4. Build Windows `.exe` / installer dan Android `.apk`, lalu verifikasi di Windows lokal dan HP Android fisik via USB.

**Kriteria lulus Fase 4:**
- Notifikasi masuk di in-app, Windows Toast (app di tray), dan Android Lock Screen (app ditutup), serta ketukan membuka detail pengajuan yang benar.

---

## Fase 5 · MCP Absenta (v1 Read-Only)
**Status saat ini:** Belum  
**Tujuan:** Menyediakan server MCP lokal baca-saja agar HR/PM/GM dapat menanyakan jadwal, saldo, antrean, dan rekap Absenta langsung dari OpenBot/Claude.

**Tugas utama:**
1. Bangun server MCP di `C:\Absenta\mcp-server` dengan 4 tool baca-saja (`absenta_get_calendar`, `absenta_get_employee_balance`, `absenta_list_pending_approvals`, `absenta_get_monthly_summary`).
2. Hubungkan autentikasi peran ke Supabase (tetap mematuhi RLS, tanpa akses tulis).
3. Uji pemanggilan seluruh 4 tool dan dokumentasikan cara pemasangan singkat di `C:\Absenta\mcp-server\README.md`.

**Kriteria lulus Fase 5:**
- Keempat tool MCP mengembalikan data akurat sesuai peran dan menolak data terlarang sesuai RLS.
