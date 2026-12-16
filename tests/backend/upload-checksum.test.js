import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { startServer, loginAs } from './helpers.js';

let ctx;
before(async () => { ctx = await startServer(); });
after(async () => { await ctx?.stop(); });

let counter = 0;
async function freshUser() {
  counter += 1;
  return loginAs(ctx.baseUrl, `+88019500${String(counter).padStart(5, '0')}`);
}

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/** Open a chunk session and return it. */
async function startSession(api, { fileName = 'big.bin', totalSize, chunkSize = 262144, sha256 } = {}) {
  const res = await api.post('/api/cloud/uploads', {
    fileName, totalSize, chunkSize, target: 'cloud', ...(sha256 ? { sha256 } : {}),
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body;
}

async function putChunks(api, session, buffer, chunkSize) {
  const total = session.totalChunks;
  for (let index = 0; index < total; index += 1) {
    const start = index * chunkSize;
    const slice = buffer.subarray(start, Math.min(start + chunkSize, buffer.length));
    const res = await api.putChunk(session.uploadId, index, slice);
    assert.ok(res.status < 400, `chunk ${index} failed: ${JSON.stringify(res.body)}`);
  }
}

// ---------------------------------------------------------------- whole-file integrity

test('a correct whole-file checksum lets the upload complete', async () => {
  const api = await freshUser();
  const data = crypto.randomBytes(700 * 1024); // 3 chunks at 256 KB
  const session = await startSession(api, { totalSize: data.length, sha256: sha(data) });
  await putChunks(api, session, data, 262144);

  const res = await api.post(`/api/cloud/uploads/${session.uploadId}/complete`, { folderId: null, target: 'cloud' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.files[0].size, data.length);
});

test('a wrong checksum rejects the upload and saves nothing', async () => {
  const api = await freshUser();
  const data = crypto.randomBytes(600 * 1024);
  const session = await startSession(api, { totalSize: data.length, sha256: 'a'.repeat(64) });
  await putChunks(api, session, data, 262144);

  const res = await api.post(`/api/cloud/uploads/${session.uploadId}/complete`, { folderId: null, target: 'cloud' });
  assert.equal(res.status, 422, 'a checksum mismatch must be refused');
  assert.equal(res.body.code, 'CHECKSUM_MISMATCH');

  const cloud = await api.get('/api/cloud/data');
  assert.equal(cloud.body.files.length, 0, 'a corrupt upload must never appear in the cloud');
});

test('the error names both digests so the client can report it', async () => {
  const api = await freshUser();
  const data = crypto.randomBytes(300 * 1024);
  const expected = 'b'.repeat(64);
  const session = await startSession(api, { totalSize: data.length, sha256: expected });
  await putChunks(api, session, data, 262144);

  const res = await api.post(`/api/cloud/uploads/${session.uploadId}/complete`, { folderId: null, target: 'cloud' });
  assert.equal(res.body.expected, expected);
  assert.equal(res.body.actual, sha(data));
  assert.notEqual(res.body.actual, res.body.expected);
});

test('a session without a checksum still works (backwards compatible)', async () => {
  const api = await freshUser();
  const data = crypto.randomBytes(300 * 1024);
  const session = await startSession(api, { totalSize: data.length });
  assert.equal(session.checksumExpected, false);
  await putChunks(api, session, data, 262144);

  const res = await api.post(`/api/cloud/uploads/${session.uploadId}/complete`, { folderId: null, target: 'cloud' });
  assert.equal(res.status, 200);
});

test('a malformed checksum is ignored rather than stored', async () => {
  const api = await freshUser();
  const data = crypto.randomBytes(300 * 1024);
  const session = await startSession(api, { totalSize: data.length, sha256: 'not-a-hash' });
  assert.equal(session.checksumExpected, false, 'a malformed digest must not be trusted');
});

test('the declared checksum survives a resume', async () => {
  const api = await freshUser();
  const data = crypto.randomBytes(600 * 1024);
  const digest = sha(data);
  const session = await startSession(api, { totalSize: data.length, sha256: digest });

  // Send only the first chunk, then "resume" the session.
  const first = data.subarray(0, 262144);
  await api.putChunk(session.uploadId, 0, first);

  const resumed = await api.post('/api/cloud/uploads', {
    fileName: 'big.bin', totalSize: data.length, chunkSize: 262144,
    uploadId: session.uploadId, target: 'cloud',
  });
  assert.equal(resumed.status, 200);
  assert.equal(resumed.body.resumed, true);

  // Finish the remaining chunks; the original digest must still be enforced.
  for (let index = 1; index < session.totalChunks; index += 1) {
    const start = index * 262144;
    await api.putChunk(session.uploadId, index, data.subarray(start, Math.min(start + 262144, data.length)));
  }
  const done = await api.post(`/api/cloud/uploads/${session.uploadId}/complete`, { folderId: null, target: 'cloud' });
  assert.equal(done.status, 200, 'the resumed upload must still verify against the original digest');
});

test('a mismatched chunk is rejected at the chunk level too', async () => {
  const api = await freshUser();
  const data = crypto.randomBytes(300 * 1024);
  const session = await startSession(api, { totalSize: data.length });

  const res = await api.putChunk(session.uploadId, 0, data.subarray(0, 262144), 'f'.repeat(64));
  assert.equal(res.status, 400, 'a bad per-chunk hash must be refused');
  assert.match(String(res.body.error), /checksum/i);
});

// ---------------------------------------------------------------- large-file safety

test('the 2 GB ceiling is enforced with a clear message', async () => {
  const api = await freshUser();
  const res = await api.post('/api/cloud/uploads', {
    fileName: 'too-big.bin',
    totalSize: 3 * 1024 * 1024 * 1024,
    chunkSize: 262144,
    target: 'cloud',
  });
  assert.equal(res.status, 413);
  assert.match(String(res.body.error), /2 GB/);
});

test('assembling does not read the whole file into memory', () => {
  const source = fs.readFileSync(path.resolve('server/chunk-uploads/store.js'), 'utf8');
  // The assembly loop must read one part at a time, never the whole upload.
  const assemble = source.slice(source.indexOf('export function assembleChunks'));
  const body = assemble.slice(0, assemble.indexOf('export function', 10));
  assert.match(body, /fs\.readFileSync\(partPath\)/, 'chunks are read one at a time');
  assert.ok(!body.includes('Promise.all('), 'assembly must not read every chunk concurrently');
});

test('the whole-file hasher streams instead of buffering', () => {
  const source = fs.readFileSync(path.resolve('server/chunk-uploads/store.js'), 'utf8');
  const fn = source.slice(source.indexOf('export function hashAssembledFile'));
  const body = fn.slice(0, fn.indexOf('export function', 10));
  assert.match(body, /fs\.readSync\(/, 'must read the file in bounded blocks');
  assert.ok(!/readFileSync\s*\(/.test(body), 'must never buffer the whole file');
  assert.match(body, /4 \* 1024 \* 1024/, 'block size is bounded');
});

test('hashAssembledFile returns the real digest of a file on disk', async () => {
  const { hashAssembledFile } = await import('../../server/chunk-uploads/store.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tale-hash-'));
  const filePath = path.join(dir, 'sample.bin');
  const data = crypto.randomBytes(9 * 1024 * 1024 + 123); // > two 4 MB read blocks
  fs.writeFileSync(filePath, data);

  assert.equal(hashAssembledFile(filePath), sha(data));
  assert.equal(hashAssembledFile(path.join(dir, 'missing.bin')), null);
});
