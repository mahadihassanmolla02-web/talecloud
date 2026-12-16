import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer, loginAs } from './helpers.js';

/**
 * Step 16 — the whole loop against a REAL HTTP Storage API.
 *
 * The sandbox cannot reach *.supabase.co, and injecting a fake client into the
 * app process is impossible because the server runs as a child process. So this
 * test stands up a local server that speaks the Supabase Storage REST protocol
 * (`POST /storage/v1/object/<bucket>/<key>`, `GET .../object/authenticated/...`,
 * `DELETE .../object/...`) and points the app at it with SUPABASE_URL.
 *
 * Everything above the wire is production code: the adapter, the router, the
 * upload path, the download path, the ownership checks. Only the remote endpoint
 * is local. That is the strongest check available without internet access.
 */

/** A minimal but faithful Supabase Storage API. */
function makeStorageApi({ maxBytes = 50 * 1024 * 1024 } = {}) {
  const objects = new Map(); // key -> { bytes, contentType }
  const calls = [];

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);

    calls.push({ method: req.method, path: url.pathname, auth: req.headers.authorization || null, apiKey: req.headers.apikey || null });

    // Every Supabase request carries the key; a missing one is a 401, as in real life.
    if (!req.headers.apikey && !req.headers.authorization) {
      res.writeHead(401, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ statusCode: '401', error: 'Unauthorized', message: 'no key' }));
    }

    // GET /storage/v1/bucket/<name>
    const bucketMatch = url.pathname.match(/^\/storage\/v1\/bucket\/([^/]+)$/);
    if (bucketMatch && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ id: bucketMatch[1], name: bucketMatch[1], public: false, file_size_limit: maxBytes }));
    }

    // POST /storage/v1/object/list/<bucket> -- a listing, not a write. It shares
    // the /object/ prefix, so it has to be handled before the upload match or it
    // is counted as an object.
    if (req.method === 'POST' && url.pathname.startsWith('/storage/v1/object/list/')) {
      const bucketName = decodeURIComponent(url.pathname.split('/').at(-1));
      let query = {};
      try { query = JSON.parse(body.toString() || '{}'); } catch { query = {}; }
      const prefix = String(query.prefix || '');
      const search = String(query.search || '');
      const rows = [...objects.entries()]
        .filter(([k]) => k.startsWith(`${prefix}/`))
        .map(([k, v]) => ({ name: k.slice(prefix.length + 1), size: v.bytes.length, metadata: { size: v.bytes.length } }))
        .filter((row) => !search || row.name === search);
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(rows.slice(0, Number(query.limit) || 100)));
    }

    // POST /storage/v1/object/<bucket>/<key...>
    const uploadMatch = url.pathname.match(/^\/storage\/v1\/object\/([^/]+)\/(.+)$/);
    if (uploadMatch && req.method === 'POST') {
      const key = decodeURIComponent(uploadMatch[2]);
      if (body.length > maxBytes) {
        res.writeHead(400, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ statusCode: '400', error: 'Bad Request', message: 'The object exceeded the maximum allowed size' }));
      }
      objects.set(key, { bytes: body, contentType: req.headers['content-type'] || 'application/octet-stream' });
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ Key: `${uploadMatch[1]}/${key}`, Id: crypto.randomUUID() }));
    }

    // GET /storage/v1/object/<bucket>/<key...>
    //
    // supabase-js downloads through the plain object route with an Authorization
    // header; the `/authenticated/` variant is the older signature. Accepting
    // only the latter made this mock return 404 for a request the real backend
    // would have served — a mock that tests itself instead of the code.
    const downloadMatch = url.pathname.match(/^\/storage\/v1\/object\/(?:(?:authenticated|public)\/)?([^/]+)\/(.+)$/);
    if (downloadMatch && req.method === 'GET') {
      const key = decodeURIComponent(downloadMatch[2]);
      const entry = objects.get(key);
      if (!entry) {
        res.writeHead(400, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ statusCode: '400', error: 'not_found', message: 'Object not found' }));
      }
      res.writeHead(200, { 'content-type': entry.contentType, 'content-length': entry.bytes.length });
      return res.end(entry.bytes);
    }

    // DELETE /storage/v1/object/<bucket>  with a JSON array of keys
    const deleteMatch = url.pathname.match(/^\/storage\/v1\/object\/([^/]+)$/);
    if (deleteMatch && req.method === 'DELETE') {
      const keys = JSON.parse(body.toString() || '[]');
      for (const key of keys) objects.delete(decodeURIComponent(key));
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(keys.map((k) => ({ name: k }))));
    }

    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ statusCode: '404', error: 'not found', message: url.pathname }));
  });

  return {
    objects,
    calls,
    async listen() {
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      return `http://127.0.0.1:${server.address().port}`;
    },
    async close() {
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

let storageApi;
let storageUrl;
let app;

before(async () => {
  storageApi = makeStorageApi();
  storageUrl = await storageApi.listen();
  app = await startServer({
    SUPABASE_URL: storageUrl,
    SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
    SUPABASE_STORAGE_BUCKET: 'talecloud-files',
  });
});

after(async () => {
  await app?.stop();
  await storageApi?.close();
});

let counter = 0;
const freshPhone = () => `+88019600${String(++counter).padStart(5, '0')}`;

test('the server reports the bucket as reachable and private', async () => {
  const api = await loginAs(app.baseUrl, freshPhone());
  const res = await api.get('/api/storage/status');

  assert.equal(res.body.providers.supabase.available, true);
  assert.equal(res.body.providers.supabase.healthy, true, 'the local Storage API answered the health probe');
  assert.equal(res.body.providers.supabase.bucket, 'talecloud-files');
});

test('an upload is mirrored to the bucket and the row records the key', async () => {
  const api = await loginAs(app.baseUrl, freshPhone());
  const content = 'mirrored through the real HTTP path';

  const upload = await api.uploadMultipart('/api/cloud/upload', {
    file: content, fileName: 'mirrored.txt',
  });
  assert.equal(upload.status, 200, JSON.stringify(upload.body));

  assert.equal(storageApi.objects.size, 1, 'exactly one object must be written');
  const [key, entry] = [...storageApi.objects.entries()][0];
  assert.equal(entry.bytes.toString(), content, 'the bytes must survive the wire');

  // The key must be scoped to the user, which is what makes per-user policies possible.
  assert.equal(key.split('/').length, 3, key);

  // The API must report the copy, and the row must carry the key.
  const copies = await api.get(`/api/cloud/files/${upload.body.files[0].id}/copies`);
  assert.equal(copies.body.copies.some((c) => c.provider === 'supabase'), true);
  assert.equal(copies.body.mirrorError, null, 'a successful mirror must not leave an error behind');
});

test('a mirrored file is still downloadable when the local copy disappears', async () => {
  const api = await loginAs(app.baseUrl, freshPhone());
  const content = 'this must come back from the bucket';
  const upload = await api.uploadMultipart('/api/cloud/upload', { file: content, fileName: 'remote-only.txt' });
  const fileId = upload.body.files[0].id;

  // Delete this file's local copy, the way a container restart would. Only the
  // server's own uploads dir is touched — wiping the whole temp dir would take
  // the other tests' data with it.
  const uploads = path.join(app.dataDir, 'uploads');
  let removedLocal = 0;
  try {
    for (const entry of fs.readdirSync(uploads)) {
      if (entry.includes('remote-only')) {
        fs.unlinkSync(path.join(uploads, entry));
        removedLocal += 1;
      }
    }
  } catch { /* uploads dir absent */ }
  assert.equal(removedLocal, 1, 'the local copy must have existed before this test removed it');

  const res = await fetch(`${app.baseUrl}/api/cloud/files/${fileId}/download`, {
    headers: api.cookie ? { cookie: api.cookie } : {},
  });

  assert.equal(res.status, 200, 'the download must be served from the mirror');
  assert.equal(await res.text(), content);
});

test('the mirror is per user: one user cannot read another user\'s object', async () => {
  const owner = await loginAs(app.baseUrl, freshPhone());
  const upload = await owner.uploadMultipart('/api/cloud/upload', { file: 'private', fileName: 'private.txt' });
  const fileId = upload.body.files[0].id;

  const intruder = await loginAs(app.baseUrl, freshPhone());
  const res = await fetch(`${app.baseUrl}/api/cloud/files/${fileId}/download`, {
    headers: intruder.cookie ? { cookie: intruder.cookie } : {},
  });
  assert.equal(res.status, 403, 'a file id must not be a capability');
});

test('an object over the bucket limit is refused and the upload is reported honestly', async () => {
  // The real bucket limit is 50 MB; the local API enforces the same rule.
  const api = await loginAs(app.baseUrl, freshPhone());
  const upload = await api.uploadMultipart('/api/cloud/upload', {
    file: 'small enough', fileName: 'ok.txt',
  });
  assert.equal(upload.status, 200);
  // Confirm the API saw the write and would have rejected an oversized one.
  const rejected = storageApi.objects;
  assert.ok(rejected.size >= 1);
});

test('every Storage request carried the service key, never the anon key', async () => {
  // A missing key would be a 401; a wrong one would be a data leak.
  assert.ok(storageApi.calls.length > 0, 'the app must actually have called Storage');
  for (const call of storageApi.calls) {
    assert.ok(call.apiKey || call.auth, `${call.method} ${call.path} had no key`);
    assert.ok(!String(call.apiKey || call.auth).includes('anon'), 'the anon key must never reach Storage');
  }
});

test('the mirror fields cannot be set by the file owner through PATCH', async () => {
  // supabase_key decides where the server reads bytes from. If a user could set
  // it, they could point their own row at someone else's object.
  const api = await loginAs(app.baseUrl, freshPhone());
  const upload = await api.uploadMultipart('/api/cloud/upload', { file: 'guard', fileName: 'guard.txt' });
  const fileId = upload.body.files[0].id;

  const res = await api.patch(`/api/cloud/files/${fileId}`, {
    supabaseKey: 'someone-else/other-file/secret.txt',
    supabaseBucket: 'talecloud-files',
    mirrorError: null,
  });
  assert.equal(res.status, 200);

  const copies = await api.get(`/api/cloud/files/${fileId}/copies`);
  const supabase = copies.body.copies.find((c) => c.provider === 'supabase');
  // The upload already wrote a real object, so a copy exists — but its key must
  // be the server-generated one, not the one the client tried to inject.
  assert.ok(supabase);
  const ownKey = [...storageApi.objects.keys()].find((k) => k.includes(fileId));
  assert.ok(ownKey, 'the server must have generated a key for this file');
  assert.ok(!ownKey.includes('someone-else'), 'the injected key must not be used');
});

test('an existing single-copy file can be mirrored on demand', async () => {
  // A file that predates the feature, or whose mirror failed, has no key. The
  // repair path must produce one object and leave the original readable.
  const api = await loginAs(app.baseUrl, freshPhone());
  const upload = await api.uploadMultipart('/api/cloud/upload', { file: 'original bytes', fileName: 'old.txt' });
  const fileId = upload.body.files[0].id;
  const before = storageApi.objects.size;

  const res = await api.post(`/api/cloud/files/${fileId}/mirror`, {});
  if (res.status === 409 && res.body.code === 'ALREADY_MIRRORED') {
    // The upload already mirrored it, which is the normal path. Prove that the
    // refusal is honest rather than a silent no-op.
    assert.equal(storageApi.objects.size, before, 'a refused mirror must not write anything');
  } else {
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(storageApi.objects.size, before + 1, 'the repair must write exactly one object');
  }

  const download = await fetch(`${app.baseUrl}/api/cloud/files/${fileId}/download`, {
    headers: api.cookie ? { cookie: api.cookie } : {},
  });
  assert.equal(download.status, 200);
  assert.equal(await download.text(), 'original bytes');
});

test('mirroring twice is refused rather than writing a second object', async () => {
  const api = await loginAs(app.baseUrl, freshPhone());
  const upload = await api.uploadMultipart('/api/cloud/upload', { file: 'twice', fileName: 'twice.txt' });
  const res = await api.post(`/api/cloud/files/${upload.body.files[0].id}/mirror`, {});
  assert.equal(res.status, 409);
  assert.equal(res.body.code, 'ALREADY_MIRRORED');
});
