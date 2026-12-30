# 02 · Dokumen Arsitektur — Absenta v1

**Tanggal:** 30 Desember 2026  
**Penyusun:** Cloud Opustine (Koordinator)  
**Lokasi Proyek:** `C:\Absenta`  
**Backend Supabase Cloud:** Akun **Supabase 5** (`ii12321iih@gmail.com's Org`), proyek **`absenta`** (`ref: ergirrjijqalrgpdudct`, region `ap-southeast-1`, URL `https://ergirrjijqalrgpdudct.supabase.co`)

---

## 1. Gambaran Besar Sistem
Absenta berjalan sebagai aplikasi lintas platform (**Windows `.exe`** dan **Android `.apk`**) berbasis **Tauri 2 + Rust** di sisi klien dan **Supabase Cloud** sebagai backend terpusat (tanpa server sendiri).

```mermaid
flowchart TD
    subgraph Klien["Aplikasi Absenta (Satu Basis Kode)"]
        UI[React + TypeScript + Tailwind CSS]
        RUST[Tauri 2 + Rust Core<br/>Tray Windows, Native Notif, Export File, Deep Link]
        UI <--> RUST
    end

    subgraph Cloud["Supabase Cloud (Backend Terpusat)"]
        AUTH[Supabase Auth<br/>Login + Session]
        DB[(PostgreSQL + RLS<br/>Data & Buku Besar Saldo)]
        RT[Supabase Realtime<br/>Kalender & Notif Langsung]
        ST[Supabase Storage<br/>Lampiran Surat Dokter]
        EF[Supabase Edge Functions<br/>OTP Email, Push FCM, Hitung Hari Kerja]
    end

    subgraph External["Layanan Pendukung Gratis"]
        FCM[Firebase Cloud Messaging<br/>Push Android saat App Ditutup]
        MAIL[Resend / SMTP Kantor<br/>Email OTP & Lupa Sandi]
    end

    subgraph AI["Integrasi MCP (v1 Read-Only)"]
        MCP[Absenta MCP Server<br/>Node/TS lokal]
    end

    Klien <--> AUTH
    Klien <--> DB
    Klien <--> RT
    Klien <--> ST
    DB -->|Database Webhook / Trigger| EF
    EF --> FCM --> Klien
    EF --> MAIL
    MCP -->|Read-Only + RLS| DB
```

---

## 2. Struktur Folder Proyek (`C:\Absenta`)
```text
C:\Absenta\
├── docs\                         # 01-PRD, 02-Arsitektur, 03-Implementation-Plan, 04-Test-Plan
├── src\                          # Frontend React + TypeScript + Tailwind CSS
│   ├── app\                      # Router, AuthProvider, RealtimeProvider
│   ├── components\               # Komponen reusable (Button, Card, Modal, Badge, CalendarGrid, FormField)
│   ├── features\
│   │   ├── public-home\          # Cek sisa cuti + verifikasi OTP
│   │   ├── auth\                 # Masuk, Lupa sandi, Ubah sandi
│   │   ├── calendar\             # Kalender Cuti & Libur Realtime (Desktop & Android)
│   │   ├── leave\                # Ajukan cuti, Setengah hari, Detail, Batal/Ubah, Buku Besar Saldo
│   │   ├── approvals\            # Antrean PM, AM, HR, GM, Delegasi, Override Darurat
│   │   ├── hr-admin\             # Master Bisnis Unit, Jabatan, Karyawan, Libur, Catat Manual, Laporan
│   │   ├── profile\              # Identitas baca-saja, Jalur penyetuju, Delegasi PM/AM
│   │   ├── settings\             # Menu Pengaturan: Tema (Terang/Gelap/Sistem), Keamanan, Notifikasi, Perangkat Aktif, Pengaturan HR
│   │   └── notifications\        # Pusat notifikasi, handler Windows Toast & Android Push
│   ├── lib\                      # Supabase client, kalkulator hari kerja, exporter xlsx/csv/pdf
│   └── types\                    # Tipe TypeScript hasil generate dari skema Supabase
├── src-tauri\                    # Backend lokal Rust + Tauri 2
│   ├── src\                      # System tray Windows, native notification, save file dialog, FCM bridge
│   ├── gen\android\              # Target build Android (Gradle + FCM plugin)
│   └── tauri.conf.json
├── supabase\
│   ├── migrations\               # SQL migrasi tabel, fungsi RPC, trigger, dan RLS
│   ├── functions\                # Edge Functions: send-otp, verify-otp, send-push-fcm, cancel-leave
│   └── seed.sql                  # Data awal master jenis cuti (tanpa data uji permanen)
└── mcp-server\                   # Absenta MCP Server (v1 Read-Only, TypeScript)
```

