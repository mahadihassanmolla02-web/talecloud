// Vault cryptography for Step 7.
//
// Security model
// --------------
// • The PIN/password is never stored and never sent back to the browser.
// • We keep only a salted hash, using scrypt (memory-hard, in Node core, so no
//   extra native dependency).
// • Unlocking mints a short-lived signed token (HMAC-SHA256). Every vault route
//   requires that token, so flipping a React flag in devtools no longer grants
//   access: the server simply has no data to give without a valid token.
// • Per-user attempt throttling makes brute-forcing a 6-digit PIN impractical.

import crypto from 'node:crypto';

const SCRYPT_KEYLEN = 64;
const SALT_BYTES = 16;

/** scrypt is deliberately slow; keep the parameters at OWASP-recommended levels. */
const SCRYPT_COST = { N: 16384, r: 8, p: 1 };
const MAX_SECRET_LENGTH = 256;

/** Keep persisted scrypt parameters within the parameters this app creates. */
function validScryptRecord(stored) {
  if (!stored || stored.algo !== `scrypt$${SCRYPT_COST.N}$${SCRYPT_COST.r}$${SCRYPT_COST.p}`) return false;
  return /^[a-f0-9]{32}$/i.test(String(stored.salt || ''))
    && /^[a-f0-9]{128}$/i.test(String(stored.hash || ''));
}

export function hashSecret(secret) {
  const value = String(secret);
  if (!value || value.length > MAX_SECRET_LENGTH) throw new Error('Vault secret must be between 1 and 256 characters.');
  const salt = crypto.randomBytes(SALT_BYTES).toString('hex');
  const derived = crypto.scryptSync(value, salt, SCRYPT_KEYLEN, SCRYPT_COST);
  return {
    algo: `scrypt$${SCRYPT_COST.N}$${SCRYPT_COST.r}$${SCRYPT_COST.p}`,
    salt,
    hash: derived.toString('hex'),
  };
}

