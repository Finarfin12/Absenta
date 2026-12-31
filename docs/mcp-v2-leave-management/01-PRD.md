# PRD — Absenta MCP v2 (Cek Cuti Pribadi & Persetujuan/Penolakan)

## 1. Latar Belakang
MCP Absenta v1 sudah menyediakan 7 tool (`absenta_get_calendar`, `absenta_get_employee_balance`, `absenta_list_pending_approvals`, `absenta_get_monthly_summary`, `absenta_preview_leave`, `absenta_submit_leave`, `absenta_cancel_leave`). Namun pengguna belum dapat:
1. Meminta AI memeriksa daftar pengajuan cuti pribadi beserta status dan `request_id`-nya (dibutuhkan untuk memantau cuti sendiri maupun membatalkan cuti tanpa harus menyalin ID secara manual).
2. Meminta AI (sebagai peninjau AM/PM/HR/GM atau delegasinya) untuk menyetujui atau menolak pengajuan cuti yang ada di antrean persetujuan.

## 2. Tujuan
Melengkapi MCP Absenta menjadi 9 tool pada kedua transport (`stdio` lokal dan Remote Streamable HTTP `absenta-mcp`) agar AI dapat mengelola siklus cuti penuh secara aman:
- **F-01 — Cek daftar cuti pribadi (`absenta_list_my_leaves`):** karyawan dapat meminta AI menampilkan riwayat dan status pengajuan cuti pribadinya (dengan filter status, tahun, dan batas jumlah).
- **F-02 — ID langkah persetujuan pada antrean (`absenta_list_pending_approvals`):** menambahkan `approval_id` dan penanda `delegated` pada setiap item antrean agar AI bisa menindaklanjuti item tertentu.
- **F-03 — Setujui & tolak pengajuan cuti (`absenta_decide_approval`):** peninjau berwenang (AM/PM/HR/GM atau delegasi aktif) dapat menyetujui atau menolak langkah persetujuan cuti melalui AI dengan konfirmasi eksplisit (`confirm: true`) dan alasan wajib saat menolak.

## 3. Batasan & Keamanan
- Seluruh aksi tetap berjalan menggunakan JWT sesi pengguna yang login (tidak pernah memakai `service_role`).
- `absenta_list_my_leaves` hanya mengembalikan data milik pengguna sesi (`employee_id = actor`).
- `absenta_list_pending_approvals` tetap menjaga privasi (tidak membuka `reason` atau `attachment_path` rekan kerja).
- `absenta_decide_approval` wajib `confirm: true`, melarang persetujuan diri sendiri, wajib menyertakan `note` saat `decision = 'rejected'`, dan menonaktifkan mode override (`p_override = false`).
- Tidak mengubah UI aplikasi desktop/Android yang sudah stabil di `v0.1.9`.

## 4. Kriteria Selesai
1. Migrasi SQL `0011_absenta_mcp_v2.sql` tersedia, teruji, dan diterapkan ke Supabase.
2. Edge Function `absenta-mcp` dan paket lokal `mcp-server` melayani 9 tool dengan skema ketat (`z.strictObject`).
3. Seluruh unit test (`npm test`, `npm run typecheck:mcp`, `npm run build:mcp`) lulus tanpa error.
4. `mcp-server/README.md` diperbarui sesuai 9 tool terbaru.
