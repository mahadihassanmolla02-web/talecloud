# Supabase setup — TaleCloud

## Before running SQL

1. Open the correct Supabase project.
2. Create a database backup/export first, especially if this project already contains data.
3. Open **SQL Editor → New query**.
4. Paste the contents of `supabase/schema.sql` and run it.
5. Confirm the query completes without errors. Do not share your service-role key in chat or frontend code.

## Backend environment

Set these on the backend host (not in Vite/frontend variables):

- `SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co`
- `SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_SECRET`

The backend intentionally does not accept `SUPABASE_ANON_KEY` as its database credential. Keep the service-role secret private; it bypasses Row Level Security.

## Verify

After setting the environment and restarting the backend, use the application's Supabase connection test/status. The backend must be connected using the service-role key. If the schema query fails, preserve the exact error and stop rather than repeatedly running modified SQL against production.


## File persistence compatibility update (2026-12-06)

If files appear in Telegram but disappear from TaleCloud after refresh, run
`supabase/migrations/20261206_file_persistence.sql` in the Supabase SQL Editor.
This adds any missing file metadata columns and converts `tale_files.created_at`
to Unix epoch milliseconds when the existing column is a timestamp type.

The backend now checks Supabase insert errors for file metadata and returns a
clear error instead of silently reporting a successful upload. The client also
shows a floating upload panel with browser-to-server transfer progress. Once
the browser transfer finishes, the panel indicates that TaleCloud is processing
the file in Telegram; Telegram-side progress is not exposed by this upload API.
