# 01 · Product Requirements Document (PRD) — Absenta v1

**Tanggal:** 30 Desember 2026  
**Penyusun:** Cloud Opustine (Koordinator)  
**Lokasi Proyek:** `C:\Absenta`  
**Acuan Desain Visual:** 7 file PDF desain final di `C:\Users\atrione\OpenBot\Shared\Transfers\bc5e2e20-79bc-41ac-ac97-d8c47a0860dc\` (`Absenta 1 · Terpusat`, `HomeDesktop`, `HomeAndroid`, `Masuk bersamaWindows`, `Beranda Kalender Realtime`, `Profil · Staf Non-Admin`, `Detail Pengajuan · Menunggu`).

---

## 1. Masalah & Tujuan
Karyawan membutuhkan cara cepat untuk mengecek sisa cuti, melihat jadwal cuti rekan kerja agar tidak bentrok, serta mengajukan cuti/izin tanpa bertanya manual ke HR. Di sisi lain, peninjau (`AM`, `PM`, `HR`, `GM`) membutuhkan antrean persetujuan yang jelas, transparan, dan tetap mengirim notifikasi lintas perangkat (**Windows Desktop** dan **Android**) tanpa perusahaan harus menyewa server sendiri.

**Tujuan v1:**
1. Aplikasi native ringan berbasis **Tauri 2 + Rust + React + TypeScript** untuk **Windows (`.exe`)** dan **Android (`.apk`)**, terhubung langsung ke **Supabase Cloud**.
2. Seluruh alur dari desain final (Prompt 01–06) berjalan end-to-end dengan aturan bisnis yang pasti di server (database PostgreSQL + RLS + Edge Functions).
3. Notifikasi push lintas perangkat (**dalam aplikasi, Windows System Tray Toast, dan Android FCM Push saat app ditutup**) aktif sejak v1.
4. Jembatan **MCP Absenta (v1 Read-Only)** agar HR/PM/GM dapat menanyakan jadwal, saldo, dan rekap langsung dari OpenBot/Claude.

---

## 2. Keputusan yang Sudah Dikunci User
- **Platform & Stack:** Tauri 2 + Rust + React + TypeScript + Tailwind CSS + Supabase Cloud (tanpa server sendiri). Urutan pengerjaan: Windows Desktop stabil lebih dulu dengan layout responsif siap Android, lalu build APK Android.
- **Lokasi Proyek:** Folder baru di `C:\Absenta`.
- **Satu Pintu Masuk:** Semua peran (`Staf`, `PM`, `AM`, `HR`, `GM`) login di halaman Masuk yang sama memakai `ID Karyawan` + `Kata Sandi`. OTP dipakai untuk lupa kata sandi dan autentikasi tambahan.
- **Struktur Profil & Logika Penyetuju:**
  - Kolom kepegawaian (dikelola HR, baca-saja untuk staf): `Nama`, `ID Karyawan`, `Jabatan`, `Bisnis Unit / Departemen`.
  - `Jabatan` menentukan apakah karyawan termasuk kategori **Admin** (butuh lapisan tambahan **AM**) atau **Non-Admin**.
  - `Bisnis Unit / Departemen` menentukan **PM** penanggung jawab unit tersebut.
  - **Matriks penyetuju resmi (dikunci user 30 Des 2026):**
    - **Staf Non-Admin (3 penyetuju):** `PM Unit`, `HR`, `GM`.
    - **Staf Admin (4 penyetuju):** `AM`, `PM Unit`, `HR`, `GM`.
    - **AM (3 penyetuju):** `PM Unit`, `HR`, `GM`.
    - **PM (2 penyetuju):** `HR`, `GM`.
    - **HR & GM (formalitas / info & catatan):** Langsung tercatat (`Disetujui` otomatis, tidak menunggu tombol persetujuan), otomatis masuk Kalender Realtime & Buku Besar Saldo, serta mengirim notifikasi info ke pihak terkait (HR ↔ GM).
- **Admin Aplikasi Utama terpisah dari peran HR (`is_super_admin`, dikunci user 30 Des 2026):** Pemilik/pengelola sistem dapat memiliki penanda internal `is_super_admin` terpisah dari `role` kepegawaiannya. Akun tersebut tetap tampil dengan jabatan & peran aslinya (mis. `Staf`), pengajuan cuti pribadinya tetap melalui jalur penyetuju normal (`PM → HR → GM`), tidak otomatis masuk sebagai penyetuju HR di pengajuan orang lain, namun tetap memiliki akses penuh ke menu **Administrasi** (master data, libur, laporan) dan **Pengaturan Aplikasi**.
- **Format ID Karyawan bebas jangka panjang:** Kolom `ID Karyawan` (`employee_code`) adalah teks unik bebas (bukan wajib awalan `ABS-`) agar perusahaan bebas memakai singkatan Bisnis Unit atau nama kantor (mis. `KON-001`, `OPS-001`).
- **Kalender Cuti & Libur Realtime:** Tampil langsung di beranda setelah login untuk semua peran, menampilkan hari libur nasional, cuti bersama, **hari peringatan non-libur** (penanda info di kalender yang tetap dihitung sebagai hari kerja saat menghitung durasi cuti), cuti disetujui, dan cuti menunggu, dengan batas privasi (sesama staf tidak melihat alasan pribadi atau lampiran).
- **Notifikasi Push v1:** Dalam aplikasi (lonceng header), Windows Desktop (System Tray), dan Android Push (FCM + Supabase Edge Functions).
- **5 Fitur Operasional Wajib v1:** Batal & ubah pengajuan, Buku Besar Mutasi Saldo, Cuti setengah hari (`0,5 hari`), Ekspor Laporan HR (`.xlsx`, `.csv`, `.pdf`), serta Delegasi Penyetuju & Override Darurat HR/GM.
- **Jenis Cuti & Lampiran (dikunci user 30 Des 2026):** Hanya ada satu jenis cuti yaitu **Cuti Tahunan** (tanpa jenis cuti lain seperti sakit/menikah/melahirkan/kedukaan). Lampiran bukti (mis. surat dokter atau bukti pendukung lain) bersifat **opsional** (tidak pernah wajib, label UI cukup `Lampiran` tanpa kata "opsional").
- **AI vs MCP:** Tidak menanam chatbot AI di dalam UI aplikasi v1; membangun **MCP Absenta (v1 Read-Only)**.
- **Mode Gelap & Menu Pengaturan (ditambahkan user 30 Des 2026):** Mendukung tema **Terang**, **Gelap**, dan **Ikuti sistem** di seluruh halaman Desktop & Android (kontras minimal `4,5:1`), serta **Menu Pengaturan** tersendiri yang menampung tema tampilan, preferensi notifikasi, keamanan akun, perangkat aktif, dan (khusus HR) pengaturan aplikasi (`Mode persetujuan`, `OTP cek saldo publik`, `Kuota tahunan`).

---

## 3. Pertanyaan Terbuka (Dengan Default Rekomendasi)
Mohon konfirmasi sebelum delegasi kode dimulai (jika disetujui sebagaimana adanya, seluruh default rekomendasi di bawah yang dipakai):

1. **Gaya Layout Utama:**
   - Opsi A *(Rekomendasi)*: **Desain 1 (`Terpusat`)** — panel terpusat yang tenang dan konsisten antara Desktop dan Android.
   - Opsi B: **Desain 2 (`Terbuka`)** — 2 kolom berdampingan di Desktop, rata kiri di Android.
2. **Aturan Urutan Persetujuan (`AM`, `PM`, `HR`, `GM`):**
   - Opsi A *(Rekomendasi)*: **Paralel** (semua penyetuju terkait bisa memberi keputusan kapan saja; status final *Disetujui* bila semua pihak wajib menyetujui, *Ditolak* bila salah satu menolak), dengan sakelar konfigurasi di database agar HR bisa mengubah ke *Berjenjang* kapan saja.
   - Opsi B: **Berjenjang ketat** (`AM → PM → HR → GM`, pihak berikutnya baru bisa klik setelah pihak sebelumnya menyetujui).
3. **Cek Sisa Cuti di Beranda Sebelum Login:**
   - Opsi A *(Rekomendasi)*: **Wajib verifikasi OTP email kantor** (sesuai prototipe Figma, mencegah rekan kerja mengintip saldo cukup dengan tahu nama + ID), dengan sakelar pengaturan HR bila ingin dimatikan di jaringan internal.
   - Opsi B: **Langsung tampil** hanya dengan Nama lengkap + ID Karyawan tanpa OTP.

---

## 4. Fitur & Kriteria Terima (Acceptance Criteria)

### M1 · Beranda Publik (Cek Sisa Cuti) & Autentikasi
- **AC-1.1:** Pengguna belum login dapat memasukkan `Nama lengkap *` dan `ID Karyawan *`. Jika tidak cocok, tampil pesan generik tanpa membocorkan apakah nama atau ID yang salah.
- **AC-1.2:** Jika mode OTP publik aktif, sistem mengirim kode 6 digit ke email kantor terdaftar; kode salah/kedaluwarsa menampilkan pesan error jelas dan opsi kirim ulang. Setelah valid, sisa cuti tahunan tampil.
- **AC-1.3:** Halaman `Masuk` menerima `ID Karyawan *` + `Kata Sandi *`, mengarahkan otomatis sesuai peran (`Staf`, `PM`, `AM`, `HR`, `GM`).
- **AC-1.4:** Alur `Lupa kata sandi` mengirim OTP ke email terdaftar, memverifikasi kode, lalu menyimpan kata sandi baru (minimal 8 karakter).

### M2 · Profil & Menu Pengaturan (termasuk Mode Gelap)
- **AC-2.1:** Halaman `Profil` fokus pada kartu baca-saja: `Nama`, `ID Karyawan`, `Jabatan` (dengan penanda kategori Admin bila ya), `Bisnis Unit / Departemen`, peran sistem, `Jalur Penyetuju Saya`, dan (untuk PM/AM) kartu `Delegasi persetujuan`.
- **AC-2.2:** Kartu `Jalur Penyetuju Saya` otomatis mengikuti matriks resmi: Staf Non-Admin (`PM Unit, HR, GM`), Staf Admin (`AM, PM Unit, HR, GM`), AM (`PM Unit, HR, GM`), PM (`HR, GM`), sedangkan HR dan GM menampilkan keterangan `Info & catatan formalitas (langsung tercatat tanpa persetujuan)`.
- **AC-2.3:** **Menu Pengaturan** menampung: (a) **Tampilan** (`Terang`, `Gelap`, `Ikuti sistem` yang tersimpan lokal dan langsung mengubah seluruh halaman termasuk dialog & kalender), (b) **Keamanan Akun** (ubah email OTP, ubah kata sandi dengan validasi inline minimal 8 karakter), (c) **Notifikasi** (saluran in-app, Windows desktop, push Android), (d) **Perangkat Aktif** & tombol `Keluar`, serta (e) bagian **Pengaturan Aplikasi (khusus HR)** untuk mengatur `Mode persetujuan` (`Paralel` / `Berjenjang`), `OTP cek saldo publik`, dan `Kuota tahunan`.

### M3 · Pengajuan Cuti Tahunan, Setengah Hari, Lampiran & Batal/Ubah
- **AC-3.1:** Form `Ajukan cuti` khusus untuk **Cuti Tahunan** (tanpa dropdown jenis cuti lain). Kolom `Lampiran` (surat dokter atau bukti pendukung lain) selalu boleh dikosongkan dan tidak pernah memblokir pengiriman.
- **AC-3.2:** Untuk pengajuan 1 hari kerja, tersedia pilihan `Sehari penuh` (`1 hari`) atau `Setengah hari` (`Sesi pagi` / `Sesi siang`, `0,5 hari`). Semua pengajuan memotong saldo Cuti Tahunan.
- **AC-3.3:** Sistem menghitung durasi hari kerja otomatis dengan melewati Sabtu, Minggu, dan hari libur nasional/cuti bersama dari tabel `holidays`. Tanggal terbalik, jatuh seluruhnya di akhir pekan/libur, atau saldo kurang ditolak dengan pesan inline.
- **AC-3.4:** Saat memilih rentang tanggal yang beririsan dengan rekan satu unit/grup, muncul info bentrok ringan (informatif, tidak memblokir).
- **AC-3.5:** Pada detail pengajuan berstatus `Menunggu`, staf dapat `Ubah pengajuan` atau `Batalkan pengajuan` langsung (hilang dari antrean & kalender). Pada status `Disetujui` (sebelum tanggal mulai), staf dapat `Ajukan pembatalan` dengan alasan wajib; setelah disetujui HR, saldo otomatis kembali ke Buku Besar dan jadwal hilang dari kalender. Pengajuan yang tanggalnya sudah lewat berstatus `Selesai` (tidak bisa diubah/dibatalkan).

### M4 · Buku Besar Mutasi Saldo (Riwayat Saldo)
- **AC-4.1:** Menampilkan 4 ringkasan angka dengan rumus pasti:
  - `Kuota tahunan` = total penambahan kuota + penyesuaian positif tahun berjalan.
  - `Terpakai` = total hari cuti tahunan berstatus `Disetujui` / `Selesai` (dikurangi pembatalan disetujui).
  - `Menunggu` = total hari cuti tahunan berstatus `Menunggu`.
  - `Sisa tersedia` = `Saldo Ledger Terkini - Menunggu`.
- **AC-4.2:** Setiap perubahan saldo (kuota awal, potong cuti, setengah hari `-0,5`, pembatalan disetujui `+N`, penyesuaian HR) tercatat sebagai baris ledger dengan tanggal, keterangan, delta, dan saldo akhir.
- **AC-4.3:** HR dapat melakukan `Sesuaikan saldo` (`Tambah` / `Kurangi`, mendukung `0,5`) dengan alasan wajib yang tercatat permanen di ledger.

### M5 · Kalender Cuti & Libur Realtime
- **AC-5.1:** Tampil di beranda setelah login (Desktop 2 kolom: kalender bulanan + panel detail tanggal; Android: kalender ringkas bertitik indikator + daftar agenda bawah).
- **AC-5.2:** Filter cakupan berfungsi nyata (`Tim saya`, `Semua`, daftar master `Bisnis Unit`, `Admin`), menampilkan badge `Langsung` (Supabase Realtime) serta banner bila koneksi terputus.
- **AC-5.3:** Batas privasi ditegakkan di tingkat database (RLS): sesama staf hanya menerima nama, Bisnis Unit/grup, durasi (`½ hari` bila setengah hari), dan status (`Cuti` / `Menunggu`) tanpa alasan atau lampiran.
- **AC-5.4:** Penambahan, persetujuan, atau pembatalan cuti langsung memperbarui kalender tanpa refresh manual.

### M6 · Ruang Kerja Peninjau (`PM`, `AM`, `HR`, `GM`), Delegasi, Override & Laporan HR
- **AC-6.1:** Antrean `PM` menampilkan staf (Non-Admin & Admin) pada Bisnis Unit yang dipimpinnya; `AM` menampilkan khusus staf kategori Admin; `HR` & `GM` melihat lintas seluruh unit.
- **AC-6.2:** Peninjau dapat `Setujui` (dengan catatan opsional) atau `Tolak` (wajib `Alasan penolakan *`, pesan error inline bila kosong). Tombol aksi mencegah klik ganda.
- **AC-6.3:** Di menu HR: kelola master `Bisnis Unit / Departemen` (beserta PM penanggung jawabnya), master `Jabatan` (beserta penanda kategori Admin/butuh AM), `Karyawan`, `Kalender Libur`, dan `Catat Manual`.
- **AC-6.4:** `PM` dan `AM` dapat mengatur `Delegasi persetujuan` (penyetuju pengganti + rentang tanggal); selama aktif, antrean pengganti menampilkan badge delegasi dan jejak keputusan mencatat nama pengganti atas nama atasan.
- **AC-6.5:** Saat `PM`/`AM` sedang cuti tanpa delegasi, antrean HR/GM menampilkan penanda `PM/AM sedang cuti` dan tombol `Ambil alih keputusan` dengan `Alasan ambil alih *` yang tercatat permanen di `audit_logs`.
- **AC-6.6:** Halaman `Laporan` HR menyediakan filter (Periode, Bisnis Unit, Status), pratinjau tabel, dan ekspor file nyata **Excel (`.xlsx`)**, **CSV (`.csv`)**, dan **PDF (`.pdf`)**.

### M7 · Pusat Notifikasi & Push Notification Lintas Perangkat (v1)
- **AC-7.1:** Ikon lonceng header menampilkan jumlah belum dibaca, filter `Semua` / `Belum dibaca`, `Tandai semua dibaca`, dan klik item mengarah langsung ke detail pengajuan terkait.
- **AC-7.2:** Di Windows Desktop, aplikasi dapat berjalan di *system tray* dan memunculkan native Windows notification saat ada pengajuan baru atau perubahan status.
- **AC-7.3:** Di Android, saat aplikasi ditutup, Supabase Edge Function mengirim push notification melalui Firebase Cloud Messaging (FCM) ke token perangkat aktif karyawan/peninjau, dan ketukan notifikasi membuka detail pengajuan terkait.

### M8 · MCP Absenta (v1 · Hybrid Remote HTTP + Lokal `stdio` · Baca + Cuti Pribadi)
- **AC-8.1:** MCP Absenta tersedia dalam **2 mode transport** memakai logika 7 tool yang sama: **Remote MCP (`Streamable HTTP`)** di Supabase Edge Function (agar dapat diakses langsung dari AI web seperti Claude.ai web/mobile & ChatGPT web maupun klien desktop/CLI) dan **lokal `stdio`** (`C:\Absenta\mcp-server`) untuk klien CLI/desktop yang butuh transport lokal.
- **AC-8.2:** Menyediakan 4 tool baca (cek sisa cuti karyawan, daftar siapa yang cuti pada rentang tanggal/unit, daftar antrean menunggu persetujuan, dan ringkasan rekap bulanan per Bisnis Unit) yang memakai autentikasi sesi pengguna (`Staf`, `AM`, `PM`, `HR`, `GM`) via OAuth 2.1 / Bearer token sehingga selalu mematuhi batas visibilitas data (RLS).
- **AC-8.3:** Karyawan dapat mengajukan dan membatalkan cuti pribadinya lewat AI melalui 3 tool terbatas (`absenta_preview_leave` untuk pratinjau hari kerja/bentrok/saldo tanpa menulis, `absenta_submit_leave` dengan `confirm: true` lewat `fn_submit_leave`, dan `absenta_cancel_leave` dengan `confirm: true` lewat `fn_request_leave_cancellation`). Pemilik token hanya bisa mengajukan/membatalkan cutinya sendiri; aksi persetujuan/penolakan, override, dan ubah master tetap tidak tersedia di MCP v1.

### M9 · Auto-Update Lintas Platform & Navigasi Sesi Stabil (Fase 6 Final)
- **AC-9.1:** Setelah login, tombol saldo di Beranda mengarah langsung ke `Riwayat saldo` (`#/riwayat-saldo`), dan pengguna yang sudah masuk serta membuka `#/` otomatis diarahkan ke `#/beranda` (tidak terlempar ke form Cek Sisa Cuti publik).
- **AC-9.2:** **Windows Desktop** memakai `tauri-plugin-updater` yang memeriksa `latest.json` dari **GitHub Releases** secara berkala/saat dibuka serta menyediakan tombol `Periksa pembaruan` di **Pengaturan**, dengan verifikasi tanda tangan kriptografi sebelum memasang dan restart otomatis.
- **AC-9.3:** **Android** memakai pemeriksa versi in-app terhadap `latest.json` dari **GitHub Releases** yang menampilkan banner & tombol `Unduh pembaruan` menuju aset `.apk` rilis terbaru (dan tetap tampil di **Pengaturan** dengan nomor versi saat ini).
- **AC-9.4:** Di **Administrasi → Kalender Libur**, HR dan Admin Aplikasi Utama dapat menekan tombol **`Sinkronkan libur nasional`** untuk memilih tahun (mis. `2026`–`2030`) dan menarik daftar Libur Nasional, Cuti Bersama, serta Hari Peringatan resmi Indonesia secara otomatis ke tabel `holidays` (mode `upsert` aman tanpa menghapus entri khusus perusahaan, disertai ringkasan jumlah ditambah/diperbarui/tidak berubah).
- **AC-9.5:** Pada **Android** (termasuk mode *edge-to-edge* Android 15+), header atas tidak menabrak status bar (jam/baterai) dan area bawah tidak terpotong gesture bar berkat penerapan `WindowInsets` safe-area native + CSS.
- **AC-9.6:** Di menu **Pengaturan**, tersedia kartu **`Integrasi AI (MCP)`** untuk seluruh pengguna yang sudah login: menampilkan ringkasan kemampuan MCP sesuai hak akses akun, URL endpoint Remote MCP dengan tombol **`Salin URL`**, snippet konfigurasi siap tempel (tab **Remote HTTP** dan **Lokal `stdio`**) dengan tombol **`Salin konfigurasi`**, serta tombol **`Salin token sesi`** (token tidak ditampilkan terbuka di layar dan disertai pengingat keamanan singkat).
- **AC-9.7:** Di **Beranda**, tersedia kartu **`Cuti Hari Ini & Libur Terdekat`** yang menampilkan daftar rekan yang sedang cuti pada hari berjalan (tanpa alasan/lampiran) serta hitung mundur tanggal Libur Nasional / Cuti Bersama terdekat berikutnya.
- **AC-9.8:** Di detail pengajuan cuti yang berstatus **`Disetujui`** (`approved`), karyawan pemilik pengajuan (serta HR/Admin) dapat menekan tombol **`Unduh bukti cuti`** untuk mengunduh PDF bukti persetujuan resmi berisi identitas karyawan, tanggal/durasi cuti, status, dan jejak nama penyetuju beserta waktu keputusan.
- **AC-9.9:** Di **Kalender Realtime**, tersedia filter **Bisnis Unit** dan kolom **pencarian nama karyawan** untuk menyaring tampilan jadwal cuti secara instan tanpa mempengaruhi keamanan privasi.
- **AC-9.10:** Di **Antrean Persetujuan** (`PM`, `AM`, `HR`, `GM`), pengajuan menunggu yang usianya melebihi **48 jam** sejak diajukan menampilkan lencana penanda **`Menunggu > 48 jam`** agar tidak terlewat.
- **AC-9.11:** Khusus **HR**, **GM**, dan **Admin Aplikasi Utama**, tersedia panel **`Kirim Pengumuman Libur`** (target `Semua karyawan` atau per `Bisnis Unit`) yang mengirim pengumuman jadwal libur/cuti bersama internal perusahaan sekaligus ke **Pusat Notifikasi** dan **Push Notifikasi FCM Android**.
- **AC-9.12:** Khusus **HR** dan **Admin Aplikasi Utama**, di menu **Pengaturan → Versi & Pembaruan** tersedia tombol **`Kirim pengumuman pembaruan`** yang memicu `broadcast-release-push` untuk mengirim Push Notifikasi FCM rilis terbaru ke seluruh perangkat Android terdaftar.
- **AC-9.13:** Di formulir **Ajukan Cuti**, sebelum karyawan menekan `Kirim`, tampil pratinjau langsung jumlah hari kerja yang terpotong, proyeksi sisa saldo cuti, serta peringatan lembut jika ada rekan di Bisnis Unit yang sama sedang cuti di rentang tanggal tersebut.
- **AC-9.14:** Di halaman **Kalender Realtime**, tersedia tombol **`Ekspor kalender (.ics)`** untuk mengunduh jadwal Libur Nasional, Cuti Bersama, serta cuti disetujui milik pengguna sebagai file iCalendar `.ics` standar.

