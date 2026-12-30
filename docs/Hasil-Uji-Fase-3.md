# Hasil Uji Fase 3 Absenta

Baseline implementasi Fase 2 adalah `5c21259`. Pengujian memakai database lokal terisolasi dan mock HTTP Supabase. Akun fixture memakai `@example.test`. Jumlah email terkirim adalah 0.

## Implementasi

- **Peninjau.** PM dan AM melihat pengajuan sesuai penugasan dan delegasi aktif. HR dan GM melihat antrean lintas unit. Detail memuat linimasa 3 pihak untuk Non-Admin dan 4 pihak untuk Admin. Form menampilkan error inline untuk penolakan tanpa alasan dan membatasi pengiriman keputusan berulang. Ringkasan GM memuat pengajuan menunggu, jumlah karyawan cuti hari ini, dan hari kerja dari cuti yang dimulai bulan ini.
- **Administrasi HR.** HR mengelola Bisnis Unit dan PM Unit, Jabatan dan penanda AM, Karyawan, serta hari libur dan cuti bersama. Form tambah karyawan mematikan autofill. Perubahan routing dipakai pada pengajuan baru dan dicatat di audit. Pengajuan lama mempertahankan penugasan yang tersimpan ketika dikirim. Data karyawan baru memerlukan penautan oleh administrator ke akun Supabase Auth sebelum login. Email akun yang sudah terdaftar dikelola melalui proses akun tersebut.
- **Mutasi cuti dan saldo.** Catat Manual membuat Cuti Tahunan dengan `source = 'hr_manual'`, menyimpan catatan, memotong saldo per tahun, dan menulis audit dalam satu transaksi. Pengulangan dengan ID dan isian yang sama menghasilkan satu catatan. Sesuaikan Saldo memakai `fn_record_balance` dan menampilkan mutasi terbaru pada Buku Besar Saldo. Persetujuan pembatalan memakai `fn_decide_leave_cancellation` dengan refund atomik.
- **Delegasi dan ambil alih.** PM dan AM dapat menjadwalkan dan mengakhiri delegasi ke pengganti aktif dengan peran yang sama. Antrean pengganti menampilkan badge Delegasi. Linimasa mencatat nama pengganti atas nama penanggung jawab awal. HR dan GM dapat mengambil alih langkah PM atau AM yang siap ditinjau bila penanggung jawab sedang cuti tanpa delegasi aktif. Database mewajibkan alasan dan menulis audit yang tidak dapat diubah atau dihapus lewat aplikasi.
- **Laporan.** HR memfilter tanggal mulai cuti, Bisnis Unit karyawan, dan status. Pratinjau serta Excel, CSV, dan PDF memakai dataset hasil filter yang sama. Total mencakup semua baris hasil filter, termasuk baris di luar halaman pratinjau yang sedang terbuka. Status Disetujui dengan tanggal selesai yang telah lewat ditampilkan sebagai Selesai.

## Verifikasi

| Pemeriksaan | Hasil |
|---|---|
| `npm run typecheck` dan `npm run build` | Lulus. |
| `npm test` | 30 uji Vitest lulus. Termasuk parser Excel, CSV, dan PDF, serta pengujian IPC unduhan native dengan mock. |
| `cargo +stable-x86_64-pc-windows-gnu check --locked --manifest-path src-tauri/Cargo.toml` | Lulus memakai cache `E:\BuildCache\absenta-target`, w64devkit pada PATH proses, dan `RUSTFLAGS=-Lnative=E:/BuildCache/absenta-tools/compat-lib`. |
| `cargo +stable-x86_64-pc-windows-gnu fmt --check --manifest-path src-tauri/Cargo.toml` | Lulus. |
| `npm run test:sql` pada PostgreSQL native 18.4 | 23 kelompok lulus. Dua koneksi diuji untuk persetujuan akhir, pencatatan manual dengan ID yang sama, dan persetujuan pembatalan. |
| `npm run test:sql` pada PGlite 0.5.17 | 21 kelompok lulus pada PostgreSQL 18.7 WASM. Pengulangan persetujuan, pencatatan manual, dan pembatalan diuji secara berurutan. |
| Playwright Fase 3 | Desktop 1440×900 dan viewport Android 390×844, masing-masing dalam Terang dan Gelap. 56 tangkapan layar lulus axe WCAG A/AA dengan 0 temuan dan 0 gulir horizontal. |
| Regresi Playwright Fase 1?2 | T-01 sampai T-07 lulus di keempat kombinasi. Regresi menghasilkan 24 tangkapan layar Fase 1 dan 20 tangkapan layar Fase 2 di `.qa`. |
| Pembersihan Playwright | Fixture HTTP, data antrean, master, delegasi, dan saldo mock berakhir dengan hitungan 0 di tiap kombinasi. |

