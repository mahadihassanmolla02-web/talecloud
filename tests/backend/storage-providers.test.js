import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import * as providers from '../../server/storage/providers.js';
import * as router from '../../server/storage/router.js';
import {
  PROVIDER_SUPABASE,
  PROVIDER_TELEGRAM,
  providersForUpload,
  storageKeyFor,
  supabaseStorageConfig,
  hasSupabaseStorage,
} from '../../server/storage/providers.js';
import {
  READ_ORDER,
  deleteFromProviders,
  describeCopies,
  readFileBytes,
  sourcesFromFile,
  writeFileToProviders,
} from '../../server/storage/router.js';

/**
 * Step 16 — multi-destination storage.
 *
 * A second storage destination is only worth having if it is trustworthy. These
 * tests pin the rules that make it so: a read must never fail because the
 * cheapest provider was empty, a partial write must not be reported as a
 * success, and a delete must refuse rather than remove the last copy.
 */

// ---------------------------------------------------------------- object keys

test('an object key starts with the user id so path policies can be added later', () => {
  const key = storageKeyFor({ userId: 'u-1', fileId: 'f-9', name: 'holiday photo.jpg' });
  assert.equal(key, 'u-1/f-9/holiday photo.jpg');
});

test('two users with the same filename never collide', () => {
  const a = storageKeyFor({ userId: 'alice', fileId: 'f1', name: 'notes.txt' });
  const b = storageKeyFor({ userId: 'bob', fileId: 'f1', name: 'notes.txt' });
  assert.notEqual(a, b);
});

test('a filename cannot escape its folder', () => {
  // A stored key is used as a path; `../` must never survive into it.
  for (const name of ['../../etc/passwd', 'a/b/c.txt', '..\\..\\win.ini']) {
    const key = storageKeyFor({ userId: 'u', fileId: 'f', name });
    assert.ok(!key.includes('..'), `${name} produced ${key}`);
    assert.equal(key.split('/').length, 3, `expected exactly 3 segments, got ${key}`);
  }
});

test('a control character or an empty name still produces a usable key', () => {
  const key = storageKeyFor({ userId: 'u', fileId: 'f', name: '\u0000\u0001' });
  assert.ok(key.startsWith('u/f/'));
  assert.ok(key.length > 'u/f/'.length, 'the name segment must not be empty');

  const empty = storageKeyFor({ userId: 'u', fileId: 'f', name: '' });
  assert.equal(empty, 'u/f/file');
});

test('a very long filename is truncated, not rejected', () => {
  const key = storageKeyFor({ userId: 'u', fileId: 'f', name: 'x'.repeat(500) });
  assert.ok(key.length < 260, 'storage backends reject very long keys');
});

// ---------------------------------------------------------------- configuration

test('storage is off when the keys are absent, and the app still runs', () => {
  assert.equal(hasSupabaseStorage({}), false);
  assert.equal(hasSupabaseStorage({ SUPABASE_URL: 'https://x.supabase.co' }), false, 'needs a key too');
});

test('storage can be switched off even when the keys are present', () => {
  // Someone may want the database on Supabase but keep files on Telegram only.
  const env = {
    SUPABASE_URL: 'https://x.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'service-key',
    SUPABASE_STORAGE_ENABLED: 'false',
  };
  assert.equal(hasSupabaseStorage(env), false);
});

test('the bucket name is configurable and has a sane default', () => {
  const base = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' };
  assert.equal(supabaseStorageConfig(base).bucket, 'talecloud-files');
  assert.equal(supabaseStorageConfig({ ...base, SUPABASE_STORAGE_BUCKET: 'mine' }).bucket, 'mine');
});

// ---------------------------------------------------------------- upload choice

