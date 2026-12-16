import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * The retention sweep selects rows to delete. It runs inside the server process,
 * so this test points a fresh data directory at the store module and seeds it
 * directly — the only way to exercise the real selection code without waiting an
 * hour for the timer.
 */

const DAY = 24 * 60 * 60 * 1000;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'talecloud-sweep-'));
process.env.TALECLOUD_DATA_DIR = dataDir;

const now = Date.now();
const seed = {
  users: [],
  folders: [],
  files: [
    { id: 'f-ancient', userId: 'u1', name: 'ancient.txt', size: 10, mime: 'text/plain', trashed: true, trashedAt: now - 45 * DAY, createdAt: now - 60 * DAY },
    { id: 'f-fresh', userId: 'u1', name: 'fresh.txt', size: 10, mime: 'text/plain', trashed: true, trashedAt: now - 2 * DAY, createdAt: now - 5 * DAY },
    { id: 'f-unknown', userId: 'u1', name: 'unknown.txt', size: 10, mime: 'text/plain', trashed: true, trashedAt: null, createdAt: now - 90 * DAY },
    { id: 'f-live', userId: 'u1', name: 'live.txt', size: 10, mime: 'text/plain', trashed: false, trashedAt: null, createdAt: now - 90 * DAY },
    { id: 'f-other', userId: 'u2', name: 'other.txt', size: 10, mime: 'text/plain', trashed: true, trashedAt: now - 50 * DAY, createdAt: now - 60 * DAY },
  ],
};
fs.writeFileSync(path.join(dataDir, 'store.json'), JSON.stringify(seed, null, 2));

const store = await import('../../server/store.js');

test('the sweep selects expired rows from every user', async () => {
  const expired = await store.listAllExpiredTrashedFiles(30 * DAY);
  const ids = expired.map((file) => file.id).sort();
  assert.deepEqual(ids, ['f-ancient', 'f-other']);
});

test('the sweep never selects a live file', async () => {
  const expired = await store.listAllExpiredTrashedFiles(30 * DAY);
  assert.ok(!expired.some((file) => file.id === 'f-live'));
});

test('the sweep never selects a file with an unknown age', async () => {
  const expired = await store.listAllExpiredTrashedFiles(30 * DAY);
  assert.ok(!expired.some((file) => file.id === 'f-unknown'),
    'deleting a row whose age we cannot prove would be data loss');
});

test('the sweep never selects a row that is still inside the window', async () => {
  const expired = await store.listAllExpiredTrashedFiles(30 * DAY);
  assert.ok(!expired.some((file) => file.id === 'f-fresh'));
});

test('a shorter retention window catches more rows', async () => {
  const expired = await store.listAllExpiredTrashedFiles(1 * DAY);
  const ids = expired.map((file) => file.id).sort();
  assert.deepEqual(ids, ['f-ancient', 'f-fresh', 'f-other']);
});

test('a longer retention window catches fewer rows', async () => {
  const expired = await store.listAllExpiredTrashedFiles(60 * DAY);
  assert.equal(expired.length, 0);
});

test('the hourly sweep timer is registered and does not hold the process open', async () => {
  const source = fs.readFileSync(path.resolve('server/index.js'), 'utf8');
  assert.match(source, /const TRASH_SWEEP_MS = Number\(process\.env\.TALECLOUD_TRASH_SWEEP_MS \|\| 60 \* 60 \* 1000\)/);
  assert.match(source, /const trashSweepTimer = setInterval\(purgeExpiredTrash, TRASH_SWEEP_MS\)/);
  assert.match(source, /trashSweepTimer\.unref\(\)/, 'an unref\'d timer is required so tests exit cleanly');
  assert.match(source, /TRASH_RETENTION_DAYS = Number\(process\.env\.TALECLOUD_TRASH_RETENTION_DAYS \|\| 30\)/);
});
