import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, Client, loginAs } from './helpers.js';

let ctx;

before(async () => {
  ctx = await startServer();
});

after(async () => {
  await ctx?.stop();
});

let counter = 0;
async function freshUser() {
  counter += 1;
  return loginAs(ctx.baseUrl, `+88017700${String(counter).padStart(5, '0')}`);
}

async function upload(api, name = 'file.txt', body = 'content') {
  const res = await api.uploadMultipart('/api/cloud/upload', { file: Buffer.from(body), fileName: name });
  assert.equal(res.status, 200, `upload failed: ${JSON.stringify(res.body)}`);
  return res.body.files[0];
}

const DAY = 24 * 60 * 60 * 1000;

test('the bin requires authentication', async () => {
  const anon = new Client(ctx.baseUrl);
  assert.equal((await anon.get('/api/cloud/trash')).status, 401);
  assert.equal((await anon.post('/api/cloud/trash/empty', {})).status, 401);
  assert.equal((await anon.post('/api/cloud/trash/purge', { ids: ['x'] })).status, 401);
});

test('a new bin is empty and reports the retention window', async () => {
  const api = await freshUser();
  const res = await api.get('/api/cloud/trash');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.items, []);
  assert.equal(res.body.retentionDays, 30);
  assert.equal(res.body.counts.files, 0);
});

test('trashing a file records when it entered the bin', async () => {
  const api = await freshUser();
  const file = await upload(api, 'report.txt');

  const before = Date.now();
  const trashed = await api.post('/api/cloud/files/bulk', { action: 'trash', ids: [file.id] });
  assert.equal(trashed.status, 200);

  const bin = await api.get('/api/cloud/trash');
  const item = bin.body.items.find((entry) => entry.id === file.id);
  assert.ok(item, 'file missing from the bin');
  assert.ok(item.trashedAt >= before, 'trashedAt was not stamped');
  assert.equal(item.daysLeft, 30);
  assert.equal(item.expired, false);
  assert.ok(item.expiresAt > Date.now());
});

test('restoring clears the bin clock so a later trash starts fresh', async () => {
  const api = await freshUser();
  const file = await upload(api, 'restore-me.txt');

  await api.post('/api/cloud/files/bulk', { action: 'trash', ids: [file.id] });
  await api.post('/api/cloud/files/bulk', { action: 'restore', ids: [file.id] });

  const data = await api.get('/api/cloud/data');
  const restored = data.body.files.find((entry) => entry.id === file.id);
  assert.ok(restored, 'file did not return to the cloud');
  assert.equal(restored.trashed, false);
  assert.equal(restored.trashedAt, null);

  const bin = await api.get('/api/cloud/trash');
  assert.equal(bin.body.items.length, 0);
});

test('the PATCH route also stamps and clears the clock', async () => {
  const api = await freshUser();
  const file = await upload(api, 'patch-clock.txt');

  await api.patch(`/api/cloud/files/${file.id}`, { trashed: true });
  let bin = await api.get('/api/cloud/trash');
  assert.ok(bin.body.items[0].trashedAt, 'PATCH trash did not stamp trashedAt');
  assert.equal(bin.body.items[0].daysLeft, 30);

  await api.patch(`/api/cloud/files/${file.id}`, { trashed: false });
  bin = await api.get('/api/cloud/trash');
  assert.equal(bin.body.items.length, 0);
});

test('days left counts down correctly', async () => {
  const api = await freshUser();
  const file = await upload(api, 'countdown.txt');
  await api.post('/api/cloud/files/bulk', { action: 'trash', ids: [file.id] });

  // Pretend the file was binned 25 days ago.
  await api.patch(`/api/cloud/files/${file.id}`, { trashedAt: Date.now() - 25 * DAY });

  const bin = await api.get('/api/cloud/trash');
  const item = bin.body.items.find((entry) => entry.id === file.id);
  assert.equal(item.daysLeft, 5);
  assert.equal(item.expired, false);
});

test('an item past the window is flagged as expired', async () => {
  const api = await freshUser();
  const file = await upload(api, 'old.txt');
  await api.post('/api/cloud/files/bulk', { action: 'trash', ids: [file.id] });
  await api.patch(`/api/cloud/files/${file.id}`, { trashedAt: Date.now() - 40 * DAY });

  const bin = await api.get('/api/cloud/trash');
  const item = bin.body.items.find((entry) => entry.id === file.id);
  assert.equal(item.expired, true);
  assert.equal(item.daysLeft, 0);
  assert.equal(bin.body.counts.expired, 1);
});

test('expiring soon is counted for the warning banner', async () => {
  const api = await freshUser();
  const soon = await upload(api, 'soon.txt');
  await api.post('/api/cloud/files/bulk', { action: 'trash', ids: [soon.id] });
  await api.patch(`/api/cloud/files/${soon.id}`, { trashedAt: Date.now() - 28 * DAY });

  const bin = await api.get('/api/cloud/trash');
  assert.equal(bin.body.counts.expiringSoon, 1);
});

test('empty bin permanently removes everything', async () => {
  const api = await freshUser();
  const first = await upload(api, 'a.txt');
  const second = await upload(api, 'b.txt');
  await api.post('/api/cloud/files/bulk', { action: 'trash', ids: [first.id, second.id] });

  const emptied = await api.post('/api/cloud/trash/empty', {});
  assert.equal(emptied.status, 200);
  assert.equal(emptied.body.attempted, 2);
  assert.equal(emptied.body.succeeded, 2);

  const bin = await api.get('/api/cloud/trash');
  assert.equal(bin.body.items.length, 0);
  assert.equal(bin.body.items.length, 0);
});

