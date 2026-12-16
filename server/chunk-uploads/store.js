import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Server-side chunk assembly for resumable uploads.
 *
 * Layout on disk:
 *   <root>/<uploadId>/meta.json          – safe copy of the upload's identity
 *   <uploadId>/<index>.part              – one file per received chunk
 *   <uploadId>/assembled-<safeName>      – final contiguous file, exactly `totalSize` bytes
 *
 * The client sends fixed-size chunks (8 MB by default). Chunks may arrive in any
 * order and may be repeated; each chunk is validated by byte length and SHA-256
 * before it is accepted, so a corrupted transfer can be retried without losing
 * the rest of the upload.
 */

export const DEFAULT_CHUNK_SIZE = 8 * 1024 * 1024;

export function sanitizeFileName(name = 'file') {
  const base = path.basename(String(name)).replace(/[^\w.\-() ]+/g, '_').trim();
  return base.slice(0, 180) || 'file';
}

export function isValidUploadId(id) {
  return typeof id === 'string' && /^[A-Za-z0-9_-]{6,80}$/.test(id);
}

export function newUploadId() {
  return `up-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
}

export function uploadDir(root, uploadId) {
  if (!isValidUploadId(uploadId)) throw new Error('Invalid upload id.');
  return path.join(root, uploadId);
}

export function ensureUploadDir(root, uploadId) {
  const dir = uploadDir(root, uploadId);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function chunkPath(root, uploadId, index) {
  const safeIndex = Number(index);
  if (!Number.isInteger(safeIndex) || safeIndex < 0) throw new Error('Invalid chunk index.');
  return path.join(uploadDir(root, uploadId), `${safeIndex}.part`);
}

export function writeMeta(root, uploadId, meta) {
  const dir = ensureUploadDir(root, uploadId);
  const payload = {
    uploadId,
    fileName: sanitizeFileName(meta.fileName),
    totalSize: Number(meta.totalSize || 0),
    chunkSize: Number(meta.chunkSize || DEFAULT_CHUNK_SIZE),
    totalChunks: Number(meta.totalChunks || 0),
    createdAt: Number(meta.createdAt || Date.now()),
  };
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(payload, null, 2));
  return payload;
}

export function readMeta(root, uploadId) {
  if (!isValidUploadId(uploadId)) return null;
  try {
    return JSON.parse(fs.readFileSync(path.join(uploadDir(root, uploadId), 'meta.json'), 'utf8'));
  } catch {
    return null;
  }
}

/** Chunk indices that exist on disk with a non-zero length. */
export function listReceivedChunks(root, uploadId, totalChunks = Infinity) {
  if (!isValidUploadId(uploadId)) return [];
  const dir = uploadDir(root, uploadId);
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  const received = [];
  for (const name of names) {
    const match = /^(\d+)\.part$/.exec(name);
    if (!match) continue;
    const index = Number(match[1]);
    if (index >= totalChunks) continue;
    try {
      if (fs.statSync(path.join(dir, name)).size > 0) received.push(index);
    } catch {
      /* file disappeared between readdir and stat */
    }
  }
  return received.sort((a, b) => a - b);
}

/** Byte length a chunk must have, given the declared chunk size and total size. */
export function expectedChunkLength({ index, chunkSize, totalSize, totalChunks }) {
  const start = Number(index) * Number(chunkSize);
  const end = Math.min(start + Number(chunkSize), Number(totalSize));
  if (Number(index) < 0 || start >= Number(totalSize)) {
    // Last chunk may legitimately be empty only when totalSize is 0.
    return 0;
  }
  const length = end - start;
  if (Number(index) === Number(totalChunks) - 1) return length;
  return length;
}

/**
 * Save one chunk after validating its size (and optionally its SHA-256).
 * Returns { ok, index, received, error }.
 */
export function saveChunk(root, uploadId, { index, buffer, sha256, chunkSize, totalSize, totalChunks }) {
  const safeIndex = Number(index);
  if (!Number.isInteger(safeIndex) || safeIndex < 0 || safeIndex >= Number(totalChunks)) {
    return { ok: false, error: `Chunk index ${index} is out of range for ${totalChunks} chunk(s).` };
  }
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { ok: false, error: 'Chunk body is empty.' };
  }
  const expectedLength = expectedChunkLength({ index: safeIndex, chunkSize, totalSize, totalChunks });
  if (expectedLength > 0 && buffer.length !== expectedLength) {
    return {
      ok: false,
      error: `Chunk ${safeIndex} has ${buffer.length} byte(s); ${expectedLength} expected.`,
    };
  }
  if (sha256) {
    const actual = crypto.createHash('sha256').update(buffer).digest('hex');
    if (actual.toLowerCase() !== String(sha256).toLowerCase()) {
      return { ok: false, error: `Chunk ${safeIndex} failed the SHA-256 checksum.` };
    }
  }
  const target = chunkPath(root, uploadId, safeIndex);
  const temp = `${target}.tmp`;
  fs.writeFileSync(temp, buffer);
  fs.renameSync(temp, target);

  // Read it back. A write that reports success but does not survive -- a
  // full disk, a directory replaced underneath us, an ephemeral filesystem
  // that is not the one the next request sees -- turns into a confusing
  // "Missing chunk(s): 0, 1, 2..." minutes later, at completion, when the
  // client can do nothing sensible about it. Failing here names the chunk
  // that did not stick and lets the client retry that one chunk.
  let onDisk = -1;
  try { onDisk = fs.statSync(target).size; } catch { onDisk = -1; }
  if (onDisk !== buffer.length) {
    return {
      ok: false,
      error: `Chunk ${safeIndex} did not persist (${onDisk} byte(s) on disk, ${buffer.length} expected).`,
      code: 'CHUNK_NOT_PERSISTED',
    };
  }

  return { ok: true, index: safeIndex, received: listReceivedChunks(root, uploadId, totalChunks) };
}

/** Concatenate all chunks in order into one file; verifies each part's length. */
export function assembleChunks(root, uploadId, { fileName, chunkSize, totalSize, totalChunks }) {
  const received = listReceivedChunks(root, uploadId, totalChunks);
  const missing = [];
  for (let index = 0; index < Number(totalChunks); index += 1) {
    if (!received.includes(index)) missing.push(index);
  }
  if (missing.length) {
    // The client needs to know whether to send the missing pieces again or give
    // up. If every chunk is gone, this server never saw them: it restarted, or
    // the request landed on a different instance with a different disk. Saying
    // "resume" there sends the user into a loop that cannot succeed.
    const nothingAtAll = missing.length === Number(totalChunks) && received.length === 0;
    return {
      ok: false,
      code: nothingAtAll ? 'CHUNKS_LOST' : 'CHUNKS_MISSING',
      missing,
      error: nothingAtAll
        ? `None of this upload's ${totalChunks} chunk(s) are on this server, so there is nothing to assemble. The server was restarted or the upload reached a different instance with its own disk. Start the upload again.`
        : `Missing chunk(s): ${missing.slice(0, 20).join(', ')}${missing.length > 20 ? '…' : ''}. Resume the upload to send the rest, or start it again.`,
    };
  }

  const dir = uploadDir(root, uploadId);
  const finalName = `assembled-${sanitizeFileName(fileName)}`;
  const finalPath = path.join(dir, finalName);
  const out = fs.openSync(finalPath, 'w');
  try {
    for (let index = 0; index < Number(totalChunks); index += 1) {
      const partPath = chunkPath(root, uploadId, index);
      const buffer = fs.readFileSync(partPath);
      const expectedLength = expectedChunkLength({ index, chunkSize, totalSize, totalChunks });
      if (expectedLength > 0 && buffer.length !== expectedLength) {
        throw new Error(`Chunk ${index} on disk has ${buffer.length} byte(s); ${expectedLength} expected.`);
      }
      fs.writeSync(out, buffer);
    }
  } finally {
    fs.closeSync(out);
  }

  const assembledSize = fs.statSync(finalPath).size;
  if (Number(totalSize) > 0 && assembledSize !== Number(totalSize)) {
    fs.rmSync(finalPath, { force: true });
    return { ok: false, error: `Assembled size ${assembledSize} does not match declared ${totalSize}.` };
  }
  return { ok: true, path: finalPath, size: assembledSize, fileName: sanitizeFileName(fileName) };
}

