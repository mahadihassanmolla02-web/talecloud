-- ============================================================================
-- Step 16 — Supabase Storage as a second destination
-- ============================================================================
--
-- Adds three columns to tale_files. All three are nullable and nothing is
-- backfilled: a file uploaded before this migration simply has no Supabase copy,
-- which is the truth.
--
--   supabase_key     the exact object key in the bucket, e.g.
--                    "<encoded userId>/<encoded fileId>/photo.jpg"
--   supabase_bucket  which bucket, so a later bucket rename does not silently
--                    point at the wrong place
--   mirrored_at      when the object was confirmed written
--   mirror_error     the last mirror failure, so a partial upload is visible in
--                    the UI instead of looking healthy
--
-- The key is stored rather than derived from the file id at read time, because
-- the filename is part of the key and a rename would break the lookup.

alter table public.tale_files
  add column if not exists supabase_key text,
  add column if not exists supabase_bucket text,
  add column if not exists mirrored_at bigint,
  add column if not exists mirror_error text;

comment on column public.tale_files.supabase_key is
  'Object key in Supabase Storage. NULL means no Supabase copy exists.';
comment on column public.tale_files.mirror_error is
  'Last failure when writing this file to a second destination, for the UI.';

-- Integrity view: "files that should be in Supabase but are not" is a per-user
-- query, so the index is on the user, not the key alone.
create index if not exists tale_files_supabase_idx
  on public.tale_files (user_id, supabase_key)
  where supabase_key is not null;

-- Finding files whose mirror never succeeded: the repair list.
create index if not exists tale_files_mirror_error_idx
  on public.tale_files (user_id, mirrored_at)
  where mirror_error is not null;

-- ============================================================================
-- The bucket
-- ============================================================================
--
-- Storage buckets live in the `storage` schema, which the Supabase dashboard
-- manages. Creating it here keeps a fresh project reproducible from SQL alone.
--
-- public = false is the important part: a public bucket serves every object over
-- a URL with no authentication, so one guessed key would expose someone's files.
-- The app always reads through its own API, which checks the owner first.

insert into storage.buckets (id, name, public, file_size_limit)
values ('talecloud-files', 'talecloud-files', false, 52428800)
on conflict (id) do update
  set public = false,
      file_size_limit = 52428800;

-- Deliberately NO policies on storage.objects.
--
-- With row level security on and no policy, `anon` and `authenticated` can do
-- nothing: not list, not read, not upload. The server uses the service-role key,
-- which bypasses RLS, and every request to it passed through requireUserAuth and
-- an ownership check first. A policy here would be a second, weaker door.
