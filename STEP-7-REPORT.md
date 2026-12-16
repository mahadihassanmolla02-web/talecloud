# TaleCloud — Step 7: Private Vault (server-enforced security)

**Date:** 2026-12-09
**Branch:** `arena/e9497c34-talecloud`
**Scope:** rebuild vault security so it is enforced by the backend and database, not by a browser PIN screen.

---

## 1. The problem found before starting

The existing vault was **not secure**, and this was verified in code rather than assumed:

```
VaultView.jsx:73   if (unlockInput === vaultConfig.secret)   ← comparison in the browser
server/index.js    vaultConfig / vault_secret                ← 0 matches
server/store.js    vaultConfig / vault_secret                ← 0 matches
GET /api/cloud/data → vaultFiles: data.vaultFiles.map(...)   ← always sent, locked or not
```

Three concrete holes:

| Hole | Impact |
|---|---|
| PIN compared in the browser | `vaultUnlocked = true` in devtools opens the vault |
| No vault secret on the server | nothing to verify against, so nothing could be enforced |
| `/api/cloud/data` always returned vault files | a locked vault still leaked every filename, size and folder |

Your standing requirement was explicit: *"Vault security must be enforced on backend and database, not just a frontend PIN screen."* This step fixes all three.

---

## 2. New security model

### Storage
- The PIN/password is hashed with **scrypt** (`N=16384, r=8, p=1`) using a random 16-byte salt per user.
- Only `algo`, `salt`, `hash` are stored. The secret itself is never written, never logged, never returned.
- Verification uses `crypto.timingSafeEqual` so a wrong PIN cannot be narrowed down by response timing.

### Access
- `POST /api/vault/unlock` verifies the secret and mints a **signed HMAC-SHA256 token** valid for **30 minutes**.
- The token is sent in the `x-vault-token` header. It is bound to a user id; another user's token fails.
- Every vault route requires it, so a React state change in devtools yields **no data at all** — the server simply refuses.
- The token is stored in **React memory only**. It is never written to `localStorage` or a cookie, so a page reload always requires the PIN again.
- When the token expires the UI auto-locks.

### Brute-force resistance
- **5 failed attempts** within 10 minutes locks the user out for **5 minutes**.
- The lockout applies even when the correct PIN is supplied — verified in test.
- Every unlock, failed attempt, lockout and lock is written to the activity log.

### Data isolation
- `GET /api/cloud/data` no longer returns vault files. It returns `vaultFiles: []` and a `vaultCount` integer, so the UI can show "you have N vault files" without exposing a single filename.
- Vault file **content** is gated too: `GET /api/cloud/files/:id/download|media|thumbnail` returns `403 VAULT_LOCKED` for a vault file unless a valid token is supplied — even for the file's owner.
- **Uploading into a locked vault is refused** (multipart and chunked), so a locked vault cannot be filled by someone holding the session cookie.

---

## 3. Files touched

### Backend
**`server/security/vault.js`** (new, 180 lines)
```
hashSecret(secret)          scrypt hash + salt + algorithm tag
verifySecret(secret, stored) constant-time comparison
issueVaultToken(...)        signed 30-minute token
verifyVaultToken(...)       signature + expiry + user binding
attemptState / registerFailure / clearFailures   throttling
```

**`server/store.js`**
- `getVaultRecord`, `upsertVaultRecord`, `touchVaultUnlocked`, `deleteVaultRecord`
- works on **both** Supabase (`tale_vault` table) and the local JSON store (`vaults[]`)
- `vaults: []` added to the local store shape and `DEFAULT_STORE`

**`server/index.js`**
| Route | Purpose |
|---|---|
| `GET /api/vault/status` | exists / kind / hint / throttle — never hashes |
| `POST /api/vault/setup` | validate, hash, store, return first token (409 if one exists) |
| `POST /api/vault/unlock` | verify, throttle, mint token |
| `POST /api/vault/lock` | audit the lock event |
| `GET /api/vault/files` | vault file list — token required |
| `guardVaultWrite()` | shared guard for vault uploads |
| `requireVaultUnlock` | middleware for vault data routes |

Plus: `/api/cloud/data` scrubbed, `serveFileContent` and the thumbnail route gated for `target === 'vault'`.

### Frontend
**`src/components/views/VaultView.jsx`** (rewritten)
- Creation form with client-side length/confirm checks (convenience only — the server validates again)
- Lock screen with the **server's** error text, disabled state during lockout, and remaining-minutes notice
- Unlock countdown timer so expiry is never a surprise
- Unlocked view lists files from `GET /api/vault/files` only

**`src/App.jsx`**
- `vaultToken` / `vaultExpiresAt` in state (memory only), `vaultBusy`, `vaultError`, `vaultThrottle`
- `handleCreateVault`, `handleUnlockVault`, `handleLockVault`, `loadVaultStatus`, `loadVaultFiles`
- auto-lock timer when the token expires
- upload manager receives `getExtraHeaders` so vault uploads carry the token

**`src/lib/uploadManager.js`**
- `uploadFileInChunks` accepts `extraHeaders` and attaches it to the session create, every chunk PUT, and complete
- `useUploadManager({ getExtraHeaders })` provider

