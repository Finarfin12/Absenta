# PRD — Otomatisasi Push Notification Rilis Absenta (`notify-app-update`)

## 1. Latar Belakang & Masalah
Setiap kali rilis baru Absenta dipublikasikan di GitHub Releases, pengumuman pembaruan (`app_update`) ke karyawan selama ini masih dikirim secara manual. Akibatnya:
- Rilis baru bisa lupa diumumkan sehingga karyawan terlambat memperbarui aplikasi.
- Pengiriman manual rawan terkirim dua kali (duplikat di Pusat Notifikasi dan Push Android).

## 2. Tujuan
Membangun alur otomatis dari GitHub Releases ke Supabase sehingga **setiap kali rilis baru Absenta dipublikasikan**, seluruh karyawan aktif langsung menerima:
1. Entri notifikasi `app_update` di **Pusat Notifikasi** (dengan deep-link ke `#/pengaturan`).
2. **Push Notification Android (FCM)** melalui Database Webhook `public.notifications` → `send-push-fcm`.
3. **Toast Windows** melalui langganan Realtime di aplikasi desktop.
4. Jaminan **tepat satu kali per versi** (anti-duplikat atomik di level database).

## 3. Cakupan
- **Termasuk:**
  - Migrasi SQL `0014_announced_releases.sql` (tabel `public.announced_releases` + fungsi RPC atomik `public.fn_announce_app_update(p_version text, p_title text, p_body text)` khusus `service_role`).
  - Edge Function `supabase/functions/notify-app-update/index.ts` beserta unit test Deno (`index_test.ts`).
  - Workflow GitHub Actions `.github/workflows/notify-release.yml` yang aktif otomatis pada event `release: types: [published]` (dan `workflow_dispatch` opsional untuk pemicu manual terverifikasi).
  - Pembaruan `supabase/config.toml`, `README.md` (100% bahasa Inggris), dan `README.id.md`.
- **Tidak termasuk:**
  - Perubahan kode frontend/Tauri (tidak memerlukan rebuild installer Windows maupun APK Android).

## 4. Kriteria Selesai
1. Permintaan tanpa header `x-absenta-release-secret` yang valid ditolak dengan HTTP `401`.
2. Permintaan valid untuk versi baru mencatat versi ke `public.announced_releases` dan menyisipkan tepat 1 baris `app_update` ke `public.notifications` untuk setiap karyawan aktif (`is_active = true`).
3. Permintaan ulang untuk versi yang sama mengembalikan `already_announced: true` dengan `notified_employees: 0` (0 duplikat).
4. Workflow GitHub Actions berjalan otomatis setiap kali rilis baru (bukan draft/prerelease) dipublikasikan di `Finarfin12/Absenta`.
