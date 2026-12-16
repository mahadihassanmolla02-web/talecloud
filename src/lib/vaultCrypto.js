/**
 * Client-side end-to-end encryption for the private vault (Telefy-style update).
 *
 * Why this file exists:
 *
 *   Before this update the vault was "private" but not end-to-end encrypted:
 *   the server hashed the PIN with scrypt, yet file bytes travelled and rested
 *   in plaintext (on Railway and mirrored to Telegram). Telefy's headline
 *   promise is the opposite: "Files are encrypted on this phone with AES-256
 *   before upload. Not even Telegram can see them."
 *
 *   This module implements that promise for TaleCloud:
 *
 *     - A random 256-bit **master key (MK)** is generated in the browser and
 *       never sent anywhere in plaintext.
 *     - The MK is wrapped (AES-256-GCM) with a key-encryption-key derived from
 *       the user's PIN/password via PBKDF2-SHA256 (600k iterations) — only the
 *       wrapped blob is stored on the server, so a stolen database yields
 *       nothing without the user's secret.
 *     - A second wrap uses a **32-character recovery key** (shown exactly once,
 *       Telefy-style) so a forgotten PIN can be reset without a back door.
 *     - File bytes are encrypted with the MK (AES-256-GCM) *before* enqueueing
 *       an upload. The server/Telegram only ever see ciphertext.
 *
 * Design notes / constraints:
 *
 *   - Pure WebCrypto (SubtleCrypto) — no dependencies, works in every modern
 *     browser and in Node >= 18 via globalThis.crypto.subtle.
 *   - **Chunked container (TCE2)**: files are encrypted in 4 MB slices, each
 *     with its own random IV, so a 2 GB upload never materialises more than one
 *     chunk of plaintext/ciphertext in memory at a time. The upload manager
 *     already streams 8 MB chunks; this keeps encryption on the same footing.
 *   - The encrypted file keeps its original filename and MIME *type string* on
 *     the server so listings/sort/search still work; the *content* is opaque.
 *     (Metadata visibility is documented in UPDATE-NOTES; encrypting names too
 *     would break every listing feature for marginal gain on a personal vault.)
 *   - All functions are async and fail loudly (throw) — silent partial
 *     encryption would be worse than no encryption.
 */

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Magic bytes at the start of every encrypted container: "TCE2". */
export const E2E_MAGIC = 'TCE2';

/** Container format version. */
export const E2E_VERSION = 1;

/** AES-GCM IV length in bytes (NIST-recommended 96 bits). */
export const IV_BYTES = 12;

/** Master key length: AES-256. */
export const KEY_BYTES = 32;

/** Plaintext bytes per encrypted chunk. 4 MB keeps memory bounded on phones. */
export const E2E_CHUNK_BYTES = 4 * 1024 * 1024;

/** GCM auth tag appended to every chunk's ciphertext. */
const TAG_BYTES = 16;

/**
 * PBKDF2 iteration count for wrapping the master key.
 *
 * 600,000 is OWASP's 2023+ recommendation for PBKDF2-SHA256. It makes a
 * 4–6 digit PIN vastly more expensive to brute force offline from a stolen
 * wrapped-key blob (hours–days per guess on a GPU rig, versus milliseconds
 * without it). Unlock adds ~300–800 ms on a phone — acceptable for a vault.
 */
export const WRAP_ITERATIONS = 600_000;

/** Recovery-key alphabet: unambiguous characters only (no 0/O, 1/l/I). */
const RECOVERY_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** The recovery key is 32 characters, displayed as 8 groups of 4. */
export const RECOVERY_LENGTH = 32;
const RECOVERY_GROUP = 4;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const subtle = () => {
  const s = globalThis.crypto?.subtle;
  if (!s) {
    throw new Error('WebCrypto (crypto.subtle) is unavailable — E2E encryption requires a secure context (https or localhost).');
  }
  return s;
};

/**
 * Cross-realm-safe type checks. `instanceof Uint8Array` fails when the bytes
 * came from another realm (jsdom's vm context in tests, an iframe in a
 * browser), even though the object IS a Uint8Array. Object.prototype.toString
 * and Blob's shape are realm-independent.
 */
