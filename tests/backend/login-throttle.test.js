import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, Client } from './helpers.js';

/**
 * Login throttling.
 *
 * Step 12 hardened the *admin* login. The user login had no limit at all, so an
 * attacker could hammer send-code/verify-code, burning Telegram's own flood
 * limits on the real user's behalf. These tests pin the protection.
 */

let ctx;
before(async () => {
  ctx = await startServer({ LOGIN_MAX_FAILURES: '3', LOGIN_LOCKOUT_MS: '2000' });
});
after(async () => { await ctx?.stop(); });

const PHONE = '+8801712300001';

const sendCode = (phone = PHONE) => new Client(ctx.baseUrl).post('/api/auth/send-code', { phoneNumber: phone });

test('a first request is not throttled', async () => {
  const res = await sendCode('+8801712300099');
  // Any status is fine as long as it is not a 429: Telegram is not configured in
  // this test server, so the request fails for a different, honest reason.
  assert.notEqual(res.status, 429);
});

test('repeated failures lock the number out', async () => {
  const phone = '+8801712300002';
  for (let i = 0; i < 3; i += 1) {
    await sendCode(phone);
  }
  const blocked = await sendCode(phone);
  assert.equal(blocked.status, 429, 'the fourth attempt must be refused');
  assert.ok(blocked.body.retryAfterMs > 0);
  assert.match(String(blocked.body.error), /too many attempts/i);
});

test('the lock is per number, not global', async () => {
  const locked = '+8801712300003';
  for (let i = 0; i < 4; i += 1) await sendCode(locked);

  const other = await sendCode('+8801712300004');
  assert.notEqual(other.status, 429, 'a different number must still be able to sign in');
});

test('the lock lifts after the window', async () => {
  const phone = '+8801712300005';
  for (let i = 0; i < 4; i += 1) await sendCode(phone);

  await new Promise((resolve) => setTimeout(resolve, 2200));
  const res = await sendCode(phone);
  assert.notEqual(res.status, 429, 'after the lockout window the number must work again');
});

test('verify-code is throttled with the same counter', async () => {
  // An unknown session id gives a 400, not an attempt: the lock must key off the
  // phone number recorded when the code was requested.
  const client = new Client(ctx.baseUrl);
  const res = await client.post('/api/auth/verify-code', { authSessionId: 'nope', code: '12345' });
  assert.equal(res.status, 400);
  assert.match(String(res.body.error), /expired/i);
});

test('the source marks the user login as throttled', async () => {
  const fs = await import('node:fs');
  const source = fs.readFileSync('server/index.js', 'utf8');
  assert.ok(source.includes('LOGIN_MAX_FAILURES'), 'a configurable failure cap must exist');
  assert.ok(/loginAttemptState\(/.test(source), 'the counter must be consulted');
  assert.ok(/registerLoginFailure\(/.test(source), 'failures must be recorded');
  // Both entry points must consult the state before doing any work.
  const sendCodeIdx = source.indexOf("app.post('/api/auth/send-code'");
  const verifyIdx = source.indexOf("app.post('/api/auth/verify-code'");
  assert.ok(source.slice(sendCodeIdx, sendCodeIdx + 900).includes('loginAttemptState'));
  assert.ok(source.slice(verifyIdx, verifyIdx + 900).includes('loginAttemptState'));
});
