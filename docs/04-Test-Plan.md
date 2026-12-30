# 04 · Test Plan — Absenta v1

**Tanggal:** 30 Desember 2026  
**Penyusun:** Cloud Opustine (Koordinator)  
**Pelaksana Pengujian:** Agen pelaksana kode (Sonnettia) — koordinator hanya memverifikasi bukti hasil, tangkapan layar, diff, dan bukti pembersihan data uji.

---

## 1. Aturan Data Uji Tiruan & Pembersihan Wajib
- **Dilarang keras** memakai, mengubah, atau menghapus data karyawan nyata untuk pengujian.
- Seluruh akun dan data uji wajib memakai awalan penanda eksplisit:
  - Kode karyawan uji: `TEST-ABS-STAF`, `TEST-ABS-ADM`, `TEST-ABS-PM`, `TEST-ABS-PM2` (delegasi), `TEST-ABS-AM`, `TEST-ABS-HR`, `TEST-ABS-GM`.
  - Bisnis Unit uji: `TEST-Unit Konstruksi`, `TEST-Unit Operasional`.
  - Email uji: `test-abs-*@example.test`.
- **Pembersihan wajib di akhir setiap fase:** Hapus seluruh data `TEST-ABS-*` (pengajuan, approvals, ledger, notifikasi, device tokens, akun auth uji, unit uji) dari Supabase, lalu jalankan query verifikasi hitungan dan sertakan bukti bahwa **sisa data uji = 0**.

---

## 2. Pengujian Otomatis (Wajib Lulus di Setiap Fase)
1. **Unit Test Logika Bisnis (`vitest`):**
   - Perhitungan hari kerja melewati Sabtu/Minggu dan `holidays`.
   - Perhitungan cuti setengah hari (`0,5 hari`) valid hanya untuk 1 hari kerja; ditolak jika jatuh di hari libur/akhir pekan atau multi-hari.
   - Penentuan jalur penyetuju: Staf Non-Admin (`3` pihak: `PM, HR, GM`), Staf Admin (`4` pihak: `AM, PM, HR, GM`), `AM` (`3` pihak: `PM, HR, GM`), `PM` (`2` pihak: `HR, GM`), serta `HR` dan `GM` (`0` pihak — langsung tercatat sebagai info & catatan formalitas).
2. **Typecheck & Build:**
   - `npm run typecheck` (TypeScript 0 error)
   - `npm run build` (Vite production build lulus)
   - `cargo check` / `tauri build` (Windows lulus; Android lulus di Fase 4)

---

## 3. Invarian Angka & Keamanan (Harus Selalu Benar)
Agen pelaksana wajib membuktikan tiap invarian di bawah dengan 1 contoh data uji nyata + hasil query:

| ID | Invarian | Rumus / Aturan Wajib |
|---|---|---|
| **INV-1** | Konsistensi Buku Besar Saldo | `saldo_akhir` baris ledger terbaru `== SUM(delta_days)` seluruh baris ledger karyawan pada tahun tersebut |
| **INV-2** | Sisa Tersedia | `sisa_tersedia == saldo_akhir_ledger - SUM(working_days cuti tahunan berstatus 'pending')` |
| **INV-3** | Lampiran Opsional & Potong Cuti Tahunan | Pengajuan Cuti Tahunan tanpa lampiran tetap berhasil dikirim; pengajuan yang disetujui penuh selalu menulis tepat `1` baris `-working_days` di `leave_balance_ledger` |
| **INV-4** | Atomisitas Klik Ganda | 2 permintaan `Setujui` bersamaan dari peninjau terakhir hanya menghasilkan **1 baris** `-working_days` di ledger (tidak pernah dobel potong) |
| **INV-5** | Pembatalan Cuti Disetujui | Setelah HR menyetujui pembatalan cuti tahunan sebesar `N` hari, ledger mencatat `+N` dan `saldo_akhir` kembali persis ke angka sebelum cuti |
| **INV-6** | Privasi RLS Kalender & Publik | Klien `anon` mendapat `0 baris` / error bila query langsung `employees` & `leave_balance_ledger`; staf biasa tidak pernah menerima kolom `reason` atau `attachment_path` milik staf lain |

---

## 4. Skenario Uji Manual per Kriteria Terima (Mapping 1-ke-1 dengan `01-PRD.md`)

