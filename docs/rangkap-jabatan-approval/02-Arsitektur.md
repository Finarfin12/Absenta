# 02 — Arsitektur: Rangkap Jabatan Approver & Alur Persetujuan Fungsional

## 1. Ringkasan Kondisi Repo Saat Ini
- Branch aktif: `main` (`ee98ec2`).
- Perubahan lokal belum di-commit (hasil build Tauri sebelumnya, **jangan disentuh/dibuang**):
  - `src-tauri/gen/schemas/acl-manifests.json`
  - `src-tauri/gen/schemas/android-schema.json`
  - `src-tauri/gen/schemas/mobile-schema.json`
- Migrasi terakhir di `C:\Absenta\supabase\migrations`: `0008_absenta_observances.sql`. Migrasi baru akan diberi nomor **`0009_flexible_approver_routing.sql`**.

## 2. Perubahan Skema & Fungsi Database (`supabase/migrations/0009_flexible_approver_routing.sql`)

### 2.1 Tabel `public.job_titles`
- Tambah kolom:
  ```sql
  alter table public.job_titles
    add column if not exists default_approver_id uuid references public.employees(id);
  ```
- Nullable; bila diisi, menunjuk karyawan aktif ber-`role IN ('am', 'pm')` sebagai Atasan Fungsional default bagi semua karyawan yang memegang jabatan tersebut.

### 2.2 Trigger Validasi `absenta_private.validate_hr_master()`
- **`business_units`:** `new.pm_employee_id` valid jika karyawan aktif dengan `role in ('pm', 'hr', 'gm')` (sebelumnya hanya `'pm'`).
- **`employees`:** `new.assigned_am_id` valid jika karyawan aktif dengan `role in ('am', 'pm')` dan `id <> new.id` (sebelumnya hanya `'am'`).
- **`job_titles`:** bila `new.default_approver_id is not null`, valid jika karyawan aktif dengan `role in ('am', 'pm')`.

### 2.3 Resolusi Approver & Deduplikasi Rantai (`absenta_private.resolve_approver` & `absenta_private.approval_chain`)
- **`resolve_approver(p_role, p_configured, p_requester, p_can_infer)`:**
  - `p_role = 'am'`: bila `p_configured is not null`, cari karyawan aktif `id = p_configured and id <> p_requester and role in ('am', 'pm')`. Bila `p_configured is null and p_can_infer`, tetap infer hanya dari `role = 'am'`.
  - `p_role = 'pm'`: bila `p_configured is not null`, cari karyawan aktif `id = p_configured and id <> p_requester and role in ('pm', 'hr', 'gm')`.
  - `p_role in ('hr', 'gm')`: tetap `role = p_role`.
- **`approval_chain(p_employee)`:**
  1. Susun tabel kandidat mentah `(approver_role, assigned_approver_id, sequence_order)`:
     - Jika `requester.role = 'staff'` dan `job.requires_am_approval`:
       - `configured_am := coalesce(requester.assigned_am_id, job.default_approver_id, settings.default_am_id)`
       - Tambahkan `( 'am', resolve_approver('am', configured_am, p_employee, false), 1 )`
     - Jika `requester.role in ('staff', 'am')`:
       - Tambahkan `( 'pm', resolve_approver('pm', unit.pm_employee_id, p_employee, false), 2 )`
     - Tambahkan `( 'hr', resolve_approver('hr', settings.approval_hr_id, p_employee, true), 3 )`
     - Tambahkan `( 'gm', resolve_approver('gm', settings.approval_gm_id, p_employee, true), 4 )`
  2. **Deduplikasi berdasarkan `assigned_approver_id`:**
     - Jika seorang approver muncul lebih dari satu kali, pertahankan **hanya 1 baris dengan `sequence_order` terbesar** (peran tertinggi):
       ```sql
       select distinct on (assigned_approver_id) approver_role, assigned_approver_id, sequence_order
       from raw_chain
       order by assigned_approver_id, sequence_order desc
       ```
     - Urutkan hasil akhir berdasarkan `sequence_order asc`.

### 2.4 Keputusan, Workspace, Delegasi, & MCP
- **`public.fn_decide_leave`:**
  - Kondisi `normal`: ubah dari `approval.assigned_approver_id = actor and approval.approver_role = actor_role` menjadi **`approval.assigned_approver_id = actor`** (tetap mensyaratkan `actor_role in ('am','pm','hr','gm')` dan `request.employee_id <> actor`).
  - Kondisi `delegated`: ubah dari `approval.approver_role = actor_role and is_delegate(...)` menjadi **`absenta_private.is_delegate(approval.assigned_approver_id, actor)`** (karena `is_delegate` sudah memverifikasi kesamaan role delegator & delegate dan keduanya `in ('am','pm')`).
  - Kondisi `override` (HR/GM saat approver `am`/`pm` cuti): tetap berlaku tanpa perubahan.
