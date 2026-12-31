# Arsitektur — Absenta v0.1.9

## 1. Gambaran Umum Perubahan
Seluruh perubahan `v0.1.9` bersifat client-side (Rust Tauri Windows + React/TypeScript). Tidak ada perubahan database Supabase maupun Edge Function.

```mermaid
flowchart LR
  A[App.tsx / Settings.tsx] -->|install()| B[updater.ts]
  B -->|invoke set_allow_close(true)| C[windows_notifications.rs]
  C -->|ALLOW_CLOSE = true| D[CloseRequested tidak prevent_close]
  B -->|downloadAndInstall + relaunch| E[NSIS Installer menimpa absenta.exe tanpa lock]
```

## 2. Rincian Per Komponen

### 2.1 Auto-Update Windows Tanpa Lock System Tray (`F-01`)
- **`src-tauri/src/windows_notifications.rs`:**
  - Tambah `static ALLOW_CLOSE: AtomicBool = AtomicBool::new(false);` (`std::sync::atomic::{AtomicBool, Ordering}`).
  - Ubah `on_window_event`:
    ```rust
    WindowEvent::CloseRequested { api, .. } => {
        if !ALLOW_CLOSE.load(Ordering::SeqCst) && window.hide().is_ok() {
            api.prevent_close();
        }
    }
    ```
  - Tambah command:
    ```rust
    #[tauri::command]
    pub fn set_allow_close(allow: bool) {
        ALLOW_CLOSE.store(allow, Ordering::SeqCst);
    }
    ```
- **`src-tauri/src/lib.rs`:**
  - Daftarkan `windows_notifications::set_allow_close` di `invoke_handler` khusus `#[cfg(target_os = "windows")]`.
- **`src/lib/updater.ts`:**
  - Ekspor helper `setDesktopAllowClose(allow: boolean)` yang memanggil `invoke('set_allow_close', { allow })` (no-op aman bila bukan desktop Tauri).
  - Di `install()` desktop:
    1. Panggil `await setDesktopAllowClose(true)`.
    2. Jalankan `await update.downloadAndInstall(...)` lalu `await relaunch()`.
    3. Di blok `catch`, panggil `await setDesktopAllowClose(false)` sebelum melempar ulang error, agar perilaku hide-to-tray kembali aktif jika instalasi gagal/dibatalkan.

### 2.2 Unduh Lampiran Native di `Cuti saya` (`F-02`)
- **`src/features/leave/LeavePages.tsx` (`Detail.downloadAttachment`):**
  - Ganti logika `URL.createObjectURL` + `<a download>` dengan `downloadBlob(result.data, filename)` dari `../review/download`.
  - Gunakan nama file deskriptif: `${data.request_code || 'lampiran-cuti'}.${ext}`.

### 2.3 Realtime `DELETE` Notifikasi (`F-03`)
- **`src/features/notifications/useNotifications.ts`:**
  - Tambahkan `.on('postgres_changes', { event: 'DELETE', ...filter }, () => { if (!disposed) refresh() })` pada channel `absenta-notifications:${recipient}`.

### 2.4 Typo Loading Profil (`F-04`)
- **`src/features/profile/Profile.tsx`:**
  - Ubah `Memuat delegasi?` menjadi `Memuat delegasi…`.

### 2.5 Pengecekan Pembaruan Otomatis Berkala (`F-05`)
- **`src/app/App.tsx`:**
  - Ekstrak konstanta `UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000` (6 jam).
  - Pada `useEffect` pengecekan update: jalankan `checkForAppUpdate({ silent: true })` saat mount, pada interval 6 jam, dan saat event `window.addEventListener('online', ...)` terpicu.
  - Bersihkan interval & event listener di cleanup.

### 2.6 Filter Status di `Cuti saya` (`F-06`)
- **`src/lib/leave-api.ts`:**
  - Tambah parameter opsional `status?: LeaveStatus | null` pada `listRequests(employee: string, page: number, signal: AbortSignal, status?: LeaveStatus | null)`.
  - Bila `status` terisi, tambahkan `.eq('status', status)` sebelum `.order(...)`.
- **`src/features/leave/LeavePages.tsx` (`Requests`):**
  - Tambah state `statusFilter` (`'' | LeaveStatus`).
  - Saat `statusFilter` berubah, reset `page` ke `0`.
  - Tambahkan kontrol `<select>` dengan label `Status` di atas daftar pengajuan (`Semua status`, `Menunggu`, `Disetujui`, `Ditolak`, `Pembatalan diajukan`, `Dibatalkan`).
  - Tampilkan pesan kosong yang sesuai (`Belum ada pengajuan dengan status ini.` saat filter aktif vs `Belum ada pengajuan cuti.` saat semua).

### 2.7 Pencarian Cepat di `Antrean persetujuan` (`F-07`)
- **`src/features/review/ReviewQueue.tsx`:**
  - Ekspor fungsi murni `matchesReviewSearch(row: Pick<ReviewRow, 'employee_name' | 'unit_name' | 'request_code'>, query: string): boolean` yang mencocokkan `employee_name`, `unit_name`, atau `request_code` (case-insensitive, trim).
  - Tambah state `query` dan input pencarian tenang (`label="Cari pengajuan"`) di atas daftar antrean (saat `!requestId`).
  - Tampilkan `Tidak ada pengajuan yang cocok dengan pencarian.` bila hasil filter kosong sementara `data.length > 0`.

### 2.8 Tombol Keluar di Halaman Profil (`F-08`)
- **`src/app/App.tsx`:**
  - Teruskan prop `signOut={signOut}` ke `<Profile employee={account.profile} signOut={signOut} />`.
- **`src/features/profile/Profile.tsx`:**
  - Terima prop `signOut: () => Promise<void>`.
  - Tambahkan tombol `<Button variant="secondary" disabled={signingOut} onClick={handleSignOut}><LogOut size={17} aria-hidden="true" />{signingOut ? 'Keluar…' : 'Keluar'}</Button>` di bawah grid kartu Profil (konsisten dengan tombol `Keluar` di `Settings.tsx`).

### 2.9 Nada Dering & Prioritas Tinggi Push Notifikasi Android (`F-09`)
- **Alasan kanal baru (`absenta_alerts_v2`):** Pada Android 8+ (API 26+), pengaturan suara & importance sebuah `NotificationChannel` dikunci permanen setelah pertama kali dibuat. Membuat kanal baru `absenta_alerts_v2` memastikan perangkat yang sudah memasang `v0.1.5`–`v0.1.8` langsung mendapatkan nada dering, getar, dan banner heads-up tanpa perlu uninstall.
- **`src-tauri/gen/android/app/src/main/java/id/absenta/app/AndroidPushPlugin.kt`:**
  - Buat `NotificationChannel("absenta_alerts_v2", "Notifikasi Absenta", NotificationManager.IMPORTANCE_HIGH)` dengan:
    - `setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION), AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())`
    - `enableVibration(true)`
    - `enableLights(true)`
- **`src-tauri/gen/android/app/src/main/AndroidManifest.xml`:**
  - Ubah `com.google.firebase.messaging.default_notification_channel_id` dari `absenta_leave` ke `absenta_alerts_v2`.
- **`supabase/functions/send-push-fcm/index.ts` & `supabase/functions/broadcast-announcement/index.ts`:**
  - Ubah `android.notification.channel_id` menjadi `'absenta_alerts_v2'` dan tambahkan `sound: 'default'`.
  - Edge Function di Supabase 5 (`send-push-fcm`, `broadcast-announcement`, dan `broadcast-release-push`) di-deploy ulang pada Fase 2 rilis.
