# PRD — Absenta v0.1.10 (Kuota Tahunan Massal & UX Saldo Cuti)

## 1. Latar Belakang
Dari pemakaian langsung di akhir tahun kalender (31 Desember 2026 menjelang 2027), ditemukan tiga gesekan operasional yang mudah diperbaiki:
1. HR harus membagikan kuota cuti tahun baru (mis. 2027) satu per satu per karyawan.
2. Saat karyawan mengajukan cuti di tahun yang kuotanya belum diisi (mis. Januari 2027), pesan error hanya berbunyi *"Saldo cuti tahunan tidak mencukupi."* tanpa menyebut tahun yang dimaksud maupun angka tersedia/dibutuhkan.
3. Saat HR salah input penyesuaian saldo (mis. `+12`), HR harus mengisi ulang angka negatif dan alasan secara manual di form penyesuaian saldo.

## 2. Ruang Lingkup Fitur (`v0.1.10`)
- **F-01 — Bagikan Kuota Tahunan Massal (`fn_grant_annual_quota` & kartu HR):**
  - HR / Admin Aplikasi Utama dapat membagikan kuota cuti tahunan (default 12 hari) untuk tahun tertentu ke seluruh karyawan aktif dalam satu aksi.
  - Idempoten per tahun: karyawan aktif yang sudah memiliki entri `annual_quota` pada tahun tersebut otomatis dilewati (`skipped`), sehingga aman dijalankan ulang saat ada karyawan baru masuk.
- **F-02 — Info Tahun & Rincian Kekurangan Saldo di Form Ajukan Cuti:**
  - Ringkasan pengajuan selalu menampilkan tahun pada label (`Sisa saldo 2027 setelah disetujui`).
  - Bila saldo tidak mencukupi, pesan error menjelaskan tahun, saldo tersedia, dan hari kerja dibutuhkan (mis. `Saldo cuti tahun 2027 tidak mencukupi (tersedia 0 hari, butuh 19 hari).`).
- **F-03 — Tombol Cepat "Koreksi balik" pada Penyesuaian Saldo HR:**
  - Pada Buku Besar Saldo di menu **Administrasi → Saldo cuti**, setiap baris `hr_adjustment` menampilkan tombol **"Koreksi balik"** yang otomatis mengisi form penyesuaian dengan nilai kebalikan (`-delta_days`) dan alasan koreksi agar HR tinggal meninjau lalu klik **Simpan penyesuaian** (tetap *append-only*, jejak audit tidak dihapus).

## 3. Batasan & Kaidah UI
- Buku besar `leave_balance_ledger` tetap *append-only* (tidak ada penghapusan baris).
- Form mengikuti kaidah UX writing tenang: tidak menulis kata `opsional`/`default` dalam kurung, cukup `*` pada kolom wajib.

## 4. Kriteria Selesai
1. Migrasi `0012_annual_quota_bulk.sql` teruji dan diterapkan ke Supabase 5.
2. Seluruh unit test (`npm test`), `npm run build`, dan `cargo check` lulus.
3. Paket rilis `v0.1.10` (Windows NSIS + APK Android `arm64` + `latest.json`) terbit di GitHub Releases dan tersusun rapi di `G:\My Drive\APLIKASI\Versi Baru\v0.1.10\`.