/**
 * Hash an assembled file without loading it into memory.
 *
 * A 2 GB upload cannot be read as one buffer, so the digest is computed over a
 * stream with a bounded chunk size. Returns hex, or null if the file is missing.
 */
export function hashAssembledFile(filePath, { readSize = 4 * 1024 * 1024 } = {}) {
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
  } catch {
    return null;
  }
  const hash = crypto.createHash('sha256');
  const buffer = Buffer.allocUnsafe(readSize);
  try {
    let position = 0;
    for (;;) {
      const bytesRead = fs.readSync(fd, buffer, 0, readSize, position);
      if (bytesRead <= 0) break;
      hash.update(bytesRead === readSize ? buffer : buffer.subarray(0, bytesRead));
      position += bytesRead;
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

/** Remove the chunk directory for an upload (after success or explicit cancel). */
export function cleanupUpload(root, uploadId) {
  if (!isValidUploadId(uploadId)) return false;
  // The caller uses this immediately after Telegram confirms delivery. A
  // synchronous removal makes the cleanup complete before the API responds.
  fs.rmSync(uploadDir(root, uploadId), { recursive: true, force: true });
  return true;
}

/** Delete abandoned chunk directories older than `maxAgeMs` (default: 48 hours). */
export function cleanupStaleUploads(root, { maxAgeMs = 48 * 60 * 60 * 1000, now = Date.now() } = {}) {
  let removed = 0;
  let names = [];
  try {
    names = fs.readdirSync(root);
  } catch {
    return { removed, scanned: 0 };
  }
  for (const name of names) {
    if (!isValidUploadId(name)) continue;
    const dir = path.join(root, name);
    try {
      const meta = readMeta(root, name);
      const reference = Math.max(
        Number(meta?.createdAt || 0),
        fs.statSync(dir).mtimeMs
      );
      if (now - reference > maxAgeMs) {
        fs.rmSync(dir, { recursive: true, force: true });
        removed += 1;
      }
    } catch {
      /* keep going: a locked directory is retried next interval */
    }
  }
  return { removed, scanned: names.length };
}
