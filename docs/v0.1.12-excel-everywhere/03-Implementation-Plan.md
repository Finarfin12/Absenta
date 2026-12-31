# Implementation Plan — Absenta v0.1.12

## Fase 1 — Implementasi Kode (Sonnettia, 0 sentuhan produksi)
1. Pindahkan `read-excel-file` dari `devDependencies` ke `dependencies` di `package.json` (tanpa bump versi dulu).
2. Buat `src/lib/employeeExcel.ts` dan `src/lib/employeeExcel.test.ts` (termasuk uji round-trip buat `.xlsx` → baca ulang `.xlsx` memakai `read-excel-file`).
3. Hapus `src/lib/employeeCsv.ts` dan `src/lib/employeeCsv.test.ts`.
4. Perbarui `src/features/review/HrAdmin.tsx`: ganti impor/ekspor/template CSV menjadi Excel (`.xlsx`) dengan label UX tenang.
5. Perbarui `src/features/review/HrReport.tsx`: hapus tombol **Unduh CSV** (sisakan **Unduh Excel** dan **Unduh PDF**).
6. Cek test suite yang ada (termasuk `scripts/check-ui*.mjs` atau unit test jika ada referensi teks `'Unduh CSV'` / `'Impor CSV'`) agar tidak ada tes yang gagal.
7. Jalankan `npm test` dan `npm run build`.

## Fase 2 — Rilis & Verifikasi (Cloud Opustine)
1. Bump versi ke `0.1.12` (`package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/gen/android/app/tauri.properties`) dan perbarui `README.md` (100% EN) + `README.id.md`.
2. Commit & push ke `main` di `Finarfin12/Absenta`.
3. Bangun Windows NSIS (`Absenta_0.1.12_x64-setup.exe` + `.sig`) dan Android APK (`Absenta_0.1.12_fcm_arm64.apk`), buat `latest.json`, dan terbitkan GitHub Release `v0.1.12`.
4. Perbarui Google Drive (`G:\My Drive\APLIKASI`): pindahkan `v0.1.11` ke `Versi Lama\v0.1.11` dan salin `v0.1.12` ke `Versi Baru\v0.1.12\Android` & `Desktop`.
5. Verifikasi otomatis: pastikan GitHub Actions `Notify App Update` berjalan otomatis untuk `v0.1.12`, `public.announced_releases` mencatat `0.1.12`, dan `net._http_response` menunjukkan HTTP `200` `sent: 1` ke perangkat Android!
