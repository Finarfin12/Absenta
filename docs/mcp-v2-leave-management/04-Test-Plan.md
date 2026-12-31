# Test Plan — Absenta MCP v2

| ID | Fokus Pengujian | Langkah / Kondisi | Ekspektasi |
| --- | --- | --- | --- |
| MCP2-01 | `absenta_list_my_leaves` default & filter | Panggil tanpa argumen dan dengan `{ status: 'pending', year: 2026, limit: 10 }` | Memanggil RPC `fn_mcp_my_leaves` dengan argumen yang sesuai; mengembalikan daftar cuti milik pengguna sesi. |
| MCP2-02 | Validasi input `absenta_list_my_leaves` | Kirim `status: 'invalid'`, `limit: 0`, `limit: 500`, atau field asing `employee_id` | Ditolak sebelum RPC (`isError: true`). |
| MCP2-03 | Pengaman konfirmasi `absenta_decide_approval` | Panggil dengan `confirm: false`, `confirm: undefined`, `confirm: 'true'` | Ditolak sebelum RPC (`isError: true`) dengan pesan `confirm: true`. |
| MCP2-04 | Wajib catatan penolakan | Panggil `absenta_decide_approval` dengan `decision: 'rejected'`, `confirm: true`, tanpa `note` (atau spasi saja) | Ditolak sebelum RPC (`isError: true`) dengan pesan alasan penolakan wajib diisi. |
| MCP2-05 | Sukses setujui & tolak | Panggil `decision: 'approved'` (tanpa `note`) dan `decision: 'rejected'` (dengan `note`), keduanya `confirm: true` | Memanggil `fn_decide_leave` dengan `p_override: false` dan argumen yang tepat. |
| MCP2-06 | `approval_id` pada `fn_mcp_pending_approvals` | Cek definisi SQL `0011_absenta_mcp_v2.sql` & `scripts/check-sql-mcp.mjs` | Setiap baris antrean menyertakan `approval_id` (`a.id`) dan `delegated`, tanpa `reason`/`attachment_path`. |
| MCP2-07 | Build & Typecheck MCP | Jalankan `npm run build:mcp`, `npm run typecheck:mcp`, `npm test`, `npm run build` | Semua keluar dengan exit code `0`. |
| MCP2-08 | Migrasi & Deploy Produksi | Terapkan `0011_absenta_mcp_v2.sql` dan deploy `absenta-mcp` ke Supabase 5 | Migrasi sukses, privilege `anon` = `false`, Edge Function `absenta-mcp` status `ACTIVE`. |
