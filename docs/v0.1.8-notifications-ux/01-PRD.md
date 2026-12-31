# 01 — PRD: Perbaikan Notifikasi, Deep-Link, Status Offline, & Pencarian Karyawan (Absenta v0.1.8)

## 1. Masalah yang Diselesaikan
Audit kode dan laporan penggunaan dari versi `v0.1.6`–`v0.1.7` menemukan empat masalah nyata:
1. **Notifikasi pembaruan & pengumuman tidak bisa diklik:** di Pusat Notifikasi (`NotificationCenter.tsx`), `routes.ts`, plugin Android (`AndroidPushPlugin.kt`), dan toast Windows (`windows_notifications.rs`), notifikasi tanpa `reference_request_id` (seperti `app_update` dan `holiday_announcement`) diabaikan sehingga pengguna tidak bisa langsung melompat ke halaman yang bersangkutan.
2. **Duplikasi notifikasi pembaruan & badge lonceng terhitung ganda (+2):** saat ada rilis baru, kartu pembaruan lokal (`updateInfo`) tampil bersamaan dengan baris `app_update` dari database, sehingga tampilan menumpuk dan angka badge lonceng terhitung dua kali untuk pembaruan yang sama.
3. **Riwayat notifikasi lama menumpuk & typo UI:** belum ada cara membersihkan notifikasi yang sudah dibaca (mis. `v0.1.5`, `v0.1.6`), dan terdapat typo `Memuat halaman?` pada fallback loading halaman Review di `App.tsx`.
4. **Status offline & pencarian karyawan terbatas:** karena `v0.1.7` memakai cache profil lokal 30 hari, pengguna perlu tahu jika perangkat sedang offline; dan kolom `Cari karyawan` di `Administrasi → Karyawan` saat ini baru mencari nama & ID karyawan (belum mencari jabatan, bisnis unit, atau peran).

## 2. Keputusan User yang Sudah Dikunci
- Seluruh 4 perbaikan bug dan 4 peningkatan ringan masuk ke **`v0.1.8`**:
  1. Deep-link penuh semua jenis notifikasi (In-app, Push Android, Toast Windows).
  2. Deduplikasi kartu & angka badge notifikasi pembaruan.
  3. Tombol **Hapus yang dibaca** di Pusat Notifikasi (dengan RPC aman per pengguna).
  4. Banner status offline halus saat perangkat terputus dari internet.
  5. Perluasan pencarian di `Administrasi → Karyawan` (nama, ID, jabatan, bisnis unit, peran).
  6. Perbaikan typo `Memuat halaman?` → `Memuat halaman…`.

## 3. User Stories & Kriteria Terima (Acceptance Criteria)

### US-1: Klik / Tap Notifikasi Langsung ke Halaman Tujuan
- **Sebagai** pengguna di Android maupun Windows, **saya ingin** setiap notifikasi di Pusat Notifikasi, Push Android, dan Toast Windows bisa diklik/tap langsung menuju halamannya.
- **Kriteria Terima:**
  - AC-1.1: `notificationRoute(null, 'app_update')` mengembalikan `'#/pengaturan'`; `notificationRoute(null, 'holiday_announcement')` mengembalikan `'#/beranda'`.
  - AC-1.2: Notifikasi cuti dengan UUID valid tetap mengarah ke `#/persetujuan/:id`, `#/pembatalan/:id`, atau `#/leave/:id` (tanpa regresi).
  - AC-1.3: Di Pusat Notifikasi, notifikasi `app_update` dan `holiday_announcement` (baik belum dibaca maupun sudah dibaca) dirender sebagai tautan aktif; klik menandai dibaca (jika belum) lalu membuka halaman tujuannya.
  - AC-1.4: Tap Push Android (`AndroidPushPlugin.kt`) dan klik Toast Windows (`windows_notifications.rs`) meneruskan `type` untuk `app_update` dan `holiday_announcement` meskipun `request_id` kosong.

### US-2: Bebas Duplikasi Notifikasi Pembaruan & Pembersihan Riwayat Dibaca
- **Sebagai** pengguna, **saya ingin** pembaruan versi tidak tampil ganda / terhitung 2× di badge lonceng, dan saya bisa membersihkan notifikasi yang sudah dibaca.
- **Kriteria Terima:**
  - AC-2.1: Jika baris notifikasi database sudah memiliki item `app_update` yang menyebut versi `updateInfo.version`, badge lonceng tidak menghitung `hasUnreadUpdate` dua kali jika sudah ada baris `app_update` belum dibaca untuk versi tersebut.
  - AC-2.2: RPC `public.fn_clear_read_notifications()` hanya menghapus baris `public.notifications` milik pengguna yang sedang login (`recipient_id = actor`) dengan `is_read = true`, tidak pernah menghapus notifikasi belum dibaca maupun milik pengguna lain.
  - AC-2.3: Pusat Notifikasi menyediakan tombol **Hapus yang dibaca** (aktif bila ada minimal 1 notifikasi berstatus `is_read = true`) yang memanggil `fn_clear_read_notifications()` lalu menyegarkan daftar.

### US-3: Banner Status Offline Halus & Typo Loading
- **Sebagai** pengguna dengan cache sesi 30 hari, **saya ingin** melihat penanda singkat saat perangkat offline agar paham mengapa aksi kirim/simpan tertunda.
- **Kriteria Terima:**
  - AC-3.1: Saat `navigator.onLine === false` (atau event `offline` terpanggil), tampil banner status halus (`role="status"`) berbunyi *"Sedang offline. Perubahan akan tersedia setelah koneksi kembali."* tanpa memutus sesi atau menutup halaman.
  - AC-3.2: Saat event `online` terpanggil, banner langsung hilang.
  - AC-3.3: Fallback Suspense `ReviewPages` di `App.tsx` menampilkan `Memuat halaman…` (bukan `Memuat halaman?`).

### US-4: Pencarian Karyawan Lebih Luas di Administrasi
- **Sebagai** Admin/HR, **saya ingin** pencarian di `Administrasi → Karyawan` dapat menemukan karyawan berdasarkan nama, ID karyawan, nama jabatan, nama bisnis unit, atau peran.
- **Kriteria Terima:**
  - AC-4.1: Mengetik nama jabatan (mis. `Marketing`), nama bisnis unit (mis. `Finance`), atau peran (`HR`/`PM`/`GM`) pada kolom `Cari karyawan` menyaring daftar karyawan yang sesuai (case-insensitive).

## 4. Non-Goals
- Tidak membangun versi Web/PWA iOS di rilis ini.
- Tidak mengubah skema persetujuan cuti maupun fitur kalender.
- Tidak menghapus notifikasi secara otomatis tanpa aksi pengguna.

## 5. Pertanyaan Terbuka
- Tidak ada pertanyaan terbuka; seluruh cakupan sudah disetujui user pada sesi 2026-12-31.
