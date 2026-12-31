# Arsitektur — Absenta v0.1.10

## 1. Database (`supabase/migrations/0012_annual_quota_bulk.sql`)

### `public.fn_grant_annual_quota(p_year integer, p_quota numeric default 12, p_description text default null) returns jsonb`
- `language plpgsql security definer set search_path = ''`
- **Otorisasi:** `if not absenta_private.can_manage_admin() then raise exception 'Akses ditolak.' using errcode = '42501'; end if;`
- **Validasi:**
  - `p_year is null or p_year not between 1900 and 9999` → `22023` `'Tahun tidak valid.'`
  - `p_quota is null or p_quota <= 0 or mod(p_quota, 0.5) <> 0` → `22023` `'Kuota tahunan tidak valid.'`
- **Logika:**
  - `v_desc := coalesce(nullif(btrim(p_description), ''), 'Kuota cuti tahunan ' || p_year::text);`
  - Iterasi semua `e.id` dari `public.employees e` where `e.is_active = true`:
    - Jika sudah ada baris di `public.leave_balance_ledger` dengan `employee_id = e.id and year = p_year and entry_type = 'annual_quota'`, increment `v_skipped`.
    - Jika belum ada, panggil `absenta_private.post_ledger(e.id, p_year, 'annual_quota', p_quota, null, v_desc, actor)` dan increment `v_granted`.
  - Catat ringkasan ke `public.audit_logs(actor_id, action, target_id, details)` dengan `action = 'annual_quota_bulk'`, `target_id = actor`, `details = jsonb_build_object('year', p_year, 'quota', p_quota, 'granted', v_granted, 'skipped', v_skipped)`.
  - Return `jsonb_build_object('year', p_year, 'quota', p_quota, 'granted', v_granted, 'skipped', v_skipped)`.
- **Hak akses:** `revoke execute on function public.fn_grant_annual_quota(integer,numeric,text) from public, anon; grant execute ... to authenticated;`.

## 2. Frontend (`src/lib/leavePreview.ts` & `src/features/leave/LeaveForm.tsx`)
- Tambahkan helper murni `formatInsufficientBalanceMessage(projections: LeaveYearProjection[]): string | null` di `src/lib/leavePreview.ts`:
  - Cari semua tahun dengan `projectedRemaining < 0`.
  - Jika kosong → kembalikan `null`.
  - Format angka hari memakai format Indonesia (tanpa `.0` untuk bilangan bulat, koma untuk `.5`).
  - Untuk setiap tahun yang kurang: `Saldo cuti tahun ${p.year} tidak mencukupi (tersedia ${formatNum(p.available)} hari, butuh ${formatNum(p.days)} hari).` (gabungkan dengan spasi jika lintas 2 tahun).
- Di `LeaveForm.tsx`:
  - Label ringkasan selalu mencantumkan tahun: `Sisa saldo {year.year} setelah disetujui`.
  - Tampilkan `insufficientMessage` di `errors.balance` saat submit dan sebagai peringatan halus langsung di bawah ringkasan saat `insufficientMessage` aktif.

## 3. Frontend HR (`src/features/review/HrAdmin.tsx`)
- Di `BalanceTools` (mode `!manual`):
  - **Kartu "Bagikan Kuota Tahunan":** state `bulkYear` (default tahun berjalan), `bulkQuota` (default `'12'`), `bulkDescription` (opsional/kosong → otomatis pakai `'Kuota cuti tahunan <tahun>'` di server). Panggil `rpc('fn_grant_annual_quota', ...)`, lalu tampilkan notifikasi hasil (`granted` & `skipped`) dan naikkan `revision` agar Buku Besar ikut segar.
  - **State terkendali untuk `delta` & `reason`** di kartu **"Sesuaikan Saldo"** agar tombol **"Koreksi balik"** pada baris `entry.entry_type === 'hr_adjustment'` di Buku Besar Saldo dapat langsung mengisi `delta = String(-entry.delta_days)` dan `reason = 'Koreksi: ' + (entry.description ?? 'Penyesuaian saldo')`, lalu mengarahkan fokus ke kolom alasan/tombol simpan.
