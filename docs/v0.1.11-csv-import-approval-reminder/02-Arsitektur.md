# Arsitektur — Absenta v0.1.11

## 1. Database (`supabase/migrations/0013_csv_import_and_approval_reminders.sql`)

### 1.1. `public.fn_import_employees_csv(p_rows jsonb) returns jsonb`
- `language plpgsql security definer set search_path = ''`
- **Otorisasi:** `if not absenta_private.can_manage_admin() then raise exception 'Akses ditolak.' using errcode = '42501'; end if;`
- **Validasi:** `p_rows` harus JSON array, maks 500 baris.
- **Format tiap objek baris:**
  ```json
  {
    "employee_code": "OPS-012",
    "full_name": "Budi Santoso",
    "email": "budi@perusahaan.id",
    "role": "staff",
    "job_title_name": "Operator",
    "business_unit_name": "Operasional",
    "is_active": true
  }
  ```
- **Logika per baris:**
  - Trim semua teks, validasi wajib: `employee_code`, `full_name`, `email` (format dasar mengandung `@`), `role in ('staff','am','pm','hr','gm')`, `job_title_name` cocok (case-insensitive) ke `public.job_titles` aktif, `business_unit_name` cocok (case-insensitive) ke `public.business_units` aktif.
  - Jika `employee_code` (case-insensitive) atau `email` (case-insensitive) sudah ada di `public.employees` → increment `skipped` dan catat di array `errors`/`skipped_codes`.
  - Jika tidak valid → catat pesan error + indeks baris tanpa menggagalkan baris valid lainnya? Atau simpan dalam `begin ... exception` per baris agar 1 baris duplikat tidak membatalkan semua baris valid.
  - Insert ke `public.employees(employee_code, full_name, email, role, job_title_id, business_unit_id, is_active)` dan increment `inserted`.
  - Catat 1 ringkasan ke `public.audit_logs(actor_id, action, target_id, details)` dengan `action = 'employees_csv_import'`.
  - Kembalikan `jsonb_build_object('inserted', v_inserted, 'skipped', v_skipped, 'errors', v_errors)`.
- **Hak akses:** `revoke ... from public, anon, authenticated; grant execute ... to authenticated;`.

### 1.2. `public.fn_send_overdue_approval_reminders(p_hours integer default 48) returns jsonb`
- `language plpgsql security definer set search_path = ''`
- **Otorisasi:** Boleh dijalankan oleh `absenta_private.can_manage_admin()` **atau** oleh proses terjadwal PostgreSQL (`current_user in ('postgres', 'supabase_admin')` saat `auth.uid() is null`). Selain itu → `42501` `'Akses ditolak.'`.
- **Validasi:** `p_hours` antara `1` dan `720` (default `48`).
- **Logika:**
  - Cari setiap `leave_approvals a` join `leave_requests r` join `employees e` dengan:
    - `r.status = 'pending'` dan `a.status = 'pending'`
    - Langkah sudah siap (`r.approval_mode = 'parallel'` atau semua langkah dengan `sequence_order < a.sequence_order` berstatus `'approved'`)
    - Waktu tunggu `v_waiting_since`:
      - Jika `r.approval_mode = 'sequential'` dan ada langkah sebelumnya, pakai `max(prev.acted_at)` (fallback `r.created_at`).
      - Selain itu pakai `r.created_at`.
    - `v_waiting_since <= clock_timestamp() - make_interval(hours => p_hours)`
  - Kumpulkan penerima untuk langkah tersebut:
    - `a.assigned_approver_id`, ditambah semua `d.delegate_id` aktif hari ini dari `public.approver_delegations d` di mana `d.delegator_id = a.assigned_approver_id and d.is_active and absenta_private.local_day() between d.start_date and d.end_date`.
  - Untuk setiap penerima unik (bukan `r.employee_id`):
    - Cek deduplikasi: jika sudah ada baris di `public.notifications` dengan `recipient_id = v_recipient and reference_request_id = r.id and type = 'approval_reminder' and created_at >= clock_timestamp() - interval '24 hours'`, lewati (`skipped`).
    - Jika belum, `insert into public.notifications(recipient_id, title, body, type, reference_request_id)` dengan:
      - `title`: `'Pengingat persetujuan cuti'`
      - `body`: `'Pengajuan ' || r.request_code || ' (' || e.full_name || ') menunggu keputusan Anda lebih dari ' || p_hours::text || ' jam.'`
      - `type`: `'approval_reminder'`
      - `reference_request_id`: `r.id`
    - Increment `reminded`.
  - Return `jsonb_build_object('reminded', v_reminded, 'skipped', v_skipped, 'hours', p_hours)`.
- **Hak akses:** `revoke ... from public, anon, authenticated; grant execute ... to authenticated;`.

## 2. Frontend
- **`src/lib/employeeCsv.ts`** (helper murni + unit test):
  - `parseCsvLine` & `parseEmployeeCsv(text)` — mendukung tanda kutip ganda, koma/titik koma, header case-insensitive (`employee_code`/`kode`, `full_name`/`nama`, `email`, `role`/`peran`, `job_title`/`jabatan`, `business_unit`/`bisnis_unit`, `is_active`/`aktif`), mengembalikan `{ rows, errors }`.
  - `buildEmployeesCsv(workers, units, jobs)` & `buildEmployeeCsvTemplate()` — menghasilkan string CSV dengan BOM UTF-8 (`\uFEFF`) agar rapi dibuka di Excel Indonesia.
- **`src/features/review/HrAdmin.tsx`** (tab `employees`):
  - Tombol **Impor CSV** & **Ekspor CSV** sejajar dengan **Tambah**.
  - Modal **Impor Karyawan (CSV)**: tombol **Unduh template CSV**, input file `.csv`, ringkasan pratinjau jumlah baris siap impor & daftar error (maks 10 tampil), tombol **Impor sekarang** → memanggil `rpc('fn_import_employees_csv', { p_rows })`, lalu `saved(...)`.
- **`src/features/notifications/routes.ts`**:
  - Tambahkan `type === 'approval_reminder'` ke cabang yang mengarah ke `'#/persetujuan/' + requestId`.
- **`src/features/review/ReviewQueue.tsx`**:
  - Untuk HR / Admin (`canManageAdmin`), bila ada minimal 1 antrean yang sudah lewat 48 jam (atau selalu tampil tenang di header antrean bagi HR), sediakan tombol sekunder **"Kirim pengingat >48 jam"** yang memanggil `rpc('fn_send_overdue_approval_reminders', { p_hours: 48 })` dan menampilkan notifikasi jumlah pengingat terkirim.
- **`src/lib/leaveReceiptPdf.ts`, `src/features/leave/LeaveForm.tsx`, & `src/features/leave/LeavePages.tsx`**:
  - Tambahkan properti opsional `status?: 'draft' | 'pending' | 'approved' | 'rejected' | 'cancelled' | 'cancel_requested' | 'completed'` (default `'approved'`) dan `reason?: string | null` pada `LeaveReceiptData`.
  - Ekspor helper murni `getLeavePdfMeta(status, requestCode)` yang menentukan `{ title, badgeText, filename, badgeBg, badgeFg }` sesuai status (`draft` / `pending` → Draf Pengajuan Cuti Tahunan, `approved`/`completed` → Bukti Persetujuan Cuti Tahunan, dll.).
  - Tampilkan tombol **Unduh draf PDF** di `LeaveForm.tsx` saat `previewSummary` tersedia (teruskan `profile` dari `LeavePages.tsx`), dan tampilkan tombol unduh PDF untuk semua status di `LeavePages.tsx` (`Detail`).
