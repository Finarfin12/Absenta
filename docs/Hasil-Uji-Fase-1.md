# Hasil Uji Absenta Fase 1

30 Desember 2026 · Proyek lokal `C:\Absenta` · Supabase 5 `ergirrjijqalrgpdudct`

**Status parsial.** Implementasi dan verifikasi lokal selesai. Verifikasi cloud mencakup INV-6 anonim dan hitungan data baca-saja. Migrasi Fase 1, deploy Edge Function, dan T‑01 sampai T‑03 di cloud menunggu persetujuan langsung untuk perubahan pada Supabase 5.

## Implementasi

- Beranda Terpusat memeriksa nama dan ID karyawan dengan pesan salah yang generik. Saat OTP wajib, Edge Function menyiapkan OTP enam digit dan kode disimpan dalam bentuk HMAC. SQL membatasi usia kode lima menit dan lima percobaan, serta menutup kode setelah berhasil dipakai. Saat OTP dimatikan oleh HR, saldo tersedia langsung. Saldo menghitung kuota, potongan bersih, reservasi tertunda, dan sisa dari ledger tahun berjalan.
- Login ID karyawan memakai Supabase Auth dan membuka Beranda sesuai peran. Profil dan registrasi perangkat mengikuti sesi pengguna. Akun nonaktif ditolak. Pemulihan kata sandi memverifikasi OTP Supabase Auth dan memerlukan kata sandi baru minimal delapan karakter.
- Profil menampilkan identitas baca-saja dan enam variasi jalur penyetuju. Pengaturan menampung tema, keamanan, preferensi notifikasi, sesi perangkat, dan perubahan konfigurasi khusus HR yang tercatat melalui trigger audit. Pencabutan perangkat membatasi akses RLS dan mengakhiri sesi Auth yang ditautkan.
- Pengiriman OTP menggunakan Resend. Mode uji memakai secret server, header uji yang cocok, ID `TEST-ABS-*`, dan email `test-abs-*@example.test`. Konfirmasi perubahan email memakai mekanisme konfirmasi Supabase Auth. Pengiriman push Android dan notifikasi desktop berada di luar fase ini.

## Verifikasi lokal

| Pemeriksaan | Hasil |
|---|---|
| `npm run typecheck` dan `npm run build` | Lulus |
| `npm test` | 18 lulus, termasuk 16 regresi Fase 0 |
| `cargo check --locked --manifest-path src-tauri/Cargo.toml` | Lulus pada Windows GNU. Cache `E:\BuildCache\absenta-target`. |
| `deno check supabase/functions/public-balance-check/index.ts` | Lulus |
| `npm run test:sql` | 14 kelompok lulus di PostgreSQL 18 lokal dan 14 di PGlite. Pembersihan masing-masing menghasilkan 0 baris di 12 tabel data `public` serta `auth.users` dan `auth.sessions`. |
| Playwright dan axe | Lulus pada desktop 1440×900 dan viewport Android 390×844 dengan tema Terang dan Gelap. Pemeriksaan axe WCAG AA dan luapan horizontal lulus pada semua kombinasi. |

| Skenario | Bukti lokal | Status Supabase 5 |
|---|---|---|
| T‑01 | Playwright menguji pasangan salah, OTP salah, OTP valid, tampilan empat angka, dan jalur OTP nonaktif dengan respons mock. PostgreSQL menguji cooldown, kedaluwarsa, batas percobaan, dan kode sekali pakai. | Menunggu deploy dan fixture. |
| T‑02 | Playwright menguji login lima peran, penolakan akun nonaktif, OTP pemulihan, dan login dengan kata sandi baru dengan respons mock. | Menunggu deploy dan fixture. |
| T‑03 | Playwright menguji enam profil, konfirmasi sandi salah dan berhasil, cabut perangkat, ubah notifikasi, dan pengaturan HR dengan respons mock. PostgreSQL menguji kepemilikan perangkat, penghentian sesi, dan RLS. | Menunggu migrasi dan fixture. |
| INV‑6 | PostgreSQL menolak baca tabel langsung sebagai anon dan membatasi akses detail staf lain. | REST PostgREST aktual menolak `employees`, `leave_balance_ledger`, dan `public_otp_codes`, masing-masing HTTP 401, SQLSTATE `42501`. Pengujian staf login masih lokal. |

