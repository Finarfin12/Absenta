# 01 — PRD: Rangkap Jabatan Approver & Alur Persetujuan Fungsional (Absenta)

## 1. Masalah yang Diselesaikan
Struktur organisasi perusahaan memiliki tiga kondisi nyata yang saat ini terblokir atau tidak didukung oleh aturan persetujuan Absenta:
1. **HR merangkap PM Unit Finance:** akun HR hanya bisa memegang `role = 'hr'`, sehingga tidak dapat ditunjuk sebagai `pm_employee_id` di unit Finance dan pengajuan cuti karyawan Finance gagal.
2. **GM merangkap PM di unit bisnis lain:** akun GM (`role = 'gm'`) tidak dapat ditunjuk sebagai `pm_employee_id` di unit bisnis yang dipimpinnya.
3. **Alur Marketing (4 lapis):** karyawan Marketing berada di masing-masing unit bisnis yang sudah ada dan wajib mendapat persetujuan **Marketing Manager (MM)** terlebih dahulu sebelum PM unitnya (`MM → PM → HR → GM`), sementara Marketing Manager sendiri juga berperan sebagai **PM** di salah satu unit bisnis.

## 2. Keputusan User yang Sudah Dikunci
- **Model penugasan ("1 KTP + Surat Tugas"):** setiap akun tetap memiliki **1 peran utama (`role`)** tertinggi (`staff`, `am`, `pm`, `hr`, `gm`). Rangkap jabatan dibaca otomatis dari penugasan di **Unit Bisnis (`pm_employee_id`)** dan **Atasan Fungsional (`job_titles.default_approver_id` / `employees.assigned_am_id`)** — tidak membuat akun ganda dan tidak menggunakan dropdown bebas di form karyawan.
- **Deduplikasi otomatis (1 orang = 1× klik setuju):** jika orang yang sama muncul lebih dari 1× dalam satu rantai persetujuan (`MM = PM`, `PM = HR`, atau `PM = GM`), sistem otomatis meleburnya menjadi **1 tahap persetujuan saja** pada posisi tertingginya:
  - Unit Finance (`PM = HR`) → `(Atasan Fungsional jika ada) → HR → GM`
  - Unit yang PM-nya GM (`PM = GM`) → `(Atasan Fungsional jika ada) → HR → GM`
  - Marketing di unit lain (`MM ≠ PM`) → `MM → PM → HR → GM` (**4 tahap**)
  - Marketing di unit milik MM sendiri (`MM = PM`) → `MM/PM → HR → GM` (**3 tahap**)
- **Atasan Fungsional Default per Jabatan:** di Master Jabatan (`job_titles`), jabatan yang membutuhkan persetujuan Atasan Fungsional (seperti `Admin` dan `Marketing`) dapat menetapkan **Atasan Fungsional Default** (mis. `Admin → AM`, `Marketing → Marketing Manager`), sehingga Admin tidak perlu mengisi ulang satu per satu pada setiap karyawan baru.
- **Label persetujuan dinamis:** tahap Layer-1 (`am`) menampilkan jabatan approver sebenarnya (mis. `Marketing Manager · [Nama]`) agar karyawan Marketing tidak melihat label `AM`.

## 3. User Stories & Kriteria Terima (Acceptance Criteria)

### US-1: Menunjuk HR atau GM sebagai PM Unit Bisnis
- **Sebagai** Admin/HR, **saya ingin** dapat memilih karyawan aktif ber-peran `PM`, `HR`, atau `GM` pada kolom **PM Unit** di Master Bisnis Unit, **agar** unit Finance (PM = HR) dan unit yang dipimpin GM dapat beroperasi normal.
- **Kriteria Terima:**
  - AC-1.1: Dropdown `PM Unit` di `Administrasi → Bisnis Unit / Departemen` menampilkan karyawan aktif dengan `role IN ('pm', 'hr', 'gm')`.
  - AC-1.2: Menyimpan `pm_employee_id` dengan akun `hr` atau `gm` berhasil di database tanpa error `validate_hr_master`.
  - AC-1.3: Di daftar `Karyawan`, karyawan yang ditunjuk sebagai PM unit menampilkan keterangan unit yang dipimpinnya (mis. `PM Finance`).