---

## 3. Skema Database PostgreSQL (Supabase)

### Tabel Inti & Relasi
1. **`app_settings`** (1 baris konfigurasi perusahaan):
   - `id`, `approval_mode` (`'parallel' | 'sequential'`, default `'parallel'`), `require_otp_public_balance` (`boolean`, default `true`), `default_annual_quota` (`numeric(4,1)`, default `12.0`), `updated_at`.
2. **`business_units`** (Master Bisnis Unit / Departemen):
   - `id`, `name` (unik, mis. `Unit Konstruksi`), `pm_employee_id` (FK ke `employees`, boleh null sementara saat bootstrap), `is_active`, `created_at`.
3. **`job_titles`** (Master Jabatan):
   - `id`, `name` (unik, mis. `Admin Proyek`, `Staf Proyek`), `requires_am_approval` (`boolean`, default `false`), `is_active`, `created_at`.
4. **`employees`** (Data kepegawaian):
   - `id` (UUID), `auth_user_id` (UUID FK ke `auth.users`, unik), `employee_code` (teks bebas unik jangka panjang, mis. `KON-001` atau `ABS-0142`), `full_name`, `email` (unik), `role` (`'staff' | 'pm' | 'am' | 'hr' | 'gm'`), `is_super_admin` (`boolean`, default `false` — terpisah dari `role`, hanya dapat diubah via `service_role`/DB admin, memberi akses menu Administrasi & Pengaturan Aplikasi tanpa mengubah profil publik, jalur cuti pribadi, atau antrean penyetuju HR), `job_title_id` (FK `job_titles`), `business_unit_id` (FK `business_units`), `assigned_am_id` (FK `employees`, khusus jika butuh AM atau default AM perusahaan), `is_active` (`boolean`), `created_at`, `updated_at`.
5. **`holidays`** (Kalender Libur Nasional & Cuti Bersama):
   - `id`, `holiday_date` (`date`, unik), `name`, `is_joint_leave` (`boolean`), `created_by`.
6. **`leave_requests`** (Pengajuan Cuti Tahunan):
   - `id`, `request_code` (mis. `CT-2027-045`), `employee_id`, `start_date`, `end_date`, `duration_type` (`'full_day' | 'half_day_morning' | 'half_day_afternoon'`), `working_days` (`numeric(4,1)` — dihitung di server), `reason`, `attachment_path` (nullable, opsional di Supabase Storage), `status` (`'pending' | 'approved' | 'rejected' | 'cancelled' | 'cancel_requested' | 'completed'`), `source` (`'app' | 'hr_manual'`), `source_note`, `cancel_reason`, `created_at`, `updated_at`.
7. **`leave_approvals`** (Daftar Penyetuju per Pengajuan — 3 baris Non-Admin/AM, 4 baris Admin, 2 baris PM, 0 baris HR/GM):
   - `id`, `leave_request_id`, `approver_role` (`'am' | 'pm' | 'hr' | 'gm'`), `assigned_approver_id` (FK `employees`), `status` (`'pending' | 'approved' | 'rejected'`), `acted_by_id` (FK `employees`, bisa berbeda bila delegasi/override), `action_type` (`'normal' | 'delegated' | 'hr_override' | 'gm_override'`), `note`, `acted_at`, `sequence_order` (`1=am, 2=pm, 3=hr, 4=gm` — dipakai bila mode `sequential`).
