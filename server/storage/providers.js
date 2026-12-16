/**
 * Storage providers for Tale Cloud (Step 16).
 *
 * Why this exists
 * ---------------
 * Until now a file lived in exactly one place: a Telegram message, plus whatever
 * happened to still be on local disk. That has three consequences worth stating
 * plainly:
 *
 *   • If Telegram is down, unavailable, or the user's session is dead, the file
 *     cannot be read at all — even though the row says it exists.
 *   • Telegram per-file size limits and flood limits cap what can be uploaded.
 *   • A single copy is a single point of failure for someone's photos.
 *
 * A second destination is now possible, and the design rule is simple: an upload
 * may be written to more than one provider, a read tries every provider that
 * claims to hold the bytes, and a delete removes all of them. The database stays
 * the source of truth about which providers hold which file.
 *
 * What this module is NOT
 * -----------------------
 * It is not a queue and it does not retry forever. A failed mirror is recorded
 * as failed and reported; silently retrying later is how you get duplicates and
 * mystery storage bills.
 */

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import fs from 'node:fs';
import path from 'node:path';

export const PROVIDER_TELEGRAM = 'telegram';
export const PROVIDER_LOCAL = 'local';
export const PROVIDER_SUPABASE = 'supabase';

/** Providers that hold bytes independently of the app's own disk. */
export const REMOTE_PROVIDERS = [PROVIDER_TELEGRAM, PROVIDER_SUPABASE];

export const PROVIDER_LABELS = {
  telegram: 'Telegram',
  local: 'Server copy (local)',
  supabase: 'Supabase Storage',
};

// ---------------------------------------------------------------- supabase config

/**
 * Supabase Storage needs a bucket and a service-role key. Both are optional: the
 * app must run exactly as before when they are absent, with Telegram as the only
 * remote provider.
 */
/** Supabase's Free plan refuses any single file above 50 MB. */
export const SUPABASE_FREE_MAX_FILE_BYTES = 50 * 1024 * 1024;

export function supabaseStorageConfig(env = process.env) {
  const url = String(env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const key = String(env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const bucket = String(env.SUPABASE_STORAGE_BUCKET || 'talecloud-files').trim();
  const enabled = Boolean(url && key) && String(env.SUPABASE_STORAGE_ENABLED || 'true') !== 'false';
  // The app accepts 2 GB. A Free-plan bucket accepts 50 MB. Uploading the larger
  // file anyway means reading 2 GB into memory, failing at the HTTP layer, and
  // reporting a raw provider message -- after the Telegram copy already landed.
  // Stated here so the refusal happens before a single byte is sent.
  const maxFileBytes = Number(env.SUPABASE_MAX_FILE_BYTES || SUPABASE_FREE_MAX_FILE_BYTES);
  return { url, key, bucket, enabled, maxFileBytes };
}

export function hasSupabaseStorage(env = process.env) {
  const config = supabaseStorageConfig(env);
  return config.enabled && Boolean(config.url && config.key);
}

let cachedClient = null;
let cachedClientKey = '';

/**
 * Test seam.
 *
 * The sandbox cannot reach *.supabase.co, so the storage transport has to be
 * substitutable. Injecting the client is the only way to exercise the real
 * adapter — key building, MIME handling, error mapping — without a live network.
 * Production never sets this: `resolveClient()` returns the real client.
 */
let clientOverride = null;

export function setStorageClientForTests(client) {
  clientOverride = client;
}

export function clearStorageClientForTests() {
  clientOverride = null;
}

/** The single place the adapter obtains a Storage client. */
export function resolveStorageClient(env = process.env) {
  if (clientOverride) return clientOverride;
  return getStorageClient(env);
}

/**
 * A service-role client for storage only. Kept separate from the database client
 * in store.js so a storage outage cannot disturb database reads.
 */
export function getStorageClient(env = process.env) {
  const config = supabaseStorageConfig(env);
  if (!config.enabled || !config.url || !config.key) return null;
  const cacheKey = `${config.url}|${config.key.slice(-8)}`;
  if (cachedClient && cachedClientKey === cacheKey) return cachedClient;
  cachedClient = createSupabaseClient(config.url, config.key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { 'x-application-name': 'talecloud-storage' } },
  });
  cachedClientKey = cacheKey;
  return cachedClient;
}

/** Test hook: forget the cached client so env changes take effect. */
export function resetStorageClient() {
  cachedClient = null;
  cachedClientKey = '';
}

// ---------------------------------------------------------------- object keys