| ID Uji | Mencakup AC | Skenario | Hasil Wajib |
|---|---|---|---|
| **T-01** | AC-1.1, AC-1.2 | Cek sisa cuti di Beranda Publik (pasangan salah, OTP salah, OTP benar) | Pesan generik saat salah; saldo tampil hanya setelah OTP valid |
| **T-02** | AC-1.3, AC-1.4 | Login 5 peran + alur Lupa Sandi via OTP | Masuk ke beranda sesuai peran; sandi baru bisa dipakai login |
| **T-03** | AC-2.1 – AC-2.3 | Buka Profil Staf Non-Admin, Staf Admin, AM, PM, HR, dan GM; ubah sandi (error & sukses); keluarkan perangkat | Non-Admin tampil 3 penyetuju, Admin 4 penyetuju (`AM, PM, HR, GM`), AM tampil `PM, HR, GM`, PM tampil `HR, GM`, HR & GM tampil `Info & catatan formalitas`; error inline saat sandi tidak cocok |
| **T-04** | AC-3.1 – AC-3.4 | Ajukan Cuti Tahunan 3 hari kerja tanpa lampiran, Cuti Setengah Hari `0,5`, Cuti Tahunan dengan lampiran bukti, dan rentang bentrok | Tanpa dropdown jenis cuti lain; tanpa lampiran tetap lolos; durasi & dampak saldo cocok; info bentrok muncul tanpa memblokir; tanggal terbalik/saldo kurang ditolak inline |
| **T-05** | AC-3.5 | Ubah & batalkan pengajuan `Menunggu`; ajukan pembatalan pengajuan `Disetujui` hingga disetujui HR | Status & kalender langsung bersih; saldo kembali ke Buku Besar (cek INV-5) |
| **T-06** | AC-4.1 – AC-4.3 | Periksa Buku Besar Saldo Staf + `Sesuaikan saldo` (+1 dan -0,5) oleh HR | 4 kartu ringkasan cocok dengan rumus INV-1 & INV-2; baris baru tampil dengan alasan |
| **T-07** | AC-5.1 – AC-5.4 | Buka Kalender di 2 sesi sekaligus; kirim/setujui/batalkan cuti di sesi A | Sesi B langsung terbarui realtime tanpa reload; staf tidak melihat alasan/lampiran rekan |
| **T-08** | AC-6.1, AC-6.2 | Uji antrean PM, AM, HR, GM untuk Kasus Non-Admin (3 pihak) dan Admin (4 pihak) + cabang Tolak alasan kosong | AM hanya lihat Admin; PM lihat Non-Admin & Admin unitnya; Tolak kosong gagal inline |
| **T-09** | AC-6.3 | HR tambah Bisnis Unit + PM, tambah Jabatan Admin, tambah Karyawan, tambah Libur, dan `Catat Manual` | Perubahan unit/jabatan langsung memperbarui jalur penyetuju otomatis |
| **T-10** | AC-6.4, AC-6.5 | PM aktifkan Delegasi ke PM2 → PM2 setujui; lalu uji PM cuti tanpa delegasi → HR klik `Ambil alih keputusan` | Jejak keputusan mencatat nama delegasi; Override tercatat permanen di `audit_logs` |
| **T-11** | AC-6.6 | HR filter Laporan per Bisnis Unit → klik `Unduh Excel`, `Unduh CSV`, dan `Unduh PDF` | Ketiga file terbuka normal, jumlah baris & total hari cocok dengan tabel pratinjau |
| **T-12** | AC-7.1 – AC-7.3 | Uji lonceng in-app, Windows System Tray Toast (app diminimalkan), dan Android FCM Push (app ditutup di HP fisik) | Notifikasi muncul di ketiga kanal; klik/ketuk membuka detail pengajuan terkait |
| **T-13** | AC-8.1 – AC-8.3 | Uji kedua transport MCP (`Streamable HTTP` di Supabase 5 dan lokal `stdio`): panggil 4 tool baca dengan token HR, PM, dan Staf; lalu uji `absenta_preview_leave` → `absenta_submit_leave` (`confirm: false` ditolak, `confirm: true` sukses) → `absenta_cancel_leave` (`pending` & `approved`) | Kedua transport konsisten; data baca sesuai RLS peran; pengajuan & pembatalan pribadi lewat MCP identik dengan aplikasi, tidak bisa menyentuh pengajuan orang lain, dan tidak ada tool approval/edit master |
| **T-14** | AC-2.1, AC-6.3 | Uji akun `role = 'staff'` dengan `is_super_admin = true`: cek Profil, ajukan cuti pribadi, buka Administrasi Master, Pengaturan Aplikasi, Laporan, dan cek antrean persetujuan HR | Profil menampilkan jabatan/peran `Staf` (bukan HR); cuti pribadi membentuk 3 penyetuju (`PM, HR, GM`); menu Administrasi, Pengaturan Aplikasi, dan Laporan dapat diakses penuh; tidak muncul sebagai penyetuju HR di cuti staf lain; user biasa/HR tidak bisa mengubah kolom `is_super_admin` |
| **T-15** | AC-3.3, AC-5.1, AC-6.3 | Tambah entri **Hari Peringatan Non-Libur** (`is_observance = true`, mis. 21 April Hari Kartini) di Administrasi Kalender, buka Kalender Desktop/Android, lalu ajukan cuti pada tanggal tersebut | Tampil sebagai penanda Hari Peringatan (dibedakan visual dari Libur Nasional/Cuti Bersama), dan pengajuan cuti pada tanggal tersebut tetap dihitung `1` hari kerja (tidak ditolak sebagai hari libur) |
| **T-16** | AC-9.1 – AC-9.3 | Uji navigasi setelah login (klik tombol saldo di Beranda & buka `#/`), lalu uji cek pembaruan (`latest.json` mock: versi lebih baru, versi sama, URL non-GitHub ditolak, gagal jaringan) di Desktop & Android | Tidak pernah terlempar ke halaman Cek Sisa Cuti publik saat sudah login; banner & menu Pengaturan menampilkan versi saat ini serta status pembaruan dengan kontras WCAG AA di tema Terang & Gelap |
| **T-17** | AC-9.4 | Uji Edge Function `sync-holidays` (parser iCal Google ID, klasifikasi Libur Nasional / Cuti Bersama / Hari Peringatan, fallback Nager.Date, penolakan 401/403 non-HR, upsert tanpa menghapus libur custom) serta tombol `Sinkronkan libur nasional` di Administrasi → Kalender Libur | Hanya HR & Admin Aplikasi Utama yang dapat menyinkronkan; kategori `is_joint_leave` dan `is_observance` tidak pernah keduanya `true`; libur custom perusahaan tetap aman; UI menampilkan ringkasan hasil sinkronisasi dengan jelas |
| **T-18** | AC-9.5, AC-9.6 | Uji safe-area Android (`MainActivity.kt` WindowInsets + CSS `safe-area-inset`) dan kartu `Integrasi AI (MCP)` di Pengaturan (tab Remote HTTP & Lokal `stdio`, tombol `Salin URL`, `Salin konfigurasi`, dan `Salin token sesi`) pada Desktop & Android (Terang & Gelap) | Header Android tidak menabrak status bar; snippet MCP valid tanpa memuat token asli; `Salin token sesi` menyalin ke clipboard tanpa menampilkan token terbuka di layar; kontras WCAG AA tetap terpenuhi |
| **T-19** | AC-9.7 – AC-9.10 | Uji kartu `Cuti Hari Ini & Libur Terdekat` di Beranda (tanpa alasan rekan, melewati `is_observance`), tombol `Unduh bukti cuti` PDF pada cuti `approved`, filter unit & pencarian nama di Kalender, serta lencana `Menunggu > 48 jam` di Antrean Persetujuan | Keempat fitur berjalan tanpa merusak privasi RLS, PDF bukti cuti terbentuk rapi, filter kalender responsif, dan lencana `> 48 jam` tampil akurat pada tema Terang & Gelap (Desktop & Android) |
| **T-20** | AC-9.11 – AC-9.14 | Uji `broadcast-announcement` (validasi peran HR/GM/Admin vs penolakan 403 Staf/PM/AM), tombol `Kirim pengumuman pembaruan`, pratinjau saldo & bentrok tim di form Ajukan Cuti (`leavePreview.ts`), serta generator iCalendar (`calendarIcs.ts` RFC 5545) | Hanya HR/GM/Admin yang bisa mengirim pengumuman libur (masuk Pusat Notifikasi + Push FCM); pratinjau saldo & bentrok akurat tanpa bocor alasan; file `.ics` valid dibuka di kalender standar |

