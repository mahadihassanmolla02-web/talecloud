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
