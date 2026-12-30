# Hasil Uji Fase 4 Absenta

Fase ini menambahkan Pusat Notifikasi, penyimpanan status baca, Windows System Tray dan toast, serta jalur FCM dari Supabase ke Android. Kode disiapkan untuk instalasi oleh Cloud Opustine setelah verifikasi lokal. Lingkungan cloud dan remote Git tidak digunakan untuk sesi uji ini.

## Hasil lokal

| Pemeriksaan | Hasil |
|---|---|
| TypeScript dan Vite | `npm run typecheck` dan `npm run build` lulus. Vite masih melaporkan peringatan ukuran chunk. |
| Vitest | 32 tes lulus di 4 file. Tes ekspor mencakup pilihan tujuan dan penulisan file melalui mock Tauri Windows, untuk Excel, CSV, dan PDF, termasuk batal menyimpan serta kontrak jalur Android. |
| PostgreSQL 18.4 native | 24 grup SQL lulus. Meliputi RLS penerima, penandaan satu dan semua notifikasi, isolasi token, preferensi Android, rotasi, pencabutan, dan frame insert kartu notifikasi dalam publication Realtime. |
| PGlite | 22 grup SQL lulus dengan migration `0001` hingga `0005`. Verifikasi stream logical replication dijalankan di PostgreSQL native. |
| Deno 2.9.10 | `deno check` dan 4 tes kontrak lulus. Tes memverifikasi otorisasi webhook, baca ulang penerima, mode mock, payload deep link, tanda tangan assertion dengan kunci fixture, batas 10 target per event uji, dan pelepasan token tidak valid. |
| T-12 in-app | HTTP dan WebSocket dimock. Filter Semua dan Belum dibaca, perubahan badge oleh event, baca satu dan semua, navigasi ke detail antrean, status kosong, dan preferensi Dalam aplikasi lulus dengan axe WCAG AA. |
| Regresi Fase 1–3 | T-01 sampai T-11 lulus di empat kombinasi. Parser verifikasi isi Excel, CSV, dan PDF yang diunduh melalui browser. |

| Tampilan | Terang | Gelap |
|---|---|---|
| Desktop 1440×900 | Lulus | Lulus |
| Android 390×844, Chromium dengan viewport dan UA Android | Lulus | Lulus |

