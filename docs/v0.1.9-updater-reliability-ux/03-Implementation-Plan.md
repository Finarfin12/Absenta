# Implementation Plan — Absenta v0.1.9

Karena tidak ada migrasi database, implementasi dikerjakan dalam **1 fase tunggal** oleh **Sonnettia**, diikuti verifikasi, bump versi, commit, build paket, dan rilis oleh **Cloud Opustine**.

## Fase 1 — Implementasi Kode & Pengujian Otomatis (Sonnettia)
1. **Rust Windows Tray & Updater (`F-01`):**
   - Edit `src-tauri/src/windows_notifications.rs`: tambah `ALLOW_CLOSE` (`AtomicBool`), cek di `CloseRequested`, ekspor command `set_allow_close(allow: bool)`.
   - Edit `src-tauri/src/lib.rs`: daftarkan `windows_notifications::set_allow_close` di handler Windows.
2. **Updater Frontend & Pengecekan Berkala (`F-01`, `F-05`):**
   - Edit `src/lib/updater.ts`: panggil `set_allow_close(true)` sebelum `downloadAndInstall`, reset `set_allow_close(false)` bila gagal.
   - Edit `src/app/App.tsx`: jadwalkan pengecekan update berkala tiap 6 jam & saat event `online`.
3. **Unduh Lampiran Native & Filter Status `Cuti saya` (`F-02`, `F-06`):**
   - Edit `src/lib/leave-api.ts`: tambah parameter opsional `status?: LeaveStatus | null` di `listRequests`.
   - Edit `src/features/leave/LeavePages.tsx`: gunakan `downloadBlob` di `Detail.downloadAttachment`, dan tambahkan filter status di `Requests`.
4. **Realtime DELETE Notifikasi & Typo Profil (`F-03`, `F-04`):**
   - Edit `src/features/notifications/useNotifications.ts`: tambah listener `DELETE` pada channel realtime.
   - Edit `src/features/profile/Profile.tsx`: ganti `Memuat delegasi?` → `Memuat delegasi…`.
5. **Pencarian Cepat `Antrean persetujuan`, Tombol Keluar di Profil, & Nada Dering Push Android (`F-07`, `F-08`, `F-09`):**
   - Edit `src/features/review/ReviewQueue.tsx`: ekspor & gunakan `matchesReviewSearch(row, query)` serta input pencarian tenang di daftar antrean.
   - Edit `src/app/App.tsx` & `src/features/profile/Profile.tsx`: teruskan `signOut` dan tampilkan tombol `Keluar` (ikon `LogOut`, disabled saat memproses) di halaman Profil.
   - Edit `AndroidPushPlugin.kt`, `AndroidManifest.xml`, `supabase/functions/send-push-fcm/index.ts`, dan `supabase/functions/broadcast-announcement/index.ts` untuk kanal baru `absenta_alerts_v2` (`IMPORTANCE_HIGH`, suara notifikasi default, getar, `sound: 'default'`).
6. **Penulisan & Eksekusi Tes (`V19-01` s.d. `V19-06`):**
   - Tambah/perbarui unit test Vitest sesuai `04-Test-Plan.md`.
   - Jalankan `npm test`, `npm run build`, dan `cargo check --manifest-path C:\Absenta\src-tauri\Cargo.toml`.
   - Pastikan 0 query/sentuhan ke database Supabase produksi dan tidak melakukan commit/push/tag.

## Fase 2 — Rilis `v0.1.9` (Cloud Opustine)
1. Review diff & hasil tes dari Sonnettia.
2. Naikkan versi ke `0.1.9` di `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `README.md`, `README.id.md`, dan `CHANGELOG` (jika ada).
3. Commit & push ke `main` (repo `Finarfin12/Absenta`).
4. Build Windows NSIS (`.exe` + `.sig`) dan Android APK (`arm64`, keystore rilis), unggah ke GitHub Releases `v0.1.9` beserta `latest.json`, dan verifikasi endpoint `app-update`.
