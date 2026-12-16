-- Step 21 — Telefy-style end-to-end encrypted vault
--
-- Run this in the Supabase SQL editor before deploying Step 21.
-- It is idempotent: running it twice is safe.
--
-- WHY THIS EXISTS
-- Before Step 21 the vault was "private" but not end-to-end encrypted: file
-- bytes travelled and rested in plaintext on Railway and were mirrored to
-- Telegram. Now the browser encrypts every vault file with AES-256-GCM
-- (master key never leaves the client) before upload, and wraps that key
-- under the PIN *and* under a 32-character recovery key.
--
-- Two columns carry that:
--   tale_files.e2e         — true when the stored bytes are a TCE2 container
--                            only the owning browser can decrypt.
--   tale_vaults.key_material — JSON { pinWrap, recoveryWrap, recovery },
--                            written only after a successful setup / enable.
--
-- Neither column is backfilled: rows created before this migration stay
-- plaintext legacy data (e2e = false, key_material = null) and keep working
-- exactly as before. The server treats their absence as "legacy mode", not as
-- an error — verifyCloudSchema reports this pair under `e2e: false` without
-- failing `ready`.

-- ---------------------------------------------------------------- files

alter table public.tale_files
  add column if not exists e2e boolean not null default false;

comment on column public.tale_files.e2e is
  'Step 21: true when the bytes are a client-encrypted TCE2 container (AES-256-GCM). Only set for target = ''vault''.';

-- ---------------------------------------------------------------- vaults

alter table public.tale_vaults
  add column if not exists key_material text;

comment on column public.tale_vaults.key_material is
  'Step 21: JSON { pinWrap, recoveryWrap, recovery } — client-wrapped master keys plus the scrypt record of the recovery key. Opaque to the server; never returned except after PIN/recovery verification.';

-- No index needed: key_material is read/written only with the vault row
-- (user_id primary key).
