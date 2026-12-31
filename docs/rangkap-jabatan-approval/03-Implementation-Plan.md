# 03 — Implementation Plan: Rangkap Jabatan Approver & Alur Persetujuan Fungsional

## Ringkasan Fase
Pekerjaan dipecah menjadi **2 fase terpisah** agar migrasi database bisa diverifikasi tuntas sebelum perubahan UI dan rilis aplikasi.

---

### Fase 1 — Migrasi Database & Verifikasi Logika Persetujuan (Supabase 5)
- **Status saat ini:** Belum dimulai.
- **File terkait:**
  - `C:\Absenta\supabase\migrations\0009_flexible_approver_routing.sql` *(baru)*
- **Tugas:**
  1. Buat migrasi `0009_flexible_approver_routing.sql`:
     - Tambah kolom `public.job_titles.default_approver_id`.
     - Perbarui `absenta_private.validate_hr_master()`.
     - Perbarui `absenta_private.resolve_approver()` dan `absenta_private.approval_chain()` dengan resolusi 3-tingkat (`assigned_am_id → default_approver_id → default_am_id`) dan deduplikasi otomatis berdasarkan `assigned_approver_id` (pertahankan `sequence_order` tertinggi).
     - Perbarui `public.fn_decide_leave()`, `public.fn_review_workspace()` (termasuk `assigned_job_title`), dan `public.fn_mcp_pending_approvals()`.
  2. Terapkan migrasi ke proyek Supabase 5 (`ergirrjijqalrgpdudct`) menggunakan `apply_migration`.
  3. Jalankan seluruh skenario uji database di `04-Test-Plan.md` (bagian Uji Database & Invarian) menggunakan data uji bertanda `TEST-RJ-*` lalu bersihkan data uji hingga sisa nol.
- **Kriteria Lulus Fase 1:**
  - Migrasi terpasang bersih tanpa error.
  - Semua 6 skenario rantai persetujuan (Finance, Unit GM, Marketing 4 lapis, Marketing 3 lapis satu unit dengan MM, Admin 4 lapis, Staff normal 3 lapis) lulus 100%.
  - Tidak ada data uji `TEST-RJ-*` yang tersisa di database.

---

### Fase 2 — Pembaruan UI Administrasi, Antrean Persetujuan, PDF, & Build
- **Status saat ini:** Belum dimulai (menunggu Fase 1 lulus).
- **File terkait:**
  - `C:\Absenta\src\features\review\api.ts` *(ada — sebagian)*
  - `C:\Absenta\src\features\review\HrAdmin.tsx` *(ada — sebagian)*
  - `C:\Absenta\src\features\review\ReviewQueue.tsx` *(ada — sebagian)*
  - `C:\Absenta\src\lib\leaveReceiptPdf.ts` *(ada — sebagian)*
- **Tugas:**
  1. Perbarui `api.ts` (`Job.default_approver_id`, `ReviewApproval.assigned_job_title`).
  2. Perbarui `HrAdmin.tsx`:
     - Dropdown `PM Unit` menampilkan `pm`, `hr`, `gm`.
     - Dialog `Jabatan` menampilkan checkbox + dropdown `Atasan Fungsional Default` (`am`, `pm`).
     - Dialog `Karyawan` memperbarui label & opsi dropdown `Atasan Fungsional` (`am`, `pm`).
     - Daftar `Karyawan` & `Jabatan` menampilkan ringkasan penugasan PM unit / Atasan Fungsional Default.
  3. Perbarui `ReviewQueue.tsx` & `leaveReceiptPdf.ts` untuk menampilkan `assigned_job_title` pada tahap Layer-1 (`am`).
  4. Jalankan unit test (`npm test`), typecheck/build (`npm run build`), dan verifikasi tampilan mode terang & gelap di `04-Test-Plan.md`.
- **Kriteria Lulus Fase 2:**
  - `npm test` dan `npm run build` lulus tanpa error.
  - Seluruh skenario uji UI & regresi di `04-Test-Plan.md` lulus dengan bukti screenshot mode terang dan gelap.
  - Tidak ada perubahan tidak diminta pada file `src-tauri/gen/schemas/*` yang sudah ada.
  - *(Opsional setelah disetujui user)*: Bump versi & rilis `v0.1.6` (`.exe` & `.apk`).