### US-2: Menetapkan Marketing Manager (ber-role PM) sebagai Atasan Fungsional
- **Sebagai** Admin/HR, **saya ingin** mengatur jabatan `Marketing` agar membutuhkan persetujuan Atasan Fungsional dengan default **Marketing Manager** (dan bisa di-override per karyawan), **agar** semua karyawan Marketing otomatis mengikuti alur 4 lapis.
- **Kriteria Terima:**
  - AC-2.1: Master Jabatan (`job_titles`) mendukung kolom `default_approver_id` (boleh menunjuk karyawan aktif ber-`role IN ('am', 'pm')`).
  - AC-2.2: Form `Karyawan` kolom Atasan Fungsional (`assigned_am_id`) menerima karyawan aktif ber-`role IN ('am', 'pm')` selain dirinya sendiri.
  - AC-2.3: Urutan resolusi Atasan Fungsional saat pengajuan cuti: `employees.assigned_am_id` → `job_titles.default_approver_id` → `app_settings.default_am_id`.

### US-3: Rantai Persetujuan Otomatis & Deduplikasi
- **Sebagai** karyawan (Finance, unit GM, Marketing lintas unit, atau Marketing satu unit dengan MM), **saya ingin** rantai persetujuan cuti saya terbentuk otomatis tanpa error dan tanpa memaksa orang yang sama menyetujui dua kali.
- **Kriteria Terima:**
  - AC-3.1: Staff Finance (`PM = HR`, non-Admin/Marketing) menghasilkan rantai 2 tahap: `hr → gm`.
  - AC-3.2: Staff di unit dengan `PM = GM` (non-Admin/Marketing) menghasilkan rantai 2 tahap: `hr → gm`.
  - AC-3.3: Staff Marketing di unit lain (`MM ≠ PM`) menghasilkan rantai 4 tahap: `am (MM) → pm → hr → gm`.
  - AC-3.4: Staff Marketing di unit yang PM-nya MM sendiri (`MM = PM`) menghasilkan rantai 3 tahap: `pm (MM) → hr → gm`.
  - AC-3.5: Staff Admin normal (`AM ≠ PM`) tetap menghasilkan rantai 4 tahap: `am → pm → hr → gm` (tidak regresi).

### US-4: Kotak Masuk Persetujuan, Keputusan, Label, & MCP
- **Sebagai** Marketing Manager (`role = 'pm'`) yang ditugaskan sebagai Atasan Fungsional, **saya ingin** melihat dan memutuskan pengajuan anak Marketing dari unit lain di antrean persetujuan saya, dan **sebagai** pemohon/HR/GM **saya ingin** label tahap persetujuan menampilkan nama jabatan approver yang tepat.
- **Kriteria Terima:**
  - AC-4.1: `fn_review_workspace` dan `fn_mcp_pending_approvals` menampilkan pengajuan di mana `assigned_approver_id = actor` (atau via delegasi aktif) meskipun `approver_role = 'am'` dan `actor.role = 'pm'`.
  - AC-4.2: `fn_decide_leave` mengizinkan `actor` menyetujui/menolak baris `leave_approvals` di mana `assigned_approver_id = actor` (selama bukan pengajuannya sendiri dan urutan sekuensial terpenuhi).
  - AC-4.3: Di linimasa `ReviewQueue` dan Bukti Cuti PDF (`leaveReceiptPdf.ts`), tahap `am` menampilkan nama jabatan approver (mis. `Marketing Manager`) bila tersedia, atau fallback `AM`.
  - AC-4.4: Fitur Delegasi dan Override HR/GM (saat approver Layer-1 sedang cuti) tetap bekerja saat approver Layer-1 ber-`role = 'pm'`.

## 4. Non-Goals (Tidak Termasuk di Spek Ini)
- Tidak menambahkan role baru (`mm`) ke enum/check constraint `employees.role`.
- Tidak mengubah form pengajuan cuti karyawan dengan dropdown pemilih PM manual.
- Tidak mengubah aturan bahwa cuti eksekutif (`hr` dan `gm`) langsung tercatat (auto-finalize).
- Tidak membangun versi Web/PWA iOS (dibahas terpisah setelah fitur ini).

## 5. Pertanyaan Terbuka
- Tidak ada pertanyaan terbuka yang memblokir (semua keputusan utama telah disepakati user pada sesi brainstorming 2026-12-31).
- **Catatan konfirmasi ringan:** untuk unit yang PM-nya dipegang **GM**, spek ini menggunakan urutan **`HR → GM`** (HR periksa dulu, lalu GM setuju 1× di tahap akhir). Jika user menginginkan GM muncul sebelum HR, cukup beri tahu sebelum fase migrasi dijalankan.