9. **`leave_balance_ledger`** (Buku Besar Mutasi Saldo — *append-only*):
   - `id`, `employee_id`, `year` (`int`), `entry_type` (`'annual_quota' | 'leave_deduction' | 'cancel_refund' | 'hr_adjustment'`), `delta_days` (`numeric(4,1)`), `balance_after` (`numeric(4,1)`), `reference_request_id` (nullable), `description`, `created_by`, `created_at`.
10. **`approver_delegations`** (Delegasi Sementara PM/AM):
    - `id`, `delegator_id`, `delegate_id`, `start_date`, `end_date`, `note`, `is_active`, `created_at`.
11. **`notifications`** (Pusat Notifikasi In-App):
    - `id`, `recipient_id`, `title`, `body`, `type`, `reference_request_id`, `is_read`, `created_at`.
12. **`device_tokens`** (Perangkat Aktif & Token Push FCM):
    - `id`, `employee_id`, `platform` (`'windows' | 'android'`), `device_name`, `fcm_token` (nullable untuk Windows), `last_active_at`, `is_revoked`.
13. **`public_otp_codes`** (OTP sementara untuk cek saldo publik — hash saja, TTL 5 menit, batas 5 percobaan).
14. **`audit_logs`** (Jejak permanen untuk override darurat, penyesuaian saldo HR, catat manual, perubahan jalur).

---

## 4. Kontrak Logika Server & Penanganan Kasus Khusus

### A. Penentuan Jalur Penyetuju Otomatis (`fn_build_approval_chain`)
- **Staf Non-Admin (`role = 'staff'`, `requires_am_approval = false`):** 3 baris di `leave_approvals` (`pm`, `hr`, `gm`).
- **Staf Admin (`role = 'staff'`, `requires_am_approval = true`):** 4 baris di `leave_approvals` (`am`, `pm`, `hr`, `gm`).
- **AM (`role = 'am'`):** 3 baris di `leave_approvals` (`pm`, `hr`, `gm`).
- **PM (`role = 'pm'`):** 2 baris di `leave_approvals` (`hr`, `gm`).
- **HR (`role = 'hr'`) & GM (`role = 'gm'`):** **0 baris** di `leave_approvals` (jalur formalitas info & catatan). Saat dikirim, RPC langsung menetapkan `leave_requests.status = 'approved'`, mencatat pemotongan saldo atomik ke `leave_balance_ledger` (bila jenis cuti memotong saldo), menampilkannya di Kalender Realtime, dan mengirim notifikasi info (`type = 'info_notice'`) ke HR/GM terkait.

### B. Hitung Hari Kerja & Pemotongan Saldo Atomik (RPC PostgreSQL)
- Fungsi `fn_calculate_working_days(start_date, end_date, duration_type)` menghitung hari Senin–Jumat dikurangi `holidays` yang bersifat hari libur (`is_observance = false`). Entri **Hari Peringatan Non-Libur** (`is_observance = true`, mis. Hari Kartini, Sumpah Pemuda) tetap tampil sebagai penanda info di kalender namun **tetap dihitung sebagai hari kerja** saat pengajuan cuti. Jika `duration_type` adalah `half_day_morning` / `half_day_afternoon`, wajib `start_date = end_date`, bukan hari libur/akhir pekan, dan bernilai `0.5`.
- Pemotongan saldo ke `leave_balance_ledger` dilakukan di dalam **transaksi atomik database** ketika semua baris wajib di `leave_approvals` berstatus `approved` (dengan `SELECT ... FOR UPDATE` pada baris karyawan untuk mencegah *race condition* klik ganda).
- **Pembatalan cuti disetujui:** Staf mengirim `cancel_requested` + `cancel_reason`. Ketika HR menyetujui pembatalan, status menjadi `cancelled` dan transaksi otomatis menulis baris `cancel_refund` (`+working_days`) ke `leave_balance_ledger`.

