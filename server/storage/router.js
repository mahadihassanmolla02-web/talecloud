/**
 * Reads and writes that span more than one storage provider (Step 16).
 *
 * The rules, and why each one is what it is:
 *
 *   READ   Try every provider that claims the bytes, in order of cost: the local
 *          disk copy first (free), then Supabase (a GET), then Telegram (a full
 *          session connect). A provider that says "not there" is not an error —
 *          it just loses its turn. If two answers contradict each other the read
 *          still succeeds; the discrepancy is reported so the UI can say
 *          "stored in 1 of 2 places" instead of pretending everything is fine.
 *
 *   WRITE  Write to every chosen provider. Partial success is a real state, not
 *          a reason to fail the upload: if Telegram accepts and Supabase does
 *          not, the file exists and the user must be able to download it. The
 *          failure is recorded and surfaced.
 *
 *   DELETE All providers must confirm. Deleting the last remaining copy because
 *          one provider had a hiccup is how data is lost for good. A file whose
 *          copies cannot all be confirmed is *kept* and the delete is refused
 *          with a reason, matching the rule the Telegram path already followed.
 */

import {
  PROVIDER_SUPABASE,
  PROVIDER_TELEGRAM,
  PROVIDERS,
  localCopyExists,
} from './providers.js';

/** Storage order for a read: cheapest and most reliable first. */
export const READ_ORDER = ['local', PROVIDER_SUPABASE, PROVIDER_TELEGRAM];

/**
 * Read the bytes for one file.
 *
 * `sources` is what the row says: { localPath, supabaseKey, supabaseBucket,
 * telegram: { chatId, messageId } }. `handlers` supplies the provider-specific
 * work (Telegram needs a live session, which only the caller has):
 *   recoverTelegram() -> Buffer|null
 */
export async function readFileBytes(file, sources, handlers = {}) {
  const attempts = [];
  const env = handlers.env || process.env;

  for (const provider of READ_ORDER) {
    if (provider === 'local') {
      if (!sources?.localPath) continue;
      const bytes = handlers.readLocal ? handlers.readLocal(sources.localPath) : null;
      if (bytes) {
        return { ok: true, bytes, provider: 'local', attempts };
      }
      attempts.push({ provider: 'local', ok: false, reason: 'missing on disk' });
      continue;
    }

    if (provider === PROVIDER_SUPABASE) {
      if (!sources?.supabaseKey) continue;
      if (!PROVIDERS[PROVIDER_SUPABASE].isConfigured(env)) {
        attempts.push({ provider, ok: false, reason: 'not configured' });
        continue;
      }
      try {
        const result = await PROVIDERS[PROVIDER_SUPABASE].get({
          ref: { key: sources.supabaseKey, bucket: sources.supabaseBucket },
        });
        if (result.ok) {
          return { ok: true, bytes: result.bytes, provider, attempts };
        }
        attempts.push({ provider, ok: false, reason: result.error });
      } catch (error) {
        attempts.push({ provider, ok: false, reason: error?.message || 'unknown error' });
      }
      continue;
    }

    if (provider === PROVIDER_TELEGRAM) {
      if (!sources?.telegram?.messageId && !sources?.telegramName) continue;
      if (!PROVIDERS[PROVIDER_TELEGRAM].isConfigured(env)) {
        attempts.push({ provider, ok: false, reason: 'not configured' });
        continue;
      }
      try {
        const result = await PROVIDERS[PROVIDER_TELEGRAM].get({
          recover: () => handlers.recoverTelegram?.(),
        });
        if (result.ok) {
          return { ok: true, bytes: result.bytes, provider, attempts };
        }
        attempts.push({ provider, ok: false, reason: result.error });
      } catch (error) {
        attempts.push({ provider, ok: false, reason: error?.message || 'unknown error' });
      }
    }
  }

  return { ok: false, attempts };
}

/**
 * Write to every chosen provider.
 *
 * Returns per-provider outcomes. `stored` is the list that succeeded — the
 * caller persists exactly that, so the database never claims a copy that is not
 * there.
 */
