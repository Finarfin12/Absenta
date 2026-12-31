# Test Plan — Absenta v0.1.12

| ID | Fokus Uji | Metode | Kriteria Lulus |
| --- | --- | --- | --- |
| V112-01 | Parse baris Excel valid (header EN & ID, boolean/angka/teks `is_active`) | `vitest run` (`src/lib/employeeExcel.test.ts`) | Semua baris valid ter-parse dengan tepat |
| V112-02 | Validasi baris Excel invalid (email/peran/kolom wajib kosong) | `vitest run` (`src/lib/employeeExcel.test.ts`) | Mengembalikan daftar error dengan nomor baris Excel yang akurat |
| V112-03 | Round-trip Ekspor Excel & Template Excel (`.xlsx`) | `vitest run` (`src/lib/employeeExcel.test.ts`) | Blob `.xlsx` dari `buildEmployeesExcelBlob` & `buildEmployeeExcelTemplateBlob` valid dan bisa dibaca balik dengan hasil identik |
| V112-04 | UI bebas CSV di HR Karyawan & Laporan HR | Review statis & build (`HrAdmin.tsx`, `HrReport.tsx`) | Hanya ada Ekspor/Impor/Template Excel di Karyawan HR dan Unduh Excel & PDF di Laporan HR |
| V112-05 | Regresi test & build proyek | `npm test` & `npm run build` | Semua test lulus & build exit code `0` |
| V112-06 | Otomatisasi Push Notification Rilis `v0.1.12` (Fase 2) | GitHub Actions + `public.announced_releases` + `net._http_response` | Rilis `v0.1.12` otomatis memicu push Android 1x (`status_code: 200`, `sent >= 1`) tanpa langkah manual |
