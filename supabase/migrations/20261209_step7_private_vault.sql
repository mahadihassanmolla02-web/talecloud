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
  last_unlocked_at   bigint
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
