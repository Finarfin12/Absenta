# Hasil Uji Absenta Fase 0

30 Desember 2026 · Proyek lokal `C:\Absenta`

## Hasil verifikasi

| Pemeriksaan | Hasil |
|---|---|
| `npm run typecheck` | Lulus, 0 error TypeScript |
| `npm run build` | Lulus, Vite 7.3.8 menghasilkan `dist/` |
| `cargo check --locked --manifest-path src-tauri/Cargo.toml` | Lulus pada Windows GNU, Tauri 2.13.1. Cache kompilasi di `E:\BuildCache\absenta-target`. |
| `cargo fmt --check --manifest-path src-tauri/Cargo.toml` | Lulus |
| Vitest hari kerja | 5 lulus, 0 gagal. Akhir pekan, hari libur, lintas tahun, tanggal terbalik, dan rentang tanpa hari kerja tercakup. |
| Vitest setengah hari | 5 lulus, 0 gagal. Sesi pagi dan siang bernilai 0,5. Rentang multi-hari, akhir pekan, dan hari libur ditolak. |
| Vitest matriks | 6 lulus, 0 gagal. Staf Non-Admin 3, Staf Admin 4, AM 3, PM 2, HR 0, GM 0. |
| Migrasi dan seed | 12 kelompok lulus di PostgreSQL 18.4 lokal, dengan skema `auth` dan role Supabase tiruan. Tes PGlite juga dijalankan sebagai pemeriksaan lokal. |
| UI | 4 kombinasi layar dan tema lulus di Chromium, 14 PNG. Pemeriksaan mencakup navigasi, luapan horizontal, error inline, dialog, penyimpanan preferensi, tema sistem, dan axe WCAG AA. |

Untuk toolchain Windows GNU host ini, jalankan Cargo dengan `E:\BuildCache\absenta-tools\w64devkit\bin` pada PATH proses dan `RUSTFLAGS=-Lnative=E:/BuildCache/absenta-tools/compat-lib`. Folder kompatibilitas ini berisi arsip `libgcc_eh.a` dari toolchain Rust lokal. Pengaturan tersebut dipakai hanya di proses uji.

## Bukti SQL

- Migrasi membuat 13 tabel dengan RLS aktif. Seed tetap satu baris setelah dijalankan dua kali.
- Dua koneksi PostgreSQL secara bersamaan mengirim persetujuan akhir yang sama. Keduanya menerima status `approved` dan ledger mencatat satu potongan sebesar `-0,5` hari.
- Saldo 12 hari menjadi 11,5 tersedia saat pengajuan 0,5 hari menunggu dan ledger menjadi 11,5 setelah disetujui. Pembatalan oleh HR menulis satu refund `+0,5` dan mengembalikan saldo ke 12.
- HR dan GM masing-masing langsung mendapat status `approved` dengan 0 baris approval, 1 potongan saldo, dan 1 notifikasi `info_notice` ke peran eksekutif lain dalam fixture.
- Role `anon` ditolak saat membaca `employees`, `leave_balance_ledger`, `public_otp_codes`, dan view kalender. Staf lain mendapat ringkasan kalender tanpa alasan atau path lampiran. Penonaktifan karyawan mencabut perangkat dan akses data.
- Pengujian juga memeriksa urutan berjenjang, delegasi PM, penolakan, audit konfigurasi, dan ledger append-only.

Query pembersihan di PostgreSQL lokal menghasilkan hitungan berikut sebelum cluster dihentikan.

| Tabel | Sisa |
|---|---:|
| `public.employees` | 0 |
| `auth.users` | 0 |
| `public.business_units` | 0 |
| `public.job_titles` | 0 |
| `public.holidays` | 0 |
| `public.leave_requests` | 0 |
| `public.leave_approvals` | 0 |
| `public.leave_balance_ledger` | 0 |
| `public.approver_delegations` | 0 |
| `public.notifications` | 0 |
| `public.device_tokens` | 0 |
| `public.public_otp_codes` | 0 |
| `public.audit_logs` | 0 |

## File dan tangkapan layar

- `_legacy_prototype/` berisi empat file prototipe lama. SHA-256 keempat dokumen spesifikasi cocok dengan lampiran asli.
- `src/app/`, `src/components/ui.tsx`, `src/features/`, dan `src/styles.css` berisi shell, pengaturan, dan komponen.
- `src-tauri/` berisi konfigurasi jendela, ikon, dan entry point Rust. `.cargo/config.toml` mengarahkan cache ke drive E.
- `supabase/migrations/0001_absenta_core.sql` dan `supabase/seed.sql` berisi migrasi dan konfigurasi awal.
- `src/lib/leave.test.ts`, `scripts/check-sql.mjs`, dan `scripts/check-ui.mjs` berisi uji yang dapat dijalankan ulang.
- Folder tangkapan layar `C:\Users\atrione\OpenBot\Shared\Absenta\screenshots\fase-0\` berisi pasangan `light` dan `dark` untuk shell desktop, Pengaturan desktop, shell Android, Pengaturan Android, Pengaturan HR desktop, Pengaturan HR Android, dan bagian Notifikasi Android.

## Batas verifikasi

Shell mengecek validasi dan menampilkan status layanan akun. Login, OTP, perubahan akun, registrasi perangkat, push, kalender realtime, dan UI pengajuan cuti terhubung dijadwalkan pada fase berikutnya. Pengaturan Aplikasi HR diverifikasi melalui fixture peran lokal dengan nilai konfigurasi awal. Keluaran Android 390×844 berasal dari viewport Chromium. Inisialisasi proyek Android native tertahan karena SDK dan NDK belum tersedia di host. Pengujian APK dan HP fisik termasuk Fase 4.

Supabase cloud masih menunggu pilihan slot proyek. Seluruh perubahan Git berada di repositori lokal tanpa remote atau publikasi.

