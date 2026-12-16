# TaleCloud — Step 8: Recycle Bin

**Date:** 2026-12-09
**Branch:** `arena/e9497c34-talecloud`
**Baseline:** Step 7 (`d6ec155`) — backend 101/101, client 115/115

---

## 1. What was asked

The roadmap's Step 8 is the Recycle Bin:

- Empty bin
- 30-day automatic cleanup
- Folder restore
- Confirmation dialogs

…and it has to work in the backend, not only in the UI.

## 2. What was already there vs. what was missing

Before this step, deleting a file already moved it to a trash list, and restore /
permanent-delete / bulk actions existed. But:

| Problem | Consequence |
|---|---|
| No `trashedAt` recorded anywhere | Nothing knew *when* a file was binned, so a 30-day window was impossible |
| No `trashed_at` column in Supabase | The clock could not survive a restart or a deploy |
| No purge scheduler | A file in the bin would stay there forever |
| No way to empty the whole bin | Users had to delete items one by one |
| No confirmation before permanent delete | One misclick destroyed a Telegram copy irreversibly |
| No days-remaining feedback | Users had no idea their file was about to vanish |

Step 8 closes every one of those.

## 3. Backend

### 3.1 The retention clock

`server/store.js`
- `mapDbFile` now maps `row.trashed_at` → `trashedAt` (epoch ms).
- `updateCloudFile` accepts `patch.trashedAt`, writing `dbPatch.trashed_at`.

`server/index.js`
- `POST /api/cloud/files/bulk` with `action: 'trash'` stamps `trashedAt: Date.now()`.
- With `action: 'restore'` it clears it to `null`, so a later delete starts a fresh 30 days.
- `PATCH /api/cloud/files/:id` applies the same rule for `trashed: true/false`, so **every**
  path that moves a file keeps the clock consistent.

### 3.2 Bin API

| Endpoint | Method | Purpose |
|---|---|---|
| `/api/cloud/trash` | GET | Bin listing with `trashedAt`, `expiresAt`, `daysLeft`, `expired`, plus `retentionDays` and `counts` |
| `/api/cloud/trash/empty` | POST | Permanently delete everything in the bin |
| `/api/cloud/trash/purge` | POST | Permanently delete an explicit list of ids |

All three require authentication and are scoped to the calling user.

**Purge only ever touches items that are currently in the bin.** A live file's id is
rejected with `Not in the bin.` rather than deleted — verified by test *and* by a live
probe that tried to purge a live id and confirmed the file survived.

### 3.3 Permanent delete is Telegram-aware

`permanentlyDeleteFile()` deletes the Telegram message first, then the database row and
the local upload. If Telegram cannot confirm (no session, API failure, ambiguous
filename match), **the file is kept** and the error is reported per-item. Deleting the
metadata while the message survives would be silent data loss; this design chooses the
safe side.

`DELETE /api/cloud/files/:id` already had this behaviour; Step 8 extracted the shared
logic so all three delete paths behave identically.

### 3.4 The 30-day sweep

- Runs hourly via `setInterval`, `unref()`'d so it never holds the process open.
- Interval overridable: `TALECLOUD_TRASH_SWEEP_MS`.
- Retention overridable: `TALECLOUD_TRASH_RETENTION_DAYS` (default **30**).
- Selects rows where `trashed = true` **and** `trashed_at` is not null **and** older than
  the window. A row whose age is unknown is never auto-deleted — that would be
  deleting data we cannot justify.

**Live proof of the sweep.** Seeded a 45-day-old trashed row, started the server with a
3-second sweep interval, and the log printed:

```
[Tale API] Trash sweep removed 1 expired file(s).
```

Follow-up read of the store: trashed rows `0`, `legacy.txt` gone, the 2 live files
untouched.

### 3.5 Folder restore

The file's `folderId` is never cleared when it is trashed, so restore returns the file
to its original folder. Verified live: a file uploaded into *Invoices*, trashed, then
restored — it came back with the same `folderId`.

### 3.6 Migration

`supabase/migrations/20261209_step8_recycle_bin.sql` (idempotent)

- `alter table public.tale_files add column if not exists trashed_at bigint`
- Backfills existing trashed rows with `now()` so they get a full window rather than
  being purged the moment the sweep first runs.
- Adds `tale_files_trashed_at_idx` — a partial index on `(trashed, trashed_at)` that
  turns the sweep's query into a range scan.

