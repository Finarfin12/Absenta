# Test Plan — Otomatisasi Push Notification Rilis Absenta

| ID | Fokus Uji | Metode | Kriteria Lulus |
| --- | --- | --- | --- |
| ARP-01 | Tolak request tanpa/salah secret | `deno test` (`index_test.ts`) | Mengembalikan HTTP `401` dan tidak memanggil RPC DB |
| ARP-02 | Validasi format versi | `deno test` (`index_test.ts`) | Versi kosong/invalid → HTTP `400`; `v0.1.12` dinormalisasi ke `0.1.12` |
| ARP-03 | Normalisasi catatan rilis & fallback body | `deno test` (`index_test.ts`) | Markdown/baris baru dibersihkan & dipotong ≤280 karakter; kosong memakai pesan default |
| ARP-04 | Broadcast baru vs duplikat (`already_announced`) | `deno test` (`index_test.ts`) | Memanggil `rpc/fn_announce_app_update` dengan `service_role` dan mengembalikan payload status JSON yang benar |
| ARP-05 | Hak akses SQL `0014_announced_releases.sql` | Verifikasi SQL di Supabase 5 (Fase 2) | `has_function_privilege('anon', ...)` dan `has_function_privilege('authenticated', ...)` keduanya `false` |
| ARP-06 | Uji endpoint produksi tanpa spam | HTTP call ke `notify-app-update` (Fase 2) | Tanpa secret → `401`; dengan secret & `version: "0.1.11"` → `200` dengan `already_announced: true`, `notified_employees: 0` |
| ARP-07 | Regresi build & test proyek | `npm test` & `npm run build` | Semua test lulus & build exit code `0` |
