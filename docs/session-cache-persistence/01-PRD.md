# 01 — PRD: Persistensi Sesi & Cache Profil Lokal (Absenta)

## 1. Masalah yang Diselesaikan
Pengguna melaporkan bahwa setiap kali aplikasi Absenta ditutup (bahkan hanya sebentar) lalu dibuka kembali, aplikasi tampak meminta login ulang. Hasil audit kode di `src/app/App.tsx` dan `src/lib/account.ts` menemukan empat penyebab nyata:
1. **Cold start selalu merender keadaan belum login:** saat aplikasi dibuka, state `account` selalu dimulai dari `null` (dan dikosongkan lagi saat `INITIAL_SESSION`), sehingga selama 1–3 detik menunggu verifikasi server (`loadProfile` + `registerDevice`), aplikasi menampilkan Beranda Publik dengan tombol **Masuk**.
2. **Terjebak di layar Masuk (`#/masuk`):** jika pengguna sempat menekan tombol **Masuk** saat *cold start*, aplikasi tidak otomatis memindahkan pengguna ke `#/beranda` ketika sesi aktif selesai diverifikasi (redirect sebelumnya hanya berlaku untuk `#/`).
3. **Logout palsu saat *access token* kedaluwarsa (>1 jam):** saat `loadProfile()` mengembalikan `null` karena *access token* habis sebelum sempat di-*refresh*, aplikasi langsung memanggil `signOut({ scope: 'local' })` tanpa mencoba `refreshSession()` terlebih dahulu — menghapus *refresh token* yang sebenarnya masih sah.
4. **Tidak pulih otomatis dari gangguan jaringan sesaat:** jika `loadProfile()` atau `registerDevice()` gagal saat aplikasi baru dibuka (mis. koneksi HP baru bangun), pengecekan ulang (`visibilitychange` / interval 30 detik) hanya memanggil `validate(true)` yang tidak pernah mengisi `account` ketika `current === null`.

## 2. Keputusan User yang Sudah Dikunci
- Aplikasi wajib mengandalkan **cache lokal (`localStorage`)** untuk menjaga sesi dan profil pengguna dalam tempo waktu tertentu sehingga menutup dan membuka ulang aplikasi (sebentar maupun >1 jam) **tidak meminta login ulang** selama sesi belum dikeluarkan secara eksplisit atau akun tidak dinonaktifkan.
- Tidak menambah layar, menu, tab, atau pengaturan baru di UI.

## 3. User Stories & Kriteria Terima (Acceptance Criteria)

### US-1: Masuk Instan Saat Membuka Ulang Aplikasi
- **Sebagai** pengguna yang sudah login, **saya ingin** aplikasi langsung menampilkan `#/beranda` (atau halaman terakhir yang dibuka) secara instan saat ditutup dan dibuka kembali, tanpa sempat memunculkan tombol **Masuk**.
- **Kriteria Terima:**
  - AC-1.1: Profil dan ID perangkat terakhir disimpan di `localStorage` (`absenta.account-cache.v1`) dengan masa berlaku (TTL) **30 hari** dan terikat pada `authId` sesi Supabase aktif.
  - AC-1.2: Saat aplikasi dibuka kembali dengan sesi & cache valid, state `account` langsung terhidrasi dari cache tanpa *flash* tombol **Masuk**, lalu profil disegarkan diam-diam di latar belakang.
  - AC-1.3: Jika pengguna berada di `#/` atau `#/masuk` saat sesi aktif terdeteksi, aplikasi otomatis mengarahkan ke `pendingRoute` atau `#/beranda`.

### US-2: Tahan Token Kedaluwarsa (>1 Jam) & Gangguan Jaringan Sesaat
- **Sebagai** pengguna yang membuka aplikasi setelah >1 jam atau saat koneksi baru tersambung, **saya ingin** sesi saya tetap aktif tanpa terpaksa login ulang.
- **Kriteria Terima:**
  - AC-2.1: Jika `loadProfile()` mengembalikan `null`, aplikasi wajib memanggil `supabase.auth.refreshSession()` satu kali lalu memuat ulang profil sebelum memutuskan sesi berakhir.
  - AC-2.2: Aplikasi hanya memanggil `signOut({ scope: 'local' })` dan menghapus cache apabila `refreshSession()` gagal (token dicabut/kedaluwarsa) atau profil tetap `null` setelah sesi berhasil di-*refresh* (akun benar-benar nonaktif).
  - AC-2.3: Jika terjadi error jaringan saat verifikasi latar belakang ketika cache lokal tersedia, sesi dan tampilan pengguna tetap dipertahankan (tidak dipaksa logout).
  - AC-2.4: Jika verifikasi awal gagal saat belum ada `account`, pengecekan ulang pada `visibilitychange` atau interval 30 detik menjalankan verifikasi penuh (`refresh = false`) agar sesi pulih otomatis begitu koneksi kembali.

### US-3: Keamanan & Pembersihan Cache Saat Keluar
- **Sebagai** pengguna atau admin keamanan, **saya ingin** data cache lokal langsung terhapus saat keluar atau ketika sesi tidak lagi cocok, agar tidak ada kebocoran data antar akun di perangkat yang sama.
- **Kriteria Terima:**
  - AC-3.1: Tombol **Keluar** (`signOut`) menghapus cache lokal (`absenta.account-cache.v1`) bersamaan dengan penutupan sesi Supabase.
  - AC-3.2: Jika `onAuthStateChange` menerima `session === null` (sesi Supabase tidak ada) atau `session.user.id !== cache.authId`, cache lama langsung dibersihkan dan state `account` disetel ke `null`.
  - AC-3.3: Cache yang rusak (JSON tidak valid / struktur tidak sesuai) atau melewati TTL 30 hari otomatis diabaikan dan dihapus tanpa menyebabkan aplikasi crash.
  - AC-3.4: Perubahan preferensi notifikasi (`updatePreferences`) ikut memperbarui cache lokal agar tidak mundur ke nilai lama saat aplikasi dibuka ulang.

## 4. Non-Goals (Tidak Termasuk di Spek Ini)
- Tidak mengubah skema database Supabase, RLS, maupun fungsi RPC.
- Tidak mengubah masa berlaku *refresh token* di pengaturan Supabase Auth server.
- Tidak menambahkan mode offline penuh untuk pengajuan/persetujuan cuti (aksi tulis tetap memerlukan koneksi server).
- Tidak menambah UI pengaturan durasi cache di halaman Pengaturan.

## 5. Asumsi & Pertanyaan Terbuka
- **Asumsi:** TTL cache profil lokal ditetapkan **30 hari** (`30 * 24 * 60 * 60 * 1000` ms) dan selalu diperbarui setiap kali verifikasi latar belakang berhasil.
- **Pertanyaan terbuka:** Tidak ada pertanyaan yang memblokir. Jika user ingin durasi TTL berbeda (mis. 7 hari atau 90 hari), cukup beri tahu sebelum fase implementasi dimulai.