/** Constant-time comparison so a wrong PIN cannot be narrowed down by timing. */
export function verifySecret(secret, stored) {
  const value = String(secret ?? '');
  if (!value || value.length > MAX_SECRET_LENGTH || !validScryptRecord(stored)) return false;
  try {
    const derived = crypto.scryptSync(value, stored.salt, SCRYPT_KEYLEN, SCRYPT_COST);
    const expected = Buffer.from(stored.hash, 'hex');
    if (expected.length !== derived.length) return false;
    return crypto.timingSafeEqual(expected, derived);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- tokens

export const VAULT_TOKEN_TTL_MS = 30 * 60 * 1000; // 30 minutes

function tokenKey(secretKey) {
  // Derive a stable signing key from the server secret. If the operator rotates
  // SESSION_ENCRYPTION_KEY, all outstanding vault tokens stop working — which is
  // the desired behaviour.
  return crypto.createHash('sha256').update(`tale-vault:${secretKey}`).digest();
}

/**
 * Mint a vault token. Format: base64url(payload).base64url(hmac)
 * The payload is server-readable only; it is signed, not encrypted.
 *
 * scope 'vault' (default) — normal unlock token: reads/writes vault files.
 * scope 'reset'           — minted only after the recovery key verifies;
 *                           authorises a PIN/password change and nothing else.
 * verifyVaultToken enforces the scope, so the two can never be interchanged.
 */
export function issueVaultToken({ userId, secretKey, ttlMs = VAULT_TOKEN_TTL_MS, scope = 'vault' }) {
  const payload = {
    sub: String(userId),
    scope,
    iat: Date.now(),
    exp: Date.now() + ttlMs,
    nonce: crypto.randomBytes(8).toString('hex'),
  };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const mac = crypto.createHmac('sha256', tokenKey(secretKey)).update(body).digest('base64url');
  return { token: `${body}.${mac}`, expiresAt: payload.exp };
}

/** Returns the payload when the token is valid, unexpired, and in scope. */
export function verifyVaultToken(token, { userId, secretKey, scope = 'vault' }) {
  if (!token || typeof token !== 'string' || token.length > 2048) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, mac] = parts;

  const expected = crypto.createHmac('sha256', tokenKey(secretKey)).update(body).digest('base64url');
  const given = Buffer.from(mac);
  const want = Buffer.from(expected);
  if (given.length !== want.length) return null;
  if (!crypto.timingSafeEqual(given, want)) return null;

  let payload;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const now = Date.now();
  const issuedAt = Number(payload.iat);
  const expiresAt = Number(payload.exp);
  if (payload.scope !== scope) return null; // a 'reset' token must not open files, and vice versa
  if (String(payload.sub) !== String(userId)) return null;
  if (!Number.isFinite(issuedAt) || !Number.isFinite(expiresAt)) return null;
  if (issuedAt > now + 60_000 || expiresAt <= issuedAt || expiresAt - issuedAt > VAULT_TOKEN_TTL_MS) return null;
  if (now > expiresAt) return null;
  return payload;
}

// ---------------------------------------------------------------- throttling

const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 5 * 60 * 1000;
const WINDOW_MS = 10 * 60 * 1000;

const attempts = new Map(); // userId -> { count, firstAt, lockedUntil }

export function attemptState(userId) {
  const key = String(userId);
  const entry = attempts.get(key);
  if (!entry) return { locked: false, remaining: MAX_ATTEMPTS, retryAfterMs: 0 };
  if (entry.lockedUntil && Date.now() < entry.lockedUntil) {
    return { locked: true, remaining: 0, retryAfterMs: entry.lockedUntil - Date.now() };
  }
  if (Date.now() - entry.firstAt > WINDOW_MS) {
    attempts.delete(key);
    return { locked: false, remaining: MAX_ATTEMPTS, retryAfterMs: 0 };
  }
  return { locked: false, remaining: Math.max(0, MAX_ATTEMPTS - entry.count), retryAfterMs: 0 };
}

export function registerFailure(userId) {
  // Opportunistically prune expired entries so a long-running server does not
  // retain one Map entry forever for every account that once mistyped a PIN.
  if (attempts.size > 1000) {
    const now = Date.now();
    for (const [id, entry] of attempts) {
      if ((!entry.lockedUntil || now >= entry.lockedUntil) && now - entry.firstAt > WINDOW_MS) attempts.delete(id);
    }
  }
  const key = String(userId);
  const now = Date.now();
  const entry = attempts.get(key);

  if (!entry || now - entry.firstAt > WINDOW_MS) {
    attempts.set(key, { count: 1, firstAt: now, lockedUntil: 0 });
    return attemptState(key);
  }

  entry.count += 1;
  if (entry.count >= MAX_ATTEMPTS) {
    entry.lockedUntil = now + LOCKOUT_MS;
  }
  attempts.set(key, entry);
  return attemptState(key);
}

export function clearFailures(userId) {
  attempts.delete(String(userId));
}

/** Test hook — resets all in-memory throttle state. */
export function resetVaultThrottle() {
  attempts.clear();
}

// ------------------------------------------------- E2E key material (Step 21)

/** Recovery-key alphabet — must match the browser's vaultCrypto.js exactly. */
const RECOVERY_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const RECOVERY_LENGTH = 32;

/**
 * Shape-check a client-supplied wrapped-master-key record before storing it.
 * The server can never open these (only the browser derives the KEK), but a
 * malformed blob must fail at setup — not silently brick the vault at unlock.
 * Returns a normalised copy, or null.
 */
export function sanitizeWrapRecord(record, { label = 'key' } = {}) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return null;
  const b64 = (value, maxLen) => (
    typeof value === 'string'
    && value.length > 0
    && value.length <= maxLen
    && /^[A-Za-z0-9+/=]+$/.test(value)
  );
  if (
    record.algo !== 'A256GCM'
    || record.kdf !== 'PBKDF2-SHA256'
    || !(Number(record.iterations) >= 100_000 && Number(record.iterations) <= 2_000_000)
    || !b64(record.salt, 128)
    || !b64(record.iv, 64)
    || !b64(record.wrappedKey, 512)
  ) {
    console.warn(`[Tale Vault] rejected malformed ${label} wrap record.`);
    return null;
  }
  return {
    algo: record.algo,
    kdf: record.kdf,
    iterations: Number(record.iterations),
    salt: record.salt,
    iv: record.iv,
    wrappedKey: record.wrappedKey,
  };
}

/**
 * Normalise a recovery key exactly like the browser does (uppercase, strip
 * separators) so "h7kq 2mzr…" and "H7KQ-2MZR-…" hash identically.
 * Returns null when the shape or alphabet is wrong.
 */
export function normalizeRecoveryKey(input) {
  const raw = String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (raw.length !== RECOVERY_LENGTH) return null;
  return [...raw].every((ch) => RECOVERY_ALPHABET.includes(ch)) ? raw : null;
}

/**
 * Build the key_material payload stored with the vault:
 *   { pinWrap, recoveryWrap, recovery: { algo, salt, hash } }
 * The recovery key is scrypt-hashed with the same parameters as the PIN, so a
 * stolen database yields neither the PIN nor the recovery key. The wraps are
 * opaque blobs only the browser can open (it holds the PIN/recovery KEKs).
 * Returns null if any piece is malformed — callers must reject the setup.
 */
export function buildKeyMaterial({ pinWrap, recoveryWrap, recoveryKey }) {
  const safePin = sanitizeWrapRecord(pinWrap, { label: 'pin' });
  const safeRecovery = sanitizeWrapRecord(recoveryWrap, { label: 'recovery' });
  const normalizedKey = normalizeRecoveryKey(recoveryKey);
  if (!safePin || !safeRecovery || !normalizedKey) return null;
  return {
    pinWrap: safePin,
    recoveryWrap: safeRecovery,
    recovery: hashSecret(normalizedKey),
  };
}
