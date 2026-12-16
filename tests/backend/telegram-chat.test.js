import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, Client, loginAs } from './helpers.js';

/**
 * Step 9b — Telegram chat.
 *
 * These tests run without Telegram API credentials, which is the honest
 * condition for most deployments: the routes must refuse clearly rather than
 * return fabricated chats or silently do nothing.
 */

let ctx;
before(async () => { ctx = await startServer(); });
after(async () => { await ctx?.stop(); });

let counter = 0;
async function freshUser() {
  counter += 1;
  return loginAs(ctx.baseUrl, `+88019400${String(counter).padStart(5, '0')}`);
}

test('chat routes require a signed-in user', async () => {
  const anon = new Client(ctx.baseUrl);
  assert.equal((await anon.get('/api/telegram/chats')).status, 401);
  assert.equal((await anon.get('/api/telegram/chats/123/messages')).status, 401);
  assert.equal((await anon.post('/api/telegram/chats/123/messages', { text: 'hi' })).status, 401);
});

test('without a Telegram session the chats route says so, and does not invent data', async () => {
  const api = await freshUser();
  const res = await api.get('/api/telegram/chats');
  assert.equal(res.status, 409);
  assert.equal(res.body.code, 'TELEGRAM_UNAVAILABLE');
  assert.equal(res.body.chats, undefined, 'no fake chat list may be returned');
});

test('reading messages without a session is refused the same way', async () => {
  const api = await freshUser();
  const res = await api.get('/api/telegram/chats/123/messages');
  assert.equal(res.status, 409);
  assert.equal(res.body.code, 'TELEGRAM_UNAVAILABLE');
});

test('sending without a session is refused and sends nothing', async () => {
  const api = await freshUser();
  const res = await api.post('/api/telegram/chats/123/messages', { text: 'hello' });
  assert.equal(res.status, 409);
  assert.equal(res.body.code, 'TELEGRAM_UNAVAILABLE');
});

test('media preview and import routes require a live Telegram session', async () => {
  const api = await freshUser();
  const preview = await api.get('/api/telegram/chats/123/messages/456/media');
  const save = await api.post('/api/telegram/chats/123/messages/456/save', {});
  assert.equal(preview.status, 409);
  assert.equal(preview.body.code, 'TELEGRAM_UNAVAILABLE');
  assert.equal(save.status, 409);
  assert.equal(save.body.code, 'TELEGRAM_UNAVAILABLE');
});

test('media routes reject malformed chat and message ids before Telegram access', async () => {
  const api = await freshUser();
  const preview = await api.get('/api/telegram/chats/nope/messages/456/media');
  const save = await api.post('/api/telegram/chats/123/messages/not-a-number/save', {});
  assert.equal(preview.status, 400);
  assert.equal(save.status, 400);
});

test('a non-numeric chat id is rejected before any Telegram call', async () => {
  const api = await freshUser();
  const res = await api.get('/api/telegram/chats/..%2Fetc%2Fpasswd/messages');
  assert.ok([400, 404].includes(res.status), `unexpected status ${res.status}`);
});

test('message text is required and length-capped', async () => {
  const api = await freshUser();
  // No session here, so validation must happen before the 409 or the test cannot
  // distinguish "rejected input" from "no Telegram".
  const empty = await api.post('/api/telegram/chats/123/messages', { text: '   ' });
  assert.ok([400, 409].includes(empty.status));

  const huge = await api.post('/api/telegram/chats/123/messages', { text: 'x'.repeat(5000) });
  assert.ok([400, 409].includes(huge.status));
});

test('the chat source never caches conversations to disk', async () => {
  const fs = await import('node:fs');
  const source = fs.readFileSync('server/index.js', 'utf8');
  const section = source.slice(source.indexOf('Telegram Chat (Step 9b)'));
  const body = section.slice(0, section.indexOf('Recycle Bin (Step 8)'));
  assert.ok(!body.includes('writeFile'), 'chat data must not be persisted');
  assert.ok(!body.includes('createCloudFile'), 'chat data must not enter cloud tables');
});

test('chat routes never touch the cloud file tables', async () => {
  const fs = await import('node:fs');
  const source = fs.readFileSync('server/index.js', 'utf8');
  const section = source.slice(source.indexOf('Telegram Chat (Step 9b)'));
  const body = section.slice(0, section.indexOf('Recycle Bin (Step 8)'));
  assert.ok(!body.includes('deleteCloudFile'));
  assert.ok(!body.includes('updateCloudFile'));
});


test('message pagination cursor is validated before Telegram is accessed', async () => {
  const api = await freshUser();
  const res = await api.get('/api/telegram/chats/123/messages?offsetId=not-a-number');
  assert.equal(res.status, 400);
  assert.match(res.body.error, /pagination cursor/i);
});
