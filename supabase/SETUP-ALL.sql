-- ============================================================================
-- TaleCloud — COMPLETE DATABASE SETUP (run this ONE file)
-- ============================================================================
--
-- HOW TO USE
--   1. Open your Supabase project -> SQL Editor -> New query
--   2. Paste this ENTIRE file and press Run
--   3. Open TaleCloud -> Settings, or call GET /api/cloud/schema-status,
--      and confirm every feature reports ready
--
-- Every statement is idempotent. Running it twice changes nothing, and running
-- it on a database that already has some of these objects is safe.
--
-- WHY ONE FILE
-- Before this, setup needed `schema.sql` AND six separate migration files, in a
-- specific order, and nothing told you if you had missed one. A missing table did
-- not surface at setup — it surfaced later, mid-upload or mid-restore, as a
-- generic "something went wrong". This file removes both problems.
--
-- ORDER (each section builds on the one above)
--   1. schema.sql ................ base tables (users, files, folders, logs, payments)
--   2. folders + chunk uploads ... nested folders, resumable upload sessions
--   3. face recognition .......... photo grouping
--   4. private vault ............. vault records (Step 7)
--   5. recycle bin ............... the trashed_at clock (Step 8)
--   6. sharing ................... revocable links (Step 9)
--   7. upload checksum ........... whole-file verification (Step 2)
--   8. file integrity ............ stored-file digests (Step 13)
--   9. supabase storage .......... second destination columns (Step 16)
--  10. lockdown .................. keep anon out of the private tables
-- ============================================================================


-- ============================================================================
-- SECTION: BASE SCHEMA
-- SOURCE:  schema.sql
-- ============================================================================

-- Tale Cloud — Supabase PostgreSQL Schema
-- Run this once in your Supabase Dashboard -> SQL Editor -> New Query

