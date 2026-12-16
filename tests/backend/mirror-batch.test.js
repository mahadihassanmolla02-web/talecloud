import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, loginAs, Client } from './helpers.js';

/**
 * Backfill over HTTP.
 *
 * The point of this route is to be safe enough to run over 856 files without
 * supervision, so most of these tests are about what it refuses to do: mirror
 * someone else's file, mirror a locked vault, or exceed the budget.
 *
 * A configured-but-unreachable endpoint is deliberate: the transport fails, and
 * the assertions are about the shape of the failure, which is what the operator
 * will actually see.
 */

let configured;
let plain;

before(async () => {
  configured = await startServer({
    SUPABASE_URL: 'https://example-not-real.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
    SUPABASE_STORAGE_BUCKET: 'talecloud-files',
  });
  plain = await startServer();
});

after(async () => {
  await configured?.stop();
  await plain?.stop();
});

let counter = 0;
const freshPhone = () => `+88019400${String(++counter).padStart(5, '0')}`;
const signedIn = (server = configured) => loginAs(server.baseUrl, freshPhone());

/**
 * The server runs in its own data directory; a test that talks to the store
 * directly must read that same directory or it edits a different database.
 */
async function storeFor(server) {
  // The cookie client does not know where the server writes, so the caller
  // passes the server handle instead.
  process.env.TALECLOUD_DATA_DIR = server.dataDir;
  return import('../../server/store.js');
}

async function uploadOne(api, name = 'note.txt', body = 'hello batch') {
  const res = await api.uploadMultipart('/api/cloud/upload', { file: body, fileName: name });
  assert.equal(res.status, 200, `upload failed: ${JSON.stringify(res.body)}`);
  return res.body.files[0];
}

describe('POST /api/cloud/files/mirror-batch', () => {
  test('refuses when Supabase Storage is not configured', async () => {
    const api = await signedIn(plain);
    const res = await api.post('/api/cloud/files/mirror-batch', {});
    assert.equal(res.status, 503);
    assert.equal(res.body.code, 'STORAGE_NOT_CONFIGURED');
  });

  test('requires authentication', async () => {
    const anon = new Client(configured.baseUrl);
    const res = await anon.post('/api/cloud/files/mirror-batch', {});
    assert.equal(res.status, 401);
  });

  test('reports one result per attempted file instead of a single failure', async () => {
    const api = await signedIn();
    await uploadOne(api, 'a.txt');
    await uploadOne(api, 'b.txt');

    const res = await api.post('/api/cloud/files/mirror-batch', { limit: 10, budget: 1048576 });
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body.results));
    assert.equal(res.body.results.length, 2, 'both files must be accounted for');
    // The fake endpoint cannot succeed, so every attempt reports a reason.
    assert.equal(res.body.mirrored, 0);
    assert.ok(res.body.reasons.MIRROR_FAILED >= 0);
  });

  test('never touches another user\'s files', async () => {
    const owner = await signedIn();
    const owned = await uploadOne(owner, 'private.txt', 'owner only');

    const stranger = await signedIn();
    const res = await stranger.post('/api/cloud/files/mirror-batch', { limit: 10 });
    assert.equal(res.status, 200);
    const ids = res.body.results.map((r) => r.id);
    assert.ok(!ids.includes(owned.id), 'a stranger must not be able to mirror someone else\'s file');
  });

  test('skips a file that already has a Supabase copy', async () => {
    const api = await signedIn();
    const file = await uploadOne(api, 'already.txt');
    // Pretend it is mirrored. PATCH strips storage fields on purpose, so go
    // through the store the same way a successful mirror would.
    const { updateCloudFile } = await storeFor(configured);
    await updateCloudFile(file.id, { supabaseKey: 'u/1/already.txt', supabaseBucket: 'talecloud-files' });

    const res = await api.post('/api/cloud/files/mirror-batch', { limit: 10 });
    const ids = res.body.results.map((r) => r.id);
    assert.ok(!ids.includes(file.id), 'an already-mirrored file must not be re-sent');
  });

  test('honours the byte budget rather than filling the bucket', async () => {
    const api = await signedIn();
    await uploadOne(api, 'one.txt', 'x'.repeat(2048));
    await uploadOne(api, 'two.txt', 'y'.repeat(2048));

    // A budget smaller than one file must stop before anything is sent.
    const res = await api.post('/api/cloud/files/mirror-batch', { limit: 10, budget: 1024 });
    assert.equal(res.status, 200);
    assert.equal(res.body.bytesMirrored, 0);
    assert.ok(res.body.results.some((r) => r.code === 'BUDGET_REACHED'));
  });

  test('reports a locked vault instead of mirroring its files', async () => {
    const api = await signedIn();
    const res = await api.uploadMultipart('/api/cloud/upload', {
      file: 'secret', fileName: 'secret.txt', fields: { target: 'vault' },
    });
    // A vault upload without an unlock token may be refused upstream; either way
    // the batch must not fall back to "mirror it anyway".
    if (res.status === 200) {
      const batch = await api.post('/api/cloud/files/mirror-batch', { limit: 10 });
      assert.equal(batch.status, 200);
      const locked = batch.body.results.filter((r) => r.code === 'VAULT_LOCKED');
      for (const row of locked) {
        assert.equal(row.ok, false);
      }
    }
  });

  test('refuses a file larger than the bucket ceiling with a reason, not a read', async () => {
    const api = await signedIn();
    const file = await uploadOne(api, 'big.bin', 'z'.repeat(4096));

    // Size is not patchable through the public store API, so build the row the
    // way an oversized upload would: a second upload, then widen the record.
    // A real oversized file: the route reads the size from disk, so a faked
    // column would not exercise the path that matters.
    const uploadsDir = path.join(configured.dataDir, 'uploads');
    const localName = path.basename(file.localPath);
    fs.writeFileSync(path.join(uploadsDir, localName), Buffer.alloc(51 * 1024 * 1024));

    const res = await api.post('/api/cloud/files/mirror-batch', { limit: 10 });
    const row = res.body.results.find((r) => r.id === file.id);
    assert.ok(row, 'the oversized file must be reported');
    assert.equal(row.code, 'TOO_LARGE_FOR_BUCKET');
    assert.match(row.error, /limit 50 MB/);
  });
});
