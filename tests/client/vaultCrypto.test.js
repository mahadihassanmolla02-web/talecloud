import { describe, it, expect, beforeAll } from 'vitest';
import { webcrypto } from 'node:crypto';
import {
  E2E_MAGIC,
  E2E_CHUNK_BYTES,
  WRAP_ITERATIONS,
  RECOVERY_LENGTH,
  generateRecoveryKey,
  normalizeRecoveryKey,
  isValidRecoveryKey,
  generateMasterKey,
  wrapMasterKey,
  unwrapMasterKey,
  createVaultCrypto,
  encryptFileBytes,
  decryptFileBytes,
  encryptFileForUpload,
} from '../../src/lib/vaultCrypto';

/**
 * Step 21 — client-side E2E cryptography.
 *
 * The whole security claim of the update lives in this module: if a wrap can
 * be opened without the PIN, or ciphertext can be decrypted with the wrong
 * key, nothing else in the stack matters. These tests pin the invariants:
 *   - wraps round-trip only with the exact secret (GCM auth fails otherwise);
 *   - the recovery key is 32 unambiguous characters, normalisable;
 *   - the TCE2 container round-trips, refuses foreign/tampered bytes, and
 *     survives the multi-chunk path used for large files.
 */

// jsdom exposes window.crypto without SubtleCrypto; Node provides the real one.
beforeAll(() => {
  if (!globalThis.crypto?.subtle) {
    try {
      Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
    } catch {
      Object.defineProperty(globalThis.crypto, 'subtle', { value: webcrypto.subtle, configurable: true });
    }
  }
});

describe('recovery key', () => {
  it('generates 32 characters in 8 dash-separated groups', () => {
    const key = generateRecoveryKey();
    expect(key).toMatch(/^[A-Z0-9]{4}(-[A-Z0-9]{4}){7}$/);
    expect(normalizeRecoveryKey(key)).toHaveLength(RECOVERY_LENGTH);
    expect(isValidRecoveryKey(key)).toBe(true);
  });

  it('never uses ambiguous characters (I, L, O, 0, 1)', () => {
    for (let i = 0; i < 40; i += 1) {
      expect(normalizeRecoveryKey(generateRecoveryKey())).not.toMatch(/[ILO01]/);
    }
  });

  it('normalises case, spaces and dashes so transcription mistakes survive', () => {
    const key = generateRecoveryKey();
    const raw = normalizeRecoveryKey(key);
    expect(normalizeRecoveryKey(key.toLowerCase())).toBe(raw);
    expect(normalizeRecoveryKey(key.replace(/-/g, ' '))).toBe(raw);
    expect(normalizeRecoveryKey(`  ${key.replace(/-/g, '')}  `)).toBe(raw);
  });

  it('rejects wrong lengths and out-of-alphabet characters', () => {
    expect(isValidRecoveryKey('too-short')).toBe(false);
    expect(isValidRecoveryKey('I'.repeat(32))).toBe(false); // I is excluded
    expect(isValidRecoveryKey('0'.repeat(32))).toBe(false); // 0 is excluded
    expect(isValidRecoveryKey(`${'ABCDEFGH'.repeat(3)}ABCDEF0`)).toBe(false);
  });
});

describe('master key wrapping', () => {
  it('round-trips the master key with the correct secret only', async () => {
    const { masterKey } = generateMasterKey();
    const wrap = await wrapMasterKey(masterKey, '918273');

    expect(wrap.algo).toBe('A256GCM');
    expect(wrap.kdf).toBe('PBKDF2-SHA256');
    expect(wrap.iterations).toBe(WRAP_ITERATIONS);

    const opened = await unwrapMasterKey(wrap, '918273');
    expect(opened).toBeInstanceOf(Uint8Array);
    expect(Buffer.from(opened).equals(Buffer.from(masterKey))).toBe(true);

    expect(await unwrapMasterKey(wrap, 'wrong-pin')).toBeNull();
    expect(await unwrapMasterKey(wrap, '')).toBeNull();
  });

  it('returns null for a tampered blob (GCM authentication)', async () => {
    const { masterKey } = generateMasterKey();
    const wrap = await wrapMasterKey(masterKey, '918273');
    const flipped = { ...wrap, wrappedKey: wrap.wrappedKey.slice(0, -2) + (wrap.wrappedKey.endsWith('A') ? 'B' : 'A') };
    expect(await unwrapMasterKey(flipped, '918273')).toBeNull();
    expect(await unwrapMasterKey(null, '918273')).toBeNull();
  });

  it('creates both wraps from one master key, opened by PIN or recovery key', async () => {
    const bundle = await createVaultCrypto('918273');
    expect(bundle.recoveryKey).toMatch(/^[A-Z0-9]{4}(-[A-Z0-9]{4}){7}$/);

    const viaPin = await unwrapMasterKey(bundle.pinWrap, '918273');
    const viaRecovery = await unwrapMasterKey(bundle.recoveryWrap, normalizeRecoveryKey(bundle.recoveryKey));
    expect(Buffer.from(viaPin).equals(Buffer.from(bundle.masterKey))).toBe(true);
    expect(Buffer.from(viaRecovery).equals(Buffer.from(bundle.masterKey))).toBe(true);

    // The two wraps differ (independent salts/IVs) even though both open the
    // same master key.
    expect(bundle.pinWrap.salt).not.toBe(bundle.recoveryWrap.salt);
  });

  it('accepts a recovery key with dashes or without (normalisation)', async () => {
    const bundle = await createVaultCrypto('918273');
    const dashed = bundle.recoveryKey;
    const plain = dashed.replace(/-/g, '');
    // The app always normalises typed input before unwrapping — exactly what
    // App.jsx does in handleRecoverStart.
    expect(await unwrapMasterKey(bundle.recoveryWrap, normalizeRecoveryKey(plain))).not.toBeNull();
    expect(await unwrapMasterKey(bundle.recoveryWrap, normalizeRecoveryKey(dashed.toLowerCase()))).not.toBeNull();
    expect(await unwrapMasterKey(bundle.recoveryWrap, normalizeRecoveryKey(` ${plain} `))).not.toBeNull();
  });
});

