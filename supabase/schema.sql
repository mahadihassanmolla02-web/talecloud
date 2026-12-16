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
