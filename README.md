# Absenta

Absenta is an annual-leave application for Windows and Android. It supports public balance lookup, employee sign-in, profiles, and account settings. Signed-in employees can request full or half-day leave, edit or cancel eligible requests, view the balance ledger, and follow their team's leave and holidays on the calendar.

Phase 3 adds reviewer queues and decisions, HR master data and balance operations, delegation, emergency overrides, the GM leave summary, and the HR report. The report period uses the leave start date and totals the stored working days of matching requests. Download Excel or PDF from the preview. Tauri opens the native file picker and the browser uses its downloads workflow. Creating an employee record in HR requires a separate trusted Supabase Auth link before the employee can sign in.

Migration `0006_absenta_super_admin.sql` grants active app administrators access to master data, cancellation management, leave records and balances, reports, and app settings. A trusted database administrator or `service_role` assigns `employees.is_super_admin`. The employee's role, title, business unit, and regular leave approval chain still come from their personnel record. The authenticated app reads the current account's flag via `fn_my_super_admin()`. Employee API queries use explicit columns. Employee codes can use any unique format, such as `KON-001` or `OPS-001`.

Migration `0009_flexible_approver_routing.sql` supports dual-role business unit PM assignments (`pm`, `hr`, or `gm`), per-job default functional approvers (`am` or `pm`, such as a Marketing Manager), automatic approval-chain deduplication so one person approves once per request, and dynamic job-title labels in the review timeline and leave receipt PDF.

Release `0.1.7` adds a local 30-day profile cache (`absenta.account-cache.v1`) for instant cold-start sign-in restoration, automatic session refresh before sign-out on expired access tokens, resilience to brief network drops, and disambiguates the `employees_job_title_id_fkey` PostgREST relationship in profile loading.

Release `0.1.8` (with migration `0010_clear_read_notifications.sql`) adds full notification deep-linking across the in-app inbox, Android push taps, and Windows toasts (`app_update` to Settings, `holiday_announcement` to Home/Calendar), deduplicates update unread badges, adds a Clear Read Notifications action, displays a subtle offline status banner, expands HR employee search to job title, business unit, and role, and fixes the review loading fallback text.

Release `0.1.9` fixes the Windows System Tray lock during NSIS auto-updates (`set_allow_close`), switches personal leave attachment downloads to native file pickers on Android and Windows (`downloadBlob`), adds realtime `DELETE` notification sync, adds periodic 6-hour and reconnect update checks, adds status filtering in My Leave, adds quick search in the Approval Queue, adds a Sign Out button in Profile, fixes the delegation loading fallback text, and upgrades Android push notifications to the high-priority `absenta_alerts_v2` channel with default system ringtone and vibration.

Release `0.1.10` (with migrations `0011_absenta_mcp_v2.sql` and `0012_annual_quota_bulk.sql`) expands Absenta MCP to nine tools (`absenta_list_my_leaves` and `absenta_decide_approval` with `approval_id` on pending approvals), adds one-click bulk annual quota distribution for active employees (`fn_grant_annual_quota`), shows explicit calendar year and remaining/required day breakdowns on leave balance errors, and adds a quick reverse-correction action for HR balance adjustments while preserving the append-only ledger.

Release `0.1.11` (with migration `0013_csv_import_and_approval_reminders.sql`) adds HR employee bulk import with template download and row-level validation (`fn_import_employees_csv`), adds automated and manual overdue approval reminders for pending requests older than 48 hours (`fn_send_overdue_approval_reminders` with `pg_cron` scheduling and `approval_reminder` deep-linking), and enables downloading draft and summary leave PDFs directly from the leave form and request detail views across all statuses.

Release `0.1.12` standardizes all HR employee exports, bulk imports, import templates, and HR reports on Microsoft Excel (`.xlsx`) using `write-excel-file` and `read-excel-file`, removing CSV buttons from the HR Master and HR Report views.