test('auto mirrors to every configured provider', () => {
  const env = { TELEGRAM_API_ID: '1', TELEGRAM_API_HASH: 'h', SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' };
  assert.deepEqual(providersForUpload('auto', env), [PROVIDER_TELEGRAM, PROVIDER_SUPABASE]);
});

test('a preference for one provider is honoured', () => {
  const env = { TELEGRAM_API_ID: '1', TELEGRAM_API_HASH: 'h', SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' };
  assert.deepEqual(providersForUpload('supabase', env), [PROVIDER_SUPABASE]);
  assert.deepEqual(providersForUpload('telegram', env), [PROVIDER_TELEGRAM]);
});

test('an install with no Supabase key keeps working with Telegram alone', () => {
  // This is the important one: adding a feature must not break existing installs.
  const env = { TELEGRAM_API_ID: '1', TELEGRAM_API_HASH: 'h' };
  assert.deepEqual(providersForUpload('auto', env), [PROVIDER_TELEGRAM]);
  assert.deepEqual(providersForUpload('supabase', env), [], 'an unavailable preference yields nothing rather than a crash');
});

// ---------------------------------------------------------------- reads

test('the read order tries the cheapest source first', () => {
  // Local disk is free, Supabase is one GET, Telegram is a full session.
  assert.deepEqual(READ_ORDER, ['local', PROVIDER_SUPABASE, PROVIDER_TELEGRAM]);
});

test('a read falls through an empty provider to the one that has the bytes', async () => {
  const file = { id: 'f1', name: 'a.txt' };
  const sources = {
    localPath: 'gone.txt',
    supabaseKey: 'u/f1/a.txt',
    telegram: { messageId: 7 },
  };

  const result = await readFileBytes(file, sources, {
    // Local copy is missing...
    readLocal: () => null,
    // ...and Telegram is the one that still has it.
    recoverTelegram: async () => Buffer.from('from telegram'),
    env: { TELEGRAM_API_ID: '1', TELEGRAM_API_HASH: 'h' },
  });

  // Supabase is not configured in this test environment, so it is skipped rather
  // than treated as a failure that stops the search.
  assert.equal(result.ok, true);
  assert.equal(result.provider, PROVIDER_TELEGRAM);
  assert.equal(result.bytes.toString(), 'from telegram');
  assert.equal(result.attempts[0].provider, 'local');
  assert.equal(result.attempts[0].ok, false);
});

test('a read reports every place it tried when all of them fail', async () => {
  const sources = { localPath: 'gone', telegram: { messageId: 1 } };
  const result = await readFileBytes({ id: 'f', name: 'x' }, sources, {
    readLocal: () => null,
    recoverTelegram: async () => null,
  });

  assert.equal(result.ok, false);
  assert.ok(result.attempts.length >= 2, 'the user must be told what was tried');
});

test('a read with no sources at all fails cleanly instead of throwing', async () => {
  const result = await readFileBytes({ id: 'f', name: 'x' }, {}, {});
  assert.equal(result.ok, false);
  assert.deepEqual(result.attempts, []);
});

// ---------------------------------------------------------------- writes

test('a mirror reports which providers accepted and which refused', async () => {
  const result = await writeFileToProviders({
    providers: [PROVIDER_SUPABASE],
    file: { id: 'f1', userId: 'u1', name: 'a.txt' },
    handlers: { localFilePath: '/tmp/does-not-exist' },
  });

  // Supabase is unconfigured here, so this must be a clean recorded failure, not
  // a thrown exception that would abort the whole upload.
  assert.equal(result.stored.length, 0);
  assert.equal(result.failed.length, 1);
  assert.ok(result.failed[0].error);
});

test('one provider failing does not stop the other from storing', async () => {
  const result = await writeFileToProviders({
    providers: [PROVIDER_SUPABASE, PROVIDER_TELEGRAM],
    file: { id: 'f1', userId: 'u1', name: 'a.txt' },
    handlers: {
      localFilePath: '/tmp/x',
      // Telegram succeeds, Supabase (unconfigured) does not.
      sendTelegram: async () => ({ id: 42, chatId: 'me' }),
    },
  });

  assert.deepEqual(result.stored, [PROVIDER_TELEGRAM]);
  assert.equal(result.failed.length, 1);
  assert.equal(result.failed[0].provider, PROVIDER_SUPABASE);
});

// ---------------------------------------------------------------- deletes

test('deleting removes every copy the row claims', async () => {
  const removed = [];
  const result = await deleteFromProviders({
    sources: { localPath: 'a.txt', telegram: { messageId: 5 } },
    handlers: {
      removeTelegram: async () => { removed.push('telegram'); return true; },
      removeLocal: async () => { removed.push('local'); return true; },
    },
  });

  assert.equal(result.ok, true);
  assert.deepEqual(removed.sort(), ['local', 'telegram']);
});

test('a delete refuses when one copy cannot be confirmed', async () => {
  // Deleting the database row after a failed remote delete would orphan the
  // bytes: paid for, still there, unreachable forever.
  const result = await deleteFromProviders({
    sources: { localPath: 'a.txt', telegram: { messageId: 5 } },
    handlers: {
      removeTelegram: async () => false,
      removeLocal: async () => true,
    },
  });

  assert.equal(result.ok, false);
  assert.equal(result.failed.length, 1);
  assert.equal(result.failed[0].provider, PROVIDER_TELEGRAM);
});

test('a delete that throws is reported, not swallowed', async () => {
  const result = await deleteFromProviders({
    sources: { telegram: { messageId: 5 } },
    handlers: {
      removeTelegram: async () => { throw new Error('network down'); },
    },
  });
  assert.equal(result.ok, false);
  assert.match(result.failed[0].error, /network down/);
});

// ---------------------------------------------------------------- copy map

test('the copy map counts the places a file actually lives', () => {
  const described = describeCopies({
    id: 'f1',
    localPath: 'a.txt',
    supabaseKey: 'u/f1/a.txt',
    tgMessageId: 9,
  }, { TELEGRAM_API_ID: '1', TELEGRAM_API_HASH: 'h', SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' });
  assert.equal(described.count, 3);
  assert.equal(described.hasRemote, true);
});

test('a local-only file is flagged as having no remote copy', () => {
  const described = describeCopies({ id: 'f1', localPath: 'a.txt' });
  assert.equal(described.count, 1);
  assert.equal(described.hasRemote, false, 'one disk is one failure away from nothing');
});

test('a row with no copies at all is a ghost and is reported as such', () => {
  const described = describeCopies({ id: 'f1' });
  assert.equal(described.count, 0);
  assert.equal(described.hasRemote, false);
});

test('a copy in an unconfigured provider is marked unreachable, not counted as safe', () => {
  const described = describeCopies({ id: 'f1', supabaseKey: 'k', localPath: 'a' });
  const supabase = described.copies.find((c) => c.provider === PROVIDER_SUPABASE);
  assert.equal(supabase.configured, false);
  assert.equal(described.hasRemote, false, 'an unreachable copy is not a backup');
});

test('sourcesFromFile normalises a stored row without inventing values', () => {
  const sources = sourcesFromFile({ localPath: 'a', tgMessageId: null, name: 'x.txt' });
  assert.equal(sources.localPath, 'a');
  assert.equal(sources.supabaseKey, null);
  assert.equal(sources.telegram.messageId, null);
});

// ------------------------------------------------- bucket ceiling (Free plan)

test('a file above the bucket ceiling is refused before it is read', () => {
  const put = providers.supabaseProvider.put.toString();
  // Reading a 2 GB file only to have the HTTP layer reject it wastes the read and
  // reports a provider message instead of a decision.
  const statAt = put.indexOf('statSync');
  const readAt = put.indexOf('readFileSync');
  assert.ok(statAt > -1, 'the size must be checked');
  assert.ok(statAt < readAt, 'the size check must come before reading the file');
});

test('the refusal names the limit, so the operator knows it is a plan limit', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tale-ceiling-'));
  const filePath = path.join(dir, 'big.bin');
  fs.writeFileSync(filePath, Buffer.alloc(1024));

  providers.setStorageClientForTests({
    storage: { from: () => ({ upload: async () => { throw new Error('must not be called'); } }) },
  });
  const saved = process.env.SUPABASE_MAX_FILE_BYTES;
  process.env.SUPABASE_MAX_FILE_BYTES = '512';
  try {
    const result = await providers.supabaseProvider.put({
      userId: 'u1', fileId: 'f1', name: 'big.bin', filePath, mime: 'application/octet-stream',
    });
    assert.equal(result.ok, false);
    assert.equal(result.code, 'TOO_LARGE_FOR_BUCKET');
    assert.match(result.error, /limit 0 MB|limit/i);
    assert.equal(result.skipped, true, 'a skipped mirror must be distinguishable from a network failure');
  } finally {
    if (saved === undefined) delete process.env.SUPABASE_MAX_FILE_BYTES;
    else process.env.SUPABASE_MAX_FILE_BYTES = saved;
    providers.clearStorageClientForTests();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the router carries the provider code to the caller', async () => {
  const result = await router.writeFileToProviders({
    providers: ['supabase'],
    file: { id: 'f1', userId: 'u1', name: 'x.bin', mime: 'application/octet-stream' },
    handlers: { localFilePath: '/nonexistent/definitely-not-here.bin' },
  });
  assert.equal(result.failed.length, 1);
  // The code is what lets the UI say "too large" instead of "retry".
  assert.ok('code' in result.failed[0], 'the failure must carry the provider code field');
});

test('a network failure names the setting instead of echoing "fetch failed"', async () => {
  providers.setStorageClientForTests({
    storage: { getBucket: async () => ({ data: null, error: { message: 'fetch failed' } }) },
  });
  const savedUrl = process.env.SUPABASE_URL;
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  try {
    const result = await providers.probeSupabaseBucket();
    assert.equal(result.ok, false);
    assert.match(result.error, /SUPABASE_URL/, 'the operator must be told what to check');
    assert.doesNotMatch(result.error, /^fetch failed$/);
  } finally {
    if (savedUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = savedUrl;
    providers.clearStorageClientForTests();
  }
});

// ------------------------------------------------- a mirror that did not land

test('an upload the bucket accepted but did not store is a failure, not ok', async () => {
  // The dangerous case: upload returns no error, the row records a key, and the
  // object is not in the bucket. The file then has one real copy while the UI
  // promises two.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tale-mirror-'));
  const filePath = path.join(dir, 'a.bin');
  fs.writeFileSync(filePath, Buffer.alloc(2048, 3));

  providers.setStorageClientForTests({
    storage: {
      from: () => ({
        upload: async () => ({ data: { path: 'x' }, error: null }),
        list: async () => ({ data: [], error: null }), // nothing there
      }),
    },
  });
  try {
    const result = await providers.supabaseProvider.put({
      userId: 'u1', fileId: 'f1', name: 'a.bin', filePath, mime: 'application/octet-stream',
    });
    assert.equal(result.ok, false);
    assert.equal(result.code, 'MIRROR_NOT_STORED');
  } finally {
    providers.clearStorageClientForTests();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('an object stored at the wrong size is a failure too', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tale-mirror-'));
  const filePath = path.join(dir, 'a.bin');
  fs.writeFileSync(filePath, Buffer.alloc(2048, 3));

  providers.setStorageClientForTests({
    storage: {
      from: () => ({
        upload: async () => ({ data: { path: 'x' }, error: null }),
        list: async () => ({ data: [{ name: 'a.bin', metadata: { size: 17 } }], error: null }),
      }),
    },
  });
  try {
    const result = await providers.supabaseProvider.put({
      userId: 'u1', fileId: 'f1', name: 'a.bin', filePath, mime: 'application/octet-stream',
    });
    assert.equal(result.ok, false);
    assert.equal(result.code, 'MIRROR_SIZE_MISMATCH');
  } finally {
    providers.clearStorageClientForTests();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a listing that fails does not turn a real upload into a failure', async () => {
  // A restricted key may upload but not list. Absence of proof is not proof of
  // absence, so the upload stands.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tale-mirror-'));
  const filePath = path.join(dir, 'a.bin');
  fs.writeFileSync(filePath, Buffer.alloc(1024, 1));

  providers.setStorageClientForTests({
    storage: {
      from: () => ({
        upload: async () => ({ data: { path: 'x' }, error: null }),
        list: async () => ({ data: null, error: { message: 'permission denied' } }),
      }),
    },
  });
  try {
    const result = await providers.supabaseProvider.put({
      userId: 'u1', fileId: 'f1', name: 'a.bin', filePath, mime: 'application/octet-stream',
    });
    assert.equal(result.ok, true);
  } finally {
    providers.clearStorageClientForTests();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