const isArrayBytes = (value) => Object.prototype.toString.call(value) === '[object Uint8Array]';
const isBlobLike = (value) => Boolean(
  value
  && typeof value === 'object'
  && typeof value.size === 'number'
  && typeof value.slice === 'function'
  && typeof value.arrayBuffer === 'function'
);

const randomBytes = (n) => {
  const buf = new Uint8Array(n);
  globalThis.crypto.getRandomValues(buf);
  return buf;
};

export function bytesToBase64(bytes) {
  let binary = '';
  const view = isArrayBytes(bytes) ? bytes : new Uint8Array(bytes);
  // Chunked to avoid blowing the argument limit on large arrays.
  const CHUNK = 0x8000;
  for (let i = 0; i < view.length; i += CHUNK) {
    binary += String.fromCharCode(...view.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

export function base64ToBytes(b64) {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

// ---------------------------------------------------------------------------
// Recovery key (Telefy-style 32 characters, shown once)
// ---------------------------------------------------------------------------

/**
 * Generate a 32-character recovery key, formatted as 8 groups of 4 for
 * readable transcription (e.g. "H7KQ-2MZR-…"). Uses the CSPRNG.
 */
export function generateRecoveryKey() {
  const chars = [];
  for (let i = 0; i < RECOVERY_LENGTH; i += 1) {
    chars.push(RECOVERY_ALPHABET[globalThis.crypto.getRandomValues(new Uint8Array(1))[0] % RECOVERY_ALPHABET.length]);
  }
  const raw = chars.join('');
  const groups = [];
  for (let i = 0; i < raw.length; i += RECOVERY_GROUP) groups.push(raw.slice(i, i + RECOVERY_GROUP));
  return groups.join('-');
}

/**
 * Normalize user input: uppercase, strip everything outside the alphabet.
 * "h7kq 2mzr…" and "H7KQ-2MZR-…" both normalize to the same 32-char string,
 * so transcription mistakes (case, spaces, dashes) don't lock users out.
 */
export function normalizeRecoveryKey(input) {
  return String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function isValidRecoveryKey(input) {
  const raw = normalizeRecoveryKey(input);
  if (raw.length !== RECOVERY_LENGTH) return false;
  return [...raw].every((ch) => RECOVERY_ALPHABET.includes(ch));
}

// ---------------------------------------------------------------------------
// Key wrapping: PIN/password → KEK → wrapped master key
// ---------------------------------------------------------------------------

async function deriveKek(secret, saltBytes, iterations) {
  const baseKey = await subtle().importKey('raw', new TextEncoder().encode(secret), 'PBKDF2', false, ['deriveKey']);
  // Usages must match how the key is actually used below: we call
  // subtle.encrypt/decrypt on raw bytes (not subtle.wrapKey), so the derived
  // key needs 'encrypt'/'decrypt'. Requesting only wrapKey/unwrapKey makes
  // every encrypt() throw InvalidAccessError in real browsers too.
  return subtle().deriveKey(
    { name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Generate a fresh master key. Returns `{ masterKey: Uint8Array, base64 }` —
 * the base64 form is what gets wrapped; the raw form is held in memory only.
 */
export function generateMasterKey() {
  const masterKey = randomBytes(KEY_BYTES);
  return { masterKey, base64: bytesToBase64(masterKey) };
}

/**
 * Wrap the master key under a secret (PIN or recovery key).
 *
 * Returns a portable JSON-friendly record the server stores verbatim:
 *   { algo, kdf, iterations, salt, iv, wrappedKey }
 * The server never learns `secret` beyond its own scrypt verification.
 */
export async function wrapMasterKey(masterKeyBytes, secret) {
  const salt = randomBytes(16);
  const kek = await deriveKek(secret, salt, WRAP_ITERATIONS);
  const iv = randomBytes(IV_BYTES);
  const wrapped = await subtle().encrypt({ name: 'AES-GCM', iv }, kek, masterKeyBytes);
  return {
    algo: 'A256GCM',
    kdf: 'PBKDF2-SHA256',
    iterations: WRAP_ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    wrappedKey: bytesToBase64(new Uint8Array(wrapped)),
  };
}

/**
 * Unwrap the master key with the user's secret. Returns `Uint8Array(32)` or
 * `null` when the secret is wrong (GCM authentication fails — no partial key).
 */
export async function unwrapMasterKey(record, secret) {
  if (!record || !record.wrappedKey || !record.salt || !record.iv) return null;
  try {
    const kek = await deriveKek(secret, base64ToBytes(record.salt), Number(record.iterations) || WRAP_ITERATIONS);
    const plain = await subtle().decrypt(
      { name: 'AES-GCM', iv: base64ToBytes(record.iv) },
      kek,
      base64ToBytes(record.wrappedKey)
    );
    return new Uint8Array(plain);
  } catch {
    return null; // wrong secret or tampered blob — indistinguishable by design
  }
}

/**
 * Build the full vault crypto payload sent at setup:
 *   - one wrap under the user's PIN/password
 *   - one wrap under the recovery key
 * Returns `{ masterKey, masterKeyB64, pinWrap, recoveryWrap, recoveryKey }` —
 * the caller must display `recoveryKey` to the user exactly once and never
 * persist it.
 */
export async function createVaultCrypto(secret, recoveryKeyInput) {
  const { masterKey, base64 } = generateMasterKey();
  const recoveryKey = recoveryKeyInput || generateRecoveryKey();
  // The KEK must be derived from the NORMALISED key (no dashes, uppercase) —
  // the same string the user may type in any grouping at recovery time.
  const recoverySecret = normalizeRecoveryKey(recoveryKey) || recoveryKey;
  const pinWrap = await wrapMasterKey(masterKey, secret);
  const recoveryWrap = await wrapMasterKey(masterKey, recoverySecret);
  return { masterKey, masterKeyB64: base64, pinWrap, recoveryWrap, recoveryKey };
}

// ---------------------------------------------------------------------------
// File encryption — chunked AES-256-GCM container (TCE2)
// ---------------------------------------------------------------------------
//
// Layout:
//   [0..4)    magic  "TCE2"
//   [4]       version (1)
//   [5..9)    chunkSize   uint32 LE  (plaintext bytes per chunk)
//   [9..17)   originalSize uint64 LE (total plaintext bytes)
//   [17..19)  mimeLen     uint16 LE
//   [19..19+mimeLen) mime (UTF-8)
//   then, repeated until the plaintext is consumed:
//     [0..12)   IV (random per chunk)
//     [12..16)  ctLen uint32 LE (== plainChunkLen + 16 tag bytes)
//     [16..16+ctLen) AES-256-GCM ciphertext

function buildHeader(mime, chunkSize, originalSize) {
  const mimeBytes = new TextEncoder().encode(String(mime || ''));
  const header = new Uint8Array(19 + mimeBytes.length);
  header.set(new TextEncoder().encode(E2E_MAGIC), 0);
  header[4] = E2E_VERSION;
  new DataView(header.buffer).setUint32(5, chunkSize, true);
  // originalSize up to 2^53 is exact in float64; setBigUint64 handles 2 GB+.
  new DataView(header.buffer).setBigUint64(9, BigInt(originalSize), true);
  new DataView(header.buffer).setUint16(17, mimeBytes.length, true);
  header.set(mimeBytes, 19);
  return header;
}

/**
 * Encrypt one file's bytes into a TCE2 container Blob. Reads the source in
 * `E2E_CHUNK_BYTES` slices so peak memory stays ~one chunk regardless of file
 * size (the app allows up to 2 GB per file).
 *
 * Returns `{ blob, bytes? }` — `bytes` is only populated for small inputs the
 * caller already holds in memory; for File/Blob sources only `blob` is built.
 */
export async function encryptFileBytes(fileOrBytes, masterKeyBytes, mime = '') {
  const key = await subtle().importKey('raw', masterKeyBytes, { name: 'AES-GCM' }, false, ['encrypt']);

  // Normalise the source into a slice-able view (cross-realm safe — see
  // isArrayBytes/isBlobLike above).
  let source;
  let totalSize;
  let sourceMime = mime;
  if (isArrayBytes(fileOrBytes)) {
    source = fileOrBytes;
    totalSize = fileOrBytes.length;
  } else if (isBlobLike(fileOrBytes)) {
    source = fileOrBytes;
    totalSize = fileOrBytes.size;
    if (!sourceMime && fileOrBytes.type) sourceMime = fileOrBytes.type;
  } else {
    throw new Error('encryptFileBytes: expected a File/Blob or Uint8Array.');
  }

  const readSlice = async (start, end) => {
    if (isArrayBytes(source)) return source.subarray(start, end);
    return new Uint8Array(await source.slice(start, end).arrayBuffer());
  };

  const parts = [buildHeader(sourceMime, E2E_CHUNK_BYTES, totalSize)];
  for (let offset = 0; offset < totalSize; offset += E2E_CHUNK_BYTES) {
    const plain = await readSlice(offset, Math.min(offset + E2E_CHUNK_BYTES, totalSize));
    const iv = randomBytes(IV_BYTES);
    const cipher = await subtle().encrypt({ name: 'AES-GCM', iv }, key, plain);
    const record = new Uint8Array(16 + cipher.byteLength);
    record.set(iv, 0);
    new DataView(record.buffer).setUint32(12, cipher.byteLength, true);
    record.set(new Uint8Array(cipher), 16);
    parts.push(record);
  }

  const blob = new Blob(parts, { type: 'application/octet-stream' });
  const result = { blob, mime: sourceMime, originalSize: totalSize };
  // Small in-memory inputs also get their bytes back (handy for tests/preview).
  if (isArrayBytes(fileOrBytes) && totalSize <= E2E_CHUNK_BYTES) {
    result.bytes = new Uint8Array(await blob.arrayBuffer());
  }
  return result;
}

/**
 * Decrypt a TCE2 container back into a Blob. Throws on wrong key, truncated
 * data, or a foreign file — callers must treat any throw as "cannot open" and
 * show a message, never fall back to raw bytes.
 *
 * Returns `{ blob, mime, originalSize }`.
 */
export async function decryptFileBytes(blobOrBytes, masterKeyBytes) {
  const data = isArrayBytes(blobOrBytes)
    ? blobOrBytes
    : new Uint8Array(await blobOrBytes.arrayBuffer());

  if (data.length < 19 || new TextDecoder().decode(data.subarray(0, 4)) !== E2E_MAGIC) {
    throw new Error('Not a TaleCloud encrypted file.');
  }
  if (data[4] !== E2E_VERSION) {
    throw new Error(`Unsupported TaleCloud encryption version ${data[4]}.`);
  }

  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const chunkSize = view.getUint32(5, true);
  const originalSize = Number(view.getBigUint64(9, true));
  const mimeLen = view.getUint16(17, true);
  if (chunkSize < 1 || chunkSize > 64 * 1024 * 1024 || data.length < 19 + mimeLen) {
    throw new Error('Corrupt TaleCloud encrypted file (bad header).');
  }
  const mime = new TextDecoder().decode(data.subarray(19, 19 + mimeLen));

  const key = await subtle().importKey('raw', masterKeyBytes, { name: 'AES-GCM' }, false, ['decrypt']);
  const parts = [];
  let offset = 19 + mimeLen;
  let produced = 0;
  while (produced < originalSize) {
    if (offset + 16 > data.length) throw new Error('Corrupt TaleCloud encrypted file (truncated).');
    const iv = data.subarray(offset, offset + IV_BYTES);
    const ctLen = view.getUint32(offset + 12, true);
    const ctStart = offset + 16;
    if (ctLen < TAG_BYTES || ctStart + ctLen > data.length) {
      throw new Error('Corrupt TaleCloud encrypted file (bad chunk length).');
    }
    const cipher = data.subarray(ctStart, ctStart + ctLen);
    let plain;
    try {
      plain = await subtle().decrypt({ name: 'AES-GCM', iv }, key, cipher);
    } catch {
      // Wrong key or tampered ciphertext — GCM refuses either way.
      throw new Error('Decryption failed: wrong key or the file was modified.');
    }
    parts.push(plain);
    produced += plain.byteLength;
    offset = ctStart + ctLen;
  }

  return {
    blob: new Blob(parts, { type: mime || 'application/octet-stream' }),
    mime,
    originalSize,
  };
}

/**
 * Convenience for the upload path: encrypt a File/Blob into a new File ready
 * for enqueue. Keeps name + lastModified so listings stay stable; the *size*
 * changes (container overhead), which is why encrypted uploads never resume
 * across a page reload (documented in UPDATE-NOTES).
 */
export async function encryptFileForUpload(file, masterKeyBytes) {
  const { blob } = await encryptFileBytes(file, masterKeyBytes, file.type || '');
  return new File([blob], file.name, {
    type: 'application/octet-stream',
    lastModified: file.lastModified || Date.now(),
  });
}
