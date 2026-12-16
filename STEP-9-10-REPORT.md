# TaleCloud — Step 9 & 10, plus the remainder of Steps 2 and 3

**Date:** 2026-12-09
**Branch:** `arena/e9497c34-talecloud`
**Baseline:** Step 8 (`a386f2b`) — backend 132/132, client 136/136

This delivery finishes everything that was left on the roadmap: the two
half-done steps (2 and 3), and the remaining planned steps 9 and 10.

---

## Part 1 — Step 2: upload integrity (the missing half)

### What was actually broken

Chunked uploads verified **each chunk** with its own SHA-256, and the assembled
size was compared to the declared size. But the file as a whole was never
checked. If a deployment ever wrote a chunk twice, or assembled parts out of
order, the result would be the right *size* and every individual chunk would
still hash correctly — and the corrupted file would be stored as if it were fine.

The roadmap note said "large-file verification pending". That was the gap.

### What now happens

1. The client computes a **whole-file SHA-256** before opening the session and
   sends it with the session request.
2. The server stores it on the session (including across resumes).
3. At completion, the assembled file is hashed **streaming** — 4 MB blocks — and
   compared against the declared digest.
4. On mismatch: `422 CHECKSUM_MISMATCH`, the assembled file and chunk directory
   are deleted, **nothing enters the cloud**, and the response carries both
   digests so the client can report exactly what happened.

### Why this is memory-safe at 2 GB

| Concern | How it is handled |
|---|---|
| Assembling | `assembleChunks` reads one chunk at a time and writes it before reading the next — never `Promise.all` |
| Hashing | `hashAssembledFile` uses `fs.readSync` in 4 MB blocks |
| Uploading | The client sends 8 MB slices; the digest is computed from one buffer at a time |

Verified live: **120 MB in 480 chunks uploaded, assembled and stored as exactly
125,829,120 bytes** in 2.1 s, with the test client holding only one chunk.
Two regression tests read the source and fail if anyone reintroduces buffering.

### Step 3 (2 GB+ upload)

The ceiling is now explicit and honest: files above 2 GB are refused with
`413` and a clear message naming Telegram's limit, rather than failing
mid-upload. A regression test pins that behaviour.

**What this does NOT claim:** I did not push a literal 2 GB file through this
sandbox (no storage budget, and Telegram delivery needs live credentials). The
pipeline is proven at 120 MB with the identical code path, and the 2 GB limit is
enforced and tested at the API boundary.

---

## Part 2 — Step 9: Sharing & access control

### The bug this fixes

The Share button set a cosmetic `shared: true` flag and copied
`https://tale.cloud/s/<id>/<name>` to the clipboard. **No server route ever
answered that URL** — every link the app produced was dead, and there was no
way to revoke anything because there was nothing to revoke.

### The model

A share is a **capability**: a 192-bit random token stored on the server. It is
never derived from a file id, so guessing an id gets you nothing.

| Endpoint | Method | Who | Purpose |
|---|---|---|---|
| `/api/cloud/files/:id/share` | POST | owner | Create a link (expiry, download cap, password) |
| `/api/cloud/files/:id/shares` | GET | owner | Links for one file |
| `/api/cloud/shares` | GET | owner | All my links + counts |
| `/api/cloud/shares/:token` | DELETE | owner | Revoke immediately |
| `/api/public/shares/:token` | GET | anyone | Thumb-safe metadata |
| `/api/public/shares/:token/unlock` | POST | anyone | Exchange the password for a scoped token |
| `/api/public/shares/:token/download` | GET | anyone | The file, counted against the cap |

**Rules enforced server-side:**

- Only the owner can create, list or revoke. A non-owner gets `404`, not `403` —
  a probing user cannot learn whether a file exists.
- Password-protected links need a **scoped access token** (HMAC, 1 hour) bound to
  the share's current password hash, so changing the password invalidates every
  token issued before it.
- One link's access token cannot unlock another link (verified by test).
- Every download is counted; when the cap is reached the link dies rather than
  staying open.
- Trashing a file kills its links immediately; permanently deleting it removes
  the share rows entirely.
- The public metadata response never includes owner id, file id or local path.

### Front end

- `ShareDialog` — expiry presets, download cap, optional password, "allow
  download" off-switch, per-link state (Active / Expired / Revoked / Limit
  reached), copy and revoke.
- `SharedFilePage` — the page `/s/<token>` actually opens. It renders **outside**
  the app shell in `main.jsx`, because a visitor has no account. Password form,
  download button, view-only notice, and honest error states.
- The Shared tab now lists real server records instead of filtering a local flag.

---

## Part 3 — Step 10: Insights

A page of numbers that are all computed from the user's own rows:

- Storage split into live / vault / bin, with **reclaimable** space called out.
- Composition by category with real percentages and a stacked bar.
- 14-day upload activity.
- Largest files (the actionable ones).
- Security posture: vault status, links with no expiry, links without a password,
  bin items expiring within 3 days.

Where a figure cannot be computed it shows `0` — it never invents a number. If
the endpoint fails, the page shows the error with a retry instead of fake data.

`GET /api/cloud/insights` is authenticated and scoped per user; a second account
sees zeros, which is asserted by test.

---

## Tests

| Suite | Step 8 | Now | Added |
|---|---|---|---|
| Backend | 132 | **181** | 49 |
| Client | 136 | **169** | 33 |
| **Total** | **268** | **350** | 82 |

New files:

- `tests/backend/shares.test.js` — 25 tests
- `tests/backend/insights.test.js` — 13 tests
- `tests/backend/upload-checksum.test.js` — 11 tests
- `tests/client/sharing.test.jsx` — 12 tests
- `tests/client/shared-page.test.jsx` — 9 tests
- `tests/client/insights.test.jsx` — 12 tests

All 268 earlier tests still pass.

## Live probes

| Probe | Result |
|---|---|
| Step 9 sharing | **22/22** — real link resolves, exact bytes downloaded, hash never leaked, wrong password 401, forged token 403, cap stops at the limit, revocation instant, cross-user blocked |
| Step 10 insights | **13/13** — exact byte totals, categories sum to 100 %, reclaimable tracks the bin, security flags fire, 14 buckets, other user sees zeros |
| Large upload | **PASS** — 120 MB / 480 chunks stored as exactly 125,829,120 bytes |

Two real bugs were found and fixed by these probes:

1. `updateShare` dropped `downloadCount` updates when a cap was set, so counts
   froze at 0.
2. Downloads were only counted when a cap existed — the owner's download count
   was always 0 for unlimited links.

## Deploy checklist

Run these in the Supabase SQL editor (all idempotent):

1. `supabase/migrations/20261209_step9_sharing.sql` — creates `tale_shares`
2. `supabase/migrations/20261209_step2_upload_checksum.sql` — adds `client_sha256`

Step 10 needs no migration: Insights reads existing tables.

Without the sharing migration, Supabase mode cannot store links (local JSON mode
works immediately).
