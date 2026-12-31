# Arsitektur — Absenta MCP v2

## 1. Gambaran Umum
MCP Absenta memakai satu implementasi server bersama di `supabase/functions/_shared/absenta-mcp/server.ts` yang dipakai oleh dua transport:
- **Lokal (`stdio`):** `mcp-server/src/index.ts` → di-build ke `mcp-server/dist/`.
- **Remote Streamable HTTP:** `supabase/functions/absenta-mcp/index.ts` (Supabase Edge Function).

Semua otorisasi data dan aturan bisnis tetap berpusat di PostgreSQL RPC (`security definer` dengan `set search_path = ''` dan `absenta_private.actor_id()`).

## 2. Desain Database (`supabase/migrations/0011_absenta_mcp_v2.sql`)

### 2.1. `public.fn_mcp_my_leaves(p_status text default null, p_year integer default null, p_limit integer default 20)`
- **Otorisasi:** `actor := absenta_private.actor_id()`. Jika `null` → `42501` (`Akses ditolak.`).
- **Validasi:**
  - `p_status` opsional: hanya menerima `pending`, `approved`, `rejected`, `cancelled`, `cancel_requested` (selain itu → `22023`).
  - `p_year` opsional: `1..9999` (selain itu → `22023`).
  - `p_limit` opsional: di-clamp ke `1..100` (default `20`).
- **Output (`jsonb` array):** diurutkan `r.created_at desc, r.id desc`:
  ```json
  [
    {
      "request_id": "uuid",
      "request_code": "CT-2026-001",
      "start_date": "2026-01-12",
      "end_date": "2026-01-13",
      "working_days": 2,
      "duration_type": "full_day",
      "status": "pending",
      "reason": "Urusan keluarga",
      "cancel_reason": null,
      "created_at": "2026-01-05T03:00:00Z",
      "approvals": [
        {
          "approval_id": "uuid",
          "role": "pm",
          "status": "pending",
          "assigned_name": "Nama PM",
          "acted_name": null,
          "acted_at": null,
          "note": null
        }
      ]
    }
  ]
  ```
- **Hak akses:** `revoke execute ... from public, anon; grant execute ... to authenticated;`.

### 2.2. Pembaruan `public.fn_mcp_pending_approvals(p_role text default null, p_unit text default null)`
- Mempertahankan seluruh logika filter peran, delegasi, unit, dan `ready` dari `0009_flexible_approver_routing.sql`.
- Menambahkan 2 kolom pada objek hasil:
  - `approval_id` (`a.id`) — dipakai langsung sebagai argumen `approval_id` pada `absenta_decide_approval`.
  - `delegated` (`a.assigned_approver_id <> actor`) — menandai apakah langkah tersebut merupakan delegasi.

### 2.3. Keputusan Persetujuan (`public.fn_decide_leave`)
- Tidak membuat RPC baru; langsung memanggil `public.fn_decide_leave(p_approval, p_decision, p_note, false)` yang sudah memiliki proteksi lengkap:
  - Cek `actor_id()`, larangan self-approval, cek assigned/delegate, cek urutan sekuensial, cek status `pending`, update saldo/finalisasi, dan pengiriman notifikasi otomatis.

## 3. Kontrak Tool MCP (`supabase/functions/_shared/absenta-mcp/server.ts`)

| Tool | RPC | Input Schema (`z.strictObject`) | Annotations |
| --- | --- | --- | --- |
| `absenta_list_my_leaves` | `fn_mcp_my_leaves` | `{ status?, year?, limit? }` | `readOnly` |
| `absenta_decide_approval` | `fn_decide_leave` | `{ approval_id: uuid, decision: 'approved' \| 'rejected', note?: string, confirm: boolean }` | `personalWrite` |

### Validasi Tambahan di `absenta_decide_approval`
1. Jika `confirm !== true` → kembalikan error konfirmasi tanpa memanggil RPC.
2. Jika `decision === 'rejected'` dan `!note` → kembalikan `{ error: 'Isi alasan penolakan pada parameter note.' }` dengan `isError: true` tanpa memanggil RPC.
3. Kirim `{ p_approval: approval_id, p_decision: decision, p_note: note, p_override: false }` ke `fn_decide_leave` dengan `mutation = true`.