Phase 5 adds the Absenta MCP with nine tools for reading leave data, managing personal leave, and processing approvals. The same contract is available over Streamable HTTP and local stdio. See the [MCP guide](mcp-server/README.md) for setup and OAuth requirements.

## Run locally

```powershell
cd C:\Absenta
npm ci
if (-not (Test-Path .env.local)) { Copy-Item .env.example .env.local }
npm run dev
```

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env.local` before opening `http://127.0.0.1:1420`. Apply the migrations and seed, then deploy `public-balance-check` with the function configuration in `supabase/config.toml`. Set `RESEND_API_KEY` and `ABSENTA_MAIL_FROM` in Edge Function secrets for OTP delivery. Employee records must be linked to Supabase Auth users with confirmed email addresses.

For isolated fixture runs, an Edge deployment can set `ABSENTA_TEST_DELIVERY_KEY`. The route returns the code without sending email only when a request supplies the matching `x-absenta-test` header and the employee and email match the reserved test prefixes. Keep this secret unset in production and out of frontend environment files.

Appearance is stored on the device. Authenticated notification preferences, device sessions, and HR application settings are stored in Supabase. Phase 4 adds the notification inbox, Windows tray and toast, and Android Firebase Cloud Messaging. Turning off in-app alerts hides the unread badge while keeping the inbox accessible.

The Windows window is configured for 1440×900 logical pixels. The frontend is also tested at 390×844. Set up the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) before running `npm run tauri -- dev`. **Windows uses `E:\BuildCache\absenta-target`** by default in `.cargo/config.toml`. Point `CARGO_TARGET_DIR` at a suitable directory if this drive is unavailable. The Android project is in `src-tauri/gen/android`. Install the Android SDK, NDK, JDK and Rust Android targets. Place the Firebase Android configuration for `id.absenta.app` in `src-tauri/gen/android/app/google-services.json` and configure signing before distributing a release APK.

Build a Windows NSIS installer with `npm run tauri -- build --bundles nsis` and an Android APK with `npm run tauri -- android build --apk`.

## Notification delivery

Apply migration `0005_absenta_notifications_push.sql` and deploy `send-push-fcm`. Set `ABSENTA_PUSH_WEBHOOK_SECRET` as an Edge Function secret. Create a Database Webhook for inserts into `public.notifications` targeting that function, with the same secret in the `x-absenta-webhook-secret` request header. The webhook uses the inserted row ID and the function looks up the recipient and eligible devices on the server.

Set `FCM_SERVICE_ACCOUNT_JSON` in Edge Function Secrets. `ABSENTA_FCM_MODE=mock` reports eligible devices and sends zero messages. `test` limits one event to ten devices. Use isolated fixtures and cap the entire real-device test session at ten messages. Enable `live` after device verification. Install the Windows NSIS bundle to exercise native toast with the installed Start menu identity.

For automated release announcements, apply migration `0014_announced_releases.sql`, deploy `notify-app-update` (`verify_jwt = false`), and configure `ABSENTA_RELEASE_WEBHOOK_SECRET` in both Supabase Edge Function secrets and GitHub Actions repository secrets. Whenever a non-draft, non-prerelease GitHub Release is published (or triggered manually via `workflow_dispatch`), `.github/workflows/notify-release.yml` sends a signed `POST` request to `notify-app-update`. The function validates the semver string, normalizes the release notes to plain text (up to 280 characters with a default fallback), and calls `public.fn_announce_app_update` so each version is atomically recorded in `public.announced_releases` and delivered once to active employees (`app_update` inbox entry, Android FCM push via the database webhook, and Windows Realtime toast).

## Verify

```powershell
npm run typecheck
npm run build
npm test
npm run test:sql
cargo check --locked --manifest-path src-tauri/Cargo.toml
npx playwright install chromium
node scripts/check-ui.mjs
node scripts/check-ui.mjs .qa/screenshots/fase-2 --phase2
node scripts/check-ui.mjs .qa/screenshots/fase-3 --phase3
node scripts/check-ui.mjs .qa/screenshots/fase-4 --phase4
node scripts/check-ui.mjs .qa/screenshots/super-admin --super-admin
deno check supabase/functions/send-push-fcm/index.ts supabase/functions/send-push-fcm/index_test.ts
deno test supabase/functions/send-push-fcm/index_test.ts
```

