import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TdlibManager } from '../../server/telegram/tdlib-manager.js';

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'talecloud-tdlib-'));
  const created = [];
  let loads = 0;
  const manager = new TdlibManager({
    dataRoot: root,
    env: { TELEGRAM_API_ID: '12345', TELEGRAM_API_HASH: 'test-hash' },
    loadTdlibFn: async () => {
      loads++;
      await new Promise((resolve) => setTimeout(resolve, 5));
      return { createClient: (options) => {
        const client = { options, closeCount: 0, on() {}, async close() { this.closeCount++; } };
        created.push(client);
        return client;
      } };
    },
  });
  return { root, manager, created, get loads() { return loads; } };
}

test('concurrent requests for one user share a single TDLib client', async () => {
  const f = fixture();
  try {
    const [a, b, c] = await Promise.all([
      f.manager.getClient('user-1'), f.manager.getClient('user-1'), f.manager.getClient('user-1'),
    ]);
    assert.equal(a, b);
    assert.equal(b, c);
    assert.equal(f.created.length, 1);
    assert.equal(f.loads, 1);
  } finally { await f.manager.closeAll(); fs.rmSync(f.root, { recursive: true, force: true }); }
});

test('different users receive isolated TDLib directories and clients', async () => {
  const f = fixture();
  try {
    const a = await f.manager.getClient('user-A');
    const b = await f.manager.getClient('user-B');
    assert.notEqual(a.client, b.client);
    assert.notEqual(a.accountDir, b.accountDir);
    assert.match(path.basename(a.accountDir), /^[a-f0-9]{64}$/);
    assert.match(path.basename(b.accountDir), /^[a-f0-9]{64}$/);
    assert.equal(a.client.options.apiHash, 'test-hash');
  } finally { await f.manager.closeAll(); fs.rmSync(f.root, { recursive: true, force: true }); }
});

test('closeUser closes and removes the cached client', async () => {
  const f = fixture();
  try {
    const a = await f.manager.getClient('user-1');
    await f.manager.closeUser('user-1');
    assert.equal(a.client.closeCount, 1);
    const b = await f.manager.getClient('user-1');
    assert.notEqual(a.client, b.client);
  } finally { await f.manager.closeAll(); fs.rmSync(f.root, { recursive: true, force: true }); }
});

test('manager rejects missing user identity before creating storage', async () => {
  const f = fixture();
  try {
    await assert.rejects(f.manager.getClient(' '), /verified TaleCloud user ID/);
    assert.equal(f.created.length, 0);
  } finally { await f.manager.closeAll(); fs.rmSync(f.root, { recursive: true, force: true }); }
});


function deferredPromise() {
  let resolve;
  const promise = new Promise((res) => { resolve = res; });
  return { promise, resolve };
}

function pendingCreationFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'talecloud-tdlib-pending-'));
  const gate = deferredPromise();
  const created = [];
  let loadCalls = 0;
  const manager = new TdlibManager({
    dataRoot: root,
    env: { TELEGRAM_API_ID: '12345', TELEGRAM_API_HASH: 'test-hash' },
    loadTdlibFn: async () => {
      loadCalls++;
      await gate.promise;
      return {
        createClient: () => {
          const client = { closeCount: 0, on() {}, async close() { this.closeCount++; } };
          created.push(client);
          return client;
        },
      };
    },
  });
  return { root, gate, manager, created, get loadCalls() { return loadCalls; } };
}

test('closeUser waits for pending client creation and closes that client', async () => {
  const f = pendingCreationFixture();
  try {
    const creating = f.manager.getClient('pending-user');
    await new Promise((resolve) => setImmediate(resolve));
    const closing = f.manager.closeUser('pending-user');
    f.gate.resolve();
    const [record] = await Promise.all([creating, closing]);
    assert.equal(f.created.length, 1);
    assert.equal(record.client.closeCount, 1);
    // A later explicit request may create a fresh client after close completes.
    const reopened = await f.manager.getClient('pending-user');
    assert.notEqual(reopened.client, record.client);
  } finally {
    f.gate.resolve();
    await f.manager.closeAll();
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('closeAll waits for pending client creation and blocks new creation until shutdown completes', async () => {
  const f = pendingCreationFixture();
  try {
    const creating = f.manager.getClient('pending-user');
    await new Promise((resolve) => setImmediate(resolve));
    const closing = f.manager.closeAll();
    const blockedNewRequest = f.manager.getClient('second-user');
    f.gate.resolve();
    const [record] = await Promise.all([creating, closing]);
    assert.equal(record.client.closeCount, 1);
    const second = await blockedNewRequest;
    assert.equal(f.created.length, 2);
    assert.notEqual(second.client, record.client);
    assert.equal(second.client.closeCount, 0);
  } finally {
    f.gate.resolve();
    await f.manager.closeAll();
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});


test('promoting a re-authenticated account preserves its existing durable directory', async () => {
  const f = fixture();
  try {
    const established = await f.manager.getClient('42');
    const establishedDir = established.accountDir;
    const temp = await f.manager.getClient('auth-new-login');
    assert.notEqual(temp.accountDir, establishedDir);
    const promoted = await f.manager.promoteUser('auth-new-login', '42');
    assert.equal(promoted.accountDir, establishedDir);
    assert.equal(promoted.client, established.client);
    assert.equal(temp.client.closeCount, 1);
    assert.equal(fs.existsSync(establishedDir), true);
    assert.equal(fs.existsSync(temp.accountDir), false);
  } finally { await f.manager.closeAll(); fs.rmSync(f.root, { recursive: true, force: true }); }
});


test('discardUser closes the client and removes its temporary account directory', async () => {
  const f = fixture();
  try {
    const entry = await f.manager.getClient('temporary-auth');
    assert.equal(fs.existsSync(entry.accountDir), true);
    await f.manager.discardUser('temporary-auth');
    assert.equal(entry.client.closeCount, 1);
    assert.equal(fs.existsSync(entry.accountDir), false);
  } finally { await f.manager.closeAll(); fs.rmSync(f.root, { recursive: true, force: true }); }
});


test('first-time promotion persists account directory mapping without renaming TDLib files', async () => {
  const f = fixture();
  try {
    const temp = await f.manager.getClient('auth-first-login');
    const originalDir = temp.accountDir;
    const promoted = await f.manager.promoteUser('auth-first-login', '998877');
    assert.equal(promoted.accountDir, originalDir);
    assert.equal(fs.existsSync(originalDir), true);
    assert.equal(fs.existsSync(path.join(f.root, 'tdlib', '.account-map')), true);
    await f.manager.closeAll();

    const restoredManager = new TdlibManager({
      dataRoot: f.root,
      env: { TELEGRAM_API_ID: '12345', TELEGRAM_API_HASH: 'test-hash' },
      loadTdlibFn: async () => ({ createClient: (options) => ({ options, on() {}, async close() {} }) }),
    });
    try {
      const restored = await restoredManager.getClient('998877');
      assert.equal(restored.accountDir, originalDir);
    } finally { await restoredManager.closeAll(); }
  } finally { await f.manager.closeAll(); fs.rmSync(f.root, { recursive: true, force: true }); }
});
