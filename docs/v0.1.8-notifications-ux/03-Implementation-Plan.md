# 03 — Implementation Plan: Perbaikan Notifikasi, Deep-Link, Status Offline, & Pencarian Karyawan (Absenta v0.1.8)

## Pembagian Fase (2 Fase Berurutan)

### Fase 1: Migrasi Database `0010_clear_read_notifications.sql`
- **Status saat ini:** `supabase/migrations/0010_clear_read_notifications.sql` — **belum ada**.
- **Tugas:**
  1. Buat file lokal `C:\Absenta\supabase\migrations\0010_clear_read_notifications.sql` berisi fungsi `public.fn_clear_read_notifications()`.
  2. Terapkan migrasi ke Supabase 5 (`ergirrjijqalrgpdudct`) menggunakan `apply_migration`.
  3. Jalankan uji database `NDB-01` s.d. `NDB-03` di `04-Test-Plan.md` (dalam transaksi rollback / data uji `TEST-NOTIF-*` lalu bersihkan sampai sisa 0).
- **Kriteria Lulus Fase 1:**
  - Migrasi diterapkan sukses di Supabase 5.
  - `NDB-01` s.d. `NDB-03` lulus 100%, sisa data uji `TEST-NOTIF-*` = `0`.
  - Tidak mengubah `src/` maupun `src-tauri/`.

### Fase 2: Frontend, Native Android/Windows, & Pengujian Otomatis
- **Status saat ini:**
  - `src/features/notifications/routes.ts` — **sebagian** (belum ada `app_update` / `holiday_announcement` & `hasUnreadDbUpdate`)
  - `src/features/notifications/NotificationCenter.tsx` — **sebagian** (belum ada tombol `Hapus yang dibaca`)
  - `src/app/App.tsx` — **sebagian** (masih ada typo `Memuat halaman?`, belum ada offline banner & deduplikasi badge update)
  - `src/styles.css` — **sebagian** (belum ada `.offline-banner`)
  - `src/features/review/HrAdmin.tsx` — **sebagian** (`Cari karyawan` baru mencari nama & ID karyawan)
  - `src-tauri/src/windows_notifications.rs` — **sebagian** (`target` masih `None` saat `request_id` kosong)
  - `src-tauri/gen/android/app/src/main/java/id/absenta/app/AndroidPushPlugin.kt` — **sebagian** (`capture` masih menolak `request_id` kosong)
- **Tugas:**
  1. Perbarui seluruh file di atas sesuai `02-Arsitektur.md`.
  2. Tulis unit/integration test di `src/features/notifications/routes.test.ts` dan `src/features/review/hr-search.test.ts` (serta uji tambahan untuk `NotificationCenter` / offline banner).
  3. Jalankan `npm test`, `npm run build`, dan `cargo check --manifest-path src-tauri/Cargo.toml` hingga lulus 100%.
- **Kriteria Lulus Fase 2:**
  - Seluruh skenario `NUI-01` s.d. `NUI-06` di `04-Test-Plan.md` lulus.
  - `npm test` (75 tes lama + tes baru), `npm run build`, dan `cargo check` exit 0.
  - Tidak ada commit/push/tag, tidak menyentuh DB produksi di Fase 2, tidak mengubah `src-tauri/gen/schemas/*`.

---

## Tahap Pasca-Fase 2 (Oleh Koordinator)
- Verifikasi bukti, commit & push ke `main`, naikkan versi ke `0.1.8`, build Windows NSIS + Android APK, terbitkan GitHub Release `v0.1.8`, dan kirim Push FCM bila diminta.
