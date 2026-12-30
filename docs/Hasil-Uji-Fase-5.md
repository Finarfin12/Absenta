# Hasil Uji Fase 5 MCP Absenta

## T-13

| Pemeriksaan | Streamable HTTP lokal | Proses Node stdio |
| --- | --- | --- |
| Daftar dan panggilan ketujuh tool dengan MCP SDK | Lulus | Lulus |
| Baca sebagai Staf, PM, HR, dan Admin Aplikasi Utama berperan Staf | Lulus | Lulus |
| Staf hanya melihat saldo sendiri dan tidak bisa membatalkan cuti rekan | Lulus | Lulus |
| PM kedua tidak mendapatkan antrean dan rekap di luar cakupan | Lulus | Lulus |
| Kalender dan antrean bebas dari alasan dan lokasi lampiran | Lulus | Lulus |
| Pratinjau hari kerja, bentrok unit, proyeksi saldo, dan penyetuju | Lulus | Lulus |
| Pengajuan dan pembatalan menolak `confirm: false` tanpa perubahan pengajuan | Lulus | Lulus |
| Pembatalan `pending` menjadi `cancelled` | Lulus | Lulus |
| Pembatalan `approved` perlu alasan dan menjadi `cancel_requested` | Lulus | Lulus |

`scripts/check-sql-mcp.mjs` menjalankan HTTP Streamable melalui handler yang sama dengan Edge Function dan menjalankan hasil build stdio sebagai proses terpisah. Supabase Auth dan PostgREST diemulasikan secara lokal dengan token fixture. Setiap RPC dijalankan di database tes memakai role PostgreSQL `authenticated` dan ID pengguna fixture. Pengecekan terpisah melalui entrypoint Deno memverifikasi 401 dan respons metadata OAuth di runtime.

## Regresi dan pembersihan

| Pemeriksaan | Hasil |
| --- | --- |
| `npm run build` | Lulus, Vite memberi peringatan satu chunk melebihi 500 kB |
| `npm run typecheck` dan `npm run typecheck:mcp` | Lulus |
| `npm test` | 34 tes lulus pada 5 file |
| `npm run test:sql` di PGlite 0.5.17 | 25 grup lulus |
| Pemeriksaan SQL di PostgreSQL native 18.4 | 27 grup lulus |
| `deno check` dengan konfigurasi Edge | Lulus |

Kedua basis data uji ditutup setelah SQL memverifikasi 0 baris di 18 tabel yang dipakai. Output mencakup `CLEANUP public.leave_requests = 0`, `CLEANUP public.leave_approvals = 0`, `CLEANUP public.leave_balance_ledger = 0`, `CLEANUP public.employees = 0`, dan `CLEANUP auth.users = 0`. Seluruh tes memakai database lokal terisolasi. Tidak ada email yang dikirim.

## Kesiapan deploy

Terapkan `0007_absenta_mcp.sql` setelah `0006_absenta_super_admin.sql`, lalu deploy fungsi `absenta-mcp` bersama modul `functions/_shared/absenta-mcp` dan konfigurasi dependensi Deno. Petunjuk pemasangan ada di [panduan MCP](../mcp-server/README.md). Deploy Supabase 5 serta sign-in OAuth dari ChatGPT dan Claude.ai belum diuji. Aktivasi OAuth memerlukan consent UI dan registrasi klien.
