import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';

/**
 * Step 12 — admin security.
 *
 * The old design issued one permanent HMAC token that was identical for every
 * login and could never be revoked, and it accepted unlimited passcode guesses.
 * These tests pin the replacement behaviour so it cannot regress.
 */

const PASSCODE = 'correct-horse-battery';
const PHONE = '01876598566';

let ctx;
before(async () => {
  ctx = await startServer({
    ADMIN_PASSCODE: PASSCODE,
    ADMIN_PHONE: PHONE,
    ADMIN_MAX_FAILURES: '3',
    ADMIN_LOCKOUT_MS: '2000',
    ADMIN_TOKEN_TTL_MS: '60000',
  });
});
after(async () => { await ctx?.stop(); });

const admin = (token) => ({
  'x-admin-token': token,
  'content-type': 'application/json',
});

async function login(passcode = PASSCODE, phone = PHONE) {
  const res = await fetch(`${ctx.baseUrl}/api/admin/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ phone, passcode }),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

// ---------------------------------------------------------------- tokens

test('a correct login returns an expiring token', async () => {
  const res = await login();
  assert.equal(res.status, 200);
  assert.ok(res.body.token);
  assert.ok(res.body.expiresAt > Date.now(), 'the token must carry an expiry');
  assert.equal(res.body.ttlMs, 60000);
});

test('tokens differ per login — no shared deployment-wide secret', async () => {
  const a = await login();
  const b = await login();
  assert.notEqual(a.body.token, b.body.token, 'each login must get its own session token');
  assert.ok(a.body.token.includes('.'), 'token is sid.timestamp.signature');
});

test('a valid token opens protected admin routes', async () => {
  const { body } = await login();
  const res = await fetch(`${ctx.baseUrl}/api/admin/overview`, { headers: admin(body.token) });
  assert.equal(res.status, 200);
});

test('a garbage token is refused', async () => {
  const res = await fetch(`${ctx.baseUrl}/api/admin/overview`, { headers: admin('not-a-token') });
  assert.equal(res.status, 401);
});

test('a forged token with a valid-looking shape is refused', async () => {
  const { body } = await login();
  const [sid, issuedAt] = body.token.split('.');
  const forged = `${sid}.${issuedAt}.${'a'.repeat(64)}`;
  const res = await fetch(`${ctx.baseUrl}/api/admin/overview`, { headers: admin(forged) });
  assert.equal(res.status, 401);
});

test('logging out revokes that token immediately', async () => {
  const { body } = await login();
  const ok = await fetch(`${ctx.baseUrl}/api/admin/overview`, { headers: admin(body.token) });
  assert.equal(ok.status, 200);

  const out = await fetch(`${ctx.baseUrl}/api/admin/logout`, { method: 'POST', headers: admin(body.token) });
  assert.equal(out.status, 200);

  const after = await fetch(`${ctx.baseUrl}/api/admin/overview`, { headers: admin(body.token) });
  assert.equal(after.status, 401, 'a revoked token must stop working');
});

test('session status reports the expiry', async () => {
  const { body } = await login();
  const res = await fetch(`${ctx.baseUrl}/api/admin/session`, { headers: admin(body.token) });
  assert.equal(res.status, 200);
  const payload = await res.json();
  assert.ok(payload.expiresAt > Date.now());
  assert.ok(payload.ttlMs > 0);
});

// ---------------------------------------------------------------- brute force

test('wrong passcodes are counted and then locked out', async () => {
  // ADMIN_MAX_FAILURES is 3 in this test server.
  const first = await login('wrong-1');
  assert.equal(first.status, 401);
  assert.equal(first.body.remaining, 2);

  const second = await login('wrong-2');
  assert.equal(second.body.remaining, 1);

  const third = await login('wrong-3');
  assert.ok(third.body.retryAfterMs || third.status === 429, 'the third failure must trigger a lockout');

  // Even the right passcode is refused while locked.
  const correctWhileLocked = await login(PASSCODE);
  assert.equal(correctWhileLocked.status, 429);
  assert.ok(correctWhileLocked.body.retryAfterMs > 0);
});

test('the lockout lifts after it expires', async () => {
  // ADMIN_LOCKOUT_MS is 2 seconds in this test server.
  await new Promise((resolve) => setTimeout(resolve, 2200));
  const res = await login();
  assert.equal(res.status, 200, 'after the window the admin must be able to log in again');
});

test('a wrong phone number fails even with the right passcode', async () => {
  const res = await login(PASSCODE, '+8801700000000');
  assert.equal(res.status, 401);
});

test('a missing passcode never succeeds', async () => {
  const res = await fetch(`${ctx.baseUrl}/api/admin/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ phone: PHONE, passcode: '' }),
  });
  assert.equal(res.status, 401);
});

// ---------------------------------------------------------------- posture

test('the security endpoint reports facts and configuration gaps', async () => {
  const { body } = await login();
  const res = await fetch(`${ctx.baseUrl}/api/admin/security`, { headers: admin(body.token) });
  assert.equal(res.status, 200);
  const payload = await res.json();

  assert.equal(payload.admin.passcodeConfigured, true);
  assert.equal(payload.admin.phoneConfigured, true);
  assert.ok(payload.admin.tokenTtlMs > 0);
  assert.ok(payload.admin.maxFailures >= 1);
  assert.ok(Array.isArray(payload.warnings));
  // This test server runs on the local store, so it must say so.
  assert.ok(payload.warnings.some((w) => /local JSON store/i.test(w)));
});

test('the security endpoint requires admin auth', async () => {
  const res = await fetch(`${ctx.baseUrl}/api/admin/security`);
  assert.equal(res.status, 401);
});

test('the old永久 token model is gone from the source', async () => {
  const fs = await import('node:fs');
  const source = fs.readFileSync('server/index.js', 'utf8');
  // The shared, never-expiring signature must not come back.
  assert.ok(!source.includes("update('tale-admin-session').digest('hex')"),
    'the single permanent admin token must not be reintroduced');
  assert.ok(source.includes('adminSessions'), 'sessions must be tracked');
  assert.ok(/adminSessions\.delete\(token\)/.test(source), 'sessions must be revocable');
});
