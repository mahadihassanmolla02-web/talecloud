import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, loginAs, Client } from './helpers.js';

/**
 * Step 16 — the storage routes over real HTTP.
 *
 * Two servers are used on purpose:
 *   • one with Supabase Storage unconfigured, which must behave exactly like
 *     before the feature existed;
 *   • one with a configured (but unreachable) endpoint, so the failure paths are
 *     exercised without needing real credentials.
 */

let plain;      // no Supabase Storage
let configured; // Supabase Storage configured but unreachable

before(async () => {
  plain = await startServer();
  configured = await startServer({
    SUPABASE_URL: 'https://example-not-real.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
    SUPABASE_STORAGE_BUCKET: 'talecloud-files',
  });
});

after(async () => {
  await plain?.stop();
  await configured?.stop();
});

let counter = 0;
const freshPhone = () => `+88019300${String(++counter).padStart(5, '0')}`;

async function signedIn(server = plain) {
  return loginAs(server.baseUrl, freshPhone());
}

/** Upload one small file so there is a row to talk about. */
async function uploadOne(api, name = 'note.txt', body = 'hello storage', fields = {}) {
  const res = await api.uploadMultipart('/api/cloud/upload', { file: body, fileName: name, fields });
  assert.equal(res.status, 200, `upload failed: ${JSON.stringify(res.body)}`);
  return res.body.files[0];
}

/** Download through the real API, carrying the session cookie. */
async function download(api, baseUrl, fileId) {
  const response = await fetch(`${baseUrl}/api/cloud/files/${fileId}/download`, {
    headers: api.cookie ? { cookie: api.cookie } : {},
  });
  return { status: response.status, text: await response.text() };
}

// ------------------------------------------------------------ status route

describe('GET /api/storage/status', () => {
  test('requires authentication', async () => {
    const anon = new Client(plain.baseUrl);
    assert.equal((await anon.get('/api/storage/status')).status, 401);
  });

  test('reports Telegram only when Supabase Storage is not configured', async () => {
    const api = await signedIn();
    const res = await api.get('/api/storage/status');

    assert.equal(res.status, 200);
    assert.equal(res.body.providers.supabase.available, false);
    assert.equal(res.body.providers.supabase.healthy, false);
    assert.ok(res.body.providers.local.available);
    assert.match(res.body.note, /not configured/i);
  });

  test('says a new upload will be mirrored once Supabase Storage is configured', async () => {
    const api = await signedIn(configured);
    const res = await api.get('/api/storage/status');

    assert.equal(res.body.providers.supabase.available, true);
    assert.equal(res.body.providers.supabase.bucket, 'talecloud-files');
    // The endpoint is fake, so health must be false and carry a real reason —
    // not a vague "unavailable".
    assert.equal(res.body.providers.supabase.healthy, false);
    assert.ok(res.body.providers.supabase.error, 'the reason must be reported');
  });
});

// ------------------------------------------------------------ copy map

describe('GET /api/cloud/files/:id/copies', () => {
  test('a fresh upload reports its real copies', async () => {
    const api = await signedIn();
    const file = await uploadOne(api);

    const res = await api.get(`/api/cloud/files/${file.id}/copies`);
    assert.equal(res.status, 200);
    assert.ok(res.body.count >= 1, 'the local copy exists');
    assert.ok(Array.isArray(res.body.copies));
    const local = res.body.copies.find((c) => c.provider === 'local');
    assert.ok(local, 'the local copy must be listed');
  });

  test('another user cannot read the copy map', async () => {
    const owner = await signedIn();
    const file = await uploadOne(owner);
    const intruder = await signedIn();

    const res = await intruder.get(`/api/cloud/files/${file.id}/copies`);
    assert.equal(res.status, 403);
  });

  test('a missing file is 404, not an empty list', async () => {
    const api = await signedIn();
    assert.equal((await api.get('/api/cloud/files/does-not-exist/copies')).status, 404);
  });
});

// ------------------------------------------------------------ mirror repair

