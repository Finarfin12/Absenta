# MCP Absenta

Paket ini menyediakan **9 tool MCP** pada kedua transport (`stdio` lokal dan Remote Streamable HTTP `absenta-mcp`): lima tool baca/cek (`absenta_get_calendar`, `absenta_get_employee_balance`, `absenta_list_my_leaves`, `absenta_list_pending_approvals`, `absenta_get_monthly_summary`), pratinjau cuti (`absenta_preview_leave`), pengajuan cuti pribadi (`absenta_submit_leave`), pembatalan cuti pribadi (`absenta_cancel_leave`), serta persetujuan/penolakan antrean (`absenta_decide_approval`). Kedua transport memakai kontrak dan RPC yang sama. Semua tool aksi (`absenta_submit_leave`, `absenta_cancel_leave`, `absenta_decide_approval`) memerlukan persetujuan eksplisit pengguna dan `confirm: true`.

## Build dan konfigurasi lokal

Dari root repo, pakai Node.js 22.18+ dan jalankan:

```powershell
npm ci
npm run build:mcp
npm run typecheck:mcp
npm test
npm run test:sql
```

Sediakan tiga variabel di penyimpanan rahasia klien atau environment proses yang meluncurkannya.

| Variabel | Nilai |
| --- | --- |
| `ABSENTA_SUPABASE_URL` | URL proyek Supabase, misalnya `https://ergirrjijqalrgpdudct.supabase.co` |
| `ABSENTA_SUPABASE_PUBLISHABLE_KEY` | Publishable key atau legacy anon key proyek |
| `ABSENTA_ACCESS_TOKEN` | Access token Supabase dari sesi pengguna Absenta yang aktif |

Saat token kedaluwarsa, gunakan token sesi baru dan mulai ulang konektor. Pakai profil konektor terpisah untuk setiap pengguna. Simpan token di secret store klien atau environment lokal yang dilindungi.

### Klien stdio

Untuk Claude Code, tambahkan server di pengaturan proyek atau profil pribadi. Untuk Antigravity, buka pengelolaan MCP dan terapkan entri `mcpServers` yang sama. Pada OpenBot, tambahkan server `stdio` di **Marketplace → Apps** dan isi variabel di pengaturan server.

```json
{
  "mcpServers": {
    "absenta": {
      "command": "node",
      "args": ["C:/Absenta/mcp-server/dist/mcp-server/src/index.js"]
    }
  }
}
```

Untuk Codex, gunakan entri `config.toml` ini. Jalankan Codex dari environment yang sudah memiliki variabel di atas.

```toml
[mcp_servers.absenta]
command = "node"
args = ["C:/Absenta/mcp-server/dist/mcp-server/src/index.js"]
env_vars = ["ABSENTA_SUPABASE_URL", "ABSENTA_SUPABASE_PUBLISHABLE_KEY", "ABSENTA_ACCESS_TOKEN"]
```

## Remote Streamable HTTP

Setelah review, terapkan migrasi `0007_absenta_mcp.sql` sesudah `0006_absenta_super_admin.sql` serta `0011_absenta_mcp_v2.sql` (menambahkan `fn_mcp_my_leaves` serta kolom `approval_id` dan `delegated` pada `fn_mcp_pending_approvals`), lalu deploy Edge Function `absenta-mcp` dengan konfigurasi di `supabase/config.toml`. Entry point memverifikasi Bearer dengan Supabase Auth dan meneruskan JWT yang sama ke Data API. Klien HTTP modern dapat mengirim `Authorization: Bearer <JWT sesi pengguna>` ke:

```text
https://ergirrjijqalrgpdudct.supabase.co/functions/v1/absenta-mcp
```

Untuk **Claude.ai**, tambahkan custom connector dengan URL itu. Jika workspace menyediakan metode autentikasi **API key** pribadi, pilih pengiriman **Authorization: Bearer**, lalu isi JWT sesi pribadi. Untuk konektor yang dipakai banyak orang, gunakan OAuth per pengguna. [Panduan custom connector Claude](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)

Untuk **ChatGPT web**, tambahkan custom app dengan URL tersebut dan pilih OAuth. OAuth untuk kedua klien memerlukan Supabase OAuth 2.1 aktif, halaman persetujuan Absenta, dan registrasi klien sesuai redirect URL dari produk. Setelah prasyarat tersedia, isi pengaturan Edge Function berikut secara berpasangan agar 401 mengiklankan metadata discovery:

```dotenv
ABSENTA_MCP_RESOURCE_URL=https://ergirrjijqalrgpdudct.supabase.co/functions/v1/absenta-mcp
ABSENTA_MCP_OAUTH_ISSUER=https://ergirrjijqalrgpdudct.supabase.co/auth/v1
```

Halaman persetujuan dan registrasi OAuth merupakan prasyarat integrasi web yang masih terbuka. Verifikasi discovery dan sign-in end-to-end dengan akun uji terisolasi sebelum membagikan konektor. [Panduan ChatGPT](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) · [Panduan Supabase OAuth untuk MCP](https://supabase.com/docs/guides/auth/oauth-server/mcp-authentication)

## Cakupan data

- `business_unit` memakai nama unit persis, tanpa membedakan huruf besar dan kecil. Hari libur berlaku lintas unit.
- Saldo dan ringkasan ledger memakai tahun berjalan di Jakarta. Pencarian mencocokkan potongan nama atau kode. Hasil dibatasi 100 karyawan aktif sesuai hak akses.
- `absenta_list_my_leaves` hanya mengembalikan pengajuan cuti milik pengguna sesi (`employee_id = actor`) beserta `request_id` dan daftar `approvals` yang terurut sesuai `sequence_order`. Mendukung filter `status`, `year`, dan `limit` (`1..100`, default `20`).
- Antrean `absenta_list_pending_approvals` memakai peran kepegawaian serta penugasan atau delegasi yang aktif. Setiap item menyertakan `approval_id` (untuk dipakai di `absenta_decide_approval`), penanda `delegated`, dan penanda urutan `ready`.
- `absenta_decide_approval` memanggil `fn_decide_leave` dengan `p_override = false`, wajib `confirm: true`, wajib menyertakan `note` saat `decision = 'rejected'`, dan menolak persetujuan diri sendiri.
- Rekap bulanan tersedia untuk HR, Admin Aplikasi Utama, dan peninjau sesuai lingkup. Rekap menghitung pengajuan yang beririsan dengan bulan, lalu menghitung hari kerja di dalam bulan menurut kalender saat ini dan mengelompokkan hasil menurut unit serta status.
- Pembatalan pengajuan `pending` menghasilkan `cancelled`. Pembatalan `approved` sebelum tanggal mulai memerlukan alasan dan menghasilkan `cancel_requested`.
- Kalender dan antrean tidak menyertakan alasan maupun lampiran pengajuan rekan.
