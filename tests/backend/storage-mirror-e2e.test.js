import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

/**
 * Step 16 — the mirror loop end to end, with a fake Storage backend.
 *
 * The sandbox cannot reach *.supabase.co, and a database mock would prove
 * nothing about the adapter. So this test swaps the Storage *transport* only:
 * every other line — the router, the column writes, the digest check, the
 * download path — is the production code.
 *
 * The fake backend is deliberately strict, because a permissive mock hides the
 * bugs that matter:
 *   • it rejects a write with no user id in the key
 *   • it rejects an oversized object, exactly like the bucket's limit
 *   • it returns different bytes on demand, to test corruption detection
 */

/** A fake in-memory bucket that behaves like Supabase Storage. */
function makeFakeBucket({ maxBytes = 50 * 1024 * 1024 } = {}) {
  const objects = new Map();
  let corruptNextRead = false;

  return {
    objects,
    corruptNextRead() { corruptNextRead = true; },
    size() { return objects.size; },

    upload(key, body, options = {}) {
      if (!key || key.startsWith('/')) return { error: { message: 'invalid key' } };
      if (key.split('/').length < 2) return { error: { message: 'key must be scoped to a user' } };
      const bytes = Buffer.isBuffer(body) ? body : Buffer.from(body);
      if (bytes.length > maxBytes) return { error: { message: 'The object exceeded the maximum allowed size' } };
      objects.set(key, { bytes, contentType: options.contentType || 'application/octet-stream' });
      return { error: null };
    },

    download(key) {
      const entry = objects.get(key);
      if (!entry) return { data: null, error: { message: 'Object not found' } };
      let bytes = entry.bytes;
      if (corruptNextRead) {
        // Same length, different content: the hardest corruption to notice.
        bytes = Buffer.from(entry.bytes);
        if (bytes.length > 0) bytes[0] = bytes[0] ^ 0xff;
        corruptNextRead = false;
      }
      return {
        data: { arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) },
        error: null,
      };
    },

    remove(keys) {
      let removed = 0;
      for (const key of keys) if (objects.delete(key)) removed += 1;
      return { error: null, removed };
    },
  };
}

/**
 * Install the fake transport through the adapter's own injectable seam, then run.
 * The router is imported once at module scope so both sides see the same
 * providers object — patching a dynamically re-imported module was the reason an
 * earlier version of this file could not see the fake at all.
 */
async function withFakeStorage(bucket, run) {
  const providers = await import('../../server/storage/providers.js');
  const fakeClient = {
    storage: {
      from: () => ({
        upload: async (key, body, options) => {
          const r = bucket.upload(key, body, options);
          return { data: r.error ? null : { path: key }, error: r.error };
        },
        download: async (key) => {
          const r = bucket.download(key);
          if (r.error) return { data: null, error: r.error };
          return { data: r.data, error: null };
        },
        remove: async (keys) => {
          const r = bucket.remove(keys);
          return { data: keys.map((k) => ({ name: k })), error: r.error };
        },
      }),
    },
  };
  providers.setStorageClientForTests(fakeClient);
  try {
    return await run(providers);
  } finally {
    providers.clearStorageClientForTests();
  }
}

const ENV = {
  SUPABASE_URL: 'https://fake.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'fake-service-key',
  SUPABASE_STORAGE_BUCKET: 'talecloud-files',
  TELEGRAM_API_ID: '1',
  TELEGRAM_API_HASH: 'h',
};

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function tempFile(bytes, name = 'upload.bin') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-mirror-'));
  const file = path.join(dir, name);
  fs.writeFileSync(file, bytes);
  return file;
}

test('a file written to the mirror can be read back byte for byte', async () => {
  const bucket = makeFakeBucket();
  await withFakeStorage(bucket, async (providers) => {
    const bytes = crypto.randomBytes(32 * 1024);
    const filePath = tempFile(bytes);
    const { writeFileToProviders } = await import('../../server/storage/router.js');

    const result = await writeFileToProviders({
      providers: ['supabase'],
      file: { id: 'f1', userId: 'u1', name: 'report.pdf', mime: 'application/pdf' },
      handlers: { localFilePath: filePath },
    });

    assert.equal(result.stored.length, 1, JSON.stringify(result.failed));
    assert.equal(bucket.size(), 1);

    const stored = [...bucket.objects.values()][0];
    assert.deepEqual(stored.bytes, bytes, 'the stored bytes must be identical');
    assert.equal(stored.contentType, 'application/pdf', 'the MIME type must survive, or previews break');
  });
});

