# Absenta

Absenta adalah aplikasi cuti tahunan untuk Windows dan Android. Fase 1 menambahkan cek saldo publik, login karyawan, pemulihan kata sandi, Profil, dan Pengaturan akun pada tampilan Terpusat.

## Jalankan secara lokal

```powershell
cd C:\Absenta
npm ci
if (-not (Test-Path .env.local)) { Copy-Item .env.example .env.local }
npm run dev
```

Isi `VITE_SUPABASE_URL` dan `VITE_SUPABASE_PUBLISHABLE_KEY` di `.env.local` sebelum membuka `http://127.0.0.1:1420`. Terapkan migrasi dan seed, lalu deploy `public-balance-check` dengan konfigurasi di `supabase/config.toml`. Atur `RESEND_API_KEY` dan `ABSENTA_MAIL_FROM` sebagai secret Edge Function untuk pengiriman OTP. Hubungkan setiap karyawan ke pengguna Supabase Auth dengan email terverifikasi.

Untuk lingkungan uji terisolasi, Edge Function dapat memakai `ABSENTA_TEST_DELIVERY_KEY`. Kode dikembalikan tanpa mengirim email hanya jika header `x-absenta-test` cocok serta ID dan email memakai awalan uji yang ditentukan. Kosongkan secret ini di Production dan simpan di luar file env frontend.

Tema tersimpan di perangkat. Preferensi notifikasi, sesi perangkat, dan pengaturan aplikasi HR tersimpan di Supabase. Pengiriman push berada di luar fase ini.

Jendela Windows dikonfigurasi untuk 1440×900 piksel logis. Frontend juga diuji pada 390×844. Siapkan [prasyarat Tauri](https://v2.tauri.app/start/prerequisites/) sebelum menjalankan `npm run tauri -- dev`. **Cache Rust Windows memakai `E:\BuildCache\absenta-target`** melalui `.cargo/config.toml`. Jika drive itu tidak tersedia, tentukan lokasi lain lewat `CARGO_TARGET_DIR`. Untuk menghasilkan proyek native Android, siapkan Android SDK, NDK, dan JDK, lalu jalankan `npm run tauri -- android init`.

## Verifikasi

```powershell
npm run typecheck
npm run build
npm test
npm run test:sql
cargo check --locked --manifest-path src-tauri/Cargo.toml
npx playwright install chromium
node scripts/check-ui.mjs
```

Uji SQL memakai PGlite dalam memori. Untuk menguji persetujuan serentak pada PostgreSQL native, isi `$env:ABSENTA_PG_BIN` dengan path folder `bin` PostgreSQL lokal sebelum menjalankan `npm run test:sql`. Runner membuat cluster sementara yang hanya menerima koneksi loopback, memeriksa sisa data uji, dan menghentikan cluster. Skrip Playwright menguji build frontend dengan respons Supabase mock, memeriksa WCAG AA lewat axe, dan menyimpan tangkapan layar ke `.qa/screenshots`. Untuk mengganti tujuan, sertakan path sebagai argumen pertama. Pengujian ini mengirim 0 email.

## File utama

| Path | Isi |
|---|---|
| `src/app`, `src/features` | Navigasi, Beranda Terpusat, tema, dan Pengaturan |
| `src/components/ui.tsx`, `src/styles.css` | Komponen aksesibel, warna semantik, grid 8 px, dan radius kartu 12 px |
| `src/lib/leave.ts` | Validasi hari kerja, setengah hari, dan matriks penyetuju |
| `src-tauri` | Entry point Rust, konfigurasi jendela Windows, dan ikon |
| `supabase/migrations/0001_absenta_core.sql` | 13 tabel, proyeksi kalender, RLS, dan RPC transaksi cuti |
| `supabase/migrations/0002_absenta_accounts.sql` | Preferensi akun, pencabutan sesi perangkat, dan RPC saldo khusus service role |
| `supabase/functions/public-balance-check/index.ts` | Cek saldo publik, login ID karyawan, dan pemulihan kata sandi |
| `supabase/seed.sql` | Satu baris pengaturan perusahaan dengan mode Paralel, OTP saldo publik aktif, dan kuota 12 hari |
| `_legacy_prototype` | Arsip prototipe awal |

## Kontrak database

Isi baris tunggal pengaturan sebelum menerima pengajuan. Perusahaan dapat menetapkan AM bawaan dan memilih HR serta GM penanggung jawab. Jika HR atau GM belum ditetapkan, jalur hanya dibentuk bila ada tepat satu karyawan aktif yang memenuhi peran tersebut. Konfigurasi penyetuju yang kurang atau ambigu memblokir pengajuan. Setiap pengajuan menyimpan mode dan daftar penyetuju saat dikirim. Pengajuan lintas tahun mereservasi dan memotong hari kerja berdasarkan tahun kalender masing-masing. Status verifikasi cloud tersedia di laporan uji.

[Design system](docs/Design-System.md) · [English README](README.md)

[Hasil Uji Fase 1](docs/Hasil-Uji-Fase-1.md)
