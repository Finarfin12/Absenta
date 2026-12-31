# PRD — Absenta v0.1.12: Semua Impor & Ekspor Memakai Excel (`.xlsx`)

## 1. Latar Belakang & Masalah
Pengguna HR dan operasional sehari-hari bekerja dengan Microsoft Excel (`.xlsx`). File CSV sering bermasalah dengan pemisah koma/titik koma pada pengaturan regional Excel Indonesia dan terasa kurang akrab dibanding file Excel langsung.

## 2. Tujuan
Mengganti seluruh alur impor, ekspor, dan template berbasis CSV di Absenta menjadi **Excel (`.xlsx`)**:
1. **Master Karyawan HR:**
   - **Ekspor Excel** (`karyawan-absenta.xlsx`) dengan header tebal dan lebar kolom rapi.
   - **Unduh template Excel** (`template-karyawan-absenta.xlsx`) siap isi di Excel.
   - **Impor Excel** (`.xlsx`) dengan pembacaan sheet pertama, pratinjau jumlah baris valid & daftar error per nomor baris Excel, lalu kirim ke RPC `fn_import_employees_csv`.
2. **Laporan HR:**
   - Menghilangkan tombol **Unduh CSV**, menyisakan **Unduh Excel** dan **Unduh PDF** saja.

## 3. Cakupan
- **Termasuk:**
  - Modul `src/lib/employeeExcel.ts` + unit test `src/lib/employeeExcel.test.ts`.
  - Pembaruan `src/features/review/HrAdmin.tsx` (Ekspor Excel, Impor Excel, Template Excel).
  - Pembaruan `src/features/review/HrReport.tsx` (hapus tombol Unduh CSV).
  - Pemindahan `read-excel-file` ke `dependencies` di `package.json`.
  - Penghapusan `src/lib/employeeCsv.ts` & `src/lib/employeeCsv.test.ts`.
  - Pembaruan `README.md` (100% bahasa Inggris) & `README.id.md`.
- **Tidak termasuk:**
  - Migrasi database baru (RPC `fn_import_employees_csv` sudah menerima payload JSON array sehingga 100% kompatibel tanpa ubah DB).

## 4. Kriteria Selesai
1. Tidak ada lagi tombol CSV di UI Karyawan HR maupun Laporan HR.
2. Template Excel dan hasil Ekspor Excel dapat dibuka langsung di Excel maupun dibaca ulang oleh parser Impor Excel (`round-trip` lulus di unit test).
3. Seluruh tes (`npm test`) dan build (`npm run build`) lulus dengan exit code 0.