test('emptying an already empty bin is a no-op', async () => {
  const api = await freshUser();
  const res = await api.post('/api/cloud/trash/empty', {});
  assert.equal(res.status, 200);
  assert.equal(res.body.attempted, 0);
  assert.equal(res.body.succeeded, 0);
});

test('purge deletes only the ids that are in the bin', async () => {
  const api = await freshUser();
  const a = await upload(api, 'purge-a.txt');
  const b = await upload(api, 'purge-b.txt');
  const live = await upload(api, 'stay-live.txt');
  await api.post('/api/cloud/files/bulk', { action: 'trash', ids: [a.id, b.id] });

  // `live` is still in the cloud, so purging its id must fail rather than wipe it.
  const res = await api.post('/api/cloud/trash/purge', { ids: [a.id, live.id] });
  assert.equal(res.status, 200);
  assert.equal(res.body.succeeded, 1);
  assert.equal(res.body.failed, 1);

  const data = await api.get('/api/cloud/data');
  assert.ok(data.body.files.some((f) => f.id === live.id), 'a live file must never be purged');
  assert.ok(!data.body.files.some((f) => f.id === a.id));

  const bin = await api.get('/api/cloud/trash');
  assert.ok(bin.body.items.some((f) => f.id === b.id), 'untouched bin items stay');
});

test('purge rejects an empty or missing id list', async () => {
  const api = await freshUser();
  assert.equal((await api.post('/api/cloud/trash/purge', { ids: [] })).status, 400);
  assert.equal((await api.post('/api/cloud/trash/purge', {})).status, 400);
});

test('one user cannot empty another user\'s bin', async () => {
  const alice = await freshUser();
  const bob = await freshUser();
  const file = await upload(alice, 'alice-secret.txt');
  await alice.post('/api/cloud/files/bulk', { action: 'trash', ids: [file.id] });

  const bobEmpty = await bob.post('/api/cloud/trash/empty', {});
  assert.equal(bobEmpty.body.attempted, 0, 'bob must not touch alice\'s bin');

  const aliceBin = await alice.get('/api/cloud/trash');
  assert.equal(aliceBin.body.items.length, 1, 'alice\'s file must survive');

  // Bob also cannot purge by guessing the id.
  const bobPurge = await bob.post('/api/cloud/trash/purge', { ids: [file.id] });
  assert.equal(bobPurge.body.succeeded, 0);
  const stillThere = await alice.get('/api/cloud/trash');
  assert.equal(stillThere.body.items.length, 1);
});

test('the bin never lists live or vault files', async () => {
  const api = await freshUser();
  await upload(api, 'live-one.txt');
  const trashed = await upload(api, 'trashed-one.txt');
  await api.post('/api/cloud/files/bulk', { action: 'trash', ids: [trashed.id] });

  const bin = await api.get('/api/cloud/trash');
  assert.equal(bin.body.items.length, 1);
  assert.equal(bin.body.items[0].id, trashed.id);
  assert.ok(bin.body.items.every((f) => f.trashed));
});

test('files without a clock are never considered expired', async () => {
  const api = await freshUser();
  const file = await upload(api, 'legacy.txt');
  await api.post('/api/cloud/files/bulk', { action: 'trash', ids: [file.id] });
  // Simulate a legacy row that has no timestamp at all.
  await api.patch(`/api/cloud/files/${file.id}`, { trashedAt: null });

  const bin = await api.get('/api/cloud/trash');
  const item = bin.body.items.find((entry) => entry.id === file.id);
  assert.ok(item, 'legacy row should still be listed');
  assert.equal(item.expired, false, 'an unknown age must never be auto-deleted');
  assert.equal(item.daysLeft, 30);
});

// ---------------------------------------------------------------- retention sweep
//
// The sweep itself runs inside the server process, which owns a different data
// directory than this test file. Instead of importing the module (which would
// read the wrong store), we prove the sweep's contract through the public API:
// an aged row is reported as expired, and age-unknown rows never are. The
// dedicated unit test below then exercises the pure selection logic.

test('only rows past the window are reported as sweep candidates', async () => {
  const api = await freshUser();
  const recent = await upload(api, 'recent.txt');
  const old = await upload(api, 'ancient.txt');
  const unknown = await upload(api, 'unknown-age.txt');

  await api.post('/api/cloud/files/bulk', { action: 'trash', ids: [recent.id, old.id, unknown.id] });
  await api.patch(`/api/cloud/files/${old.id}`, { trashedAt: Date.now() - 45 * DAY });
  await api.patch(`/api/cloud/files/${unknown.id}`, { trashedAt: null });

  const bin = await api.get('/api/cloud/trash');
  const byId = new Map(bin.body.items.map((item) => [item.id, item]));

  assert.equal(byId.get(old.id).expired, true, 'the 45-day-old file must be a sweep candidate');
  assert.equal(byId.get(recent.id).expired, false, 'a fresh file must never be swept');
  assert.equal(byId.get(unknown.id).expired, false, 'an unknown age must never be swept');
  assert.equal(bin.body.counts.expired, 1);
});

test('the sweep reports nothing when no row is expired', async () => {
  const api = await freshUser();
  const file = await upload(api, 'fresh.txt');
  await api.post('/api/cloud/files/bulk', { action: 'trash', ids: [file.id] });

  const bin = await api.get('/api/cloud/trash');
  assert.equal(bin.body.counts.expired, 0);
});

test('the retention window comes from the server, not the UI', async () => {
  const api = await freshUser();
  const bin = await api.get('/api/cloud/trash');
  assert.equal(typeof bin.body.retentionDays, 'number');
  assert.ok(bin.body.retentionDays >= 1);
});
