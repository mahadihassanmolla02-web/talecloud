# Step 15 — PWA and offline mode

**Date:** 2026-12-09
**Result:** installable on phone and desktop; opens with no network using a clearly-labelled saved copy.

---

## Why this is more than "add a service worker"

Tale Cloud manages someone's files. A careless cache does real damage:

| If the cache is naive | What the user sees |
|---|---|
| Cache the file list forever | A file deleted on another device still appears. They download a ghost. |
| Cache the vault | The PIN is theatre: the locked view is served from disk. |
| Cache a POST | The server records an upload nobody made this session. |
| Cache a 206 partial response | Video seeking breaks: range requests replay the wrong bytes. |
| Cache share links | A revoked link keeps working from one browser. |

Every rule below exists because of a failure in that table.

---

## What was built

### 1. Installable app

`public/manifest.webmanifest` — standalone display, dark theme (`#0e0e10`) so
the splash screen does not flash white, 192px + 512px + a separate maskable
512px so Android does not crop the icon, and two home-screen shortcuts
(Photos, Starred) that carry `?tab=` and are honoured by `App.jsx`.

Icons are generated from the app's own palette and verified to be real PNGs of
the declared size — a manifest that points at a missing file fails install
silently.

### 2. Service worker with a narrow allow-list

`public/sw.js` — cache-first for the app shell, network-first for exactly one
API path, network-only for everything else.

Cached: the shell (HTML, icons) — 7 URLs, pre-cached on install.
Cached as a snapshot: `GET /api/cloud/data` only, stamped with the time.
Never touched: `/api/auth`, `/api/admin`, `/api/vault`, `/api/public/shares`,
`/s/*`, `/api/cloud/integrity`, `/api/cloud/shares`, any Range request, any
non-GET, any cross-origin request.

### 3. An honest banner

`OfflineBanner` shows nothing while everything works — a permanent "Online"
badge is noise. Offline, it says either *"showing a saved copy from 2 hours
ago"* or, when nothing was saved, *"no saved copy yet"*. The distinction matters:
one user can still read their file names, the other cannot, and they should know
which they are.

### 4. Writes refused before they start

An upload cannot be queued offline: the bytes live on the server, and replaying
it later is how you get duplicates. The guard runs before any byte is read, so
the user gets a reason instead of a spinner that dies at 60%.

### 5. Sign-out wipes the snapshot

A different account must never open to the previous account's cached file list.
`clearCachedUserData()` deletes the data cache from the browser.

---

## A real bug found by the harness

The first version of the service worker **never cached the shell**:

```js
await cache.add(new Request('/'));   // TypeError: Failed to parse URL from /
```

A worker global scope has no document, so a relative URL cannot be resolved.
The `catch` swallowed it, install "succeeded", and offline mode silently did
nothing — the exact failure that looks fine in code review and is discovered by
a user on a train.

Fixed by resolving against `self.location.origin` in all three places. The
harness that caught it is now a permanent test (`tests/backend/sw-behaviour.test.mjs`),
and I verified it still fails when the fix is reverted.

---

## Verification

### Service worker, executed for real

The actual `public/sw.js` is run inside a simulated worker scope with fake Cache
Storage and a controllable `fetch`. **17/17.**

| Check | Result |
|---|---|
| Install pre-caches the shell | 7 URLs |
| Old caches evicted on activate | ✓ |
| POST never intercepted | ✓ |
| vault / auth / admin / shares / integrity / `/s/` bypass | 6/6 |
| Range request bypasses (video seeking) | ✓ |
| Cross-origin untouched | ✓ |
| Live snapshot not stamped; cached copy stamped | ✓ |
| Offline with no snapshot → valid empty shape | ✓ |
| Offline navigation → readable page | ✓ |
| Regression check: reverting the URL fix fails the test | ✓ |

### Live against the production build — 14/14

| Check | Result |
|---|---|
| Every pre-cached shell URL returns 200 | 7/7 |
| `/sw.js` served as JS, `no-store`, root scope | ✓ |
| Manifest served as `manifest+json`, standalone | ✓ |
| Declared icons resolve as PNG | 3/3 |
| Deep link `/files` returns the shell | ✓ |
| Built bundle really registers the worker | ✓ |
| `/s/<token>` still returns the public page shell | ✓ |

### Test suites

| Suite | Before | Now |
|---|---|---|
| Backend | 237 | **255 / 255** |
| Client | 192 | **204 / 204** |
| Total | 429 | **459 / 459** |

Build: **3.88s**.

---

## Honest limits

- **No real-browser test.** Chromium could not be downloaded in this sandbox, so
  the worker was verified by executing it in a simulated scope plus a live HTTP
  probe of the built app. That proves the routing logic and the served files; it
  does not prove install-prompt behaviour in Chrome or iOS Safari. Worth one
  manual check on a phone.
- **The snapshot is the file list only.** File contents still need the network.
  Opening a file offline is not possible, and the banner does not pretend it is.
- **Cache is per-browser.** The snapshot does not sync between devices.
- **`npm run dev` does not register the worker**, on purpose: a dev cache means
  editing a file and seeing the old one. Offline mode is a production-build
  feature.

---

## Files

```
public/manifest.webmanifest        new
public/sw.js                       new — 8.7 KB
public/icons/*.png                 new — 5 sizes, generated
src/lib/offline.js                 new — the single source of connection truth
src/lib/register-sw.js             new — skipped in dev
src/components/OfflineBanner.jsx   new
index.html                         PWA meta
src/main.jsx                       registers the worker
src/App.jsx                        snapshot stamp, tab param, upload guard
server/index.js                    no-cache headers for /sw.js, manifest type
tests/backend/pwa.test.js          new — 18 tests
tests/backend/sw-behaviour.test.mjs new — 1 test, 17 assertions, runs the real worker
tests/client/offline.test.jsx      new — 12 tests
```