describe('POST /api/cloud/files/:id/mirror', () => {
  test('refuses when the server has no Supabase Storage', async () => {
    const api = await signedIn();
    const file = await uploadOne(api);

    const res = await api.post(`/api/cloud/files/${file.id}/mirror`, {});
    assert.equal(res.status, 503);
    assert.equal(res.body.code, 'STORAGE_NOT_CONFIGURED');
  });

  test('a failed remote write is reported and the file is unchanged', async () => {
    const api = await signedIn(configured);
    const file = await uploadOne(api);

    const res = await api.post(`/api/cloud/files/${file.id}/mirror`, {});
    // The endpoint does not resolve, so this is either a recorded mirror failure
    // or a source read failure — both are honest failures, never a false success.
    assert.ok([502, 409].includes(res.status), `unexpected status ${res.status}: ${JSON.stringify(res.body)}`);
    assert.ok(res.body.error, 'the reason must be returned');

    // The file must still be there and still downloadable from its local copy.
    const after = await api.get(`/api/cloud/files/${file.id}/copies`);
    assert.equal(after.body.count >= 1, true);
    const downloaded = await download(api, configured.baseUrl, file.id);
    assert.equal(downloaded.status, 200, 'a failed mirror must not affect the original');
  });

  test('another user cannot mirror someone else\'s file', async () => {
    const owner = await signedIn(configured);
    const file = await uploadOne(owner);
    const intruder = await signedIn(configured);

    const res = await intruder.post(`/api/cloud/files/${file.id}/mirror`, {});
    assert.equal(res.status, 403);
  });

  test('a missing file is 404', async () => {
    const api = await signedIn(configured);
    assert.equal((await api.post('/api/cloud/files/nope/mirror', {})).status, 404);
  });
});

// ------------------------------------------------------------ admin health

describe('GET /api/admin/storage', () => {
  test('requires admin, not just a user session', async () => {
    const api = await signedIn(configured);
    const res = await api.get('/api/admin/storage');
    // A normal signed-in user is not an admin.
    assert.ok([401, 403].includes(res.status), `got ${res.status}`);
  });

  test('anonymous access is refused', async () => {
    const anon = new Client(configured.baseUrl);
    assert.equal((await anon.get('/api/admin/storage')).status, 401);
  });
});

// ------------------------------------------------------------ upload path

describe('uploading with a second destination configured', () => {
  test('an upload still succeeds when the mirror destination is unreachable', async () => {
    // This is the rule that matters most: a broken mirror must never cost the
    // user their upload.
    const api = await signedIn(configured);
    const file = await uploadOne(api, 'resilient.txt', 'mirror must not block this');

    // The record must say the mirror failed rather than pretend it worked.
    const copies = await api.get(`/api/cloud/files/${file.id}/copies`);
    assert.equal(copies.body.count >= 1, true);
    assert.equal(copies.body.copies.some((c) => c.provider === 'supabase'), false,
      'a failed mirror must not claim a Supabase copy');

    // And the bytes must still be readable.
    const downloaded = await download(api, configured.baseUrl, file.id);
    assert.equal(downloaded.status, 200);
    assert.equal(downloaded.text, 'mirror must not block this');
  });

  test('an explicit telegram-only target is honoured', async () => {
    const api = await signedIn(configured);
    const file = await uploadOne(api, 'tg-only.txt', 'tg only', { storageTarget: 'telegram' });
    const copies = await api.get(`/api/cloud/files/${file.id}/copies`);
    assert.equal(copies.body.copies.some((c) => c.provider === 'supabase'), false);
  });
});

// ------------------------------------------------------------ schema

describe('the setup file documents the new columns', () => {
  test('SETUP-ALL.sql creates the mirror columns and the bucket', () => {
    const setup = fs.readFileSync(path.resolve('supabase/SETUP-ALL.sql'), 'utf8');
    for (const column of ['supabase_key', 'supabase_bucket', 'mirrored_at', 'mirror_error']) {
      assert.ok(setup.includes(column), `SETUP-ALL.sql is missing ${column}`);
    }
    assert.match(setup, /insert into storage\.buckets/);
    assert.match(setup, /'talecloud-files', 'talecloud-files', false/,
      'the bucket must be private');
  });
});