---

## 5. Non-Goals (Di Luar Cakupan v1)
- Chatbot AI atau asisten percakapan di dalam UI aplikasi Absenta.
- OCR otomatis pembaca foto surat dokter (dicatat untuk fase 2).
- Aksi persetujuan/penolakan cuti, override darurat, penyesuaian saldo HR, dan ubah master data melalui MCP (MCP v1 hanya mengizinkan baca + pengajuan & pembatalan cuti pribadi pemilik token).
- Integrasi payroll / sistem absensi fingerprint eksternal.
- Pengelolaan gaji atau dokumen HR di luar cuti/izin.
- Aplikasi iOS (fokus v1 adalah Windows `.exe` dan Android `.apk`).

---

## 6. Aturan Kualitas Visual & UX Form
- **Fondasi Visual (Mode Terang & Mode Gelap):** Font `Inter`, grid spacing `8 px`, radius kartu `12 px`, kontras teks minimal `4,5:1`, target sentuh Android minimal `48 dp`.
  - **Mode Terang (sesuai `01 Fondasi`):** Latar `#F6F8FC`, kartu `#FFFFFF`, teks utama `#172033`, border `#E2E8F0`, aksen Indigo `#4338CA`.
  - **Mode Gelap:** Latar `#0B1120`, kartu `#111827` / `#1E293B`, teks utama `#F1F5F9`, teks sekunder `#94A3B8`, border `#1F2937`, aksen Indigo terang `#6366F1` (tetap menjaga kontras >= `4,5:1` di tombol, badge status, dan sel kalender).
- **Kerapian Layout:** Tanpa teks terpotong kasar, tanpa tabel meluber atau gulir horizontal di `1440×900` (Desktop) maupun `390×844` (Android). Sel kalender menampilkan maksimal 2 nama + `+N lainnya`.
- **UX Writing & Form Tenang:**
  - Tanda `*` pada label kolom wajib (jangan tulis "Wajib diisi" di setiap label).
  - Jangan tambahkan kata `opsional`, `default`, atau keterangan dalam kurung pada label atau toggle.
  - Pesan error tampil sebagai teks merah kecil tepat di bawah kolom terkait saat validasi gagal.
  - Placeholder hanya untuk memperjelas format, bukan daftar contoh atau nama produk; matikan autofill browser pada form tambah karyawan/akun baru.
- **Kebersihan Produksi:** Seluruh tombol simulasi prototipe Figma (`Akun contoh`, `Non-Admin/Admin/Peninjau PM`, `Simulasi error`, `Simulasikan gangguan`) **tidak boleh ada** di build produksi.
