# TaleCloud — Step 6 Deployment Guide

Everything below is the exact sequence to take this branch live on Railway and verify it.
Nothing here is assumed to be done for you.

---

## 0. Local verification before deploying

```bash
npm ci
npm run check:syntax      # server syntax
npm test                  # backend integration tests (spawns a real server)
npm run test:client       # component/DOM tests
npm run test:all          # all of the above + production build
npm run dev               # http://localhost:5173
```

Expected: `# pass 50`, `Tests 59 passed`, `✓ built`.

---

## 1. Supabase

1. **Back up** the database (Database → Backups, or `pg_dump`).
2. SQL Editor → New query → paste
   `supabase/migrations/20261209_step6_nested_folders_and_chunks.sql` → **Run**.
   It is idempotent; running it twice is safe.
3. Verify:
   ```sql
   select column_name from information_schema.columns
   where table_name = 'tale_folders' and column_name = 'parent_id';

   select column_name from information_schema.columns
   where table_name = 'tale_chunk_uploads' order by ordinal_position;
   ```
   You must see `parent_id` and the 12 `tale_chunk_uploads` columns.
4. Existing folders keep working: their `parent_id` is `NULL` (top level).

> If the migration has not been applied, the backend still works — chunk session metadata
> falls back to `server/data/store.json` (with a warning in the log). Apply the migration
> anyway so metadata survives Railway redeploys.

---

## 2. Railway environment variables

Backend-only (never in Vite/`VITE_` variables, never in the frontend bundle):

