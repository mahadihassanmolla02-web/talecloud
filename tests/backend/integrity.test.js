import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, Client, loginAs } from './helpers.js';

/**
 * Step 13 — file integrity.
 *
 * The point of these tests is that the report tells the truth about what is on
 * disk: a healthy file says verified, a deleted local copy says missing, a
 * tampered file says mismatch. A report that always says "fine" would be worse
 * than no report.
 */

let ctx;
before(async () => { ctx = await startServer(); });
after(async () => { await ctx?.stop(); });

let counter = 0;
async function freshUser() {
  counter += 1;
  return loginAs(ctx.baseUrl, `+88019300${String(counter).padStart(5, '0')}`);
}

async function upload(api, name = 'file.txt', body = 'integrity-bytes') {
  const res = await api.uploadMultipart('/api/cloud/upload', { file: Buffer.from(body), fileName: name });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.files[0];
}

const uploadsDir = () => path.join(ctx.dataDir, 'uploads');

// ---------------------------------------------------------------- auth

test('the integrity report requires authentication', async () => {
  const anon = new Client(ctx.baseUrl);
  assert.equal((await anon.get('/api/cloud/integrity')).status, 401);
});

test('repair requires authentication and ownership', async () => {
  const alice = await freshUser();
  const bob = await freshUser();
  const file = await upload(alice, 'owned.txt');

  const anon = new Client(ctx.baseUrl);
  assert.equal((await anon.post(`/api/cloud/files/${file.id}/repair`, {})).status, 401);
  assert.equal((await bob.post(`/api/cloud/files/${file.id}/repair`, {})).status, 404);
});

// ---------------------------------------------------------------- healthy files

test('a freshly uploaded file reports as verified', async () => {
  const api = await freshUser();
  const body = 'exact-known-content';
  const file = await upload(api, 'known.txt', body);

  const res = await api.get('/api/cloud/integrity');
  assert.equal(res.status, 200);
  const entry = res.body.files.find((item) => item.id === file.id);
  assert.ok(entry, 'the file must appear in the report');
  assert.equal(entry.state, 'verified');
  assert.equal(entry.recordedSize, body.length);
  assert.equal(entry.actualSize, body.length);
  assert.equal(
    entry.recordedSha256,
    crypto.createHash('sha256').update(body).digest('hex'),
    'the recorded digest must be the digest of the bytes stored'
  );
});

test('the summary counts health correctly', async () => {
  const api = await freshUser();
  await upload(api, 'a.txt', 'aaa');
  await upload(api, 'b.txt', 'bbbb');

  const res = await api.get('/api/cloud/integrity');
  assert.equal(res.body.files.length, 2);
  assert.equal(res.body.healthy, 2);
  assert.deepEqual(res.body.problems, []);
  assert.equal(res.body.counts.verified, 2);
});

// ---------------------------------------------------------------- real damage

test('a deleted local copy is reported as missing, not skipped', async () => {
  const api = await freshUser();
  const file = await upload(api, 'vanish.txt', 'will-be-deleted');

  const onDisk = path.join(uploadsDir(), path.basename(file.localPath || ''));
  if (file.localPath && fs.existsSync(onDisk)) fs.rmSync(onDisk);

  const res = await api.get('/api/cloud/integrity');
  const entry = res.body.files.find((item) => item.id === file.id);
  assert.equal(entry.state, 'missing-local');
  assert.equal(entry.localPresent, false);
  assert.ok(res.body.problems.some((p) => p.id === file.id), 'the problem must be surfaced');
});

test('a tampered file of the same size is caught by the digest', async () => {
  const api = await freshUser();
  const body = 'abcdefghij';
  const file = await upload(api, 'tamper.txt', body);

  const onDisk = path.join(uploadsDir(), path.basename(file.localPath));
  assert.ok(fs.existsSync(onDisk), 'the local copy must exist before tampering');
  fs.writeFileSync(onDisk, 'ABCDEFGHIJ'); // same length, different bytes

  const res = await api.get('/api/cloud/integrity');
  const entry = res.body.files.find((item) => item.id === file.id);
  assert.equal(entry.state, 'checksum-mismatch', 'a same-size corruption must not pass');
  assert.notEqual(entry.actualSha256, entry.recordedSha256);
});

