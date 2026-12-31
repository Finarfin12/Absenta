# Implementation Plan — Absenta v0.1.11

## Fase 1 — Implementasi & Tes Lokal (Sonnettia)
Lokasi proyek: `C:\Absenta`. **Jangan sentuh DB Supabase produksi dan jangan commit/push/tag/bump versi.**

1. Buat migrasi SQL `supabase/migrations/0013_csv_import_and_approval_reminders.sql` berisi:
   - `public.fn_import_employees_csv(p_rows jsonb)` + `revoke/grant`.
   - `public.fn_send_overdue_approval_reminders(p_hours integer default 48)` + `revoke/grant`.
2. Buat `src/lib/employeeCsv.ts` dan `src/lib/employeeCsv.test.ts`:
   - Parser CSV (`parseEmployeeCsv`), generator ekspor (`buildEmployeesCsv`), dan template (`buildEmployeeCsvTemplate`).
   - Unit test `V111-01` s.d. `V111-04`.
3. Perbarui `src/features/review/HrAdmin.tsx`:
   - Tambahkan tombol **Ekspor CSV** dan **Impor CSV** pada tab `employees`.
   - Tambahkan modal impor CSV dengan tombol **Unduh template CSV**, pratinjau valid/error, dan eksekusi `rpc('fn_import_employees_csv', { p_rows })`.
4. Perbarui `src/features/notifications/routes.ts` dan tes rutenya (`routes.test.ts` atau tes terkait):
   - Pastikan `notificationRoute(requestId, 'approval_reminder')` mengembalikan `'#/persetujuan/' + requestId`.
5. Perbarui `src/features/review/ReviewQueue.tsx` (dan prop `canManageAdmin` dari `ReviewPages.tsx` jika perlu):
   - Tambahkan tombol **"Kirim pengingat >48 jam"** untuk HR / Admin Aplikasi Utama yang memanggil `rpc('fn_send_overdue_approval_reminders', { p_hours: 48 })` dan menampilkan hasil (`reminded`, `skipped`).
6. Perbarui `src/lib/leaveReceiptPdf.ts`, `src/features/leave/LeaveForm.tsx`, dan `src/features/leave/LeavePages.tsx`:
   - Tambahkan `status` & `reason` pada `LeaveReceiptData` serta ekspor `getLeavePdfMeta(status, requestCode)` dengan unit test (`V111-08`).
   - Tambahkan tombol **"Unduh draf PDF"** di `LeaveForm.tsx` saat ringkasan tersedia (teruskan `profile` dari `LeavePages.tsx`) dan buka tombol unduh PDF untuk semua status di `LeavePages.tsx` (`Detail`).
7. Jalankan verifikasi: `npm test` dan `npm run build`.

## Fase 2 — Migrasi DB, Jadwal Otomatis, Build & Rilis `v0.1.11` + GDrive (Cloud Opustine)
1. Review diff Sonnettia, terapkan `0013_csv_import_and_approval_reminders.sql` ke Supabase 5.
2. Cek apakah `pg_cron` dapat diaktifkan di Supabase 5; bila tersedia, jadwalkan `select public.fn_send_overdue_approval_reminders(48);` setiap Senin–Jumat pukul 09:00 WIB (`0 2 * * 1-5`).
3. Bump versi ke `0.1.11`, update `README.md`, commit & push ke `main`.
4. Bangun Windows NSIS + APK Android `arm64`, rilis ke GitHub Releases `v0.1.11`, dan perbarui `G:\My Drive\APLIKASI` (`v0.1.10` → `Versi Lama`, `v0.1.11` → `Versi Baru`).
