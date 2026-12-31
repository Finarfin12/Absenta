# PRD — Absenta v0.1.9 (Reliabilitas Auto-Update Windows, Unduh Lampiran Native, Realtime Notifikasi, & Filter/Pencarian)

## 1. Ringkasan Masalah
Setelah rilis `v0.1.8`, ditemukan 4 kendala nyata di lapangan & kode produksi serta 3 kebutuhan UX ringan:
1. **Installer auto-update Windows terkunci System Tray:** Saat pengguna menekan *Perbarui & mulai ulang* di Windows, jendela utama mencegat `CloseRequested` dan bersembunyi ke System Tray. Akibatnya proses `absenta.exe` tetap hidup dan installer NSIS gagal menimpa file hingga pengguna keluar manual dari tray.
2. **Unduh lampiran di `Cuti saya` tidak memakai native file picker:** Halaman detail cuti pribadi (`LeavePages.tsx`) masih memakai `<a download>` + `URL.createObjectURL` mentah, sehingga pada Android WebView gagal/tidak memunculkan dialog simpan dan di Windows melewati dialog native (tidak konsisten dengan `ReviewQueue.tsx` yang sudah memakai `downloadBlob`).
3. **Sinkronisasi realtime hapus notifikasi lintas perangkat tertunda:** Setelah fitur *Hapus yang dibaca* hadir di `v0.1.8`, `useNotifications.ts` belum mendengarkan event `DELETE` dari Supabase Realtime, sehingga perangkat lain baru tersinkron setelah interval polling 30 detik.
4. **Typo teks loading di Profil:** Fallback Suspense untuk komponen delegasi di `Profile.tsx` masih tertulis `Memuat delegasi?` alih-alih `Memuat delegasi…`.
5. **Pengecekan pembaruan berkala:** Aplikasi desktop yang dibiarkan aktif di System Tray sepanjang hari belum memeriksa pembaruan lagi secara berkala setelah startup.
6. **Filter status di `Cuti saya`:** Karyawan belum bisa menyaring daftar pengajuan cutinya berdasarkan status.
7. **Pencarian cepat di `Antrean persetujuan`:** PM/AM/HR/GM belum bisa mencari antrean berdasarkan nama karyawan, bisnis unit, atau kode pengajuan.

## 2. Tujuan & Ruang Lingkup `v0.1.9`
| Kode | Kategori | Kebutuhan |
| --- | --- | --- |
| **F-01** | Bug Fix | Mengizinkan aplikasi Windows keluar penuh dari System Tray saat proses auto-update berjalan (`set_allow_close(true)`), dan mengembalikan perilaku hide-to-tray bila proses update gagal/dibatalkan. |
| **F-02** | Bug Fix | Menggunakan `downloadBlob()` untuk unduh lampiran di `Cuti saya` (`LeavePages.tsx`) agar bekerja konsisten di Android (SAF picker) dan Windows (native Save dialog). |
| **F-03** | Bug Fix | Menambahkan listener `DELETE` pada Supabase Realtime channel `absenta-notifications` di `useNotifications.ts`. |
| **F-04** | Bug Fix | Memperbaiki typo `Memuat delegasi?` → `Memuat delegasi…` di `Profile.tsx`. |
| **F-05** | Fitur | Menambahkan pengecekan pembaruan otomatis berkala (setiap 6 jam dan saat koneksi kembali `online`) di `App.tsx`. |
| **F-06** | Fitur | Menambahkan filter status (`Semua`, `Menunggu`, `Disetujui`, `Ditolak`, `Pembatalan diajukan`, `Dibatalkan`) di halaman `Cuti saya`. |
| **F-07** | Fitur | Menambahkan kolom pencarian cepat di halaman `Antrean persetujuan` / `Permintaan pembatalan` (mencocokkan nama karyawan, bisnis unit, atau kode pengajuan). |
| **F-08** | Fitur | Menambahkan tombol **Keluar** di halaman `Profil` (`Profile.tsx`) agar pengguna dapat langsung logout dari menu Profil tanpa harus membuka Pengaturan. |
| **F-09** | Fitur | Menambahkan nada dering, getar, dan pop-up banner untuk Push Notifikasi Android lewat kanal baru `absenta_alerts_v2` (`IMPORTANCE_HIGH` + suara notifikasi sistem + `sound: 'default'` di payload FCM). |

## 3. Di Luar Ruang Lingkup
- Tidak ada perubahan skema database Supabase (0 migrasi SQL).
- Tidak ada penambahan platform iOS/Web PWA.
- Tidak mengubah alur autentikasi atau cache sesi 30 hari dari `v0.1.7`.

## 4. Kriteria Selesai
- Semua 7 item (`F-01` s.d. `F-07`) terimplementasi bersih dan ramah UX writing (label tenang, tanpa kata `opsional`/`default` atau contoh panjang).
- Seluruh unit test lama + test baru (`V19-01` s.d. `V19-06`) lulus (`npm test`), `npm run build` exit 0, dan `cargo check` exit 0.
- Rilis `v0.1.9` terbit di GitHub Releases (Windows NSIS + `.sig`, Android APK, `latest.json`) beserta pembaruan README (EN/ID) dan CHANGELOG.