/**
 * The storage key for a file.
 *
 * The user id is the first path segment and the file id the second. That is not
 * cosmetic: Supabase Storage path-scoped policies match on the first segment, so
 * this layout is what makes it possible to grant one user access to exactly
 * their own objects later without moving anything.
 *
 * The original filename goes last, sanitised, so a bucket listing is readable.
 */
export function storageKeyFor({ userId, fileId, name }) {
  const safeName = String(name || 'file')
    .normalize('NFKC')
    // Anything that could confuse a path or a bucket listing.
    .replace(/[/\\:*?"<>|\u0000-\u001f]+/g, '_')
    // `..` must not survive in ANY position: `a/../../b` is fine as a single
    // path segment but a storage backend may still normalise it.
    .replace(/\.{2,}/g, '_')
    // A leading dot makes a hidden file on some systems.
    .replace(/^\.+/, '_')
    .slice(0, 180) || 'file';
  return `${encodeURIComponent(String(userId))}/${encodeURIComponent(String(fileId))}/${safeName}`;
}

// ---------------------------------------------------------------- the providers

/**
 * A provider exposes four things: whether it is configured, put, get, delete.
 * Everything else (which one to try first, what to do when one fails) lives in
 * storage-router.js so this file stays a set of thin adapters.
 */

export const telegramProvider = {
  id: PROVIDER_TELEGRAM,
  label: PROVIDER_LABELS.telegram,

  isConfigured(env = process.env) {
    // Telegram is "configured" when the API keys exist. A particular user may
    // still have no session; that is a per-request failure, not a config one.
    return Boolean(env.TELEGRAM_API_ID && env.TELEGRAM_API_HASH);
  },

  /**
   * Telegram uploads happen with a user session, which lives in the request.
   * The caller supplies a `send` function bound to that session, so this module
   * never needs to know how sessions are stored.
   */
  async put({ send, filePath, name, caption, forceDocument }) {
    if (typeof send !== 'function') {
      return { ok: false, error: 'No Telegram session for this upload.' };
    }
    const sent = await send({ filePath, name, caption, forceDocument });
    if (!sent?.id) return { ok: false, error: 'Telegram did not return a message id.' };
    return { ok: true, ref: { chatId: sent.chatId || 'me', messageId: Number(sent.id) } };
  },

  /** Bytes come back through the caller's recovery function. */
  async get({ recover }) {
    const bytes = await recover();
    if (!bytes) return { ok: false, error: 'Telegram could not locate the file.', missing: true };
    return { ok: true, bytes: Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes) };
  },

  async delete({ remove }) {
    const removed = await remove();
    return removed ? { ok: true } : { ok: false, error: 'Telegram copy could not be located.' };
  },
};

export const supabaseProvider = {
  id: PROVIDER_SUPABASE,
  label: PROVIDER_LABELS.supabase,

  isConfigured(env = process.env) {
    // A test client counts as configured: it is a working transport even though
    // there are no keys.
    if (clientOverride) return true;
    return hasSupabaseStorage(env);
  },

  async put({ userId, fileId, name, filePath, mime }) {
    const client = resolveStorageClient();
    const config = supabaseStorageConfig();
    if (!client) return { ok: false, error: 'Supabase Storage is not configured.' };
    if (!filePath || !fs.existsSync(filePath)) return { ok: false, error: 'Local upload is missing.' };

    const size = fs.statSync(filePath).size;
    if (Number.isFinite(config.maxFileBytes) && size > config.maxFileBytes) {
      return {
        ok: false,
        skipped: true,
        error: `Too large for the Supabase bucket (${Math.ceil(size / 1048576)} MB, limit ${Math.floor(config.maxFileBytes / 1048576)} MB).`,
        code: 'TOO_LARGE_FOR_BUCKET',
      };
    }

    const key = storageKeyFor({ userId, fileId, name });
    const body = fs.readFileSync(filePath);
    const { error } = await client.storage.from(config.bucket).upload(key, body, {
      // The key contains the file id, which is unique, so an existing object is
      // a retry of the same upload, not a conflict to shout about.
      upsert: true,
      contentType: mime || 'application/octet-stream',
      duplex: 'half',
    });
    if (error) return { ok: false, error: error.message || 'Supabase upload failed.' };

    // Confirm the object is really there, at the size we sent.
    //
    // The API returns no error for a write that a bucket policy silently
    // dropped, and the row would then claim a second copy that does not exist --
    // the same class of lie as reporting 100% before the file was stored. One
    // directory listing per upload is cheap next to that.
    try {
      const slash = key.lastIndexOf('/');
      const folder = key.slice(0, slash);
      const file = key.slice(slash + 1);
      const { data: listed, error: listError } = await client.storage.from(config.bucket).list(folder, { search: file, limit: 1 });
      if (!listError && Array.isArray(listed)) {
        const found = listed.find((entry) => entry?.name === file);
        if (!found) {
          return { ok: false, error: 'Supabase accepted the upload but the object is not in the bucket.', code: 'MIRROR_NOT_STORED' };
        }
        // size is a string in the Storage API; compare as numbers.
        const stored = Number(found.metadata?.size ?? found.metadata?.contentLength);
        if (Number.isFinite(stored) && stored !== size) {
          return {
            ok: false,
            error: `Supabase stored ${stored} byte(s) but ${size} were sent.`,
            code: 'MIRROR_SIZE_MISMATCH',
          };
        }
      }
      // A listing error is not proof of absence (a restricted key cannot list),
      // so it must not turn a real upload into a failure. Say nothing.
    } catch { /* verification is best effort; the upload error above is authoritative */ }

    return { ok: true, ref: { bucket: config.bucket, key } };
  },

  async get({ ref }) {
    const client = resolveStorageClient();
    const config = supabaseStorageConfig();
    if (!client) return { ok: false, error: 'Supabase Storage is not configured.' };
    const key = ref?.key;
    if (!key) return { ok: false, error: 'No Supabase key recorded for this file.' };
    const bucket = ref?.bucket || config.bucket;
    const { data, error } = await client.storage.from(bucket).download(key);
    if (error || !data) {
      return { ok: false, error: error?.message || 'Supabase download failed.', missing: true };
    }
    const arrayBuffer = await data.arrayBuffer();
    return { ok: true, bytes: Buffer.from(arrayBuffer) };
  },

  async delete({ ref }) {
    const client = resolveStorageClient();
    const config = supabaseStorageConfig();
    if (!client) return { ok: false, error: 'Supabase Storage is not configured.' };
    if (!ref?.key) return { ok: false, error: 'No Supabase key recorded for this file.' };
    const bucket = ref.bucket || config.bucket;
    const { error } = await client.storage.from(bucket).remove([ref.key]);
    if (error) return { ok: false, error: error.message || 'Supabase delete failed.' };
    return { ok: true };
  },
};

export const PROVIDERS = {
  [PROVIDER_TELEGRAM]: telegramProvider,
  [PROVIDER_SUPABASE]: supabaseProvider,
};

/**
 * Which remote providers should receive a new upload right now.
 *
 * `preference` is what the user asked for:
 *   'auto'     → every configured provider (a real mirror)
 *   'telegram' → Telegram only
 *   'supabase' → Supabase only
 *
 * A provider that is not configured is skipped rather than failing the upload:
 * an install without a Supabase key must keep working, and a user who picked
 * Supabase on a server without a key should still get their file, with the
 * fallback recorded and reported.
 */
export function providersForUpload(preference = 'auto', env = process.env) {
  const wantTelegram = preference !== PROVIDER_SUPABASE;
  const wantSupabase = preference !== PROVIDER_TELEGRAM;

  // Check the env that was passed in, not process.env: these decisions are
  // tested, and a provider that silently reads the real environment cannot be.
  const telegramReady = Boolean(env.TELEGRAM_API_ID && env.TELEGRAM_API_HASH);

  const chosen = [];
  if (wantTelegram && telegramReady) chosen.push(PROVIDER_TELEGRAM);
  if (wantSupabase && hasSupabaseStorage(env)) chosen.push(PROVIDER_SUPABASE);
  return chosen;
}

// ---------------------------------------------------------------- helpers

/** True when a stored row local copy is still on disk. */
export function localCopyExists(file, uploadsDir) {
  if (!file?.localPath) return false;
  return fs.existsSync(path.join(uploadsDir, path.basename(file.localPath)));
}

/**
 * Health check for the admin view: does the bucket exist and is it reachable?
 * Reports the real error instead of a boolean, because "bucket not found" and
 * "wrong key" need different fixes.
 */
export async function probeSupabaseBucket() {
  const client = resolveStorageClient();
  const config = supabaseStorageConfig();
  if (!client) return { ok: false, configured: false, error: 'Supabase Storage is not configured.' };
  const { data, error } = await client.storage.getBucket(config.bucket);
  if (error) {
    // "fetch failed" is what the transport says; it means nothing to an
    // operator. Name the setting that is wrong instead.
    const raw = String(error.message || '');
    const hint = /fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|network/i.test(raw)
      ? `Could not reach ${config.url || 'the Supabase URL'}. Check SUPABASE_URL and that the project is not paused.`
      : raw;
    return { ok: false, configured: true, bucket: config.bucket, error: hint };
  }
  return { ok: true, configured: true, bucket: config.bucket, public: Boolean(data?.public), fileSizeLimit: data?.file_size_limit ?? null };
}
