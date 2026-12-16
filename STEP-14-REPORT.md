# Step 14 — Supabase schema: verified against the live database

**Date:** 2026-12-09
**Project:** `Tale Cloud` (`btdbdvwnvhldvcpxlhjh`, ap-northeast-1)
**Result:** all 14 required columns and 11 tables present; 857 files and 10 users untouched.

---

## What this step was for

The repo shipped eight migration files plus `schema.sql`, and nothing told you
whether you had run them. A missed migration did not fail at setup — it failed
later, mid-upload or mid-restore, as a generic error. Step 14 closes that gap two
ways: one ordered setup file, and a readiness endpoint that reports the truth.

---

## Changes

### 1. `supabase/SETUP-ALL.sql` — one file, 22.9 KB, 88 statements

Runs the base schema first, then every migration in dependency order, then a
lockdown section. No `DO` blocks and no `$$` quoting, so any SQL client can run
it, including the Supabase dashboard editor and the Management API.

Verified on the live project twice in a row: the second run changed nothing,
which is the definition of idempotent.

### 2. `GET /api/cloud/schema-status` — per-feature readiness

```json
{
  "ok": true,
  "mode": "supabase",
  "ready": false,
  "canVerify": true,
  "message": "2 item(s) need attention before those features will work in Supabase.",
  "features": {
    "files": true, "folders": true, "largeUploads": true, "vault": false,
    "recycleBin": true, "sharing": true, "integrity": true
  },
  "broken": [{ "label": "tale_vaults", "detail": "…", "fix": "Run supabase/SETUP-ALL.sql" }]
}
```

`GET /api/admin/schema` returns every individual check with which migration fixes it.

### 3. Three real bugs found and fixed

| Bug | Why it mattered |
|---|---|
| `tale_activity` was indexed in the vault migration, but the app writes `tale_activity_logs` | The migration would abort on a table that never existed |
| The verifier probed `tale_vaults.secret_hash` | There is no such column. A healthy vault reported as broken |
| The status route read old check ids (`feature:vault`, `column:trashed_at`) | Every feature showed `false` even on a correct database |

### 4. A security hole in the live database

Supabase grants `TRUNCATE`, `TRIGGER` and `REFERENCES` on new tables to `anon`.
**`TRUNCATE` is not filtered by row level security.** The live project had this on
`tale_vaults` and `tale_shares`, so a leaked anon key could have emptied the vault
table while RLS was enabled and looked correct.

Fixed, and the fix is now in `SETUP-ALL.sql` so new projects start clean.
Confirmed: `anon` holds **0** dangerous privileges on any `tale_*` table.

---

## Live verification

Every claim above was checked against the real project, not a mock.

| Check | Result |
|---|---|
| Tables present | **11 / 11** |
| Required columns | **14 / 14** |
| `SETUP-ALL.sql` run twice | 2nd run no-op (idempotent) |
| `anon` dangerous privileges | **0** |
| RLS enabled | 11 / 11 tables |
| Data preserved | 10 users, 857 files, 12 folders, 1101 logs |

---

## Tests

| Suite | Before | Now |
|---|---|---|
| Backend | 224 | **237 / 237** |
| Client | 192 | **192 / 192** |
| Total | 416 | **429 / 429** |

New: `tests/backend/schema-status.test.js` (13 tests) covers authentication on
both routes, honest local-mode reporting, the vault column set, the setup file's
ordering and table coverage, orphan-table detection, balanced quoting, and
idempotency by construction.

---

## Honest limits

- **No live end-to-end HTTP test.** This sandbox has no `SUPABASE_SERVICE_ROLE_KEY`,
  so the server could not be pointed at the real project. The database state was
  verified directly through the Supabase connector; the endpoint behaviour is
  covered by 13 tests against a local store.
- **`sha256` is empty for the existing 857 files.** They report as
  `size-verified`, not `verified`. Nothing is backfilled, because a digest
  invented after upload proves nothing. New uploads get one automatically.
- **pg-mem cannot parse** `deferrable`, RLS, policies or `grant`. Those
  statements are recorded as skips, not failures — they are valid PostgreSQL.

---

## Files

```
supabase/SETUP-ALL.sql                      new — run this one file
server/store.js                             verifyCloudSchema() rewritten
server/index.js                             /api/cloud/schema-status rewritten
supabase/migrations/...step7_private_vault  tale_activity -> tale_activity_logs
tests/backend/schema-status.test.js         new — 13 tests
tests/backend/migration.test.js             pg-mem DEFERRABLE skip documented
```