Email terkirim selama pengujian: **0**. Pengiriman email nyata, Supabase Auth cloud untuk T‑02, aplikasi Android native, dan pengukuran pada HP fisik belum diuji.

## Bukti hitungan cloud

Query SQL baca-saja memeriksa total baris di seluruh tabel data Fase 0. Karena semuanya kosong, sisa untuk awalan `TEST-ABS-*`, `TEST-Unit *`, dan email `test-abs-*@example.test` juga **0**. Cloud tidak menerima fixture dari sesi ini. Angka tersebut merupakan bukti keadaan cloud, sementara pembersihan setelah pengujian terjadi pada database lokal.

| Tabel | Baris |
|---|---:|
| `public.audit_logs` | 0 |
| `public.approver_delegations` | 0 |
| `public.business_units` | 0 |
| `public.device_tokens` | 0 |
| `public.employees` | 0 |
| `public.holidays` | 0 |
| `public.job_titles` | 0 |
| `public.leave_approvals` | 0 |
| `public.leave_balance_ledger` | 0 |
| `public.leave_requests` | 0 |
| `public.notifications` | 0 |
| `public.public_otp_codes` | 0 |
| `auth.users` | 0 |
| `auth.sessions` | 0 |
| `public.app_settings` | 1 |

Baris pengaturan cloud `id = 1` terbaca `parallel`, `require_otp_public_balance = true`, dan `default_annual_quota = 12.0`.

```sql
select 'public.audit_logs' as tabel, count(*) as jumlah from public.audit_logs
union all select 'public.approver_delegations' as tabel, count(*) as jumlah from public.approver_delegations
union all select 'public.business_units' as tabel, count(*) as jumlah from public.business_units
union all select 'public.device_tokens' as tabel, count(*) as jumlah from public.device_tokens
union all select 'public.employees' as tabel, count(*) as jumlah from public.employees
union all select 'public.holidays' as tabel, count(*) as jumlah from public.holidays
union all select 'public.job_titles' as tabel, count(*) as jumlah from public.job_titles
union all select 'public.leave_approvals' as tabel, count(*) as jumlah from public.leave_approvals
union all select 'public.leave_balance_ledger' as tabel, count(*) as jumlah from public.leave_balance_ledger
union all select 'public.leave_requests' as tabel, count(*) as jumlah from public.leave_requests
union all select 'public.notifications' as tabel, count(*) as jumlah from public.notifications
union all select 'public.public_otp_codes' as tabel, count(*) as jumlah from public.public_otp_codes
union all select 'auth.users', count(*) from auth.users
union all select 'auth.sessions', count(*) from auth.sessions;

select approval_mode, require_otp_public_balance, default_annual_quota
from public.app_settings where id = 1;
```

## Tangkapan layar

24 PNG terverifikasi di `C:\Users\atrione\OpenBot\Shared\Absenta\screenshots\fase-1\`. Data yang terlihat berasal dari respons mock Playwright. Setiap baris memuat empat berkas sesuai pola `f1-{desktop|android}-{layar}-{light|dark}.png`.

| Layar | Bagian nama file |
|---|---|
| Beranda publik | `beranda` |
| Verifikasi OTP | `otp` |
| Masuk | `masuk` |
| Profil Staf Non-Admin | `profil` |
| Pengaturan | `pengaturan` |
| Bagian Pengaturan Aplikasi HR setelah simpan | `pengaturan-hr` |

## Berkas utama

- `src/app/App.tsx`, `src/features/`, `src/lib/account.ts`, dan `src/styles.css` memuat alur pengguna, klien Supabase, dan UI.
- `supabase/migrations/0002_absenta_accounts.sql`, `supabase/config.toml`, dan `supabase/functions/public-balance-check/index.ts` memuat backend Fase 1.
- `scripts/check-ui.mjs`, `scripts/check-sql.mjs`, dan `src/lib/validation.test.ts` dapat menjalankan ulang verifikasi.
- `.env.local` memuat URL dan publishable key proyek, dan Git mengabaikan file tersebut. `.env.example` tersedia untuk instalasi.

Setelah izin cloud diterima, jalankan migrasi dan deploy fungsi. Untuk menutup T‑01 sampai T‑03, uji fixture yang ditentukan dengan pengiriman email dimock, periksa audit HR, hapus fixture, lalu jalankan ulang query hitungan dan verifikasi nilai pengaturan.