| Skenario | Bukti |
|---|---|
| T-08 | PM membaca pengajuan Non-Admin dan Admin yang ditugaskan kepadanya. AM hanya membaca pengajuan Admin yang ditugaskan kepadanya. PM2 tanpa delegasi dan staf tidak mendapatkan akses peninjau. Kedua jalur menyelesaikan persetujuan dengan satu pemotongan masing-masing. Alasan penolakan kosong ditolak di UI dan SQL. Klik ganda UI menghasilkan satu pemanggilan RPC. |
| T-09 | Tambah dan ubah master memperbarui jalur yang dibentuk berikutnya. Perubahan routing terekam di audit. Catat Manual menolak saldo kurang tanpa meninggalkan pengajuan. Satu permintaan manual menghasilkan satu pemotongan dan satu baris audit. Penolakan pembatalan mempertahankan saldo terpotong. Persetujuan pembatalan mengembalikan tepat satu refund. |
| T-10 | PM2 menerima langkah delegasi. Linimasa menyimpan nama PM2 dan nama PM semula. HR dan GM tidak bisa mengambil alih ketika delegasi aktif. Setelah delegasi diakhiri, keduanya dapat menangani langkah penyetuju yang sedang cuti dan alasan tersimpan di audit append-only. |
| T-11 | SQL memverifikasi filter tanggal, unit, status, dan akses khusus HR. Playwright membuka tiga unduhan aktual dari tombol masing-masing dan memeriksa isi dari file tersebut. |

### Bukti isi ekspor

Keempat kombinasi Playwright mengunduh Excel, CSV, dan PDF dari filter Operasional untuk 4–8 Januari 2027. Ketiganya terbaca oleh parser independen dan berisi `CT-2027-101` serta `CT-2027-102`, dengan 2 pengajuan dan 3,5 hari kerja. Parser mencocokkan nama termasuk aksen. Vitest juga memeriksa angka numerik pada Excel, pengutipan dan penanganan formula di CSV, serta PDF multipage berisi 52 pengajuan dan total 91 hari kerja.

| File | Parser |
|---|---|
| `.xlsx` | `read-excel-file` |
| `.csv` | `csv-parse` |
| `.pdf` | PDF.js |

### Bukti pembersihan SQL

Runner menghitung setiap tabel dengan `SELECT count(*)::int` setelah pembersihan. Seluruh 18 tabel bernilai 0 pada kedua engine. Cluster PostgreSQL sementara dihentikan dan direktori cluster dihapus. PGlite menutup database in-memory.

| Tabel | PostgreSQL 18.4 | PGlite |
|---|---:|---:|
| `public.app_settings` | 0 | 0 |
| `public.leave_calendar_revision` | 0 | 0 |
| `public.public_otp_codes` | 0 | 0 |
| `public.device_tokens` | 0 | 0 |
| `public.notifications` | 0 | 0 |
| `public.audit_logs` | 0 | 0 |
| `public.leave_balance_ledger` | 0 | 0 |
| `public.leave_approvals` | 0 | 0 |
| `public.leave_requests` | 0 | 0 |
| `public.approver_delegations` | 0 | 0 |
| `public.holidays` | 0 | 0 |
| `public.employees` | 0 | 0 |
| `public.business_units` | 0 | 0 |
| `public.job_titles` | 0 | 0 |
| `auth.users` | 0 | 0 |
| `auth.sessions` | 0 | 0 |
| `storage.objects` | 0 | 0 |
| `storage.buckets` | 0 | 0 |

## Tangkapan layar

Direktori `C:\Users\atrione\OpenBot\Shared\Absenta\screenshots\fase-3`. Nama file mengikuti `f3-{desktop|android}-{layar}-{light|dark}.png`.

| Kelompok | Bagian nama file |
|---|---|
| Peninjau | `antrean-pm`, `linimasa-non-admin`, `linimasa-admin`, `tolak-inline`, `ringkasan-gm` |
| Delegasi dan ambil alih | `delegasi-form`, `delegasi`, `override-hr` |
| Administrasi | `administrasi-hr`, `tambah-karyawan`, `pembatalan-hr`, `buku-besar` |
| Laporan | `filter-laporan-hr`, `laporan-hr` |

## Status integrasi

Migrasi `0004_absenta_approvals_hr.sql` siap diserahkan ke Cloud Opustine untuk penerapan Supabase 5. Perubahan ada di Git lokal. Tidak ada perubahan pada Supabase 5 dan tidak ada push.

Unduhan browser terverifikasi pada desktop dan emulasi Android. Jalur simpan Tauri Windows memakai dialog dan filesystem native. Android memakai pemilih dokumen dan penulisan melalui Android FS. Uji native Windows mencakup kompilasi dan mock pemanggilan, serta uji Android mencakup viewport Chromium dan mock pemanggilan. Penyimpanan melalui dialog sistem pada aplikasi native Windows dan Android masih perlu verifikasi runtime. [Dokumentasi dialog Tauri](https://v2.tauri.app/plugin/dialog/), [Android FS](https://docs.rs/tauri-plugin-android-fs/31.0.1/).