---

## 5. Verifikasi Visual & Regresi
- Di setiap fase UI (Fase 0–4), agen pelaksana wajib menyertakan **tangkapan layar** tiap halaman baru (termasuk **Menu Pengaturan** dan halaman sekunder) pada **Mode Terang dan Mode Gelap** untuk ukuran **Desktop (`1440×900`)** dan **Android (`390×844`)** dengan nama file jelas (mis. `f0-desktop-settings-light.png`, `f0-desktop-settings-dark.png`, `f1-android-profil-admin-dark.png`).
- Periksa bahwa tidak ada teks terpotong, tabel meluber, gulir horizontal, tombol prototipe tersisa (`Akun contoh`, `Simulasi error`), atau label form dengan kata "opsional"/"default".
- Di setiap fase lanjutan, jalankan regresi singkat alur fase sebelumnya agar tidak ada fitur lama yang rusak.

---

## 6. Batas Biaya & Sumber Daya Pengujian
- Pengiriman email OTP selama pengujian dibatasi maksimal **10 email** per fase (gunakan mode mock/log lokal untuk unit test, dan kirim email sungguhan maksimal 2–3 kali untuk verifikasi end-to-end).
- Pengiriman push FCM selama pengujian dibatasi maksimal **10 payload** ke perangkat uji fisik.
- Seluruh pengujian dilakukan memakai tier gratis Supabase & FCM tanpa biaya tambahan.