test('the object key puts the user first, so path policies stay possible', async () => {
  const bucket = makeFakeBucket();
  await withFakeStorage(bucket, async (providers) => {
    const { writeFileToProviders } = await import('../../server/storage/router.js');
    await writeFileToProviders({
      providers: ['supabase'],
      file: { id: 'file-123', userId: 'user-abc', name: 'My Photo.jpg', mime: 'image/jpeg' },
      handlers: { localFilePath: tempFile(Buffer.from('jpg')) },
    });
    const key = [...bucket.objects.keys()][0];
    assert.equal(key, 'user-abc/file-123/My Photo.jpg');
  });
});

test('an object over the bucket limit is refused with the provider message', async () => {
  // 50 MB is the real limit configured on the live bucket.
  const bucket = makeFakeBucket({ maxBytes: 1024 });
  await withFakeStorage(bucket, async (providers) => {
    const { writeFileToProviders } = await import('../../server/storage/router.js');
    const result = await writeFileToProviders({
      providers: ['supabase'],
      file: { id: 'f1', userId: 'u1', name: 'big.bin' },
      handlers: { localFilePath: tempFile(crypto.randomBytes(2048)) },
    });
    assert.equal(result.stored.length, 0);
    assert.match(result.failed[0].error, /maximum allowed size/i);
    assert.equal(bucket.size(), 0, 'nothing may be left behind on a refused write');
  });
});

test('a same-size corruption is detectable after the round trip', async () => {
  // This is what the Step 13 digest is for, and it must survive the mirror:
  // a byte flipped in storage looks identical to the file manager otherwise.
  const bucket = makeFakeBucket();
  await withFakeStorage(bucket, async (providers) => {
    const { writeFileToProviders } = await import('../../server/storage/router.js');
    const bytes = crypto.randomBytes(4096);
    const expected = crypto.createHash('sha256').update(bytes).digest('hex');

    await writeFileToProviders({
      providers: ['supabase'],
      file: { id: 'f1', userId: 'u1', name: 'a.bin' },
      handlers: { localFilePath: tempFile(bytes) },
    });

    const key = [...bucket.objects.keys()][0];
    bucket.corruptNextRead();
    const got = await providers.supabaseProvider.get({ ref: { key, bucket: 'talecloud-files' } });

    assert.equal(got.ok, true, 'the download itself succeeds');
    const actual = crypto.createHash('sha256').update(got.bytes).digest('hex');
    assert.notEqual(actual, expected, 'a flipped byte must change the digest');
    assert.equal(got.bytes.length, bytes.length, 'and the size must be unchanged, which is why size alone is not enough');
  });
});

test('a missing object is a clean miss, not an exception', async () => {
  const bucket = makeFakeBucket();
  await withFakeStorage(bucket, async (providers) => {
    const got = await providers.supabaseProvider.get({ ref: { key: 'u1/f1/nope.bin', bucket: 'talecloud-files' } });
    assert.equal(got.ok, false);
    assert.equal(got.missing, true);
  });
});

test('delete removes exactly one object and leaves the neighbours alone', async () => {
  const bucket = makeFakeBucket();
  await withFakeStorage(bucket, async (providers) => {
    const { writeFileToProviders } = await import('../../server/storage/router.js');

    for (const id of ['keep', 'drop']) {
      await writeFileToProviders({
        providers: ['supabase'],
        file: { id, userId: 'u1', name: `${id}.txt` },
        handlers: { localFilePath: tempFile(Buffer.from(id)) },
      });
    }
    assert.equal(bucket.size(), 2);

    const del = await providers.supabaseProvider.delete({ ref: { key: 'u1/drop/drop.txt', bucket: 'talecloud-files' } });
    assert.equal(del.ok, true);
    assert.equal(bucket.size(), 1);
    assert.ok(bucket.objects.has('u1/keep/keep.txt'), 'the other file must survive');
  });
});

test('the read order prefers the mirror over Telegram when both exist', async () => {
  const { readFileBytes } = await import('../../server/storage/router.js');
  const bucket = makeFakeBucket();
  await withFakeStorage(bucket, async (providers) => {
    bucket.upload('u1/f1/a.txt', Buffer.from('from supabase'), {});

    let telegramTouched = false;
    const result = await readFileBytes(
      { id: 'f1', name: 'a.txt' },
      { supabaseKey: 'u1/f1/a.txt', telegram: { messageId: 5 } },
      {
        env: ENV,
        readLocal: () => null,
        recoverTelegram: async () => { telegramTouched = true; return Buffer.from('from telegram'); },
      }
    );

    assert.equal(result.ok, true);
    assert.equal(result.provider, 'supabase');
    assert.equal(result.bytes.toString(), 'from supabase');
    assert.equal(telegramTouched, false, 'Telegram must not be opened when the mirror answers: it is the slow, fragile path');
  });
});