### C. Keamanan & Privasi (Row Level Security / RLS)
- **Kalender Realtime (`v_calendar_events`):** View terproteksi RLS yang **hanya mengembalikan** `leave_request_id`, `employee_name`, `business_unit_name`, `is_admin_group`, `start_date`, `end_date`, `duration_type`, `working_days`, dan `status` (`approved` / `pending`). Kolom `reason` dan `attachment_path` **tidak pernah** diekspos ke staf biasa.
- **Beranda Publik (Tanpa Login):** Akses langsung ke tabel `employees` dan `leave_balance_ledger` **ditutup total** untuk `anon`. Pengecekan saldo publik **hanya** melalui Edge Function `public-balance-check` yang memvalidasi pasangan `full_name` + `employee_code`, mengirim OTP (bila aktif), dan mengembalikan angka saldo saja.
- **Penonaktifan Karyawan:** Mengubah `employees.is_active = false` langsung memblokir seluruh policy RLS dan mencabut semua `device_tokens`.

### D. Notifikasi Lintas Perangkat (v1)
1. Setiap insert ke tabel `notifications` memicu:
   - **Supabase Realtime** → klien Windows & Android yang sedang terbuka langsung memperbarui badge lonceng; klien **Windows (Tauri System Tray)** langsung memunculkan Windows native toast lewat Rust.
   - **Database Webhook → Edge Function `send-push-fcm`** → membaca `device_tokens` Android aktif milik penerima (dan preferensi notifikasi di profil) lalu mengirim payload push via **Firebase Cloud Messaging HTTP v1 API** (memakai Service Account tersimpan di Supabase Secrets, tidak pernah di kode klien).
2. Saat notifikasi diketuk di Android atau Windows, deep link / event Tauri membuka rute `/leave/:request_id`.

### E. Kontrak MCP Absenta (v1 · Hybrid Remote HTTP + Lokal `stdio`)
MCP Absenta memakai `@modelcontextprotocol/sdk` dalam **2 transport** dengan kontrak 7 tool yang identik, terhubung ke Supabase 5 memakai autentikasi sesi per pengguna (OAuth 2.1 / Bearer token) sehingga selalu mematuhi RLS penuh:
- **Transport 1 — Remote MCP (`Streamable HTTP`):** di-host sebagai Supabase Edge Function `absenta-mcp` (`https://ergirrjijqalrgpdudct.supabase.co/functions/v1/absenta-mcp`) untuk AI web (Claude.ai web/mobile, ChatGPT web) dan klien HTTP modern tanpa instalasi lokal.
- **Transport 2 — Lokal (`stdio`):** paket Node/TS di `C:\Absenta\mcp-server` untuk OpenBot, Claude Desktop, Claude Code, Codex, Antigravity, atau klien CLI yang memakai `stdio`.
- **Tool Baca (4 tool):**
  - `absenta_get_calendar(start_date, end_date, business_unit?)` — siapa saja yang cuti & hari libur (tetap tanpa alasan/lampiran rekan).
  - `absenta_get_employee_balance(query?)` — sisa cuti & ringkasan ledger (karyawan melihat saldo sendiri; HR sesuai hak akses RLS).
  - `absenta_list_pending_approvals(role?, business_unit?)` — daftar pengajuan menunggu persetujuan sesuai cakupan peran.
  - `absenta_get_monthly_summary(year, month, business_unit?)` — rekap pengajuan & total hari cuti bulanan.
- **Tool Tulis Terbatas — Khusus Cuti Pribadi Pemilik Token (3 tool):**
  - `absenta_preview_leave(start_date, end_date, duration_type?)` — dry-run tanpa menulis database: hitung hari kerja, cek bentrok se-unit, proyeksi saldo, dan jalur penyetuju.
  - `absenta_submit_leave(start_date, end_date, duration_type, reason, confirm)` — wajib `confirm: true` setelah konfirmasi karyawan; memanggil RPC `fn_submit_leave` atas nama pemilik token sendiri.
  - `absenta_cancel_leave(request_id, reason?, confirm)` — wajib `confirm: true`; memanggil RPC `fn_request_leave_cancellation` khusus pengajuan milik sendiri (`pending` langsung batal; `approved` sebelum tanggal mulai menjadi `cancel_requested` dengan `reason` wajib).
