# Absenta

Absenta is an annual-leave application for Windows and Android. It supports public balance lookup, employee sign-in, profiles, and account settings. Signed-in employees can request full or half-day leave, edit or cancel eligible requests, view the balance ledger, and follow their team's leave and holidays on the calendar.

Phase 3 adds reviewer queues and decisions, HR master data and balance operations, delegation, emergency overrides, the GM leave summary, and the HR report. The report period uses the leave start date and totals the stored working days of matching requests. Download Excel, CSV, or PDF from the preview. Tauri opens the native file picker and the browser uses its downloads workflow. Creating an employee record in HR requires a separate trusted Supabase Auth link before the employee can sign in.

## Run locally

```powershell
cd C:\Absenta
npm ci
if (-not (Test-Path .env.local)) { Copy-Item .env.example .env.local }
npm run dev
```

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env.local` before opening `http://127.0.0.1:1420`. Apply the migrations and seed, then deploy `public-balance-check` with the function configuration in `supabase/config.toml`. Set `RESEND_API_KEY` and `ABSENTA_MAIL_FROM` in Edge Function secrets for OTP delivery. Employee records must be linked to Supabase Auth users with confirmed email addresses.

For isolated fixture runs, an Edge deployment can set `ABSENTA_TEST_DELIVERY_KEY`. The route returns the code without sending email only when a request supplies the matching `x-absenta-test` header and the employee and email match the reserved test prefixes. Keep this secret unset in production and out of frontend environment files.

Appearance is stored on the device. Authenticated notification preferences, device sessions, and HR application settings are stored in Supabase. Push delivery is outside this phase.

The Windows window is configured for 1440×900 logical pixels. The frontend is also tested at 390×844. Set up the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) before running `npm run tauri -- dev`. **Windows uses `E:\BuildCache\absenta-target`** by default in `.cargo/config.toml`. Point `CARGO_TARGET_DIR` at a suitable directory if this drive is unavailable. Android native project generation requires the Android SDK, NDK, and JDK. Use `npm run tauri -- android init` after preparing them.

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
```

The SQL test uses in-memory PGlite by default. Set `$env:ABSENTA_PG_BIN` to the PostgreSQL 18 `bin` directory to also verify concurrent approvals and the calendar publication with native PostgreSQL. The runner starts a temporary loopback-only cluster, checks the cleanup counts, and stops the cluster. Playwright serves the production build, mocks Supabase HTTP and WebSocket traffic, checks WCAG AA with axe, and saves screenshots under `.qa/screenshots` by default. Pass another directory as the first argument to change the destination. These checks send zero emails.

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
| `supabase/functions/public-balance-check/index.ts` | Public balance, employee-code sign-in, and password recovery |
| `supabase/seed.sql` | Single company settings row, with Parallel mode, public balance OTP enabled, and 12-day annual quota |
| `_legacy_prototype` | Archived original prototype |

## Database contract

Initialize the singleton settings row before accepting leave requests. The company may configure a default AM and designate HR and GM approvers. If HR or GM is unconfigured, routing requires exactly one eligible active employee for that role. An ambiguous or missing approver blocks submission. Every approval chain records the assigned employee at submission time and keeps the mode selected at that time. For leave spanning a year boundary, the service reserves and posts the working days against each calendar year. See the test report for hosted verification status.

Phase 2 requires migration `0003_absenta_leave_calendar.sql` on a Supabase database with Storage. The migration configures the private `leave-attachments` bucket for PDF, JPEG, and PNG up to 5 MiB. The calendar listens for revision updates in `supabase_realtime` and then fetches the filtered dates and names through `fn_leave_calendar`. When changing the Supabase project for a Tauri build, update its HTTPS and WebSocket origins in `src-tauri/tauri.conf.json`.

[Design system](docs/Design-System.md) · [Indonesian README](README.id.md)

[Phase 1 test report](docs/Hasil-Uji-Fase-1.md) · [Phase 2 test report](docs/Hasil-Uji-Fase-2.md) ? [Phase 3 test report](docs/Hasil-Uji-Fase-3.md)
