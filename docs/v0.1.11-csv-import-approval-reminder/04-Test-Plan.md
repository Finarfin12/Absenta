# Test Plan — Absenta v0.1.11

| ID | Fokus | Langkah / Kondisi | Ekspektasi |
| --- | --- | --- | --- |
| V111-01 | Parse CSV valid (koma & titik koma) | Parse CSV dengan header EN/ID, nilai berkutip, dan pemisah `,` atau `;` | Mengembalikan baris terstruktur tanpa error. |
| V111-02 | Validasi baris CSV invalid | Baris dengan email tanpa `@`, peran tidak valid, atau kolom wajib kosong | Dilaporkan di `errors` lengkap dengan nomor baris, baris valid tetap diparsing. |
| V111-03 | Ekspor & Template CSV | Panggil `buildEmployeesCsv` & `buildEmployeeCsvTemplate` | Diawali BOM UTF-8 (`\uFEFF`), escaping kutip ganda benar, kolom lengkap. |
| V111-04 | Deep-link `approval_reminder` | Panggil `notificationRoute(uuid, 'approval_reminder')` | Mengembalikan `'#/persetujuan/' + uuid`. |
| V111-05 | UI Impor/Ekspor CSV & Pengingat >48 jam | Cek `HrAdmin.tsx` dan `ReviewQueue.tsx` | Tombol Ekspor CSV, modal Impor CSV + Unduh template, dan tombol Kirim pengingat >48 jam terpasang dengan label tenang. |
| V111-06 | Migrasi SQL `0013_csv_import_and_approval_reminders.sql` | Terapkan ke Supabase 5 & cek privilege | `anon = false`, `authenticated = true` pada kedua fungsi. |
| V111-07 | Build & Test | `npm test` & `npm run build` | Exit code `0`, seluruh tes lulus. |
| V111-08 | Metadata & Draf PDF Cuti | Panggil `getLeavePdfMeta` untuk `draft`, `pending`, `approved`, `rejected` | Mengembalikan judul, label status, dan nama file (`Draf-Cuti-...pdf` / `Bukti-Cuti-...pdf`) yang tepat. |
