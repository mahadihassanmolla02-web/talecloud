import test from 'node:test';
import assert from 'node:assert/strict';
import { TdlibAuthService } from '../../server/telegram/tdlib-auth.js';
import { tdlibManager } from '../../server/telegram/tdlib-manager.js';

function makeFakeManager() {
  const clients = new Map();
  const promotions = [];
  return {
    clients,
    promotions,
    async getClient(userId) {
      let entry = clients.get(userId);
      if (entry) return entry;
      const client = {
        async login(callbacks) {
          await callbacks.getPhoneNumber();
          const code = await callbacks.getAuthCode(false);
          assert.equal(code, '12345');
          const password = await callbacks.getPassword('hint', false);
          assert.equal(password, 'secret-test-value');
        },
        async invoke(request) {
          assert.equal(request._, 'getMe');
          return { id: 42, first_name: 'Test' };
        },
      };
      entry = { client, accountDir: '/tmp/tdlib-test' };
      clients.set(userId, entry);
      return entry;
    },
    async promoteUser(fromUserId, toUserId) {
      const entry = clients.get(fromUserId);
      assert.ok(entry, 'temporary login client should exist before promotion');
      clients.delete(fromUserId);
      clients.set(toUserId, entry);
      promotions.push({ fromUserId, toUserId });
      return entry;
    },
    async closeUser(userId) { clients.delete(userId); },
  };
}

test('TDLib web login coordinates phone, OTP and 2FA without storing credentials', async () => {
  const manager = makeFakeManager();
  const auth = new TdlibAuthService({ manager });
  const started = await auth.start('+8801700000000');
  assert.equal(started.status, 'code');
  const codeResult = await auth.submitCode(started.authSessionId, '12345');
  assert.equal(codeResult.requiresPassword, true);
  assert.equal(codeResult.hint, 'hint');
  const ready = await auth.submitPassword(started.authSessionId, 'secret-test-value');
  assert.equal(ready.ok, true);
  assert.equal(ready.user.id, 42);
  assert.equal(ready.user.phone_number, '+8801700000000');
  assert.equal(manager.promotions.length, 1);
  assert.equal(manager.promotions[0].toUserId, '42');
  assert.equal(manager.clients.has(`auth-${started.authSessionId}`), false);
  assert.equal(manager.clients.has('42'), true);
  assert.equal(auth.getStatus(started.authSessionId).status, 'ready');
});

test('TDLib web login rejects invalid phone numbers and OTP values', async () => {
  const auth = new TdlibAuthService({ manager: makeFakeManager() });
  await assert.rejects(() => auth.start('01700000000'), /international format/);
  const started = await auth.start('+8801700000000');
  await assert.rejects(() => auth.submitCode(started.authSessionId, 'abc'), /verification code/);
  await auth.cancel(started.authSessionId);
});

test('TDLib login completes after OTP when 2FA is disabled', async () => {
  const clients = new Map();
  const manager = {
    async getClient(userId) {
      if (clients.has(userId)) return clients.get(userId);
      const client = {
        async login(callbacks) {
          await callbacks.getPhoneNumber();
          const code = await callbacks.getAuthCode(false);
          assert.equal(code, '654321');
          // Telegram does not call getPassword when Two-Step Verification is off.
        },
        async invoke(request) {
          assert.equal(request._, 'getMe');
          return { id: 84, first_name: 'NoTwoFactor' };
        },
      };
      const entry = { client, accountDir: '/tmp/tdlib-no-2fa-test' };
      clients.set(userId, entry);
      return entry;
    },
    async promoteUser(fromUserId, toUserId) {
      const entry = clients.get(fromUserId);
      assert.ok(entry);
      clients.delete(fromUserId);
      clients.set(toUserId, entry);
      return entry;
    },
    async closeUser(userId) { clients.delete(userId); },
  };
  const auth = new TdlibAuthService({ manager });
  const started = await auth.start('+8801700000001');
  assert.equal(started.status, 'code');
  const result = await auth.submitCode(started.authSessionId, '654321');
  assert.equal(result.ok, true);
  assert.equal(result.requiresPassword, undefined);
  assert.equal(result.user.id, 84);
  assert.equal(result.user.phone_number, '+8801700000001');
  assert.equal(auth.getStatus(started.authSessionId).status, 'ready');
});

test('TDLib login permits OTP and 2FA password retries after Telegram rejects an attempt', async () => {
  const clients = new Map();
  const manager = {
    async getClient(userId) {
      if (clients.has(userId)) return clients.get(userId);
      const client = {
        async login(callbacks) {
          await callbacks.getPhoneNumber();
          assert.equal(await callbacks.getAuthCode(false), '00000');
          assert.equal(await callbacks.getAuthCode(true), '24680');
          assert.equal(await callbacks.getPassword('password hint', false), 'wrong-password');
          assert.equal(await callbacks.getPassword('password hint', true), 'correct-password');
        },
        async invoke() { return { id: 246, first_name: 'RetryUser' }; },
      };
      const entry = { client, accountDir: '/tmp/tdlib-retry-test' };
      clients.set(userId, entry);
      return entry;
    },
    async promoteUser(fromUserId, toUserId) {
      const entry = clients.get(fromUserId);
      clients.delete(fromUserId);
      clients.set(toUserId, entry);
      return entry;
    },
    async closeUser(userId) { clients.delete(userId); },
  };
  const auth = new TdlibAuthService({ manager });
  const started = await auth.start('+8801700000002');

  const rejectedCode = await auth.submitCode(started.authSessionId, '00000');
  assert.deepEqual(rejectedCode, { status: 'code', retry: true });

  const acceptedCode = await auth.submitCode(started.authSessionId, '24680');
  assert.equal(acceptedCode.requiresPassword, true);
  assert.equal(acceptedCode.hint, 'password hint');

  const rejectedPassword = await auth.submitPassword(started.authSessionId, 'wrong-password');
  assert.equal(rejectedPassword.requiresPassword, true);
  assert.equal(rejectedPassword.hint, 'password hint');

  const acceptedPassword = await auth.submitPassword(started.authSessionId, 'correct-password');
  assert.equal(acceptedPassword.ok, true);
  assert.equal(acceptedPassword.user.id, 246);
});


test('TDLib auth uses the shared manager by default', () => {
  const auth = new TdlibAuthService();
  assert.equal(auth.manager, tdlibManager);
});
