# Step 16 — Supabase Storage as a second destination

**Date:** 2026-12-09
**Result:** a file can live in two places; a read survives losing either one.

---

## The problem this solves

Every file lived in exactly one place: a Telegram message, plus whatever
happened to still be on the server's disk. Three consequences:

- If the Telegram session expires, the file cannot be read at all — even though
  the row says it exists.
- Telegram's per-file and flood limits cap what can be uploaded.
- One copy is one failure away from no copy. For someone's photos, that is the
  whole risk.

Supabase Storage is now a second destination, and the design rule is simple:
**write to more than one provider, read from whichever still has the bytes,
delete only when every copy is confirmed gone.**

---

## Design decisions worth stating

### A read never fails because the cheapest source was empty

Read order is local disk → Supabase → Telegram. A provider that says "not there"
loses its turn; it does not fail the request. The order is by cost: a file read
from disk is free, a Supabase GET is one HTTPS round trip, and Telegram requires
reconnecting a user session.

### A partial write is a real state, not an error

If Telegram accepts and Supabase does not, the upload **still succeeds** — the
file exists and the user can download it. The failure is recorded in
`mirror_error` and shown, because a mirror that silently half-worked is worse
than one that visibly did not.

### A delete refuses rather than removing the last copy

If any provider cannot confirm deletion, the database row is kept. A half-deleted
file that still appears in the list is recoverable; a row deleted from Postgres
is not. This matches the rule the Telegram path already followed.

### Storage keys are `user/file/name`, not `<fileId>`

The user id is the first path segment because Supabase Storage path-scoped
policies match on it. The layout is what makes "grant this user access to
exactly their own objects" possible later without moving anything.

### The bucket is private, with no policies at all

`public: false` — a public bucket serves every object over a URL with no
authentication, so one guessed key exposes someone's files. And there are
deliberately **no policies** on `storage.objects`: with RLS on and no policy,
`anon` and `authenticated` can do nothing — not list, not read, not upload. The
server uses the service-role key and checks ownership first. A policy would be a
second, weaker door.

### The mirror fields are not user-editable

`PATCH /api/cloud/files/:id` now strips `supabaseKey`, `supabaseBucket`,
`mirroredAt`, `mirrorError`, `storageMode` and `sha256`. Without that, a user
could point their own row at another user's object — the ownership check reads
the row, not the key.

---

## Real bugs found while building this

| Bug | How it was caught |
|---|---|
| `../../etc/passwd` survived as `__.._etc_passwd` in a storage key | A test asserted `..` never survives in any position |
| `providersForUpload` read `process.env` instead of the env it was given | Tests could not control configuration at all |
| The upload mirror code was inserted into `deliverUploads()`, which has no `req` | A live HTTP upload returned `req is not defined` |
| The download mock accepted only `/object/authenticated/`, but supabase-js uses `/object/` | The mirror test failed until the mock matched the real API |

That last one is worth naming: a test double that is *stricter* than reality
fails working code, and one that is *looser* passes broken code. This one was
strict in the wrong place, and finding it required reading the actual request
path off the wire.

---

## Verification

### Live database

The real project (`btdbdvwnvhldvcpxlhjh`) was migrated and checked:

| Check | Result |
|---|---|
| Mirror columns on `tale_files` | 4 / 4 |
| Bucket exists | `talecloud-files` |
| Bucket is private | `public = false` |
| Size limit | 50 MB |
| Policies on `storage.objects` | **0** — anon can do nothing |
| Existing data | 10 users, 857 files, 12 folders intact |

### The full loop, against a real HTTP Storage API

The sandbox cannot reach `*.supabase.co` (`ECONNRESET`), and injecting a fake
client across a process boundary is impossible because the server is a child
process. So a local server speaks the real Supabase Storage REST protocol and the
app is pointed at it. Everything above the wire is production code.

**9/9:**

| Check | Result |
|---|---|
| Health probe reports the bucket reachable and private | ✓ |
| Upload is mirrored; the row records the key | ✓ |
| Key is `user/file/name` | ✓ |
| Bytes survive the wire unchanged | ✓ |
| **A file downloads from the mirror after its local copy is deleted** | ✓ |
| Another user is refused (403) | ✓ |
| Every Storage request carries the service key, never anon | ✓ |
| A mirror refusal writes nothing | ✓ |
| The injected key through PATCH is ignored | ✓ |

### Unit tests

`tests/backend/storage-providers.test.js` — **25 tests**: key layout, traversal
rejection, config toggling, per-provider choice, read fall-through, partial
writes, delete refusal, copy map.

`tests/backend/storage-mirror-e2e.test.js` — **7 tests** through the adapter's
injectable transport: byte-exact round trip, MIME preservation, oversized
refusal, same-size corruption detection, clean miss on a missing object,
neighbour-safe delete, and read ordering.

### Suites

| Suite | Before | Now |
|---|---|---|
| Backend | 255 | **311 / 311** |
| Client | 204 | **204 / 204** |
| Total | 459 | **515 / 515** |

Build: 3.85s.

---

## Honest limits

- **No live round trip against supabase.co.** The sandbox resets the connection.
  The bucket's *configuration* was verified through the Supabase connector; the
  *protocol* was verified against a local server speaking the same REST API.
  A real upload needs one run on a machine with internet access.
- **Old files are not back-filled.** The 857 existing files have no Supabase
  copy; `POST /api/cloud/files/:id/mirror` repairs them one at a time, on demand.
- **No background mirroring.** A mirror happens during upload or when asked. A
  queue that retries later is how you get duplicates and mystery bills, so it is
  deliberately absent.
- **`describeCopies` reports configuration, not reality.** It says a provider is
  `configured`; it does not prove the object is still in the bucket. Proving that
  costs a network round trip per file, which belongs in the integrity scan, not
  in a list render.

---

## Files

```
server/storage/providers.js        new — adapters, key building, config
server/storage/router.js           new — read/write/delete across providers
server/index.js                    mirror on upload, Supabase-first download,
                                   /api/storage/status, /copies, /mirror, /admin/storage,
                                   PATCH guard
server/store.js                    4 new columns, verifyCloudSchema storage check
supabase/migrations/20261209_step16_supabase_storage.sql  new
supabase/SETUP-ALL.sql             section 9 + bucket + no-policy note
.env.example                       SUPABASE_STORAGE_BUCKET / _ENABLED
tests/backend/storage-providers.test.js     25 tests
tests/backend/storage-mirror-e2e.test.js     7 tests
tests/backend/storage-live-loop.test.js      9 tests, real HTTP
```
