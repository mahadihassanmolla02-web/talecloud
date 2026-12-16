-- Step 2 — whole-file checksum for resumable uploads
--
-- Run this in the Supabase SQL editor before deploying Step 2.
-- Idempotent: safe to run twice.
--
-- WHY THIS EXISTS
-- Each 8 MB chunk was already verified with its own SHA-256, but the assembled
-- file never was. A duplicated or out-of-order write could therefore produce a
-- file that was the wrong size yet still "valid" chunk by chunk. This column
-- stores the digest the client declared when it opened the session, so
-- completion can verify the whole file before anything is saved.

alter table public.tale_chunk_uploads
  add column if not exists client_sha256 text;

comment on column public.tale_chunk_uploads.client_sha256 is
  'Lower-case hex SHA-256 of the whole file, declared by the client at session start (Step 2 upload integrity).';
