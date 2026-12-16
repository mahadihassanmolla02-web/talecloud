-- TaleCloud file persistence compatibility migration
-- Run in Supabase SQL Editor. Safe to run more than once.

CREATE TABLE IF NOT EXISTS public.tale_files (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  folder_id text,
  name text NOT NULL,
  size bigint NOT NULL DEFAULT 0,
  mime text NOT NULL DEFAULT 'application/octet-stream',
  category text NOT NULL DEFAULT 'other',
  target text NOT NULL DEFAULT 'cloud',
  starred boolean NOT NULL DEFAULT false,
  shared boolean NOT NULL DEFAULT false,
  trashed boolean NOT NULL DEFAULT false,
  tag text,
  storage_mode text NOT NULL DEFAULT 'local',
  local_path text,
  tg_chat_id text,
  tg_message_id bigint,
  created_at bigint NOT NULL
);

ALTER TABLE public.tale_files
  ADD COLUMN IF NOT EXISTS folder_id text,
  ADD COLUMN IF NOT EXISTS size bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS mime text NOT NULL DEFAULT 'application/octet-stream',
  ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'other',
  ADD COLUMN IF NOT EXISTS target text NOT NULL DEFAULT 'cloud',
  ADD COLUMN IF NOT EXISTS starred boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS shared boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS trashed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS tag text,
  ADD COLUMN IF NOT EXISTS storage_mode text NOT NULL DEFAULT 'local',
  ADD COLUMN IF NOT EXISTS local_path text,
  ADD COLUMN IF NOT EXISTS tg_chat_id text,
  ADD COLUMN IF NOT EXISTS tg_message_id bigint,
  ADD COLUMN IF NOT EXISTS created_at bigint;

-- The application writes Unix epoch milliseconds to created_at.
DO $$
DECLARE
  current_type text;
BEGIN
  SELECT data_type INTO current_type
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'tale_files'
    AND column_name = 'created_at';

  IF current_type IN ('timestamp without time zone', 'timestamp with time zone') THEN
    ALTER TABLE public.tale_files ALTER COLUMN created_at DROP DEFAULT;
    ALTER TABLE public.tale_files
      ALTER COLUMN created_at TYPE bigint
      USING (EXTRACT(EPOCH FROM created_at) * 1000)::bigint;
  END IF;
END $$;

UPDATE public.tale_files
SET created_at = (EXTRACT(EPOCH FROM now()) * 1000)::bigint
WHERE created_at IS NULL;

ALTER TABLE public.tale_files
  ALTER COLUMN created_at SET DEFAULT ((EXTRACT(EPOCH FROM now()) * 1000)::bigint),
  ALTER COLUMN created_at SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_tale_files_user
  ON public.tale_files (user_id, created_at DESC);

ALTER TABLE public.tale_files ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.tale_files FROM anon, authenticated;
GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL ON TABLE public.tale_files TO service_role;

NOTIFY pgrst, 'reload schema';
