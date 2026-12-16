# Step 17 — Merge readiness: two security holes fixed first

**Date:** 2026-12-09
**Result:** branch is mergeable with `main` (no conflicts); two exploitable
defects found and fixed before merging.

---

## What this step was meant to be

Merge the branch to `main`. The merge itself is clean — `main` moved ahead by a
single merge commit with no file changes, and a dry run produced zero conflicts.

Merge is the wrong thing to do first with known holes in the tree, though. An
audit before promoting to the main branch found two, both exploitable, both
invisible from the UI.

---

## Hole 1 — CSRF: the app trusted any site

The session cookie is `httpOnly` + `SameSite=Strict`, which already stops the
textbook attack. Two gaps remained:

- **SameSite is a browser hint.** Safari before 13 and some embedded webviews
  ignore it.
- **Multipart uploads bypass `express.json`.** A cross-origin HTML form could
  reach `/api/cloud/upload` with the cookie attached.

There was **no Origin check anywhere** in 79 routes.

### The fix

One middleware, before every route:

- State-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) must carry an
  `Origin` — or, failing that, a `Referer` — matching the request's own host.
- A request with **neither** header is allowed. It did not come from a browser
  page, so it has no cookie to abuse. Blocking `curl` would break real clients
  for no security gain.
- `ALLOWED_ORIGINS` covers reverse proxies, where the public URL differs from
  `Host`.
- The rejection says what happened but never echoes the allowed list — that is a
  configuration hint an attacker does not need.

**Deliberately not a token.** A CSRF token needs somewhere to live, and the
cookie is the thing being protected. Origin checking needs no state at all.

11 tests cover it, including the sibling-subdomain case that `SameSite` alone
does not stop.

---

## Hole 2 — a published key signed vault tokens

```js
// before
const VAULT_SECRET_KEY = () => SESSION_ENCRYPTION_KEY || 'tale-vault-dev-only-secret-change-me';
const shareAccessSecret = () => process.env.SESSION_ENCRYPTION_KEY || 'talecloud-share-access-fallback';
```

With `SESSION_ENCRYPTION_KEY` unset — the default for anyone who copies
`.env.example` and misses the line — **every deployment signed vault and share
tokens with a constant written in this repository.** Anyone who read the source
could mint a valid vault token for any user id and read their private files. The
vault's whole promise is that the PIN is enforced on the server *and* the
database; this made it decorative.

### The fix

- `NODE_ENV=production` with no key now **throws** instead of signing.
- The throw is caught at the vault gate and answered as **503
  `VAULT_SECRET_MISSING`** with the setting to add — a configuration error, not a
  500 that looks like a code defect.
- Development keeps the constant, so local runs stay reproducible. It is renamed
  `DEV_VAULT_SECRET` / `DEV_SHARE_SECRET` so a future reader cannot mistake it
  for a real secret.
- Every one of the 6 vault entry points is guarded, including the central
  `requireVaultUnlock` gate and the upload-path `guardVaultWrite`.

Tests assert the source refuses the fallback in production, that every
`verifyVaultToken` call is preceded by a guard, and that the response is 503 with
an actionable code.

---

## Merge readiness

| Check | Result |
|---|---|
| `main` moved ahead by | 1 commit (`c578ac0`), **no file changes** |
| `git merge origin/main` dry run | clean, **0 conflicts** |
| Routes present | 79 |
| Feature endpoints | 9 / 9 (schema, storage, integrity, mirror, admin ×2, vault, shares, chat) |
| Backend tests | **328 / 328** |
| Client tests | **204 / 204** |
| Build | 3.99s |

---

## Honest limits

- **Origin checking is not a substitute for a CSRF token in every architecture.**
  It is the right tool here because the app has no cross-origin client and no
  cookies shared with siblings. A deployment that later adds a second front end
  on another origin must list it in `ALLOWED_ORIGINS` or its writes will 403.
- **No penetration test.** These are targeted fixes for two specific classes,
  verified by 17 new tests. A broader review has not been done.
- **The merge commit itself is not pushed in this step.** The branch is ready;
  the merge is a separate, explicit action.

---

## Files

```
server/index.js                  origin middleware; vault/share secrets fail closed
.env.example                     documents the requirement and ALLOWED_ORIGINS
tests/backend/csrf.test.js       new — 11 tests
tests/backend/secret-fallbacks.test.js  new — 6 tests
```
