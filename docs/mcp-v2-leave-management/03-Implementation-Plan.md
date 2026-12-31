# Implementation Plan — Absenta MCP v2

## Fase 1 — Implementasi Kode & Pengujian Lokal (Sonnettia)
Lokasi proyek: `C:\Absenta`. **Tidak menyentuh database Supabase produksi dan tidak melakukan commit/push/tag.**

1. **Buat migrasi SQL `supabase/migrations/0011_absenta_mcp_v2.sql`:**
   - Tambahkan fungsi `public.fn_mcp_my_leaves(p_status text default null, p_year integer default null, p_limit integer default 20)` beserta `revoke`/`grant` untuk `authenticated`.
   - Perbarui `public.fn_mcp_pending_approvals(p_role text default null, p_unit text default null)` untuk menyertakan `a.id as approval_id` dan `(a.assigned_approver_id <> actor) as delegated`.
2. **Perbarui `supabase/functions/_shared/absenta-mcp/server.ts`:**
   - Tambahkan skema `myLeavesInput` dan `decideApprovalInput` menggunakan `z.strictObject`.
   - Daftarkan tool `absenta_list_my_leaves` (`readOnly`) dan `absenta_decide_approval` (`personalWrite`).
   - Pastikan `absenta_decide_approval` menolak `confirm !== true` dan menolak `decision === 'rejected'` tanpa `note` sebelum memanggil RPC `fn_decide_leave`.
   - Perbarui deskripsi `absenta_list_pending_approvals` agar menyebut bahwa hasil memuat `approval_id` untuk digunakan pada `absenta_decide_approval`.
3. **Perbarui pengujian:**
   - `mcp-server/src/mcp.test.ts`: tambahkan unit test untuk `absenta_list_my_leaves` dan `absenta_decide_approval` (validasi ketat, konfirmasi, wajib `note` saat tolak, pemanggilan RPC `approved` & `rejected`).
   - `scripts/check-sql-mcp.mjs`: perbarui daftar `functions`, daftar 9 `names`, cek privilege `fn_mcp_my_leaves(text,integer,integer)`, serta alur uji `list_my_leaves` dan `decide_approval`.
4. **Perbarui dokumentasi `mcp-server/README.md`:**
   - Perbarui ringkasan jumlah tool (9 tool: baca, cek cuti pribadi, pratinjau, ajukan, batalkan, dan setujui/tolak).
   - Cantumkan migrasi `0011_absenta_mcp_v2.sql` pada panduan deployment Remote Streamable HTTP.
5. **Verifikasi lokal:**
   - Jalankan `npm run build:mcp`, `npm run typecheck:mcp`, `npm test`, dan `npm run build`.

## Fase 2 — Migrasi DB, Deploy Edge Function, & Commit (Cloud Opustine)
1. Review diff dari Sonnettia.
2. Terapkan migrasi `0011_absenta_mcp_v2.sql` ke Supabase 5 (`ergirrjijqalrgpdudct`).
3. Deploy ulang Edge Function `absenta-mcp` di Supabase 5 (`verify_jwt: false`, `import_map: true`).
4. Verifikasi endpoint `absenta-mcp` aktif, commit perubahan ke repo `Finarfin12/Absenta`, dan push ke `main`.