create table if not exists tale_settings (
  id text primary key,
  config jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists tale_users (
  id text primary key,
  name text not null default 'Telegram User',
  handle text not null default '@user',
  phone text not null default '',
  pro boolean not null default false,
  joined_at bigint not null,
  last_login_at bigint not null
);

create table if not exists tale_promo_codes (
  code text primary key,
  label text not null default 'Pro Pass',
  max_uses integer not null default 0,
  used_count integer not null default 0,
  active boolean not null default true,
  created_at bigint not null
);

create table if not exists tale_payment_requests (
  id text primary key,
  user_id text not null,
  user_name text not null default 'User',
  user_handle text not null default '@user',
  user_phone text not null default '',
  method text not null default 'bKash',
  sender_number text not null,
  transaction_id text not null,
  amount numeric not null default 396,
  currency text not null default '৳',
  status text not null default 'pending',
  created_at bigint not null,
  reviewed_at bigint
);

create table if not exists tale_activity_logs (
  id text primary key,
  user_id text,
  user_name text not null default 'User',
  user_handle text not null default '@user',
  user_phone text not null default '',
  action text not null,
  details text not null default '',
  meta jsonb not null default '{}'::jsonb,
  created_at bigint not null
);

create table if not exists tale_folders (
  id text primary key,
  user_id text not null,
  name text not null,
  color text not null default 'blue',
  linked boolean not null default false,
  tg_chat_id text,
  tg_access_hash text,
  created_at bigint not null
);

create table if not exists tale_files (
  id text primary key,
  user_id text not null,
  folder_id text,
  name text not null,
  size bigint not null default 0,
  mime text not null default 'application/octet-stream',
  category text not null default 'other',
  target text not null default 'cloud',
  starred boolean not null default false,
  shared boolean not null default false,
  trashed boolean not null default false,
  tag text,
  storage_mode text not null default 'local',
  local_path text,
  tg_chat_id text,
  tg_message_id bigint,
  -- Step 21: true when the stored bytes are a client-encrypted TCE2 container
  -- (Telefy-style E2E). Only ever set for target = 'vault'.
  e2e boolean not null default false,
  created_at bigint not null
);

create index if not exists idx_tale_logs_created_at on tale_activity_logs (created_at desc);
create index if not exists idx_tale_payments_created_at on tale_payment_requests (created_at desc);
create index if not exists idx_tale_users_phone on tale_users (phone);
create index if not exists idx_tale_folders_user on tale_folders (user_id, created_at desc);
create index if not exists idx_tale_files_user on tale_files (user_id, created_at desc);

-- Security: all database access is performed by the backend with the
-- Supabase service_role key. Browser-facing anon/authenticated roles must not
-- read or modify private user, file, folder, payment, or settings records.
revoke all on table tale_settings, tale_users, tale_promo_codes,
  tale_payment_requests, tale_activity_logs, tale_folders, tale_files
  from anon, authenticated;
grant usage on schema public to service_role;
grant all on table tale_settings, tale_users, tale_promo_codes,
  tale_payment_requests, tale_activity_logs, tale_folders, tale_files
  to service_role;

alter table tale_settings enable row level security;
alter table tale_users enable row level security;
alter table tale_promo_codes enable row level security;
alter table tale_payment_requests enable row level security;
alter table tale_activity_logs enable row level security;
alter table tale_folders enable row level security;
alter table tale_files enable row level security;

insert into tale_promo_codes (code, label, max_uses, used_count, active, created_at)
values ('TALEPRO', 'Launch Lifetime Pass', 100, 0, true, (extract(epoch from now()) * 1000)::bigint)
on conflict (code) do nothing;

select pg_notify('pgrst', 'reload schema');

-- Per-user Face Recognition groups. Embeddings are encrypted by the backend.
create table if not exists tale_face_groups (
  id text primary key,
  user_id text not null,
  photo_ids jsonb not null default '[]'::jsonb,
  representative_file_id text,
  encrypted_embedding text not null,
  face_count integer not null default 0,
  updated_at bigint not null
);
create index if not exists idx_tale_face_groups_user on tale_face_groups (user_id, updated_at desc);
alter table tale_face_groups enable row level security;
revoke all on table tale_face_groups from anon, authenticated;
grant all on table tale_face_groups to service_role;


-- ============================================================================
-- SECTION: STEP 4/5 — folders + chunk uploads
-- SOURCE:  20261209_step6_nested_folders_and_chunks.sql
-- ============================================================================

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


-- ============================================================================
-- SECTION: PEOPLE — face recognition
-- SOURCE:  20261206_face_recognition.sql
-- ============================================================================

-- Per-user Face Recognition groups. Embeddings are AES-256-GCM encrypted by the local TaleCloud server.
create table if not exists tale_face_groups (
  id text primary key,
  user_id text not null,
  photo_ids jsonb not null default '[]'::jsonb,
  representative_file_id text,
  encrypted_embedding text not null,
  face_count integer not null default 0,
  updated_at bigint not null
);

create index if not exists idx_tale_face_groups_user on tale_face_groups (user_id, updated_at desc);
alter table tale_face_groups enable row level security;
revoke all on table tale_face_groups from anon, authenticated;
grant all on table tale_face_groups to service_role;


-- ============================================================================
-- SECTION: STEP 7 — private vault
-- SOURCE:  20261209_step7_private_vault.sql
-- ============================================================================

-- Step 7 — Private Vault (server-enforced security)
--
-- Run this in the Supabase SQL editor before deploying Step 7.
-- It is idempotent: running it twice is safe.
--
-- WHY THIS EXISTS
-- Before Step 7 the vault PIN lived only in the browser, so anyone with devtools
-- could open the vault. The PIN hash now lives here, and vault files are no
-- longer returned by /api/cloud/data at all.

-- ---------------------------------------------------------------- vaults

create table if not exists public.tale_vaults (
  user_id            text primary key,
  kind               text not null default 'pin' check (kind in ('pin', 'password')),
  algo               text not null,
  salt               text not null,
  hash               text not null,
  hint               text,
  created_at         bigint not null default (extract(epoch from now()) * 1000)::bigint,
  updated_at         bigint not null default (extract(epoch from now()) * 1000)::bigint,
  last_unlocked_at   bigint,
  -- Step 21: JSON { pinWrap, recoveryWrap, recovery } — client-wrapped master
  -- keys plus the scrypt record of the 32-char recovery key. Opaque to the
  -- server; NULL for legacy vaults created before this update.
  key_material       text
);

comment on table public.tale_vaults is
  'Private Vault credentials. Stores a scrypt hash only — never the PIN itself.';
comment on column public.tale_vaults.algo is
  'scrypt parameters, e.g. scrypt$16384$8$1';
comment on column public.tale_vaults.hash is
  'hex-encoded scrypt output, verified together with the salt and algo above';

-- Fast lookup by user is the only access pattern.
create index if not exists tale_vaults_created_idx
  on public.tale_vaults (created_at);

-- Row-level security: a vault row belongs to exactly one app user, and the
-- backend authenticates as the service role. Enabling RLS here means a leaked
-- anon key cannot read vault hashes directly from the database.
alter table public.tale_vaults enable row level security;

-- Postgres has no `create policy if not exists`; drop-then-create is the
-- idempotent form and is safe to repeat.
drop policy if exists tale_vaults_service_role_all on public.tale_vaults;

create policy tale_vaults_service_role_all
  on public.tale_vaults
  for all
  to service_role
  using (true)
  with check (true);

-- ---------------------------------------------------------------- vault files

-- Vault files already live in tale_files with target = 'vault'. This index keeps
-- the "does this user have a vault file" check cheap and is used by the
-- /api/vault/files listing.
create index if not exists tale_files_vault_idx
  on public.tale_files (user_id, target)
  where target = 'vault';

-- ---------------------------------------------------------------- audit trail

-- Vault unlock/deny events are written to the existing tale_activity_logs table via
-- logActivity(). No new table is needed, but this index speeds up the "recent
-- vault activity" query used by the Admin security view.
-- The application writes activity to `tale_activity_logs` (see schema.sql).
-- An earlier version of this migration indexed a `tale_activity` table that
-- never existed, which made the whole migration fail at this statement.
create index if not exists tale_activity_vault_idx
  on public.tale_activity_logs (user_id, created_at desc)
  where action like 'VAULT_%';


-- ============================================================================
-- SECTION: STEP 8 — recycle bin
-- SOURCE:  20261209_step8_recycle_bin.sql
-- ============================================================================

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


-- ============================================================================
-- SECTION: STEP 9 — sharing
-- SOURCE:  20261209_step9_sharing.sql
-- ============================================================================

-- Step 9 — Sharing & access control
--
-- Run this in the Supabase SQL editor before deploying Step 9.
-- Idempotent: safe to run twice.
--
-- WHY THIS EXISTS
-- The Share button used to copy a URL that no server route answered, and set a
-- cosmetic `shared` flag on the file row. There was no share record, no token,
-- no expiry and no way to revoke. This table is the capability store: one row
-- per link, revocable, expirable and countable.

create table if not exists public.tale_shares (
  id             text primary key,
  file_id        text not null,
  owner_id       text not null,
  token          text not null unique,
  created_at     bigint not null default (extract(epoch from now()) * 1000)::bigint,
  expires_at     bigint,
  password_hash  text,
  max_downloads  integer,
  download_count integer not null default 0,
  revoked        boolean not null default false,
  allow_download boolean not null default true
);

comment on table public.tale_shares is
  'Revocable capability links created by a file owner (Step 9 sharing).';
comment on column public.tale_shares.token is
  '192-bit random token; the only thing a visitor needs. Never derived from a file id.';

-- Owner dashboard query: "my links, newest first".
create index if not exists tale_shares_owner_idx
  on public.tale_shares (owner_id, created_at desc);

-- Dialog query: "links for this file".
create index if not exists tale_shares_file_idx
  on public.tale_shares (file_id, owner_id);

-- Row level security: a share row is readable by its owner only. The public
-- share endpoints run with the service role and always scope by exact token.
alter table public.tale_shares enable row level security;

drop policy if exists tale_shares_owner_all on public.tale_shares;
create policy tale_shares_owner_all on public.tale_shares
  for all
  using (owner_id = current_setting('request.jwt.claims', true)::json->>'sub')
  with check (owner_id = current_setting('request.jwt.claims', true)::json->>'sub');


-- ============================================================================
-- SECTION: STEP 2 — upload checksum
-- SOURCE:  20261209_step2_upload_checksum.sql
-- ============================================================================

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


-- ============================================================================
-- SECTION: STEP 13 — file integrity
-- SOURCE:  20261209_step13_file_integrity.sql
-- ============================================================================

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

-- ============================================================================
-- SECTION: STEP 16 — Supabase Storage as a second destination
-- SOURCE:  supabase/migrations/20261209_step16_supabase_storage.sql
-- ============================================================================

-- Four nullable columns on tale_files. Nothing is backfilled: a file uploaded
-- before this ran simply has no Supabase copy, which is the truth.
--
--   supabase_key     exact object key in the bucket
--   supabase_bucket  which bucket
--   mirrored_at      when the object was confirmed written
--   mirror_error     last mirror failure, shown in the UI
--
-- The key is stored, not derived: the filename is part of it, so a rename would
-- break a derived lookup.

alter table public.tale_files
  add column if not exists supabase_key text,
  add column if not exists supabase_bucket text,
  add column if not exists mirrored_at bigint,
  add column if not exists mirror_error text;

create index if not exists tale_files_supabase_idx
  on public.tale_files (user_id, supabase_key)
  where supabase_key is not null;

create index if not exists tale_files_mirror_error_idx
  on public.tale_files (user_id, mirrored_at)
  where mirror_error is not null;

comment on column public.tale_files.supabase_key is
  'Object key in Supabase Storage. NULL means no Supabase copy exists.';
comment on column public.tale_files.mirror_error is
  'Last failure when writing this file to a second destination, for the UI.';

-- The bucket itself. public = false is the important part: a public bucket
-- serves every object over a URL with no authentication, so one guessed key
-- would expose someone's files.
insert into storage.buckets (id, name, public, file_size_limit)
values ('talecloud-files', 'talecloud-files', false, 52428800)
on conflict (id) do update
  set public = false,
      file_size_limit = 52428800;

-- Deliberately NO policies on storage.objects. With RLS on and no policy, anon
-- and authenticated can do nothing: not list, not read, not upload. The server
-- uses the service-role key and checks ownership before every request. A policy
-- here would be a second, weaker door.

-- ============================================================================
-- SECTION: STEP 21 — Telefy-style end-to-end encrypted vault
-- SOURCE:  20261211_step21_e2e_vault.sql
-- ============================================================================
--
-- WHY THIS EXISTS
-- Before Step 21 the vault was "private" but not end-to-end encrypted: file
-- bytes travelled and rested in plaintext on Railway and were mirrored to
-- Telegram. Now the browser encrypts every vault file with AES-256-GCM (the
-- master key never leaves the client) before upload, and wraps that key under
-- the PIN *and* under a 32-character recovery key.
--
-- Idempotent: safe to run twice. Existing rows are NOT backfilled — they stay
-- in legacy plaintext mode (e2e = false, key_material = null) and keep working
-- exactly as before; the server treats absence as "legacy", never as an error.

alter table public.tale_files
  add column if not exists e2e boolean not null default false;

comment on column public.tale_files.e2e is
  'Step 21: true when the bytes are a client-encrypted TCE2 container (AES-256-GCM). Only set for target = ''vault''.';

alter table public.tale_vaults
  add column if not exists key_material text;

comment on column public.tale_vaults.key_material is
  'Step 21: JSON { pinWrap, recoveryWrap, recovery } — client-wrapped master keys plus the scrypt record of the recovery key. Opaque to the server; never returned except after PIN/recovery verification.';

-- ============================================================================
-- SECTION: LOCKDOWN — keep anon out of the private tables
-- ============================================================================
--
-- Supabase's default privileges give the `anon` and `authenticated` roles
-- TRUNCATE, TRIGGER and REFERENCES on every new table. TRUNCATE is NOT filtered
-- by row level security, so an anon key leaking into a browser bundle would be
-- enough to empty the vault table. The app never talks to Postgres from the
-- browser — every query goes through the server with the service role — so the
-- public roles need nothing here.
--
-- This was found on a live project: tale_vaults and tale_shares had exactly this
-- grant, and revoking it is the difference between "RLS protects the rows" and
-- "RLS protects the rows, but anyone can delete all of them".
-- ============================================================================

revoke all on table public.tale_vaults from anon, authenticated;
revoke all on table public.tale_shares from anon, authenticated;
revoke all on table public.tale_chunk_uploads from anon, authenticated;

grant all on table public.tale_vaults to service_role;
grant all on table public.tale_shares to service_role;
grant all on table public.tale_chunk_uploads to service_role;

comment on table public.tale_vaults is
  'Private Vault credentials (scrypt hash only). Service-role access only: anon/authenticated are revoked, because TRUNCATE bypasses RLS.';
