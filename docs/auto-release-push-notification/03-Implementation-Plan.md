# Implementation Plan — Otomatisasi Push Notification Rilis Absenta

## Fase 1 — Implementasi Kode (Delegasi ke Sonnettia, 0 sentuhan produksi)
1. **Migrasi SQL:** buat `supabase/migrations/0014_announced_releases.sql` berisi tabel `public.announced_releases`, fungsi `public.fn_announce_app_update(text, text, text)`, dan pencabutan hak akses dari `public, anon, authenticated` (`grant` hanya ke `service_role`).
2. **Edge Function:** buat `supabase/functions/notify-app-update/index.ts` dan `supabase/functions/notify-app-update/index_test.ts` (uji auth secret, validasi versi, normalisasi catatan rilis, panggil RPC sukses, dan respons idempoten `already_announced: true`).
3. **Konfigurasi Supabase:** tambahkan `[functions.notify-app-update]` (`verify_jwt = false`) di `supabase/config.toml`.
4. **GitHub Actions:** buat `.github/workflows/notify-release.yml` untuk event `release: [published]` (non-draft, non-prerelease) dan `workflow_dispatch`, membangun payload JSON secara aman via Node (`JSON.stringify`) lalu mengirim `POST` dengan `curl --fail-with-body`.
5. **Dokumentasi:** perbarui `README.md` (100% bahasa Inggris murni) dan `README.id.md` untuk menjelaskan alur otomatis notifikasi rilis.
6. **Verifikasi lokal:** jalankan `deno check`, `deno test`, `npm test`, dan `npm run build`.

## Fase 2 — Migrasi, Deploy, Secret & Verifikasi (Cloud Opustine)
1. Terapkan migrasi `0014_announced_releases.sql` ke Supabase 5 (`ergirrjijqalrgpdudct`) dan seed versi `0.1.11` ke `public.announced_releases` (karena `v0.1.11` sudah diumumkan).
2. Verifikasi privilege `anon = false`, `authenticated = false` pada `fn_announce_app_update`.
3. Buat secret acak aman dan pasang ke:
   - Supabase Edge Function secret `ABSENTA_RELEASE_WEBHOOK_SECRET`
   - GitHub Actions repository secret `ABSENTA_RELEASE_WEBHOOK_SECRET` di `Finarfin12/Absenta`
4. Deploy Edge Function `notify-app-update` ke Supabase 5 (`verify_jwt = false`).
5. Commit & push ke `main` di `Finarfin12/Absenta`.
6. Verifikasi langsung ke endpoint produksi:
   - Request tanpa secret → HTTP `401`.
   - Request dengan secret untuk `version: "0.1.11"` → HTTP `200`, `already_announced: true`, `notified_employees: 0` (0 spam, 0 data uji).