describe('TCE2 file container', () => {
  const master = generateMasterKey().masterKey;

  it('round-trips bytes and preserves the mime type', async () => {
    const plain = new TextEncoder().encode('the quick brown fox — বাংলা টেক্সট');
    const { blob, bytes } = await encryptFileBytes(plain, master, 'text/plain');
    expect(new TextDecoder().decode(bytes.subarray(0, 4))).toBe(E2E_MAGIC);

    const out = await decryptFileBytes(bytes, master);
    expect(out.mime).toBe('text/plain');
    expect(new TextDecoder().decode(new Uint8Array(await out.blob.arrayBuffer()))).toBe(
      'the quick brown fox — বাংলা টেক্সট'
    );
  });

  it('refuses the wrong key, tampered bytes, and foreign files', async () => {
    const plain = new TextEncoder().encode('sensitive');
    const { bytes } = await encryptFileBytes(plain, master, 'text/plain');

    await expect(decryptFileBytes(bytes, generateMasterKey().masterKey)).rejects.toThrow(/Decryption failed/);

    const tampered = Uint8Array.from(bytes);
    tampered[tampered.length - 1] ^= 0xff;
    await expect(decryptFileBytes(tampered, master)).rejects.toThrow(/Decryption failed/);

    await expect(decryptFileBytes(new TextEncoder().encode('just a pdf or whatever'), master)).rejects.toThrow(
      /Not a TaleCloud encrypted file/
    );
    await expect(decryptFileBytes(new Uint8Array(0), master)).rejects.toThrow(/Not a TaleCloud encrypted file/);
  });

  it('spans multiple 4 MB chunks and still round-trips (large-file path)', async () => {
    // One full chunk plus a remainder → the container must chain two IVs.
    const size = E2E_CHUNK_BYTES + 12_345;
    const plain = new Uint8Array(size);
    for (let i = 0; i < size; i += 1) plain[i] = i % 251;

    const { blob } = await encryptFileBytes(plain, master, 'application/octet-stream');
    // Large inputs come back as a Blob only (no `bytes` shortcut) — read it
    // back exactly like the app does for a big upload.
    const bytes = new Uint8Array(await blob.arrayBuffer());
    expect(bytes.length).toBeGreaterThan(size); // container overhead exists

    const out = await decryptFileBytes(bytes, master);
    const restored = new Uint8Array(await out.blob.arrayBuffer());
    expect(restored.length).toBe(size);
    expect(restored[0]).toBe(0);
    expect(restored[size - 1]).toBe((size - 1) % 251);
    expect(restored[E2E_CHUNK_BYTES]).toBe(E2E_CHUNK_BYTES % 251, 'second chunk boundary decrypts');
  });

  it('encryptFileForUpload keeps the filename and marks the container', async () => {
    const source = new File([new TextEncoder().encode('original bytes')], 'holiday photo.jpg', {
      type: 'image/jpeg',
      lastModified: 1_700_000_000_000,
    });
    const encrypted = await encryptFileForUpload(source, master);

    expect(encrypted.name).toBe('holiday photo.jpg');
    expect(encrypted.type).toBe('application/octet-stream');
    expect(encrypted.lastModified).toBe(1_700_000_000_000);
    const head = new Uint8Array(await encrypted.slice(0, 4).arrayBuffer());
    expect(new TextDecoder().decode(head.subarray(0, 4))).toBe(E2E_MAGIC);
    // Overhead: 19+byte header + per-chunk IV/tag — size must grow, not shrink.
    expect(encrypted.size).toBeGreaterThan(source.size);
  });
});