test('a truncated file is reported as a size mismatch', async () => {
  const api = await freshUser();
  const file = await upload(api, 'truncate.txt', 'this content will be cut short');

  const onDisk = path.join(uploadsDir(), path.basename(file.localPath));
  fs.writeFileSync(onDisk, 'this');

  const res = await api.get('/api/cloud/integrity');
  const entry = res.body.files.find((item) => item.id === file.id);
  assert.equal(entry.state, 'size-mismatch');
  assert.ok(entry.detail.includes('recorded'));
});

test('the report distinguishes "no digest recorded" from "verified"', async () => {
  const api = await freshUser();
  const file = await upload(api, 'legacy.txt', 'old-style');

  // Simulate a pre-Step-13 row: correct bytes, but no digest on record.
  await api.patch(`/api/cloud/files/${file.id}`, { sha256: null });

  const res = await api.get('/api/cloud/integrity');
  const entry = res.body.files.find((item) => item.id === file.id);
  assert.ok(['size-verified', 'verified'].includes(entry.state));
  if (entry.state === 'size-verified') {
    assert.ok(entry.detail.includes('cannot be proven'),
      'the report must not overstate what it knows');
  }
});

// ---------------------------------------------------------------- scoping

test('one user never sees another user\'s files in the report', async () => {
  const alice = await freshUser();
  const bob = await freshUser();
  await upload(alice, 'alice.txt', 'alice');

  const bobReport = await bob.get('/api/cloud/integrity');
  assert.equal(bobReport.body.files.length, 0);
  assert.equal(bobReport.body.healthy, 0);
});

test('the report can be narrowed with ids', async () => {
  const api = await freshUser();
  const first = await upload(api, 'one.txt', '111');
  await upload(api, 'two.txt', '222');

  const res = await api.get(`/api/cloud/integrity?ids=${first.id}`);
  assert.equal(res.body.files.length, 1);
  assert.equal(res.body.files[0].id, first.id);
});

test('trashed files are checked too, so a restore is not a surprise', async () => {
  const api = await freshUser();
  const file = await upload(api, 'binned.txt', 'binned');
  await api.post('/api/cloud/files/bulk', { action: 'trash', ids: [file.id] });

  const res = await api.get('/api/cloud/integrity');
  assert.ok(res.body.files.some((item) => item.id === file.id));
});

// ---------------------------------------------------------------- repair safety

test('repair refuses when there is no other copy to restore from', async () => {
  const api = await freshUser();
  const file = await upload(api, 'onlycopy.txt', 'only copy here');

  const onDisk = path.join(uploadsDir(), path.basename(file.localPath));
  fs.rmSync(onDisk);

  // Uploaded without Telegram credentials, so there is no remote copy.
  const res = await api.post(`/api/cloud/files/${file.id}/repair`, {});
  assert.ok([409, 502].includes(res.status), `unexpected status ${res.status}`);
  assert.ok(res.body.error);
});

test('repair never invents bytes', async () => {
  const api = await freshUser();
  const file = await upload(api, 'nobytes.txt', 'abcdef');

  const onDisk = path.join(uploadsDir(), path.basename(file.localPath));
  fs.rmSync(onDisk);

  await api.post(`/api/cloud/files/${file.id}/repair`, {});
  // Whatever happened, the file must NOT have appeared with fabricated content.
  const res = await api.get('/api/cloud/integrity');
  const entry = res.body.files.find((item) => item.id === file.id);
  assert.notEqual(entry.state, 'verified', 'an unrepaired file must never report as verified');
});

test('a digest cannot be silently replaced', async () => {
  const api = await freshUser();
  const file = await upload(api, 'immutable.txt', 'original');

  const before = (await api.get('/api/cloud/integrity')).body.files.find((f) => f.id === file.id);
  const forged = 'f'.repeat(64);
  await api.patch(`/api/cloud/files/${file.id}`, { sha256: forged });

  const after = (await api.get('/api/cloud/integrity')).body.files.find((f) => f.id === file.id);
  assert.equal(after.recordedSha256, before.recordedSha256,
    'a forged digest must not become the new reference value');
});

test('integrity checking is a read-only operation', async () => {
  const api = await freshUser();
  const file = await upload(api, 'readonly.txt', 'unchanged');
  const onDisk = path.join(uploadsDir(), path.basename(file.localPath));
  const before = fs.readFileSync(onDisk, 'utf8');

  await api.get('/api/cloud/integrity');
  await api.get('/api/cloud/integrity');

  assert.equal(fs.readFileSync(onDisk, 'utf8'), before, 'checking must not modify the file');
});
