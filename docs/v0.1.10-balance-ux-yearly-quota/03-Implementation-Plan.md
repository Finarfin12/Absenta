# Implementation Plan — Absenta v0.1.10

## Fase 1 — Implementasi & Tes Lokal (Sonnettia)
Lokasi proyek: `C:\Absenta`. **Jangan menyentuh DB Supabase produksi dan jangan commit/push/tag/bump versi.**

1. Buat migrasi SQL `supabase/migrations/0012_annual_quota_bulk.sql` sesuai `02-Arsitektur.md` (`fn_grant_annual_quota` + `revoke/grant`).
2. Perbarui `src/lib/leavePreview.ts`:
   - Tambahkan dan ekspor `formatInsufficientBalanceMessage(projections)`.
   - Tambahkan unit test di `src/lib/leavePreview.test.ts` (atau file test baru `src/lib/leavePreview.balance.test.ts` bila belum ada).
3. Perbarui `src/features/leave/LeaveForm.tsx`:
   - Selalu tampilkan tahun pada label `Sisa saldo {year.year} setelah disetujui`.
   - Gunakan `formatInsufficientBalanceMessage(years)` untuk pesan saldo tidak mencukupi (tampil langsung di ringkasan saat kurang & dipakai pada `issues.balance`).
4. Perbarui `src/features/review/HrAdmin.tsx` (`BalanceTools`):
   - Tambahkan kartu **"Bagikan Kuota Tahunan"** (`fn_grant_annual_quota`) dengan feedback jumlah `granted` dan `skipped`.
   - Ubah `delta` dan `reason` di kartu **"Sesuaikan Saldo"** menjadi controlled state, lalu tambahkan tombol sekunder **"Koreksi balik"** pada baris Buku Besar dengan `entry.entry_type === 'hr_adjustment'` yang mengisi `-entry.delta_days` dan `'Koreksi: ' + (entry.description || 'Penyesuaian saldo')` serta memfokuskan form.
5. Tambahkan unit test untuk helper koreksi balik / pesan saldo dan jalankan:
   - `npm test`
   - `npm run build`

## Fase 2 — Migrasi DB, Bump Versi, Build & Rilis `v0.1.10` + GDrive (Cloud Opustine)
1. Review diff Sonnettia dan terapkan `0012_annual_quota_bulk.sql` ke Supabase 5 (`ergirrjijqalrgpdudct`).
2. Bump versi ke `0.1.10` (`package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `README.md` / `CHANGELOG`), commit & push ke `main`.
3. Bangun installer Windows NSIS + APK Android `arm64`, unggah ke GitHub Releases `v0.1.10` + `latest.json`, verifikasi endpoint `app-update`.
4. Pindahkan `v0.1.9` ke `G:\My Drive\APLIKASI\Versi Lama\v0.1.9\` dan taruh `v0.1.10` di `G:\My Drive\APLIKASI\Versi Baru\v0.1.10\{Android,Desktop}`.
