// Thumbnail generation + on-disk cache for the Step 6 gallery.
//
// Why a cache: a gallery grid requests dozens of images at once. Sending the
// original JPEG/PNG for each one wastes bandwidth and RAM on the device. We
// generate a small WebP once, keep it on disk, and serve that instead. The
// original file is never modified — gallery thumbnails are a read-only view.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const THUMB_SIZE = 400;
export const THUMB_QUALITY = 72;

let sharpLib = null;
let sharpLoadError = null;

/**
 * sharp ships native binaries. If the install is broken (wrong platform, no
 * build tools) the whole server must not crash — the gallery degrades to the
 * original file instead. Loaded lazily so a missing module is survivable.
 */
export async function getSharp() {
  if (sharpLib) return sharpLib;
  if (sharpLoadError) return null;
  try {
    const mod = await import('sharp');
    sharpLib = mod.default || mod;
    return sharpLib;
  } catch (error) {
    sharpLoadError = error;
    console.warn('[thumbnails] sharp unavailable, falling back to originals:', error.message);
    return null;
  }
}

export function thumbnailAvailable() {
  return Boolean(sharpLib);
}

/** Stable cache filename per file + size + quality, so a re-upload gets a fresh entry. */
function cacheName(fileId, size) {
  const hash = crypto.createHash('sha1').update(`${fileId}:${size}:${THUMB_QUALITY}`).digest('hex').slice(0, 16);
  return `thumb-${hash}.webp`;
}

const THUMBNAIL_SOURCE_TYPES = new Set([
  'image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif',
  'image/tiff', 'image/avif', 'image/heic', 'image/heif', 'image/bmp',
]);

export function isThumbnailable(mime, name = '') {
  const lower = String(mime || '').toLowerCase();
  if (THUMBNAIL_SOURCE_TYPES.has(lower)) return true;
  if (lower.startsWith('image/')) return true;
  return /\.(jpe?g|png|webp|gif|tiff?|avif|heic|heif|bmp)$/i.test(String(name || ''));
}

/**
 * Build (or reuse) a thumbnail for `fileId` from `sourcePath`.
 * Returns the absolute thumbnail path, or null when it cannot be produced.
 */
export async function ensureThumbnail({ cacheDir, fileId, sourcePath, size = THUMB_SIZE }) {
  const sharp = await getSharp();
  if (!sharp) return null;
  if (!fs.existsSync(sourcePath)) return null;

  const outPath = path.join(cacheDir, cacheName(fileId, size));
  if (fs.existsSync(outPath) && fs.statSync(outPath).size > 0) return outPath;

  fs.mkdirSync(cacheDir, { recursive: true });
  const tmpPath = `${outPath}.${process.pid}.${Date.now()}.tmp`;

  try {
    // `rotate()` honours EXIF orientation so portrait photos are not sideways.
    await sharp(sourcePath, { failOn: 'none', animated: false })
      .rotate()
      .resize(size, size, { fit: 'cover', position: 'centre', withoutEnlargement: false })
      .webp({ quality: THUMB_QUALITY, effort: 3 })
      .toFile(tmpPath);

    if (!fs.existsSync(tmpPath) || fs.statSync(tmpPath).size === 0) {
      fs.rmSync(tmpPath, { force: true });
      return null;
    }
    fs.renameSync(tmpPath, outPath);
    return outPath;
  } catch (error) {
    fs.rmSync(tmpPath, { force: true });
    console.warn(`[thumbnails] failed for ${fileId}:`, error.message);
    return null;
  }
}

/** Remove every cached thumbnail belonging to a file. */
export function dropThumbnails(cacheDir, fileId) {
  if (!fs.existsSync(cacheDir)) return 0;
  let removed = 0;
  for (const name of fs.readdirSync(cacheDir)) {
    // Every cached name is derived from the file id, so we can match on it.
    const probe = cacheName(fileId, THUMB_SIZE);
    if (name === probe) {
      fs.rmSync(path.join(cacheDir, name), { force: true });
      removed += 1;
    }
  }
  return removed;
}

export function thumbnailCacheStats(cacheDir) {
  if (!fs.existsSync(cacheDir)) return { count: 0, bytes: 0 };
  let count = 0;
  let bytes = 0;
  for (const name of fs.readdirSync(cacheDir)) {
    if (!name.startsWith('thumb-')) continue;
    count += 1;
    try {
      bytes += fs.statSync(path.join(cacheDir, name)).size;
    } catch {
      /* file vanished mid-scan */
    }
  }
  return { count, bytes };
}
