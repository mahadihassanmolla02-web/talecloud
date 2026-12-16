import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TdlibSessionStore } from '../../server/telegram/tdlib-session-store.js';

function temporaryStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'talecloud-tdlib-session-'));
  return { dir, filePath: path.join(dir, 'sessions.json') };
}

test('creates opaque persistent sessions without writing the raw browser token', () => {
  const temp = temporaryStore();
  const store = new TdlibSessionStore({ filePath: temp.filePath });
  const created = store.create('123456789', 'tale-user-77');
  assert.match(created.token, /^[A-Za-z0-9_-]{40,100}$/);
  assert.equal(store.get(created.token).telegramUserId, '123456789');
  assert.equal(store.get(created.token).taleUserId, 'tale-user-77');
  assert.equal(fs.readFileSync(temp.filePath, 'utf8').includes(created.token), false);
  const restored = new TdlibSessionStore({ filePath: temp.filePath });
  assert.equal(restored.get(created.token).telegramUserId, '123456789');
  assert.equal(restored.get(created.token).taleUserId, 'tale-user-77');
  fs.rmSync(temp.dir, { recursive: true, force: true });
});

test('rejects malformed token and unverified Telegram account identifiers', () => {
  const temp = temporaryStore();
  const store = new TdlibSessionStore({ filePath: temp.filePath });
  assert.equal(store.get('not-a-token'), null);
  assert.throws(() => store.create('not-numeric'), /verified Telegram account ID/);
  fs.rmSync(temp.dir, { recursive: true, force: true });
});

test('expires sessions and supports revocation', () => {
  const temp = temporaryStore();
  let now = 1000;
  const store = new TdlibSessionStore({ filePath: temp.filePath, ttlMs: 500, now: () => now });
  const created = store.create('42');
  assert.equal(store.get(created.token).telegramUserId, '42');
  assert.equal(store.revoke(created.token), true);
  assert.equal(store.get(created.token), null);
  const second = store.create('43');
  now = 2000;
  assert.equal(store.get(second.token), null);
  fs.rmSync(temp.dir, { recursive: true, force: true });
});