Sebanyak 16 PNG tersimpan di `C:\Users\atrione\OpenBot\Shared\Absenta\screenshots\fase-4\`. Pola nama file `f4-{desktop|android}-{layar}-{light|dark}.png`. Regresi menyimpan 24 PNG Fase 1, 20 PNG Fase 2, dan 56 PNG Fase 3 di `.qa`.

## Pembersihan

Log lokal berada di `.qa/f4-postgres.log`, `.qa/f4-pglite.log`, `.qa/f4-playwright.log`, dan `.qa/f4-regression-f{1,2,3}.log`. Setiap runner SQL memakai database uji terisolasi. PostgreSQL membuat cluster sementara di loopback, memeriksa hitungan SQL setelah truncate, lalu menghentikan dan menghapus cluster. PGlite memeriksa hitungan yang sama sebelum menutup database in-memory. Playwright mengosongkan fixture mock. Jumlah email dan payload FCM nyata yang dikirim adalah 0.

| Tabel | PostgreSQL 18.4 | PGlite |
|---|---:|---:|
| public.app_settings | 0 | 0 |
| public.leave_calendar_revision | 0 | 0 |
| public.public_otp_codes | 0 | 0 |
| public.device_tokens | 0 | 0 |
| public.notifications | 0 | 0 |
| public.audit_logs | 0 | 0 |
| public.leave_balance_ledger | 0 | 0 |
| public.leave_approvals | 0 | 0 |
| public.leave_requests | 0 | 0 |
| public.approver_delegations | 0 | 0 |
| public.holidays | 0 | 0 |
| public.employees | 0 | 0 |
| public.business_units | 0 | 0 |
| public.job_titles | 0 | 0 |
| auth.users | 0 | 0 |
| auth.sessions | 0 | 0 |
| storage.objects | 0 | 0 |
| storage.buckets | 0 | 0 |

## Instalasi dan verifikasi perangkat

Pusat Notifikasi menggunakan kebijakan RLS per penerima. Panggilan baca satu atau semua terbatas pada akun aktif. Badge mengikuti preferensi Dalam aplikasi dan riwayat tetap bisa dibuka. Event Windows menghasilkan toast hanya ketika jendela diminimalkan atau tersembunyi. Perangkat Android hanya terpilih jika sesinya masih aktif, token tersedia, dan preferensi push aktif. Token FCM yang tidak valid dilepas agar sesi masuk dapat memperoleh token pengganti.

Setelah migrasi dan deployment Edge Function, konfigurasikan Database Webhook `INSERT` untuk `public.notifications`. Gunakan header `x-absenta-webhook-secret` yang nilainya sama dengan Edge Function Secret `ABSENTA_PUSH_WEBHOOK_SECRET`. `ABSENTA_FCM_MODE=mock` dapat menguji integrasi tanpa FCM. Setelah menyiapkan Firebase, mode `test` membatasi satu event ke sepuluh perangkat. Seluruh sesi uji fisik dibatasi sepuluh pesan nyata.

Android memiliki proyek Gradle dan bridge Kotlin untuk token serta intent. `npm run tauri -- android build --apk` berhenti pada pemeriksaan Android SDK Command-line Tools. JDK yang ditemukan di PATH adalah Java 8. SDK dan NDK siap build, konfigurasi Firebase aplikasi, signing APK, serta HP Android fisik untuk uji lock screen belum terverifikasi. APK belum dihasilkan dan bridge Android belum diuji melalui kompilasi Android atau perangkat fisik.

- [Tauri Mobile Plugin Development](https://v2.tauri.app/develop/plugins/develop-mobile/)
- [Microsoft Win32 desktop toast](https://learn.microsoft.com/en-us/windows/win32/shell/quickstart-sending-desktop-toast)

## Dialog simpan native Windows

WebView2 diuji dengan build QA terisolasi yang memakai fungsi ekspor, fungsi unduh, plugin dialog, dan izin filesystem yang sama dengan aplikasi. Dialog Save As menampilkan filter XLSX, CSV, dan PDF sesuai tombol. Ketiga file tersimpan di tujuan yang dipilih. Parser membaca kode fixture `CT-2027-001`, satu pengajuan dan satu hari kerja pada tiap file. Hasil pemeriksaan tersimpan di `.qa/f4-native-save.log`.

| Format | Ukuran file uji |
|---|---:|
| XLSX | 3.001 byte |
| CSV | 205 byte |
| PDF | 4.722 byte |

## Artefak Windows

`cargo check --locked --manifest-path src-tauri/Cargo.toml` lulus. `npm run tauri -- build --bundles nsis` menghasilkan aplikasi x64 dan installer NSIS menggunakan toolchain Windows GNU. Cache Cargo berada di `E:\BuildCache\absenta-target`. Build memakai w64devkit dan direktori kompatibilitas `E:\BuildCache\absenta-tools\compat-lib` di proses build.

Salinan hasil build ada di `C:\Users\atrione\OpenBot\Shared\Absenta\build\fase-4\`. Hash salinan cocok dengan file keluaran build.

| Artefak | Ukuran | SHA-256 |
|---|---:|---|
| `absenta.exe` | 24.196.573 byte | `2B7401F4AC2E9EEE0D6D1D8FF2C35D5F7A9F3BEFB78C802B080D488DBFF11311` |
| `Absenta_0.1.0_x64-setup.exe` | 4.887.184 byte | `92AFB326CEFBB538A14CCC5B892F2A9F3306EFDEF8559CAA554BB8BB42C285B8` |

EXE rilis berhasil membuka halaman utama di WebView2. Setelah tombol Minimize ditekan, jendela hilang dari daftar jendela dan proses Absenta masih berjalan. Klik menu Buka Absenta dan Keluar serta kemunculan dan aktivasi toast Windows pada instalasi NSIS masih memerlukan verifikasi runtime. Pemasangan NSIS untuk identitas Start menu dan verifikasi Realtime hosted dilakukan bersama handoff ke Cloud Opustine.