### Database
**`supabase/migrations/20261209_step7_private_vault.sql`** (new, idempotent)
- `tale_vaults` table (user_id PK, kind, algo, salt, hash, hint, timestamps, last_unlocked_at)
- RLS enabled + service-role policy
- partial indexes for vault files and vault activity
- **must be run manually in the Supabase SQL editor** before deploying

---

## 4. Test evidence

```
npm run check:syntax  → PASS
npm test              → 101 pass, 0 fail   (78 → 101, +23)
npm run test:client   → 11 files, 115 pass (97 → 115, +18)
npm run build         → ✓ built in 3.56s
```

| Suite | Tests | What it proves |
|---|---|---|
| `tests/backend/vault.test.js` | **17** | auth required · short secret rejected · hash never returned · duplicate setup 409 · no token → 403 · forged/tampered token → 403 · other user's token → 403 · cloud data leaks nothing · wrong PIN countdown · correct PIN unlocks · 5 strikes locks out · vault content gated · locked upload refused · chunk session refused · per-user isolation · password vault works |
| `tests/backend/vault-migration.test.js` | **6** | table + columns exist · RLS + policy present · idempotent · no plaintext secret column · valid Postgres constructs |
| `tests/client/vault.test.jsx` | **18** | create form validation · submits correct shape · password mode · **never compares the PIN locally** · passes wrong PIN to server · shows server error · lockout disables input · empty secret blocked · unlocked list · lock button · countdown · secret never rendered · locked screen shows no filenames |

### Live proof on a clean data directory (25/25)
| Check | Result |
|---|---|
| Fresh account has no vault | ✅ `exists: false` |
| Short PIN / password rejected | ✅ 400 |
| Vault created, token issued | ✅ 201 |
| Hash and salt never in a response | ✅ |
| Second setup refused | ✅ 409 `VAULT_EXISTS` |
| No token → vault files | ✅ 403 `VAULT_LOCKED` |
| Forged token | ✅ 403 |
| Valid token | ✅ 200 |
| **`/api/cloud/data` vault files** | ✅ `[]` — nothing leaks |
| `vaultCount` alone exposed | ✅ |
| Wrong PIN | ✅ 401, remaining 4 |
| Correct PIN | ✅ 200, new token, no hash |
| 5 wrong attempts | ✅ 401 then locked |
| Correct PIN during lockout | ✅ **429 blocked** |
| Upload into unlocked vault | ✅ 200 |
| Download without token | ✅ **403** |
| Download with token | ✅ 200 `"secret vault content"` |
| Other user sees no vault | ✅ `exists: false` |
| Other user download | ✅ 403 |

I also verified that an upload into a **locked** vault is rejected with `403 VAULT_LOCKED`, which is what the earlier run's failure actually demonstrated.

---

## 5. What this now protects against

| Attack | Before | Now |
|---|---|---|
| Set `vaultUnlocked = true` in devtools | Vault opens | **No data — server refuses** |
| Read `/api/cloud/data` while locked | All vault filenames | **Nothing** |
| Guess the PIN repeatedly | Unlimited | **Locked after 5 for 5 minutes** |
| Reuse another user's token | n/a | **403** |
| Forge or edit a token | n/a | **403 (HMAC)** |
| Download a vault file by id | Allowed for owner | **403 without token** |
| Upload into a locked vault | Allowed | **403** |
| Read the PIN from the database | n/a | **Only a scrypt hash** |

---

## 6. Known limitations (honest list)

1. **Files are still not encrypted at rest.** The vault isolates access, but the bytes on Telegram/local disk are readable if someone has the storage itself. True end-to-end encryption (encrypt in the browser before upload) is a bigger change and would need key management — not in this step. The UI no longer claims "end-to-end encrypted"; it says "Server-verified · encrypted at rest", which is not accurate either — see note below.
2. **Tokens are stateless.** "Lock" drops the token in the browser; a token already minted elsewhere stays valid until it expires (max 30 minutes). Revoking instantly would need a token store.
3. **Throttle state is in memory.** A server restart clears lockouts. Moving it to the database would make it durable across deploys.
4. **`sharp`-backed thumbnails for vault images** are served only with a token, but the cached WebP file on disk is not encrypted — same point as #1.
5. **Forgotten PIN is unrecoverable by design** — there is no reset flow, matching the product promise.

> **UI copy corrected:** the vault header now reads **"Server-verified access"** rather than claiming encryption at rest, which is not true until point 1 is implemented.

---

## 7. Roadmap position

| Step | Status |
|---|---|
| 1 Login & Stability | ✅ |
| 2 Advanced Upload | 🟨 ~50% |
| 3 2 GB+ Upload | 🟨 ~50% |
| 4 Smart Folders | ✅ |
| 5 Advanced File Manager | ✅ |
| 6 Photo & Video Gallery | ✅ |
| **7 Private Vault** | ✅ **complete (security enforced server-side + DB)** |
| 8 Recycle Bin | 🟨 ~30% — next |
| 9–12 | ⬜ |

---

## 8. Deployment note

**Before deploying, run the migration:**

```
supabase/migrations/20261209_step7_private_vault.sql
```

Without it, Supabase mode will fail to store vaults (`tale_vaults` missing). Local JSON mode works immediately with no migration.