- **`public.fn_review_workspace`:**
  - Filter antrean untuk non-HR/GM: ubah dari `a.approver_role = actor_role and (...)` menjadi **`a.assigned_approver_id = actor or a.acted_by_id = actor or (r.status = 'pending' and a.status = 'pending' and absenta_private.is_delegate(a.assigned_approver_id, actor))`**.
  - `can_decide`: `a.ready and actor <> a.employee_id and (a.delegated or a.assigned_approver_id = actor)`.
  - Tambah field `assigned_job_title` (dari `job_titles.name` milik `original` approver) ke JSON setiap item `approvals` agar UI bisa menampilkan nama jabatan approver untuk tahap `am`.
- **`public.fn_mcp_pending_approvals`:**
  - Kontrak nama tool & parameter **tidak berubah** (100% backward-compatible).
  - Longgarkan filter `a.approver_role = role_name` menjadi: bila `p_role` diberikan, cocokkan `a.approver_role = p_role`; selalu cocokkan `a.assigned_approver_id = actor or absenta_private.is_delegate(a.assigned_approver_id, actor)`.

## 3. Perubahan Frontend (`C:\Absenta\src`)

| File | Perubahan |
| --- | --- |
| `src/features/review/api.ts` | Tambah `default_approver_id: string \| null` pada tipe `Job` & query `listJobs`; tambah `assigned_job_title?: string \| null` pada tipe `ReviewApproval`. |
| `src/features/review/HrAdmin.tsx` | 1. Dropdown `PM Unit` menampilkan karyawan aktif `pm`, `hr`, `gm` (format `Nama · Role`).<br>2. Dialog `Jabatan`: checkbox `Butuh persetujuan Atasan Fungsional` + dropdown `Atasan Fungsional Default` (karyawan aktif `am`, `pm`).<br>3. Dialog `Karyawan`: label `Atasan Fungsional` (mengganti `AM`), dropdown menampilkan karyawan aktif `am`, `pm`.<br>4. Daftar `Karyawan` (`masterDetail`): tampilkan penugasan otomatis jika karyawan menjadi PM unit (`PM Finance`, dst.).<br>5. Daftar `Jabatan` (`masterDetail`): tampilkan nama Atasan Fungsional Default bila diset. |
| `src/features/review/ReviewQueue.tsx` | Helper label tahap: bila `approval.role === 'am'` dan `approval.assigned_job_title` ada, tampilkan `approval.assigned_job_title` (mis. `Marketing Manager`), else `AM`. Kirim label tersebut juga ke `downloadLeaveReceiptPdf`. |
| `src/lib/leaveReceiptPdf.ts` | Terima opsional `role_label?: string` pada item `approvals` agar Bukti Cuti PDF menampilkan `Marketing Manager` (bukan `AM`) saat sesuai. |

## 4. Aturan UX Form & Tampilan (Wajib Diikuti)
- Mengikuti pola `HrAdmin.tsx` yang ada: judul + tombol `Tambah` di kanan atas, form dalam `Modal`, data dalam daftar/kartu.
- Kolom wajib hanya memakai tanda `*` + pesan error merah kecil di bawah kolom saat simpan; **tanpa** tulisan `(opsional)` atau `(default ...)` di label UI.
- `autoComplete="off"` tetap aktif pada form akun/master baru.
- Kompatibel mode terang dan gelap menggunakan token CSS yang sudah ada.

## 5. Penanganan Kasus Khusus (Edge Cases)
1. **Karyawan yang merangkap sebagai Atasan Fungsional mengajukan cuti sendiri:** `resolve_approver` menolak `id = p_requester`; karena MM ber-`role = 'pm'`, `approval_chain` tidak memanggil tahap `am` maupun `pm` untuk pengajuan `pm`, melainkan langsung `HR → GM`.
2. **HR atau GM (yang juga PM unit) mengajukan cuti sendiri:** `fn_submit_leave` tetap menjalankan auto-finalize eksekutif (`actor_role in ('hr','gm')`).
3. **Unit bisnis tidak punya PM (`pm_employee_id is null`):** `resolve_approver('pm', null, ...)` tetap melempar error konfigurasi agar tidak ada unit yang lolos tanpa pengawasan secara tidak sengaja.
4. **Jabatan `requires_am_approval = true` tapi tidak punya `assigned_am_id`, tidak punya `job.default_approver_id`, dan `app_settings.default_am_id` kosong:** `resolve_approver('am', null, ...)` melempar pesan konfigurasi yang jelas.