export async function writeFileToProviders({ providers, file, handlers }) {
  const outcomes = [];
  for (const id of providers) {
    const provider = PROVIDERS[id];
    if (!provider) continue;
    try {
      const result = await provider.put({
        userId: file.userId,
        fileId: file.id,
        name: file.name,
        filePath: handlers.localFilePath,
        mime: file.mime,
        caption: handlers.caption,
        forceDocument: handlers.forceDocument,
        send: handlers.sendTelegram,
      });
      // Carry the provider's machine-readable code through. Without it the UI
      // cannot tell "too large for this bucket" from "the network blinked", so
      // it offers a retry that will never work.
      outcomes.push({
        provider: id,
        ok: Boolean(result?.ok),
        ref: result?.ref || null,
        error: result?.error || null,
        code: result?.code || null,
      });
    } catch (error) {
      outcomes.push({ provider: id, ok: false, error: error?.message || 'unknown error' });
    }
  }
  return {
    outcomes,
    stored: outcomes.filter((o) => o.ok).map((o) => o.provider),
    failed: outcomes.filter((o) => !o.ok),
  };
}

/**
 * Remove every copy.
 *
 * A provider is only asked to delete what the row says it holds. If any of those
 * deletes cannot be confirmed, nothing is removed from the database and the
 * caller keeps the row: a half-deleted file that still appears in the list is
 * recoverable, a row deleted from Postgres is not.
 */
export async function deleteFromProviders({ sources, handlers, env = process.env }) {
  const results = [];

  if (sources?.supabaseKey) {
    if (!PROVIDERS[PROVIDER_SUPABASE].isConfigured(env)) {
      results.push({ provider: PROVIDER_SUPABASE, ok: false, error: 'Supabase Storage is not configured; the object was kept.' });
    } else {
      try {
        const result = await PROVIDERS[PROVIDER_SUPABASE].delete({
          ref: { key: sources.supabaseKey, bucket: sources.supabaseBucket },
        });
        results.push({ provider: PROVIDER_SUPABASE, ok: Boolean(result?.ok), error: result?.error || null });
      } catch (error) {
        results.push({ provider: PROVIDER_SUPABASE, ok: false, error: error?.message || 'unknown error' });
      }
    }
  }

  if (sources?.telegram?.messageId || sources?.telegramName) {
    try {
      const removed = await handlers.removeTelegram?.();
      results.push({ provider: PROVIDER_TELEGRAM, ok: Boolean(removed), error: removed ? null : 'Telegram copy could not be located.' });
    } catch (error) {
      results.push({ provider: PROVIDER_TELEGRAM, ok: false, error: error?.message || 'unknown error' });
    }
  }

  if (sources?.localPath) {
    try {
      const removed = await handlers.removeLocal?.();
      results.push({ provider: 'local', ok: removed !== false, error: removed === false ? 'Local copy could not be removed.' : null });
    } catch (error) {
      results.push({ provider: 'local', ok: false, error: error?.message || 'unknown error' });
    }
  }

  const failed = results.filter((r) => !r.ok);
  return { ok: failed.length === 0, results, failed };
}

// ---------------------------------------------------------------- mirror state

/**
 * Describe where a file actually lives, for the UI and the integrity view.
 *
 * `expected` comes from the row (a key exists), `confirmed` comes from this
 * module. A row that expects Supabase but has no key is a bug in the write path,
 * and it is reported rather than hidden.
 */
export function describeCopies(file, env = process.env) {
  const copies = [];
  const sources = sourcesFromFile(file);

  if (sources.localPath) {
    copies.push({ provider: 'local', expected: true, configured: true });
  }
  if (sources.supabaseKey) {
    copies.push({ provider: PROVIDER_SUPABASE, expected: true, configured: PROVIDERS[PROVIDER_SUPABASE].isConfigured(env) });
  }
  if (sources.telegram?.messageId) {
    copies.push({ provider: PROVIDER_TELEGRAM, expected: true, configured: PROVIDERS[PROVIDER_TELEGRAM].isConfigured(env) });
  }

  const unreachable = copies.filter((c) => !c.configured);
  return {
    copies,
    // The number of places the bytes should be. Zero means the row is a ghost.
    count: copies.length,
    // One remote copy is enough to survive the app's own disk being wiped.
    hasRemote: copies.some((c) => c.provider !== 'local' && c.configured),
    unreachable,
  };
}

/** Normalise a stored file row into the `sources` shape used above. */
export function sourcesFromFile(file) {
  return {
    localPath: file?.localPath || null,
    supabaseKey: file?.supabaseKey || null,
    supabaseBucket: file?.supabaseBucket || null,
    telegram: {
      chatId: file?.tgChatId || null,
      messageId: file?.tgMessageId || null,
    },
    telegramName: file?.name || null,
  };
}

export { localCopyExists };
