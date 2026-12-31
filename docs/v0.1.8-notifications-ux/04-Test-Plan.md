# 04 — Test Plan: Perbaikan Notifikasi, Deep-Link, Status Offline, & Pencarian Karyawan (Absenta v0.1.8)

Seluruh pengujian dijalankan oleh **agen pelaksana (Sonnettia)**; koordinator hanya memeriksa bukti hasil uji.

## 1. Pengujian Database — Fase 1 (`NDB-01` s.d. `NDB-03`)
Dijalankan di Supabase 5 (`ergirrjijqalrgpdudct`) menggunakan data uji berawalan `TEST-NOTIF-*` di dalam transaksi rollback (dan diverifikasi sisa `0` setelah selesai):

| ID | Kriteria PRD | Skenario | Ekspektasi Lulus |
| --- | --- | --- | --- |
| **NDB-01** | AC-2.2 | Pengguna A punya 2 notifikasi `is_read = true` dan 1 `is_read = false`; panggil `fn_clear_read_notifications()` sebagai A. | Mengembalikan `2`; sisa 1 notifikasi `is_read = false` milik A tetap utuh. |
| **NDB-02** | AC-2.2 | Pengguna B punya 1 notifikasi `is_read = true`; panggil `fn_clear_read_notifications()` sebagai A. | Notifikasi milik B **tidak** terhapus (sisa 1). |
| **NDB-03** | AC-2.2 | Panggil `fn_clear_read_notifications()` saat tidak ada notifikasi `is_read = true` milik A. | Mengembalikan `0` tanpa error. |

### Pembersihan Data Uji Fase 1
- Query verifikasi akhir wajib mengembalikan `0` baris untuk semua objek berawalan `TEST-NOTIF-*`.

## 2. Pengujian Frontend & Native — Fase 2 (`NUI-01` s.d. `NUI-06`)

| ID | Kriteria PRD | Skenario | Ekspektasi Lulus |
| --- | --- | --- | --- |
| **NUI-01** | AC-1.1, AC-1.2 | Unit test `notificationRoute()`: uji `app_update` (`null` & `""`) → `#/pengaturan`, `holiday_announcement` (`null` & `""`) → `#/beranda`, UUID valid untuk `approval_needed`/`info_notice`/`cancel_requested`/lainnya, dan tipe tak dikenal tanpa UUID → `null`. | Semua assertion lulus. |
| **NUI-02** | AC-1.3, AC-2.1 | Unit test `hasUnreadDbUpdate()` & render `NotificationCenter`: (a) `app_update` & `holiday_announcement` dirender sebagai `<a href="#/pengaturan">` dan `<a href="#/beranda">` baik dibaca maupun belum; (b) `hasUnreadDbUpdate` mengembalikan `true` saat ada baris DB `app_update` belum dibaca untuk versi yang sama agar badge tidak `+2`. | Semua assertion lulus. |
| **NUI-03** | AC-2.3 | `NotificationCenter` tombol **Hapus yang dibaca**: aktif bila ada minimal 1 baris `is_read = true`, disabled bila tidak ada; klik memanggil RPC `fn_clear_read_notifications` dan memanggil `refresh()`. | Lulus tanpa error. |
| **NUI-04** | AC-3.1, AC-3.2, AC-3.3 | Offline banner tampil saat event `offline` dan hilang saat event `online` tanpa memanggil `signOut()`; fallback `ReviewPages` di `App.tsx` berisi `Memuat halaman…` (tidak ada `Memuat halaman?`). | Lulus. |
| **NUI-05** | AC-4.1 | Unit test `matchesWorkerSearch()`: cari berdasarkan nama, ID karyawan, nama jabatan (`Marketing`), nama bisnis unit (`Finance`), dan peran (`PM`/`HR`), case-insensitive. | Semua assertion lulus. |
| **NUI-06** | AC-1.4 | Verifikasi kompilasi native & regresi: `npm test` (75 tes lama + tes baru), `npm run build` (`tsc --noEmit && vite build`), dan `cargo check --manifest-path src-tauri/Cargo.toml` (memverifikasi `windows_notifications.rs`) exit 0; diff `AndroidPushPlugin.kt` diverifikasi bersih. | Exit 0 semua. |

## 3. Invarian
- **Isolasi pembersihan notifikasi:** `fn_clear_read_notifications()` tidak pernah menghapus notifikasi `is_read = false` maupun notifikasi milik karyawan lain.
- **Zero regression:** seluruh 75 tes lama lulus 100%.

## 4. Data Uji Fase 2
- Fase 2 menggunakan mock lokal 100% — **0 query / 0 data uji ke Supabase produksi**.
