import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { startServer, loginAs, Client } from './helpers.js';

/**
 * "Please sign in" is not one problem.
 *
 * The screenshot that prompted this showed 82 files failing with that exact
 * sentence. It is the same response for a missing cookie, a cleared session
 * store, and an encryption key that changed -- three different fixes. An
 * operator reading one sentence cannot tell which.
 */

let server;

before(async () => { server = await startServer(); });
after(async () => { await server?.stop(); });

describe('a 401 says which kind of sign-in problem it is', () => {
  test('no cookie at all is NOT_SIGNED_IN', async () => {
    const anon = new Client(server.baseUrl);
    const res = await anon.get('/api/cloud/data');
    assert.equal(res.status, 401);
    assert.equal(res.body.code, 'NOT_SIGNED_IN');
    assert.equal(res.body.reason, 'no_cookie');
  });

  test('an unknown cookie is SESSION_LOST, not "please sign in"', async () => {
    const anon = new Client(server.baseUrl);
    anon.cookie = 'tale_tg_auth=a-token-this-server-never-issued';
    const res = await anon.get('/api/cloud/data');
    assert.equal(res.status, 401);
    assert.equal(res.body.code, 'SESSION_LOST');
    assert.equal(res.body.reason, 'unknown');
    // The message must name the likely cause, not repeat the generic line.
    assert.match(res.body.error, /no longer known|restarted|cleared/i);
  });

  test('a live session is unaffected', async () => {
    const api = await loginAs(server.baseUrl, '+8801980000001');
    const res = await api.get('/api/cloud/data');
    assert.equal(res.status, 200);
  });

  test('an entry that will not decrypt names the key, not the user', async () => {
    // Build a store row encrypted with one key, then start a server with a
    // different one -- exactly what changing SESSION_ENCRYPTION_KEY on a live
    // deployment does. The cookie is still in the browser, the row is still in
    // the store, and nothing decrypts.
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'talecloud-wrongkey-'));
    const crypto = await import('node:crypto');
    const token = crypto.randomBytes(32).toString('base64url');
    const storeKey = crypto.createHash('sha256').update(token).digest('hex');
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from('b'.repeat(64), 'hex'), iv);
    const data = Buffer.concat([cipher.update('a-session-string', 'utf8'), cipher.final()]);
    fs.writeFileSync(path.join(dataDir, 'telegram-sessions.json'), JSON.stringify({
      [storeKey]: {
        userId: 'u1',
        iv: iv.toString('hex'),
        tag: cipher.getAuthTag().toString('hex'),
        data: data.toString('hex'),
        createdAt: Date.now(),
      },
    }));

    const second = await startServer({ TALECLOUD_DATA_DIR: dataDir, SESSION_ENCRYPTION_KEY: 'c'.repeat(64) });
    try {
      const client = new Client(second.baseUrl);
      client.cookie = `tale_tg_auth=${token}`;
      const res = await client.get('/api/cloud/data');
      assert.equal(res.status, 401);
      assert.equal(res.body.reason, 'wrong_key');
      assert.equal(res.body.code, 'SESSION_LOST');
      assert.match(res.body.error, /SESSION_ENCRYPTION_KEY/);
    } finally {
      await second.stop();
    }
  });
});
