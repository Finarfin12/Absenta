# Test Plan — Absenta v0.1.9

Seluruh pengujian `v0.1.9` berjalan secara lokal/terisolasi tanpa menyentuh database Supabase produksi (0 query DB produksi, 0 data uji).

## Matriks Kasus Uji

| ID | Fokus | Skenario & Ekspektasi | Target File Uji |
| --- | --- | --- | --- |
| **V19-01** | Auto-update Windows (`F-01`) | `install()` desktop memanggil `invoke('set_allow_close', { allow: true })` sebelum `downloadAndInstall()`, dan memanggil `invoke('set_allow_close', { allow: false })` jika `downloadAndInstall()` melempar error. | `src/lib/updater.test.ts` |
| **V19-02** | Pengecekan update berkala (`F-05`) | Saat event `online` terpicu atau interval 6 jam tercapai di `App`, `checkForAppUpdate({ silent: true })` dipanggil ulang. | `src/app/App.session.test.tsx` |
| **V19-03** | Filter status `Cuti saya` (`F-06`) | `listRequests` meneruskan filter `.eq('status', status)` saat `status` diberikan dan tidak memanggil `.eq('status', ...)` saat `status` kosong/null. | `src/lib/leave.test.ts` atau file uji baru `src/features/leave/requests-filter.test.ts` |
| **V19-04** | Pencarian `Antrean persetujuan` (`F-07`) | `matchesReviewSearch()` mencocokkan nama karyawan, nama bisnis unit, dan kode pengajuan secara case-insensitive; mengembalikan `true` saat query kosong/spasi dan `false` saat tidak cocok. | `src/features/review/review-search.test.ts` |
| **V19-05** | Unduh lampiran native, Typo Profil, & Tombol Keluar (`F-02`, `F-04`, `F-08`) | `LeavePages.tsx` memakai `downloadBlob` (tanpa `URL.createObjectURL` langsung); `Profile.tsx` tidak mengandung `Memuat delegasi?` melainkan `Memuat delegasi…`, serta merender tombol `Keluar` yang memanggil `signOut` saat diklik. | Verifikasi uji/render & grep/diff |
| **V19-06** | Integritas build, kompilasi Rust, & kanal Push Android (`F-01`–`F-09`) | `npm test` (semua suite lulus), `npm run build` (`tsc --noEmit && vite build`) exit 0, `cargo check --manifest-path C:\Absenta\src-tauri\Cargo.toml` exit 0 tanpa error; kanal `absenta_alerts_v2` + `IMPORTANCE_HIGH` + `setSound` + `sound: 'default'` terverifikasi di Android & Edge Function lokal. | CLI & grep/diff |

## Kriteria Lulus
- 100% kasus uji `V19-01` s.d. `V19-06` lulus.
- Tidak ada regresi pada 88 tes eksisting dari `v0.1.8`.
- `git status` bersih dari file sementara baru di luar cakupan `v0.1.9`.
