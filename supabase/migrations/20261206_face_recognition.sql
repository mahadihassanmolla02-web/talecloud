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
