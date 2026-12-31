# Arsitektur — Otomatisasi Push Notification Rilis Absenta

## 1. Alur End-to-End
```
GitHub Release (published, non-draft, non-prerelease)
  └─> GitHub Actions (.github/workflows/notify-release.yml)
        └─> POST https://<project>.supabase.co/functions/v1/notify-app-update
              Header: x-absenta-release-secret: ${{ secrets.ABSENTA_RELEASE_WEBHOOK_SECRET }}
              Body:   { "version": "0.1.12", "notes": "..." }
              └─> Edge Function notify-app-update
                    ├─> Verifikasi secret (constant-time comparison)
                    ├─> Validasi format semver (^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$)
                    ├─> Normalisasi judul & isi pesan (fallback ke latest.json jika notes kosong)
                    └─> RPC service_role: public.fn_announce_app_update(p_version, p_title, p_body)
                          ├─> INSERT INTO public.announced_releases(version, title, body)
                          │   ON CONFLICT (version) DO NOTHING RETURNING version
                          ├─> Jika konflik -> return { announced: false, already_announced: true, notified_employees: 0 }
                          └─> Jika baru -> INSERT INTO public.notifications(recipient_id, type, title, body, is_read)
                              SELECT id, 'app_update', title, body, false FROM public.employees WHERE is_active = true
                              (memicu Database Webhook -> send-push-fcm Android & Realtime Toast Windows)
```

## 2. Database (`supabase/migrations/0014_announced_releases.sql`)
- Tabel `public.announced_releases`:
  - `version text primary key`
  - `title text not null`
  - `body text not null`
  - `notified_count integer not null default 0`
  - `announced_at timestamptz not null default now()`
  - RLS diaktifkan tanpa policy `anon`/`authenticated` (hanya diakses `service_role` dan fungsi `security definer`).
- Fungsi `public.fn_announce_app_update(p_version text, p_title text, p_body text) returns jsonb`:
  - `language plpgsql security definer set search_path = ''`
  - Validasi `p_version`, `p_title`, `p_body` tidak kosong.
  - Upaya klaim atomik:
    ```sql
    insert into public.announced_releases (version, title, body)
    values (v_version, v_title, v_body)
    on conflict (version) do nothing
    returning version into v_claimed;
    ```
  - Jika `v_claimed is null`, langsung kembalikan `{ announced: false, already_announced: true, version: v_version, notified_employees: 0 }`.
  - Jika berhasil diklaim, sisipkan 1 baris `app_update` untuk setiap karyawan aktif (`is_active = true`), perbarui `notified_count`, dan kembalikan `{ announced: true, already_announced: false, version: v_version, notified_employees: v_count }`.
- Hak akses ketat:
  - `revoke all on table public.announced_releases from public, anon, authenticated;`
  - `revoke execute on function public.fn_announce_app_update(text, text, text) from public, anon, authenticated;`
  - `grant execute on function public.fn_announce_app_update(text, text, text) to service_role;`

## 3. Edge Function (`supabase/functions/notify-app-update/index.ts`)
- `verify_jwt = false` di `supabase/config.toml` (autentikasi memakai header `x-absenta-release-secret` dibanding `ABSENTA_RELEASE_WEBHOOK_SECRET` secara constant-time).
- Hanya menerima `POST` (plus `OPTIONS` untuk CORS).
- Menerima payload JSON `{ version: string, notes?: string, title?: string }`:
  - Hapus awalan `v` jika ada (`v0.1.12` → `0.1.12`).
  - Validasi format versi semver.
  - Bersihkan markdown dasar pada `notes` (maks 280 karakter); jika kosong, pakai fallback `'Pembaruan Absenta v<version> siap diunduh di menu Pengaturan.'`.
  - Judul default: `'Pembaruan Absenta v<version> tersedia'`.
- Memanggil `POST ${SUPABASE_URL}/rest/v1/rpc/fn_announce_app_update` memakai `SUPABASE_SERVICE_ROLE_KEY`.
- Mengekspor `createNotifyAppUpdateHandler(env, fetcher)` dan helper `normalizeReleasePayload` agar 100% dapat diuji dengan `deno test`.

## 4. GitHub Actions (`.github/workflows/notify-release.yml`)
- Trigger:
  - `release: types: [published]` (lewati otomatis bila `github.event.release.draft == true` atau `github.event.release.prerelease == true`).
  - `workflow_dispatch` dengan input opsional `version` dan `notes` untuk pemicu manual bila perlu.
- Mengirim `POST` ke `${{ secrets.ABSENTA_NOTIFY_UPDATE_URL }}` (atau fallback URL fungsi Supabase proyek) dengan header `x-absenta-release-secret: ${{ secrets.ABSENTA_RELEASE_WEBHOOK_SECRET }}` dan body JSON yang dibuat aman lewat `jq` / Node (bukan interpolasi string shell mentah).
