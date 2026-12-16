# TaleCloud — Security Step 1

## Changes made

- Cloud data, folder creation, file upload, media/preview, download, update, and delete require a server-validated login session.
- Authenticated user identity is taken from the server-side session, not the browser's `userId` field or query parameter.
- File and folder ownership is checked before upload, preview, download, update, or delete.
- Authentication runs before Multer processes an upload.
- Development demo login uses a short-lived, HttpOnly, SameSite=Strict server-side cookie. Demo login is disabled in production and when live Telegram OTP is enabled.
- The frontend no longer silently creates a fake demo login when the server cannot be reached or demo login is disabled.
- Admin login is disabled unless `ADMIN_PASSCODE` is configured.
- Telegram folder promotion persists the new Telegram chat identifiers to the database/local store.
- Supabase schema enables RLS and revokes direct table access from `anon` and `authenticated`; backend access is intended to use `service_role` only.
- Backend Supabase client no longer falls back to `SUPABASE_ANON_KEY`.

## Verification status

- `node --check server/index.js` — passed.
- `node --check server/store.js` — passed after the service-role-only change.
- Earlier Step 1 checks recorded: unauthenticated cloud-data and upload requests returned HTTP 401; cross-user preview/delete attempts returned HTTP 403/404; production demo-login request returned HTTP 403.
- Production Vite build is **not yet verified**. `npm ci` did not finish in this environment; the available copied dependencies are missing `@rollup/rollup-linux-x64-gnu`, so Vite cannot run here.
- The SQL has not been applied to a live Supabase project. Follow `SUPABASE-SETUP.md` after backing up the project.
- Live Telegram OTP and multi-account MTProto tests still require the owner's Telegram API credentials and test accounts.


## Folder persistence diagnostic fix

- Folder creation no longer silently reports success when the Supabase insert fails.
- The API now returns a clear HTTP 500 error and logs the Supabase insert error.
- The frontend no longer creates a temporary in-memory folder when the API request fails; it displays an error instead.
- This makes the actual database/API failure visible rather than hiding it behind a folder that disappears on refresh.
- `node --check server/store.js` and `node --check server/index.js` passed.
- This patch does not apply SQL or validate the user's live Supabase credentials. After replacing the project files and restarting the server, create a test folder and inspect the Git Bash server log / API response if it fails.

## 2026-12-06 — Cloud file persistence and upload progress

- Supabase `tale_files` insert errors are now checked and surfaced instead of silently ignored.
- The upload endpoint returns a clear JSON error if file metadata cannot be persisted.
- The client uses XMLHttpRequest upload events to show per-file browser-to-server transfer progress in a floating panel.
- The panel shows a post-transfer Telegram processing state; it does not claim to measure Telegram-side byte progress.
- Added `supabase/migrations/20261206_file_persistence.sql` for existing `tale_files` schemas.