The SQL test uses in-memory PGlite by default. Set `$env:ABSENTA_PG_BIN` to the PostgreSQL 18 `bin` directory to also verify concurrent approvals and the calendar and notification publication with native PostgreSQL. The runner starts a temporary loopback-only cluster, checks the cleanup counts, and stops the cluster. Playwright serves the production build, mocks Supabase HTTP and WebSocket traffic, checks WCAG AA with axe, and saves screenshots under `.qa/screenshots` by default. Pass another directory as the first argument to change the destination. These checks send zero emails.

## Project files

| Path | Purpose |
|---|---|
| `src/app`, `src/features` | Navigation, Terpusat shell, theme state, and settings |
| `src/components/ui.tsx`, `src/styles.css` | Accessible UI primitives, semantic colors, 8 px spacing grid, and 12 px card radius |
| `src/lib/leave.ts` | Workday and half-day validation and the approval matrix |
| `src-tauri` | Rust entry points, Windows window configuration, and app icons |
| `supabase/migrations/0001_absenta_core.sql` | 13 tables, calendar projection, scoped RLS, and transactional leave RPCs |
| `supabase/migrations/0002_absenta_accounts.sql` | Account preferences, device session revocation, and service-only public balance RPCs |
| `supabase/migrations/0003_absenta_leave_calendar.sql` | Pending edits, leave preview and balance RPCs, private attachment policies, and the Realtime calendar revision |
| `supabase/migrations/0004_absenta_approvals_hr.sql` | Reviewer workspace, delegation, emergency overrides, manual leave, executive summary, and HR reporting |
| `supabase/migrations/0006_absenta_super_admin.sql` | App administrator permissions, private access flag, and cancellation management |
| `supabase/migrations/0008_absenta_observances.sql` | Non-holiday observances in the calendar and workday calculations |
| `supabase/functions/public-balance-check/index.ts` | Public balance, employee-code sign-in, and password recovery |
| `supabase/seed.sql` | Single company settings row, with Parallel mode, public balance OTP enabled, and 12-day annual quota |
| `_legacy_prototype` | Archived original prototype |

## Database contract

Initialize the singleton settings row before accepting leave requests. The company may configure a default AM and designate HR and GM approvers. If HR or GM is unconfigured, routing requires exactly one eligible active employee for that role. An ambiguous or missing approver blocks submission. Every approval chain records the assigned employee at submission time and keeps the mode selected at that time. For leave spanning a year boundary, the service reserves and posts the working days against each calendar year. See the test report for hosted verification status.

Phase 2 requires migration `0003_absenta_leave_calendar.sql` on a Supabase database with Storage. The migration configures the private `leave-attachments` bucket for PDF, JPEG, and PNG up to 5 MiB. The calendar listens for revision updates in `supabase_realtime` and then fetches the filtered dates and names through `fn_leave_calendar`. When changing the Supabase project for a Tauri build, update its HTTPS and WebSocket origins in `src-tauri/tauri.conf.json`.

[Design system](docs/Design-System.md) · [Indonesian README](README.id.md)

[Phase 1 test report](docs/Hasil-Uji-Fase-1.md) · [Phase 2 test report](docs/Hasil-Uji-Fase-2.md) ? [Phase 3 test report](docs/Hasil-Uji-Fase-3.md)

[Phase 4 test report](docs/Hasil-Uji-Fase-4.md)

Apply migration 0008 before using the updated calendar. Under Administration > Holiday Calendar, HR and Superadmins can choose a national holiday, a joint leave day, or an observance. Observances appear in the live calendar and still count as working days when they fall on weekdays.
