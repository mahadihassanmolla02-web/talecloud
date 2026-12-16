-- Step 13 — file integrity records
--
-- Run this in the Supabase SQL editor before deploying Step 13.
-- Idempotent: safe to run twice.
--
-- WHY THIS EXISTS
-- Nothing ever recorded what a stored file was *supposed* to be. Size was kept,
-- but a same-size corruption or a truncated replacement could not be detected,
-- and a lost local copy was invisible until a download failed. Storing the
-- SHA-256 of the stored bytes makes it possible to verify a file at any time
-- and to refuse to "repair" a file with bytes that do not match.

alter table public.tale_files
  add column if not exists sha256 text;

comment on column public.tale_files.sha256 is
  'Lower-case hex SHA-256 of the stored file bytes, recorded at upload (Step 13 integrity).';

-- Rows uploaded before this migration have no digest. They are reported as
-- "size-verified" rather than "verified": the size matches, but the content
-- cannot be proven. Nothing is backfilled, because a digest invented after the
-- fact would prove nothing.
create index if not exists tale_files_sha256_idx
  on public.tale_files (user_id, sha256)
  where sha256 is not null;
