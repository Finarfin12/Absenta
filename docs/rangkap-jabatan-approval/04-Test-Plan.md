# 04 — Test Plan: Rangkap Jabatan Approver & Alur Persetujuan Fungsional

## 1. Aturan Data Uji & Keamanan Data Operasional
- **Dilarang keras** mengubah atau menghapus data nyata yang sudah ada (`KGM-001`, unit bisnis asli yang sudah dipakai, atau pengajuan cuti nyata).
- Semua data uji wajib menggunakan prefiks jelas **`TEST-RJ-`** (kode karyawan `TEST-RJ-*`, email `test-rj-*@example.test`, nama unit `TEST-RJ-*`, nama jabatan `TEST-RJ-*`).
- Di akhir pengujian setiap fase, seluruh baris `TEST-RJ-*` (di `notifications`, `leave_approvals`, `leave_requests`, `leave_balance_ledger`, `approver_delegations`, `audit_logs` bila relevan/diizinkan, `employees`, `business_units`, `job_titles`) **wajib dihapus** dan diverifikasi `COUNT(*) = 0`.

## 2. Skenario Uji Database & Invarian (Fase 1)

| ID | Skenario | Pengaturan Data Uji (`TEST-RJ-*`) | Hasil yang Diharapkan (AC) |
| --- | --- | --- | --- |
| **DB-01** | HR ditunjuk jadi PM Unit Finance | Unit `TEST-RJ-Finance` diset `pm_employee_id = TEST-RJ-HR` (`role = 'hr'`) | Simpan berhasil tanpa error `validate_hr_master` (AC-1.2). |
| **DB-02** | GM ditunjuk jadi PM Unit X | Unit `TEST-RJ-UnitGM` diset `pm_employee_id = TEST-RJ-GM` (`role = 'gm'`) | Simpan berhasil tanpa error `validate_hr_master` (AC-1.2). |
| **DB-03** | Marketing Manager (`role = 'pm'`) diset jadi default approver jabatan Marketing | Jabatan `TEST-RJ-Marketing` (`requires_am_approval = true`, `default_approver_id = TEST-RJ-MM` yang ber-`role = 'pm'`) | Simpan berhasil tanpa error `validate_hr_master` (AC-2.1). |
| **DB-04** | Rantai cuti Staff Finance (`PM = HR`) | Staff `TEST-RJ-StaffFin` di `TEST-RJ-Finance` (jabatan biasa) memanggil `approval_chain` | Tepat **2 baris**: `('hr', HR, 3)` → `('gm', GM, 4)` (AC-3.1). |
| **DB-05** | Rantai cuti Staff Unit GM (`PM = GM`) | Staff `TEST-RJ-StaffGM` di `TEST-RJ-UnitGM` (jabatan biasa) memanggil `approval_chain` | Tepat **2 baris**: `('hr', HR, 3)` → `('gm', GM, 4)` (AC-3.2). |
| **DB-06** | Rantai cuti Staff Marketing di unit lain (`MM ≠ PM`) | Staff `TEST-RJ-MktOther` (jabatan `TEST-RJ-Marketing`) di unit `TEST-RJ-Canvas` (`PM = TEST-RJ-PMCanvas`) | Tepat **4 baris**: `('am', MM, 1)` → `('pm', PMCanvas, 2)` → `('hr', HR, 3)` → `('gm', GM, 4)` (AC-3.3). |
| **DB-07** | Rantai cuti Staff Marketing di unit milik MM sendiri (`MM = PM`) | Staff `TEST-RJ-MktSame` (jabatan `TEST-RJ-Marketing`) di unit `TEST-RJ-UnitMM` (`PM = TEST-RJ-MM`) | Tepat **3 baris** (dilebur): `('pm', MM, 2)` → `('hr', HR, 3)` → `('gm', GM, 4)` (AC-3.4). |
| **DB-08** | Regresi Staff Admin normal (`AM ≠ PM`) | Staff `TEST-RJ-Admin` (jabatan `TEST-RJ-AdminJob`, default/assigned AM = `TEST-RJ-AM`) di `TEST-RJ-Canvas` | Tepat **4 baris**: `('am', AM, 1)` → `('pm', PMCanvas, 2)` → `('hr', HR, 3)` → `('gm', GM, 4)` (AC-3.5). |
| **DB-09** | Marketing Manager (`role = 'pm'`) melihat & menyetujui tahap `am` | Pengajuan dari DB-06 dicek via `fn_review_workspace`, `fn_mcp_pending_approvals`, dan diputuskan via `fn_decide_leave` sebagai `TEST-RJ-MM` | Pengajuan muncul di antrean MM dengan `can_decide = true` & `assigned_job_title = 'TEST-RJ-MM-Title'`; `fn_decide_leave` mengembalikan status `pending` (lanjut ke PM Canvas) dan baris tahap 1 berstatus `approved` (AC-4.1, AC-4.2). |
| **DB-10** | Self-approval & Delegasi/Override | 1. MM mengajukan cuti sendiri.<br>2. HR override tahap `am` milik MM saat MM sedang cuti. | 1. Rantai MM = `('hr', HR, 3)` → `('gm', GM, 4)` (tidak bisa approve diri sendiri).<br>2. HR dapat override tahap `am` saat MM cuti (AC-4.4). |