- **Batasan Keamanan:** Aksi persetujuan/penolakan (`fn_decide_leave`), override darurat, penyesuaian saldo HR, dan ubah master data **tidak diekspos** ke MCP v1.

### F. Distribusi & Auto-Update Lintas Platform (GitHub Releases)
- Sumber rilis tunggal: **GitHub Releases** (`Finarfin12/Absenta`, aset `latest.json` beserta installer Windows NSIS + signature `.sig` dan `.apk` Android).
- **Windows (`tauri-plugin-updater` + `tauri-plugin-process`):** Memeriksa `latest.json` saat aplikasi dibuka (non-blocking, gagal jaringan ditelan halus) dan saat user menekan `Periksa pembaruan` di menu Pengaturan; memverifikasi tanda tangan publik Tauri sebelum mengunduh, memasang, dan melakukan `relaunch`.
- **Android (In-App Version Checker):** Membandingkan versi aplikasi saat ini dengan `version` di `latest.json` (lewat proxy CORS `app-update` di Supabase 5, plus field `android_apk_url`); bila lebih baru, menampilkan banner tenang & tombol `Unduh pembaruan` yang membuka tautan unduhan `.apk` aman (HTTPS khusus host GitHub Releases) via `tauri-plugin-opener` (`openUrl`) agar langsung ditangani browser/pemasang Android.
- **Keamanan Signing Key:** Private key signing updater Tauri **tidak pernah** dimasukkan ke repositori Git; hanya **public key** yang dipasang di `tauri.conf.json`, sedangkan private key disimpan aman di mesin lokal / GitHub Actions Secrets (`TAURI_SIGNING_PRIVATE_KEY`).

### G. Sinkronisasi Otomatis Libur Nasional (`sync-holidays` Edge Function)
- **Alasan Server-Side:** Penarikan kalender publik dilakukan dari **Supabase Edge Function** `sync-holidays` (bukan langsung dari klien) agar bebas kendala CORS/CSP, konsisten di Windows/Android/Web, dan hanya dapat dipanggil oleh pengguna berwenang (**HR** atau **Admin Aplikasi Utama** berdasarkan JWT + pemeriksaan peran di database).
- **Sumber Data & Fallback:**
  1. **Primer:** Google Calendar Public iCal Indonesia (`https://calendar.google.com/calendar/ical/id.indonesian%23holiday%40group.v.calendar.google.com/public/basic.ics`) — membedakan *Libur Nasional*, *Cuti Bersama*, dan *Hari Peringatan* (`is_observance = true` bila deskripsi menandai *Observance* / non-libur resmi).
  2. **Fallback:** Nager.Date API (`https://date.nager.at/api/v3/PublicHolidays/{year}/ID`) bila feed iCal tidak terjangkau.
- **Aturan Merge Aman (`Upsert`):** Hanya menambahkan atau memperbarui tanggal untuk tahun yang diminta (`holiday_date` di tahun `year`), **tidak pernah menghapus** libur internal/custom perusahaan yang sudah dibuat HR. Mengembalikan ringkasan `{ year, source, total_fetched, inserted, updated, unchanged, items }`. Mendukung `dry_run: true` (pratinjau) dan `dry_run: false` (terapkan).

