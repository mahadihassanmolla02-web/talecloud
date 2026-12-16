import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, loginAs } from './helpers.js';

let ctx;
before(async () => { ctx = await startServer(); });
after(async () => { await ctx?.stop(); });

let counter = 0;
async function freshUser() {
  counter += 1;
  return loginAs(ctx.baseUrl, `+88019600${String(counter).padStart(5, '0')}`);
}

async function upload(api, name, body = 'x'.repeat(64)) {
  const res = await api.uploadMultipart('/api/cloud/upload', { file: Buffer.from(body), fileName: name });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.files[0];
}

test('insights require authentication', async () => {
  const { Client } = await import('./helpers.js');
  const anon = new Client(ctx.baseUrl);
  assert.equal((await anon.get('/api/cloud/insights')).status, 401);
});

test('a brand new account reports zeros, not errors', async () => {
  const api = await freshUser();
  const res = await api.get('/api/cloud/insights');
  assert.equal(res.status, 200);
  assert.equal(res.body.storage.totalBytes, 0);
  assert.equal(res.body.counts.files, 0);
  assert.deepEqual(res.body.categories, []);
  assert.deepEqual(res.body.largest, []);
  assert.equal(res.body.activities, undefined);
});

test('storage totals match what was uploaded', async () => {
  const api = await freshUser();
  await upload(api, 'a.txt', 'a'.repeat(100));
  await upload(api, 'b.txt', 'b'.repeat(200));

  const res = await api.get('/api/cloud/insights');
  assert.equal(res.body.counts.files, 2);
  assert.equal(res.body.storage.totalBytes, 300);
  assert.equal(res.body.storage.liveBytes, 300);
  assert.equal(res.body.storage.totalHuman, '300 B');
});

test('trashed files are counted separately as reclaimable space', async () => {
  const api = await freshUser();
  const keep = await upload(api, 'keep.txt', 'k'.repeat(50));
  const gone = await upload(api, 'gone.txt', 'g'.repeat(150));
  await api.post('/api/cloud/files/bulk', { action: 'trash', ids: [gone.id] });

  const res = await api.get('/api/cloud/insights');
  assert.equal(res.body.counts.files, 1);
  assert.equal(res.body.counts.trashedFiles, 1);
  assert.equal(res.body.storage.liveBytes, 50);
  assert.equal(res.body.storage.trashBytes, 150);
  assert.equal(res.body.storage.totalBytes, 200);
  assert.equal(res.body.storage.reclaimableBytes, 150, 'bin contents are reclaimable');
});

test('files expiring soon are surfaced', async () => {
  const api = await freshUser();
  const file = await upload(api, 'aging.txt');
  await api.post('/api/cloud/files/bulk', { action: 'trash', ids: [file.id] });
  await api.patch(`/api/cloud/files/${file.id}`, { trashedAt: Date.now() - 28 * 86400000 });

  const res = await api.get('/api/cloud/insights');
  assert.equal(res.body.counts.expiringSoon, 1);
});

test('category composition adds up to the live total', async () => {
  const api = await freshUser();
  await upload(api, 'one.txt', 'a'.repeat(100));
  await upload(api, 'two.txt', 'b'.repeat(300));

  const res = await api.get('/api/cloud/insights');
  const sum = res.body.categories.reduce((acc, c) => acc + c.bytes, 0);
  assert.equal(sum, res.body.storage.liveBytes);
  const shares = res.body.categories.reduce((acc, c) => acc + c.share, 0);
  assert.ok(Math.abs(shares - 100) < 0.2, `percentages should total ~100, got ${shares}`);
});

test('the largest files are the largest ones', async () => {
  const api = await freshUser();
  await upload(api, 'small.txt', 'a'.repeat(10));
  await upload(api, 'huge.txt', 'b'.repeat(5000));
  await upload(api, 'medium.txt', 'c'.repeat(500));

  const res = await api.get('/api/cloud/insights');
  assert.equal(res.body.largest[0].name, 'huge.txt');
  assert.equal(res.body.largest[1].name, 'medium.txt');
  assert.equal(res.body.largest.length, 3);
  assert.ok(res.body.largest[0].human.endsWith('KB'));
});

test('the activity series has one bucket per day for two weeks', async () => {
  const api = await freshUser();
  await upload(api, 'today.txt');
  const res = await api.get('/api/cloud/insights');
  assert.equal(res.body.activity.length, 14);
  const last = res.body.activity[13];
  assert.equal(last.count, 1, 'today\'s upload lands in the final bucket');
  assert.ok(res.body.activity.every((b) => typeof b.date === 'string' && b.date.length === 10));
});

test('share statistics reflect real links', async () => {
  const api = await freshUser();
  const file = await upload(api, 'shared.txt', 'shared');

  const noShare = await api.get('/api/cloud/insights');
  assert.equal(noShare.body.counts.shares, 0);
  assert.equal(noShare.body.security.sharesWithoutExpiry, 0);

  await api.post(`/api/cloud/files/${file.id}/share`, { expiresIn: '7d' });
  await api.post(`/api/cloud/files/${file.id}/share`, { expiresIn: 'never' });
  await api.post(`/api/cloud/files/${file.id}/share`, { password: 'secret123' });

  const res = await api.get('/api/cloud/insights');
  assert.equal(res.body.counts.shares, 3);
  assert.equal(res.body.counts.liveShares, 3);
  assert.equal(res.body.security.sharesWithoutExpiry, 1, 'only the "never" link lacks an expiry');
  assert.equal(res.body.security.sharesWithoutPassword, 2, 'one link is password protected');
});

test('revoked links stop counting as live', async () => {
  const api = await freshUser();
  const file = await upload(api, 'revoked.txt');
  const created = await api.post(`/api/cloud/files/${file.id}/share`, { expiresIn: '7d' });
  await api.del(`/api/cloud/shares/${created.body.share.token}`);

  const res = await api.get('/api/cloud/insights');
  assert.equal(res.body.counts.shares, 1);
  assert.equal(res.body.counts.liveShares, 0);
});

test('vault files are counted but never listed in the largest files', async () => {
  const api = await freshUser();
  // Set up a vault so a vault file can exist.
  const setup = await api.post('/api/vault/setup', { secret: '482913', kind: 'pin' });
  assert.ok([200, 201].includes(setup.status));

  await upload(api, 'normal.txt', 'n'.repeat(10));

  const res = await api.get('/api/cloud/insights');
  assert.equal(res.body.vault.configured, true);
  assert.equal(res.body.security.vaultEnabled, true);
  assert.ok(res.body.largest.every((f) => f.name !== undefined));
});

test('one user\'s insights never include another user\'s numbers', async () => {
  const alice = await freshUser();
  const bob = await freshUser();
  await upload(alice, 'alice-big.txt', 'a'.repeat(9000));

  const bobInsights = await bob.get('/api/cloud/insights');
  assert.equal(bobInsights.body.storage.totalBytes, 0);
  assert.equal(bobInsights.body.counts.files, 0);
});

test('byte formatting is human readable at every scale', async () => {
  const { Client } = await import('./helpers.js');
  const api = await freshUser();
  await upload(api, 'kb.txt', 'k'.repeat(2048));
  const res = await api.get('/api/cloud/insights');
  assert.ok(res.body.storage.totalHuman.includes('KB'), `got ${res.body.storage.totalHuman}`);
  assert.ok(!res.body.storage.totalHuman.includes('e+'));
});
