# TaleCloud — Step 13: File integrity + login throttling

**Date:** 2026-12-09
**Branch:** `arena/e9497c34-talecloud`
**Baseline:** `8d93d5d` — backend 203/203, client 186/186

After Steps 1–12 the roadmap had no more defined items, so I audited the codebase
for real gaps rather than inventing features. Two were found and fixed.

---

## Gap 1 — nothing ever verified a stored file

### The problem

TaleCloud keeps a local copy of every upload and can recover it from Telegram.
But once a file was stored, **nothing ever checked whether it was still that
file**:

- Size was recorded, but a same-size corruption (rather exact in a text file, or
  a partially overwritten block) passed unnoticed.
- A lost local copy was invisible until a download failed.
- There was no way to say "this file is damaged" — only to discover it by accident.

### What was added

**The digest is now recorded at upload.** `deliverUploads` hashes the bytes it
actually stored and saves it on the file row (`sha256` in `tale_files`). This
covers both multipart and chunked paths, since both funnel through there.

**`GET /api/cloud/integrity`** compares every file against its record and returns
a per-file state:

| State | Meaning |
|---|---|
| `verified` | size **and** SHA-256 match the upload record |
| `size-verified` | size matches but no digest was recorded (pre-Step-13 rows) — the report says the content *cannot be proven* rather than claiming health |
| `telegram-only` | no local copy was retained by design |
| `missing-local` | the local copy is gone |
| `size-mismatch` | on-disk size differs from the recorded size |
| `checksum-mismatch` | same size, different bytes |

**`POST /api/cloud/files/:id/repair`** re-fetches the bytes from Telegram. It
refuses in two cases:
- no copy is available anywhere → `409 NO_SOURCE`
- Telegram returns bytes that do not match the recorded digest →
  `409 SOURCE_MISMATCH` (it will not overwrite a file with unproven bytes)

It never invents content, and a failed repair leaves the file still flagged.

**The digest is write-once.** `updateCloudFile` accepts a digest only when the
file has none. Otherwise a forged digest could legitimise a corrupted file — the
test for this failed on the first attempt, which is exactly why the rule exists.

### Why this is honest rather than reassuring

The most important property is that the report **does not overstate what it
knows**. A file with no recorded digest is `size-verified`, not `verified`, and
its detail line says the content cannot be proven. A file that failed repair
stays a problem. Six client tests and fifteen backend tests pin this, including
one that asserts a failed check never renders "all good".

### Live proof

Damaged files by hand against a running server:

```
1) healthy file ......................... verified, digest matches
2) SAME-SIZE corruption ................. checksum-mismatch  ← size alone would miss this
3) truncation ........................... size-mismatch
4) deleted local copy ................... missing-local
5) repair with no source ................ 409, file still NOT verified
6) forged digest ........................ refused, file still flagged
                                    RESULT 14 passed, 0 failed
```

---

## Gap 2 — the user login had no rate limit

Step 12 hardened the **admin** login. `/api/auth/send-code` and
`/api/auth/verify-code` had no protection at all, so an attacker could hammer
them — burning Telegram's own flood limits on the real user's behalf and probing
verification codes.

### What was added

A per-phone-number counter (`LOGIN_MAX_FAILURES`, `LOGIN_LOCKOUT_MS`), keyed by
the normalised number so one target cannot be attacked from many sessions, while
other users stay unaffected. A success clears the counter.

**A real ordering bug was found here.** The throttle was initially placed after
`isConfigured()`, which meant an unconfigured deployment never counted any
attempt — the protection silently did nothing in exactly the deployments that
need it most. Throttling now runs first, and a refused request is still an
attempt.

---

## Tests

| Suite | Baseline | Now | Added |
|---|---|---|---|
| Backend | 203 | **224** | 21 |
| Client | 186 | **192** | 6 |
| **Total** | **389** | **416** | **27** |

New files:
- `tests/backend/integrity.test.js` — 15 tests
- `tests/backend/login-throttle.test.js` — 6 tests
- `tests/client/integrity.test.jsx` — 6 tests

All 389 earlier tests still pass.

## UI

The Insights page gained a **File integrity** panel: it explains the feature
before running, checks on demand (not on every page load — reading every file is
expensive), lists each damaged file with the reason, and offers a repair button
that re-checks afterwards.

## Migration

`supabase/migrations/20261209_step13_file_integrity.sql` — adds `sha256` to
`tale_files` plus a partial index.

**Nothing is backfilled.** Inventing a digest after the fact would prove nothing;
those rows honestly report as `size-verified`.

## What is still not done (stated plainly)

- **No PWA / offline mode.** There is no service worker or web manifest, so the
  app cannot be installed or opened offline. This was never on the roadmap.
- **Upload progress lives in memory.** A server restart loses in-flight progress
  reporting; the resumable chunk sessions themselves survive on disk.
- **The face-recognition scan needs a Python model installed.** Without it the
  endpoint returns `503` with the real reason rather than empty results.
- **Four earlier migrations remain unrun** in Supabase (Steps 7, 8, 9, 2) plus
  this one.