| Variable | Required | Notes |
| --- | --- | --- |
| `SUPABASE_URL` | yes | `https://<ref>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | yes | service role, bypasses RLS — keep secret |
| `TELEGRAM_API_ID` | for live Telegram | from my.telegram.org |
| `TELEGRAM_API_HASH` | for live Telegram | |
| `SESSION_ENCRYPTION_KEY` | yes for auth | 64 hex chars: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `LIVE_OTP_ENABLED` | production | `true` in production; `false` keeps demo login |
| `ADMIN_PHONE` | for admin | your admin phone number |
| `ADMIN_PASSCODE` | for admin | admin panel is disabled without it |
| `NODE_ENV` | yes | `production` |
| `PORT` | Railway sets it | the server binds `0.0.0.0` |

`TALECLOUD_DATA_DIR` is **required on Railway when using local disk-backed sessions, chunk uploads, or file copies**. Tests may set it to a temporary directory.

---

## 3. Storage / disk on Railway

Chunk files are written to `server/data/chunk-uploads/<uploadId>/` and finished files to
`server/data/uploads/`. On Railway:

* Attach a Railway **Volume** to the backend service with mount path `/data`, then set the backend variable `TALECLOUD_DATA_DIR=/data/talecloud`. Railway creates the nested directory as needed.
  Without the Volume, a redeploy/restart can wipe local sessions, chunk bytes, and local copies; this is the direct cause of `Missing chunk(s)` after a restart.
* Keep this backend at **one replica** when using a single Railway Volume. A Railway Volume is not shared across multiple replicas; requests split across replicas can see different chunk directories and produce `Missing chunk(s)`.
* After deploy, check `/api/storage/status`: `dataRoot.persistent` must be `true`, and `dataRoot.railwayVolumeRequired` must be `false`. Also confirm the Railway Volume is actually mounted at `/data`; setting the variable alone does not create persistent storage.
* Abandoned chunk folders are cleaned up after **48 hours** automatically (hourly job).
* Each chunk request ≤ 33 MB; each file ≤ 2 GB (Telegram limit).

---

## 4. Deploy

```bash
git push origin arena/e9497c34-talecloud     # already pushed by the agent
```
If you deploy from `main`, merge the branch first. Railway build command: `npm ci && npm run build`;
start command: `npm start`.

---

## 5. Post-deploy verification checklist

Sign in with your own Telegram account (real OTP) and run through:

**Toolbar**
- [ ] Six identical circular buttons, no labels, hover tooltip on desktop.
- [ ] Button 1 toggles grid ⇄ list and remembers the choice after reload.
- [ ] Button 2 refreshes (spins). Button 3 opens the quick-actions menu.
- [ ] Button 4 opens New folder. Button 5 opens the **folder** picker.
- [ ] Button 6 opens the **file** picker.

**Sidebar / bottom-right**
- [ ] No "Upload Folder" in the sidebar or the mobile drawer.
- [ ] Profile name still at the bottom of the sidebar.
- [ ] No floating "Folder update" element anywhere.

**Folders**
- [ ] Create a folder with a colour; reload — it persists.
- [ ] Open it, create a sub-folder inside it; the breadcrumb shows `Cloud / Parent / Child`.
- [ ] Folder card shows `N folders · M files`; empty folder shows "Empty folder".
- [ ] Three-dot menu → Rename (duplicate sibling name is refused with a clear message).
- [ ] Three-dot menu → Folder colour (hex saved through the API).
- [ ] Three-dot menu → Move; the dialog never offers the folder itself or its descendants.
- [ ] Try moving a folder into its own sub-folder via the API — it returns HTTP 400.

**Uploads**
- [ ] Upload a file → progress panel shows MB/s and ETA.
- [ ] Upload a folder → nested folders are created and files land inside them.
- [ ] Drag files onto a folder card → they upload into that folder.
- [ ] During a large upload press **Pause all**, then **Resume all** → continues from the last
     8 MB chunk (log shows no re-send of earlier chunks).
- [ ] Break the connection mid-upload → the chunk retries up to 3 times, then the file shows
      "Failed" with a Retry button.
- [ ] Refresh the page mid-upload → "Unfinished uploads" banner appears → Continue uploads →
      re-select the file → it resumes instead of restarting.
- [ ] Cancel a queued file → the server chunk folder is removed.
- [ ] Download the uploaded file and compare its checksum with the original (must be identical).

**Search / views**
- [ ] Search a file that lives deep in nested folders → it appears with its location chip.
- [ ] Click the location chip → that folder opens.
- [ ] Search a folder name → it appears with its parent path.
- [ ] Grid/List, sort by Newest/Oldest/Name/Size/Type, Select all, bulk Download, bulk Trash.

**Regression**
- [ ] Photos, People, Starred, Vault, Recent, Shared, Trash, Settings, Admin Panel all open.
- [ ] Star / tag / trash / restore / permanent delete still work.
- [ ] Telegram sync still imports messages that exist only in Telegram.

---

## 6. Railway logs to inspect

```
[Tale API] Listening on http://0.0.0.0:<port> (DB: supabase)
```

Warnings you may see and what they mean:

| Log line | Meaning | Action |
| --- | --- | --- |
| `chunk upload metadata (Supabase) could not be saved, using local file` | `tale_chunk_uploads` missing | run the migration |
| `[Telegram sendFile fallback to local]` | Telegram session/API not usable | check `TELEGRAM_API_ID/HASH`, sign in again |
| `Supabase folder insert failed` | schema/permissions | run `SUPABASE-SETUP.md` checks |
| `[Tale API] Folder creation failed` | DB error | read the `details` field in the API response |

---

## 7. Rollback

1. Redeploy the previous Railway deployment (Deployments → ⋯ → Redeploy).
2. The migration is additive: leaving `parent_id` and `tale_chunk_uploads` in place is safe for
   the old code (it ignores unknown columns/tables). No destructive rollback is needed.

---

## 8. Known limitations (Step 6)

* Full-folder upload resumes after a page refresh only if you re-select the **same** files
  (browsers do not allow re-reading a folder handle automatically). Individual files resume
  automatically once re-selected because their session id is stored.
* Uploads still pass through the Railway container's temporary disk before Telegram; very large
  files need enough volume space.
* Telegram-side upload progress is not exposed by the library; the "Saving to Telegram" state is
  a processing indicator, not a byte counter — the panel says so.
