# 02 — Arsitektur: Perbaikan Notifikasi, Deep-Link, Status Offline, & Pencarian Karyawan (Absenta v0.1.8)

## 1. Ringkasan Perubahan File
| File | Fase | Status | Perubahan |
| --- | --- | --- | --- |
| `supabase/migrations/0010_clear_read_notifications.sql` | Fase 1 | Baru | Tambah RPC `public.fn_clear_read_notifications() returns integer` (`SECURITY DEFINER`). |
| `src/features/notifications/routes.ts` | Fase 2 | Ubah | Tambah pemetaan `app_update → '#/pengaturan'` dan `holiday_announcement → '#/beranda'` tanpa mensyaratkan UUID; ekspor helper `hasUnreadDbUpdate(rows, version)`. |
| `src/features/notifications/NotificationCenter.tsx` | Fase 2 | Ubah | Tambah tombol `Hapus yang dibaca` (memanggil `fn_clear_read_notifications`), tetap tampilkan tautan aktif untuk semua notifikasi yang punya `route`. |
| `src/app/App.tsx` | Fase 2 | Ubah | Deduplikasi hitung badge `hasUnreadUpdate` terhadap baris `app_update` DB, tambah banner status offline halus (`online`/`offline` event), perbaiki typo `Memuat halaman?` → `Memuat halaman…`. |
| `src/styles.css` | Fase 2 | Ubah | Gaya ringan `.offline-banner` selaras dengan `.update-banner` (mode terang & gelap, kontras WCAG AA). |
| `src/features/review/HrAdmin.tsx` | Fase 2 | Ubah | Ekspor/gunakan helper filter pencarian karyawan (nama, ID karyawan, nama jabatan, nama bisnis unit, peran). |
| `src-tauri/src/windows_notifications.rs` | Fase 2 | Ubah | Teruskan `NotificationTarget { request_id: request_id.unwrap_or_default(), kind }` saat `kind` adalah `app_update` atau `holiday_announcement` meski `request_id` kosong. |
| `src-tauri/gen/android/app/src/main/java/id/absenta/app/AndroidPushPlugin.kt` | Fase 2 | Ubah | Izinkan `capture(intent)` menerima `type` ∈ `{"app_update", "holiday_announcement"}` meskipun `request_id` kosong/null. |
| `src/features/notifications/routes.test.ts` | Fase 2 | Baru | Unit test deep-link semua tipe notifikasi & deduplikasi badge update. |
| `src/features/review/hr-search.test.ts` | Fase 2 | Baru | Unit test filter pencarian karyawan (nama, ID, jabatan, unit, peran). |

## 2. Kontrak Database (Fase 1 — `0010_clear_read_notifications.sql`)
```sql
create or replace function public.fn_clear_read_notifications()
returns integer
language plpgsql
security definer
set search_path = public, absenta_private
as $$
declare
  actor public.employees;
  deleted_count integer := 0;
begin
  actor := absenta_private.current_employee();
  delete from public.notifications
  where recipient_id = actor.id
    and is_read = true;
  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

revoke all on function public.fn_clear_read_notifications() from public;
grant execute on function public.fn_clear_read_notifications() to authenticated;
```
- **Keamanan:** memakai pola `absenta_private.current_employee()` yang sama dengan `fn_read_all_notifications()` (memastikan pengguna aktif & terautentikasi, hanya menyentuh `recipient_id = actor.id` dan `is_read = true`).

## 3. Kontrak Routing & Deduplikasi Notifikasi (`routes.ts`)
- `notificationRoute(requestId: string | null, type: string): string | null`:
  - Jika `type === 'app_update'` → `'#/pengaturan'`
  - Jika `type === 'holiday_announcement'` → `'#/beranda'`
  - Jika `requestId && uuid.test(requestId)`:
    - `type === 'approval_needed' || type === 'info_notice'` → `'#/persetujuan/' + requestId`
    - `type === 'cancel_requested'` → `'#/pembatalan/' + requestId`
    - lainnya → `'#/leave/' + requestId`
  - Selain itu → `null`.
- `hasUnreadDbUpdate(rows: readonly Pick<Notification, 'type' | 'is_read' | 'title'>[] | undefined, version: string | undefined): boolean`:
  - Mengembalikan `true` bila ada baris `row.type === 'app_update' && !row.is_read` yang `row.title` mengandung `version` (mis. `0.1.8`).
  - Di `App.tsx`, `unread` badge lonceng dihitung:
    `const localUpdateUnread = hasUnreadUpdate && !hasUnreadDbUpdate(notifications.rows, updateInfo?.version)`
    sehingga 1 rilis baru tidak pernah terhitung `+2`.

## 4. Kontrak Native Deep-Link (Android & Windows)
- **Android (`AndroidPushPlugin.kt`):**
  ```kotlin
  private val directTypes = setOf("app_update", "holiday_announcement")

  private fun capture(intent: Intent?) {
      val type = intent?.getStringExtra("type") ?: ""
      val requestId = intent?.getStringExtra("request_id") ?: ""
      val validRequest = requestPattern.matches(requestId)
      if (!validRequest && type !in directTypes) return
      pending = JSObject().apply {
          put("request_id", if (validRequest) requestId else "")
          put("type", type)
      }
      intent?.removeExtra("request_id")
      intent?.removeExtra("type")
  }
  ```
- **Windows (`windows_notifications.rs`):**
  ```rust
  let target = match request_id {
      Some(id) if !id.is_empty() => Some(NotificationTarget { request_id: id, kind }),
      _ if matches!(kind.as_str(), "app_update" | "holiday_announcement") => {
          Some(NotificationTarget { request_id: String::new(), kind })
      }
      _ => None,
  };
  ```

## 5. Status Offline & Pencarian Karyawan
- **Offline banner (`App.tsx`):**
  - State `const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false)`
  - Dengarkan event `window.addEventListener('online', ...)` dan `window.addEventListener('offline', ...)`.
  - Render `<div className="offline-banner" role="status">Sedang offline. Perubahan akan tersedia setelah koneksi kembali.</div>` di bawah `<header>` saat `offline === true`.
- **Pencarian karyawan (`HrAdmin.tsx`):**
  - Helper `matchesWorkerSearch(worker: Worker, data: { units: Unit[]; jobs: Job[] }, query: string): boolean` mencocokkan `query` (trimmed, lowercase) terhadap gabungan `full_name`, `employee_code`, `job.name`, `unit.name`, `worker.role`, dan `roleLabel[worker.role]`.

## 6. Dampak ke Integrasi / MCP
- Tidak ada perubahan kontrak MCP atau Edge Functions yang sudah ada.
