# 03 — Implementation Plan: Persistensi Sesi & Cache Profil Lokal (Absenta)

## Cakupan & Jumlah Fase
Perubahan ini murni di sisi frontend (tidak memerlukan migrasi database Supabase), sehingga dibagi menjadi **1 fase implementasi & pengujian**, dilanjutkan dengan rilis **`v0.1.7`** setelah verifikasi koordinator.

---

## Fase 1: Utilitas Cache Sesi, Pemulihan Sesi di `App.tsx`, & Uji Otomatis
- **Status saat ini:**
  - `src/lib/sessionCache.ts` — **belum ada**
  - `src/lib/account.ts` — **sebagian** (sudah memakai `createClient` dengan `detectSessionInUrl: false`, belum eksplisit `persistSession: true, autoRefreshToken: true`)
  - `src/app/App.tsx` — **sebagian** (sudah ada `onAuthStateChange` & `validate()`, namun belum memakai cache profil lokal, belum memanggil `refreshSession()` sebelum `signOut()`, belum auto-redirect dari `#/masuk`, dan belum memulihkan `account` saat `validate(true)` dengan `current === null`)
  - `src/lib/sessionCache.test.ts` — **belum ada**
  - `src/app/App.session.test.tsx` — **belum ada**
- **Tugas:**
  1. Buat `src/lib/sessionCache.ts` sesuai kontrak di `02-Arsitektur.md` (`ACCOUNT_CACHE_KEY`, `ACCOUNT_CACHE_TTL_MS = 30 hari`, `readAccountCache`, `writeAccountCache`, `clearAccountCache`).
  2. Perbarui `src/lib/account.ts` untuk menegaskan opsi `persistSession: true, autoRefreshToken: true, detectSessionInUrl: false` pada `createClient`.
  3. Perbarui `src/app/App.tsx`:
     - Hidrasi awal `account` dari `readAccountCache()` dan set `checking = !!supabase && !cached`.
     - Perbaiki efek redirect agar mencakup `page === 'home' || page === 'login'` dengan menghormati `pendingRoute.current`.
     - Pertahankan `account` dari cache saat `INITIAL_SESSION` cocok dengan `cached.authId`, dan bersihkan cache jika `session === null` atau `authId` berbeda.
     - Tambahkan pemanggilan `client.auth.refreshSession()` satu kali sebelum memutus sesi ketika `loadProfile()` mengembalikan `null`.
     - Pastikan `validate()` pada `visibilitychange` dan interval 30 detik memulihkan sesi penuh jika `account` masih `null`.
     - Perbarui cache saat `validate()` berhasil dan saat `updatePreferences()` dipanggil; bersihkan cache saat `signOut()`.
  4. Tulis unit & integration test di `src/lib/sessionCache.test.ts` dan `src/app/App.session.test.tsx` mencakup seluruh skenario di `04-Test-Plan.md`.
  5. Jalankan `npm test` dan `npm run build` hingga 100% lulus tanpa error.
- **Kriteria Lulus Fase 1:**
  - Seluruh skenario `SC-01` s.d. `SC-08` di `04-Test-Plan.md` lulus.
  - Seluruh tes lama (62 tes) tetap lulus tanpa regresi (`npm test` exit 0).
  - `npm run build` (`tsc --noEmit && vite build`) exit 0.
  - Tidak ada perubahan ke database Supabase, tidak ada commit/push/tag, dan tidak menyentuh file `src-tauri/gen/schemas/*`.

---

## Tahap Pasca-Fase 1 (Oleh Koordinator setelah Verifikasi)
- Review diff & bukti hasil uji dari agen pelaksana.
- Commit, push ke `main`, naikkan versi ke `0.1.7`, build Windows NSIS + Android APK, terbitkan GitHub Release `v0.1.7`, dan kirim Push FCM pembaruan.