### H. Safe-Area Android (*Edge-to-Edge*) & Panel Integrasi AI (MCP)
- **Android Safe-Area:** `MainActivity.kt` menerapkan `ViewCompat.setOnApplyWindowInsetsListener` untuk `WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()` pada root container agar WebView otomatis berada di bawah status bar dan di atas navigation/gesture bar di Android 15+, diperkuat `viewport-fit=cover` dan `env(safe-area-inset-*)` di CSS.
- **Panel `Integrasi AI (MCP)` di Pengaturan:** Membaca URL endpoint `absenta-mcp` dari `VITE_SUPABASE_URL` (`${url}/functions/v1/absenta-mcp`) dan membangun snippet JSON siap tempel untuk mode **Remote HTTP** dan **Lokal `stdio`**. Tombol **`Salin token sesi`** mengambil `access_token` sesi aktif dari `supabase.auth.getSession()` hanya saat diklik untuk disalin ke clipboard (tidak pernah merender nilai token mentah di DOM).

### I. Peningkatan Produktivitas Harian (`v0.1.3`)
- **Ringkasan Beranda (`Cuti Hari Ini & Libur Terdekat`):** Memanfaatkan RPC `fn_leave_calendar` (yang sudah patuh privasi RLS) untuk rentang bulan berjalan & bulan berikutnya guna merangkum karyawan yang cuti hari ini serta libur resmi (`not is_observance`) terdekat berikutnya beserta selisih hari.
- **Bukti Persetujuan Cuti (PDF):** Memanfaatkan `jspdf` yang sudah tersedia di aplikasi untuk merender dokumen PDF 1 halaman yang rapi (header Absenta, identitas karyawan, periode & jumlah hari kerja, status, serta daftar penyetuju beserta tanggal/waktu persetujuan) dan menyimpannya melalui helper unduhan lintas platform (`Windows` & `Android`).
- **Filter & Pencarian Kalender:** Penyaringan sisi klien atas hasil `fn_leave_calendar` berdasarkan `business_unit_name` dan pencocokan substring nama karyawan (case-insensitive) tanpa menambah query berulang ke database.
- **Lencana SLA Persetujuan (`> 48 jam`):** Helper murni `isPendingOverdue(createdAtIso, nowMs, thresholdHours = 48)` yang dipakai di daftar antrean persetujuan `PM`/`AM`/`HR`/`GM`.

### J. Pengumuman Libur, Broadcast Rilis, Pratinjau Cuti & Ekspor `.ics` (`v0.1.5`)
- **Edge Function `broadcast-announcement`:** Memverifikasi JWT pemanggil adalah `role = 'hr'`, `role = 'gm'`, atau `is_super_admin = true`; menerima `{ title, body, business_unit_id? }`, menyisipkan baris notifikasi `type = 'holiday_announcement'` ke `public.notifications` untuk seluruh karyawan aktif (atau khusus `business_unit_id`) sehingga muncul di **Pusat Notifikasi** + Windows Toast, sekaligus mengirim **Push FCM Android** ke `user_devices` terkait.
- **Tombol Broadcast Rilis (`broadcast-release-push`):** Memanggil Edge Function `broadcast-release-push` (sudah aktif di Supabase 5) memakai JWT HR/Admin Aplikasi Utama untuk menyiarkan Push FCM versi terbaru.
- **Pratinjau Ajukan Cuti:** Menghitung hari kerja & proyeksi saldo secara lokal (memakai daftar `holidays` & saldo aktif yang sudah dimuat) dan mencocokkan bentrok rekan se-unit dari `fn_leave_calendar` (hanya nama, tanpa alasan).
- **Ekspor Kalender `.ics`:** Helper murni `buildCalendarIcs(events)` menghasilkan berkas RFC 5545 (`BEGIN:VCALENDAR` / `VEVENT` all-day) dan menyimpannya melalui helper unduhan lintas platform (`Windows` & `Android`).

---

## 5. Manajemen Ruang Disk & Build Lokal
- Mengingat kapasitas SSD `C:` perlu dijaga, konfigurasi `CARGO_TARGET_DIR` (cache kompilasi Rust) dapat diarahkan ke `E:\BuildCache\absenta-target` saat build Windows/Android agar SSD `C:` tidak cepat penuh.
- Pengujian Android dilakukan pada **HP fisik via USB debugging** (tanpa emulator Android Studio).
