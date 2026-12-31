# PRD — Absenta v0.1.11 (Impor/Ekspor CSV Karyawan & Pengingat Antrean >48 Jam)

## 1. Latar Belakang
Setelah fitur kuota tahunan massal (`v0.1.10`), dua kebutuhan operasional paling sering muncul saat Absenta mulai dipakai seluruh tim adalah:
1. HR perlu memasukkan banyak karyawan baru sekaligus dan mengekspor daftar karyawan ke CSV (selain ekspor laporan rekap bulanan CSV/Excel/PDF yang sudah tersedia di halaman Laporan).
2. Pengajuan cuti yang tertahan lebih dari 48 jam di antrean peninjau (AM/PM/HR/GM) perlu mengirim pengingat otomatis (Pusat Notifikasi + Push FCM Android + Toast Windows) agar tidak terlewat.

## 2. Ruang Lingkup Fitur (`v0.1.11`)
- **F-01 — Ekspor & Template CSV Karyawan (`HrAdmin.tsx` → tab Karyawan):**
  - HR / Admin Aplikasi Utama dapat mengunduh **Ekspor CSV** seluruh karyawan yang sedang tampil (kode, nama lengkap, email, peran, jabatan, bisnis unit, atasan fungsional, status aktif) menggunakan `downloadBlob` (dukungan native Windows & Android).
  - Tersedia tombol **Unduh template CSV** berisi header baku + 1 baris panduan format agar HR mudah menyiapkan data impor.
- **F-02 — Impor CSV Karyawan Massal (`fn_import_employees_csv` + modal Impor di `HrAdmin.tsx`):**
  - HR dapat memilih file `.csv` di menu **Administrasi → Karyawan → Impor CSV**.
  - Sistem mem-parsing CSV di klien, menampilkan ringkasan pratinjau (jumlah baris siap impor vs baris bermasalah beserta nomor baris dan alasannya), lalu menyimpan lewat RPC `fn_import_employees_csv`.
  - Idempoten berdasarkan `employee_code` (case-insensitive): kode karyawan yang sudah terdaftar dilewati (`skipped`) tanpa menimpa data lama; karyawan baru yang valid disimpan (`inserted`) dan dicatat di `audit_logs`.
- **F-03 — Pengingat Otomatis Antrean Persetujuan >48 Jam (`fn_send_overdue_approval_reminders` + jadwal harian + tombol HR):**
  - RPC `fn_send_overdue_approval_reminders(p_hours integer default 48)` mencari semua langkah persetujuan `pending` yang sudah siap diputus (`ready = true`) dan melewati batas waktu `p_hours` jam (dihitung dari selesainya langkah sebelumnya pada mode sekuensial, atau `created_at` pengajuan).
  - Mencegah spam dengan deduplikasi 24 jam per `(recipient_id, reference_request_id)` untuk tipe `approval_reminder`.
  - Mengirim notifikasi bertipe `approval_reminder` ke peninjau tertugas (serta delegasi aktif hari ini bila ada), yang otomatis memicu Push FCM Android & Windows Toast melalui webhook `notifications` yang sudah ada.
  - Deep-link notifikasi `approval_reminder` langsung membuka `#/persetujuan/{request_id}`.
  - Dijadwalkan otomatis setiap hari kerja pukul 09:00 WIB (`pg_cron` bila tersedia di Supabase) dan juga dapat dipicu manual oleh HR/Admin melalui tombol **"Kirim pengingat >48 jam"** di halaman **Antrean Persetujuan** (`ReviewQueue.tsx`).
- **F-04 — Unduh Draf & Ringkasan Cuti ke PDF (`leaveReceiptPdf.ts`, `LeaveForm.tsx`, `LeavePages.tsx`):**
  - Pengajuan cuti tidak harus menunggu status `approved` untuk diunduh sebagai PDF.
  - Di halaman **Ajukan Cuti** (`LeaveForm.tsx`), selama tanggal & ringkasan hari kerja sudah valid, tersedia tombol **"Unduh draf PDF"** untuk menyimpan draf sebelum dikirim (`kode: DRAF`, status `Draf (Belum Dikirim)`).
  - Di halaman **Detail Pengajuan** (`LeavePages.tsx`), semua status dapat diunduh ke PDF dengan judul, lencana status, dan nama file yang sesuai (`Unduh draf PDF` untuk `pending`/`cancel_requested`, `Unduh bukti cuti` untuk `approved`, `Unduh ringkasan PDF` untuk `rejected`/`cancelled`), termasuk alasan pengajuan dan linimasa persetujuan.

## 3. Batasan
- Hanya mendukung **Cuti Tahunan** (tidak menambah jenis cuti lain).
- Pembuatan akun Supabase Auth untuk karyawan hasil impor CSV tetap terpisah sebagaimana prosedur keamanan Absenta.
- Label UI tenang sesuai kaidah UX writing (tanpa kata `opsional`/`default` dalam kurung).

## 4. Kriteria Selesai
1. Migrasi `0013_csv_import_and_approval_reminders.sql` teruji dan diterapkan ke Supabase 5.
2. Seluruh unit test (`npm test`) dan build (`npm run build`) lulus tanpa error.
3. Paket rilis `v0.1.11` (Windows NSIS + APK Android `arm64`) terbit di GitHub Releases dan tersusun rapi di `G:\My Drive\APLIKASI\Versi Baru\v0.1.11\`.
