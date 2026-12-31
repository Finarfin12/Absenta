# Test Plan — Absenta v0.1.10

| ID | Fokus | Langkah / Kondisi | Ekspektasi |
| --- | --- | --- | --- |
| V110-01 | `formatInsufficientBalanceMessage` (1 tahun) | Proyeksi `[{ year: 2027, days: 19, available: 0, projectedRemaining: -19 }]` | Mengembalikan `'Saldo cuti tahun 2027 tidak mencukupi (tersedia 0 hari, butuh 19 hari).'` |
| V110-02 | `formatInsufficientBalanceMessage` (setengah hari & lintas tahun) | Proyeksi `[{ year: 2026, days: 2.5, available: 1, projectedRemaining: -1.5 }, { year: 2027, days: 1, available: 0, projectedRemaining: -1 }]` | Menyebut kedua tahun dengan angka akurat (`1` & `2,5`, `0` & `1`). |
| V110-03 | `formatInsufficientBalanceMessage` (saldo cukup) | Semua `projectedRemaining >= 0` | Mengembalikan `null`. |
| V110-04 | `LeaveForm.tsx` label tahun & error | Verifikasi kode `LeaveForm.tsx` | Label selalu `Sisa saldo {year.year} setelah disetujui`, pesan kurang saldo menggunakan `formatInsufficientBalanceMessage`. |
| V110-05 | `HrAdmin.tsx` kuota massal & koreksi balik | Verifikasi kode `BalanceTools` | Kartu `Bagikan Kuota Tahunan` memanggil `fn_grant_annual_quota`; baris `hr_adjustment` menampilkan tombol `Koreksi balik` yang mengisi `-entry.delta_days` & alasan koreksi. |
| V110-06 | Migrasi SQL `0012_annual_quota_bulk.sql` | Terapkan ke Supabase 5 & cek privilege | `anon = false`, `authenticated = true`, fungsi `public.fn_grant_annual_quota(integer,numeric,text)` aktif. |
| V110-07 | Build & Test | `npm test` & `npm run build` | Exit code `0`, seluruh tes lulus. |
