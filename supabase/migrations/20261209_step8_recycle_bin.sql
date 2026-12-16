-- Step 8 — Recycle Bin retention
--
-- Run this in the Supabase SQL editor before deploying Step 8.
-- Idempotent: safe to run twice.
--
-- WHY THIS EXISTS
-- Deleting a file already moved it to the bin, but nothing recorded WHEN. Without
-- a timestamp the 30-day retention window and the "days left" badge had nothing
-- to work from, and an automatic purge was impossible.

alter table public.tale_files
  add column if not exists trashed_at bigint;

comment on column public.tale_files.trashed_at is
  'Epoch milliseconds when the file entered the recycle bin. NULL means the file is live or its age is unknown.';

-- Backfill: rows already sitting in the bin have no recorded age. We stamp them
-- with the current time so they get a full retention window instead of being
-- purged immediately. Rows whose age we truly cannot know are never deleted.
update public.tale_files
   set trashed_at = (extract(epoch from now()) * 1000)::bigint
 where trashed = true
   and trashed_at is null;

-- The sweep asks: "which trashed rows are older than the cutoff?" This index
-- makes that a cheap range scan instead of a full table read.
create index if not exists tale_files_trashed_at_idx
  on public.tale_files (trashed, trashed_at)
  where trashed = true;
