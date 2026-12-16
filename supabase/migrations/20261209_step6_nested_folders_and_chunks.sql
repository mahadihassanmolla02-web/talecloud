-- TaleCloud — Step 6: Nested folders + resumable chunk uploads
-- Migration: 20261209_step6_nested_folders_and_chunks.sql
--
-- Safe to run more than once. Run it in Supabase → SQL Editor.
-- It only adds columns/tables and indexes; no existing row is modified or deleted.

begin;

-- ---------------------------------------------------------------------------
-- 1. Nested folders: tale_folders.parent_id
--    NULL = top-level folder ("Cloud" root). Otherwise the id of the parent
--    folder owned by the same user.
-- ---------------------------------------------------------------------------
create table if not exists public.tale_folders (
  id text primary key,
  user_id text not null,
  name text not null,
  color text not null default 'blue',
  linked boolean not null default false,
  tg_chat_id text,
  tg_access_hash text,
  created_at bigint not null
);

alter table public.tale_folders
  add column if not exists parent_id text;

-- Self-referencing foreign key: deleting a parent is handled in the API by
-- lifting children first, so the constraint is DEFERRABLE to stay safe.
-- Postgres has no `add constraint if not exists`, so drop-then-add is the
-- idempotent form. Dropping and re-adding a constraint is atomic per statement
-- and never touches row data.
alter table public.tale_folders
  drop constraint if exists tale_folders_parent_id_fkey;

alter table public.tale_folders
  add constraint tale_folders_parent_id_fkey
  foreign key (parent_id) references public.tale_folders (id)
  on delete set null
  deferrable initially deferred;

create index if not exists idx_tale_folders_parent
  on public.tale_folders (user_id, parent_id);

-- Guard against a folder being its own parent at the database level.
alter table public.tale_folders
  drop constraint if exists tale_folders_no_self_parent;

alter table public.tale_folders
  add constraint tale_folders_no_self_parent
  check (parent_id is null or parent_id <> id);

-- ---------------------------------------------------------------------------
-- 2. Resumable chunk upload sessions
--    Binary chunks stay on the application disk. This table only stores the
--    reassembly bookkeeping so a refresh/restart can resume an upload.
-- ---------------------------------------------------------------------------
create table if not exists public.tale_chunk_uploads (
  id text primary key,
  user_id text not null,
  file_name text not null,
  total_size bigint not null default 0,
  chunk_size bigint not null default 8388608,
  total_chunks integer not null default 0,
  received_chunks jsonb not null default '[]'::jsonb,
  folder_id text,
  target text not null default 'cloud',
  status text not null default 'active',
  created_at bigint not null,
  updated_at bigint not null
);

create index if not exists idx_tale_chunk_uploads_user
  on public.tale_chunk_uploads (user_id, status, updated_at desc);

-- ---------------------------------------------------------------------------
-- 3. File metadata used by the Step 7 galleries (thumbnails)
--    The migration is idempotent; existing rows simply get NULL thumbnails and
--    the server generates one on first view.
-- ---------------------------------------------------------------------------
alter table public.tale_files
  add column if not exists thumbnail_path text,
  add column if not exists thumbnail_status text not null default 'pending';

-- ---------------------------------------------------------------------------
-- 4. RLS / grants — backend only (service_role), same policy as schema.sql
-- ---------------------------------------------------------------------------
alter table public.tale_chunk_uploads enable row level security;
revoke all on table public.tale_chunk_uploads from anon, authenticated;
grant usage on schema public to service_role;
grant all on table public.tale_chunk_uploads to service_role;
grant all on table public.tale_folders to service_role;
grant all on table public.tale_files to service_role;

notify pgrst, 'reload schema';

commit;
