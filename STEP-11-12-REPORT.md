# TaleCloud — Step 9b (Telegram Chat) & Step 12 (Admin Security)

**Date:** 2026-12-09
**Branch:** `arena/e9497c34-talecloud`
**Baseline:** `96f5ced` — backend 181/181, client 169/169

These were the last two items on the roadmap that had real substance left.

---

## Part 1 — Step 9b: Telegram Chat

### What existed

`withTelegramClient`, `resolveTelegramPeer` and the session plumbing were already
used for uploads, but there was no way to read or send a message. The roadmap's
"Telegram Chat/Channel" had never been started.

### What was added

| Endpoint | Method | Purpose |
|---|---|---|
| `/api/telegram/chats` | GET | Dialogs with name, type, unread count, last-message preview |
| `/api/telegram/chats/:id/messages` | GET | Recent history, oldest first (limit 1–100) |
| `/api/telegram/chats/:id/messages` | POST | Send plain text (max 4096 chars) |

### Design decisions that matter

- **No session, no chat.** A demo account has no Telegram session, so every route
  returns `409 TELEGRAM_UNAVAILABLE` with an explanation. The UI renders an
  explanatory card — never a sample conversation. A fake inbox would be worse
  than an empty one.
- **Validation before connectivity.** A malformed chat id or an empty/oversized
  message returns `400` regardless of the session state, so the client gets an
  actionable error instead of a confusing 409. (This was caught by a test.)
- **Nothing is cached or persisted.** Chat traffic never touches the cloud tables
  and never reaches disk; unlinking an account leaves no conversation residue.
  Two tests read the source to keep it that way.
- **Send is honest.** The UI shows the message optimistically, then **rolls it
  back** if Telegram refuses and restores the draft — it never claims delivery
  that did not happen.

### Honest limitation

The chat routes are verified for authentication, validation, refusal without a
session, and structure — **not** against a live Telegram account. This sandbox has
no Telegram API credentials, so the actual dialog fetch and send are covered by
the same `withTelegramClient` path that handles uploads, but I have not seen a
real conversation round-trip.

---

## Part 2 — Step 12: Admin Security

### Three real holes in the old admin auth

| Hole | Consequence |
|---|---|
| One HMAC token for the whole deployment | Every admin login produced the **same** token |
| No expiry | A leaked token was valid **forever** |
| No rate limiting | Unlimited passcode guesses |

### What replaced it

**Per-login sessions.** Each login mints `sid.timestamp.signature` with 192 bits
of fresh randomness, stored in a session map with an explicit expiry (8 h by
default, `ADMIN_TOKEN_TTL_MS`). A test asserts two logins never produce the same
token — the property the old design violated.

**Revocation.** `POST /api/admin/logout` deletes the session; the token stops
working on the very next request. A background sweep drops expired sessions so
the map cannot grow unbounded.

**Lockout.** Five failures (configurable) lock that address for 15 minutes. The
lockout **overrides a correct passcode**, which is the point — otherwise an
attacker could keep guessing while the legitimate admin slipped through. The
401 body carries `remaining`, and the 429 carries `retryAfterMs`.

**Session visibility.** `GET /api/admin/session` reports the expiry so the panel
can behave before an admin is silently logged out.

**Security posture.** `GET /api/admin/security` returns facts and lists real
configuration gaps: missing/short `ADMIN_PASSCODE`, local-store mode, OTP
disabled. The panel renders these as warnings instead of leaving them for
someone to discover in production.

### Two bugs found while testing

1. **Logout did not clear storage.** The handler cleared React state but left the
   token in `localStorage`/`sessionStorage`, so a page reload silently signed the
   admin back in. Fixed and pinned by a test.
2. **A missing `settings` key crashed the panel.** `setSettingsForm(data.settings)`
   accepted `undefined` and the features section read
   `settingsForm.features.freeFolderLimit`. The section is now guarded.

### UI

A new **Security** section in the admin panel shows token lifetime, active
sessions, failure allowance, lockout window, locked addresses and storage mode,
plus the warning list and a working **Sign out of admin** button.

---

## Tests

| Suite | Baseline | Now | Added |
|---|---|---|---|
| Backend | 181 | **203** | 22 |
| Client | 169 | **186** | 17 |
| **Total** | **350** | **389** | **39** |

New files:

- `tests/backend/telegram-chat.test.js` — 8 tests
- `tests/backend/admin-security.test.js` — 14 tests
- `tests/client/telegram-chat.test.jsx` — 12 tests
- `tests/client/admin-security.test.jsx` — 5 tests

All 350 earlier tests still pass. `tests/backend/helpers.js` now accepts an
`extraEnv` argument so a test server can be started with a real admin passcode.

## Live probe — 19/19

```
1) token is per-login and expiring ....... 3/3   (two logins -> different tokens)
2) token gates the admin routes .......... 3/3   (garbage + forged -> 401)
3) logout revokes INSTANTLY .............. 3/3   (other session unaffected)
4) brute force is stopped ................ 4/4   (correct passcode refused while locked)
5) security posture is honest ............ 4/4
6) telegram chat refuses without session . 2/2
```

## Deploy checklist

No migration is needed for either part — both read existing tables or the
in-process session map.

Optional environment variables:

```
ADMIN_TOKEN_TTL_MS=28800000     # 8 hours
ADMIN_MAX_FAILURES=5
ADMIN_LOCKOUT_MS=900000         # 15 minutes
```

## Roadmap status after this delivery

| Step | Status |
|---|---|
| 1 Login & stability | ✅ |
| 2 Advanced upload (integrity) | ✅ |
| 3 Large upload (2 GB ceiling) | ✅ |
| 4 Smart folders | ✅ |
| 5 Advanced file manager | ✅ |
| 6 Photo & video gallery | ✅ |
| 7 Private vault | ✅ |
| 8 Recycle bin | ✅ |
| 9 Sharing & ACL + Telegram chat | ✅ |
| 10 Insights | ✅ |
| 11 Admin security hardening | ✅ |
| 12 — | no step defined |