### Invarian Database (Wajib Selalu Benar)
- Tidak pernah ada dua baris dalam satu `leave_request_id` di `public.leave_approvals` dengan `assigned_approver_id` yang sama (`COUNT(*) = COUNT(DISTINCT assigned_approver_id)`).
- Tidak pernah ada baris `leave_approvals` di mana `assigned_approver_id = leave_requests.employee_id`.
- `sequence_order` selalu meningkat ketat (`strictly ascending`).

## 3. Skenario Uji UI, PDF, Build, & Regresi (Fase 2)

| ID | Skenario | Cara Uji & Bukti Wajib |
| --- | --- | --- |
| **UI-01** | Dropdown `PM Unit` tampilkan `PM`, `HR`, `GM` | Buka `Administrasi → Bisnis Unit / Departemen → Tambah/Ubah`, cek opsi PM Unit memuat akun `PM`, `HR`, `GM`. Bukti: screenshot mode terang & gelap (AC-1.1). |
| **UI-02** | Dialog `Jabatan` dengan `Atasan Fungsional Default` | Buka `Administrasi → Jabatan → Tambah/Ubah`, centang `Butuh persetujuan Atasan Fungsional` dan cek dropdown `Atasan Fungsional Default` menampilkan `AM` dan `PM`. Bukti: screenshot mode terang & gelap (AC-2.1). |
| **UI-03** | Dialog `Karyawan` & Badge penugasan PM Unit | Buka `Administrasi → Karyawan`, pastikan label `Atasan Fungsional` menerima `AM`/`PM`, dan daftar karyawan menampilkan penugasan PM unitnya (AC-1.3, AC-2.2). Bukti: screenshot mode terang & gelap. |
| **UI-04** | Label linimasa persetujuan & PDF | Buka detail pengajuan Marketing 4 lapis di `Antrean Persetujuan`, pastikan tahap 1 menampilkan nama jabatan approver (mis. `Marketing Manager · [Nama]`, bukan `AM`), dan unduh Bukti Cuti PDF menampilkan label yang sama (AC-4.3). |
| **UI-05** | Build & Unit Tests | Jalankan `npm test` dan `npm run build` di `C:\Absenta`; seluruh test lulus (0 gagal) dan build sukses tanpa warning/error TypeScript. |

## 4. Pembersihan Data Uji (Wajib di Akhir Tiap Fase)
1. Hapus semua entri `TEST-RJ-*` secara berurutan (anak → induk): `notifications`, `leave_approvals`, `leave_requests`, `approver_delegations`, `employees`, `business_units`, `job_titles`.
2. Jalankan verifikasi SQL:
   ```sql
   SELECT
     (SELECT count(*) FROM public.employees WHERE employee_code LIKE 'TEST-RJ-%') AS emp_left,
     (SELECT count(*) FROM public.business_units WHERE name LIKE 'TEST-RJ-%') AS unit_left,
     (SELECT count(*) FROM public.job_titles WHERE name LIKE 'TEST-RJ-%') AS job_left;
   ```
3. Pastikan seluruh hasil bernilai **`0`** sebelum melaporkan selesai.