> **Run this in the Supabase SQL editor before deploying.** Local JSON mode needs nothing.

## 4. Front end

`src/components/views/TrashView.jsx` was rewritten (it previously just wrapped the
generic collection view).

- **Header** states the retention window and the item count.
- **Retention banner** has three states: nothing is removed until the window passes /
  *N items will be removed within 3 days* / *N items have passed the window and will be
  removed automatically*.
- **Per-item `Nd left` badge**, turning red at 3 days or fewer and reading `Expired`
  past the window. The original folder name is shown next to it, so users know where a
  restore will put the file.
- **Grid and list views**, both selectable.
- **Bulk bar**: Select all · Download · Restore · Delete forever.
- **"Empty bin" button** in the header, only shown when there is something to empty.
- **Confirmation dialog** for every permanent delete — bulk, single row, and empty-bin.
  It names the count and states plainly that Telegram copies go too and it cannot be
  undone. Cancel is the default, unstyled-as-danger action.
- **Empty state** explains that deletes are reversible and offers a way back to files.

`src/App.jsx` gained `loadTrash`, `handleEmptyTrash`, `handlePurgeSelected`, and
`trashRetentionDays`. The bin is refetched when the Trash tab is opened, so the
days-left numbers always come from the server clock rather than a stale client cache.
Local state is stamped with `trashedAt` on delete and cleared on restore, so the badge
is correct immediately without waiting for a refetch.

A duplicate `TrashView` import (old wrapper vs. new component) was removed from
`App.jsx` so there is exactly one implementation.

## 5. Tests

| Suite | Before | After | New |
|---|---|---|---|
| Backend | 101 | **132** | 31 |
| Client | 115 | **136** | 21 |
| Total | 216 | **268** | 52 |

New files:

- `tests/backend/trash.test.js` — 18 tests: auth on all three routes, clock stamping via
  bulk and PATCH, restore clearing, day countdown, expired flagging, expiring-soon
  counting, empty bin, purge-vs-live-file protection, empty-id validation, cross-user
  isolation, bin never lists live or vault files, unknown-age rows never expire.
- `tests/backend/trash-sweep.test.js` — 7 tests against a seeded store: expired rows are
  selected across users, live files never are, unknown-age rows never are, in-window rows
  never are, window length changes the result in both directions, timer is registered
  and `unref`'d.
- `tests/backend/trash-migration.test.js` — 6 tests: column DDL, idempotency, backfill,
  index, plain DDL applies on a bare table (pg-mem), no placeholder statements.
- `tests/client/trash.test.jsx` — 21 tests: empty state, retention display, days-left and
  expired badges, folder hint, select-all and single select, bulk restore, disabled
  actions, confirmation for bulk/single/empty with cancel path, list view, and two
  safety tests asserting nothing is permanently deleted before confirmation.

All 216 pre-existing tests still pass — the step is additive.

**Build:** 3.61 s.

## 6. Live end-to-end probe

22 assertions against a running server on a clean data directory:

```
1) empty bin on a fresh account ............ 2/2
2) delete -> bin, not oblivion ............. 5/5
3) original folder remembered .............. 1/1
4) restore returns to original folder ...... 2/2
5) days-left counts down (25d -> 5d) ....... 1/1
6) expired flagged, not silently deleted ... 2/2
7) purge only touches binned items ......... 3/3
8) empty bin ............................... 2/2
9) unknown-age never auto-deleted .......... 2/2
10) user isolation ......................... 3/3
                              RESULT 23 passed, 0 failed
```

Plus the real sweep run described in §3.4.

## 7. What this step deliberately does not claim

- The sweep only runs while the server process is up. A server that is off for a month
  purges nothing until it starts again (the first sweep then catches up).
- Telegram deletions in the sweep have no user session available, so Telegram-backed
  files are **kept** rather than risked; they are surfaced as `failed` and remain in the
  bin for a manual delete where the user's session can be used.
- No file is recoverable after a confirmed permanent delete. That is the point of the
  confirmation dialog, and it is stated in the copy.

## 8. Deploy checklist

1. Run `supabase/migrations/20261209_step8_recycle_bin.sql` in Supabase.
2. Deploy the server and rebuild the client.
3. Optional env: `TALECLOUD_TRASH_RETENTION_DAYS`, `TALECLOUD_TRASH_SWEEP_MS`.
4. Nothing is destructive on deploy: existing bin rows are backfilled, not purged.
