# Arsitektur — Absenta v0.1.12 (Excel Everywhere)

## 1. Dependensi
- `write-excel-file` (sudah ada di `dependencies`) → dipakai via `write-excel-file/universal-single-thread` untuk membuat `.xlsx` di browser, Windows Tauri, dan Android WebView.
- `read-excel-file` (dipindahkan dari `devDependencies` ke `dependencies`) → dipakai via `read-excel-file/browser` untuk membaca sheet pertama file `.xlsx` di browser/Tauri.

## 2. Modul `src/lib/employeeExcel.ts`
- **Tipe:** `EmployeeExcelRow`, `EmployeeExcelError`, `EmployeeExcelParseResult`.
- **Header & Alias:** mendukung header EN/ID (case-insensitive, spasi/tanda hubung dinormalisasi ke `_`):
  - `employee_code` / `kode` / `kode_karyawan` / `id_karyawan`
  - `full_name` / `nama` / `nama_lengkap`
  - `email` / `email_kerja`
  - `role` / `peran` (`staff` | `am` | `pm` | `hr` | `gm`)
  - `job_title_name` / `job_title` / `jabatan`
  - `business_unit_name` / `business_unit` / `bisnis_unit` / `unit`
  - `is_active` / `aktif` / `status` (boolean Excel `true`/`false`, angka `1`/`0`, atau teks `aktif`/`nonaktif`/`ya`/`tidak`)
- **Fungsi:**
  - `parseEmployeeSheetRows(sheetRows: readonly (readonly unknown[])[]): EmployeeExcelParseResult` — parser murni yang menormalisasi setiap sel (string/number/boolean/null), melewati baris kosong, dan melaporkan error dengan nomor baris Excel yang akurat (1-based).
  - `parseEmployeeExcelFile(file: File | Blob): Promise<EmployeeExcelParseResult>` — memuat `read-excel-file/browser` secara dinamis, membaca `file`, dan meneruskan ke `parseEmployeeSheetRows`.
  - `buildEmployeesExcelBlob(workers, units, jobs): Promise<Blob>` — membuat workbook `.xlsx` dengan sheet `'Karyawan'`, header tebal, dan lebar kolom proporsional.
  - `buildEmployeeExcelTemplateBlob(): Promise<Blob>` — membuat workbook `.xlsx` template dengan header standar dan 1 baris contoh.

## 3. Perubahan UI
- **`src/features/review/HrAdmin.tsx`:**
  - Tombol di tab `employees`: **Ekspor Excel** (`karyawan-absenta.xlsx`) dan **Impor Excel**.
  - Modal **Impor Karyawan (Excel)**:
    - Tombol **Unduh template Excel** (`template-karyawan-absenta.xlsx`).
    - Input file `type="file"` dengan `accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"` dan label tenang `Pilih file Excel`.
    - Pratinjau jumlah baris siap impor + daftar error per baris (maks 10 tampil).
    - Tombol **Impor sekarang** memanggil `rpc('fn_import_employees_csv', { p_rows })`.
- **`src/features/review/HrReport.tsx`:**
  - Hapus tombol **Unduh CSV**; hanya tampilkan **Unduh Excel** dan **Unduh PDF**.
  - Pastikan tidak memecah test lain di `report-export.ts` (tetap pertahankan tipe atau cek apakah ada test yang memanggil `exportReport(..., 'csv')`).
