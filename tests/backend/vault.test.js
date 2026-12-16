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
/** A unique phone per test, so vaults and lockouts never bleed across tests. */
async function freshUser() {
  counter += 1;
  return loginAs(ctx.baseUrl, `+88019000${String(counter).padStart(5, '0')}`);
}

const vaultHeaders = (token) => (token ? { 'x-vault-token': token } : {});

test('vault endpoints require authentication', async () => {
  const anon = new Client(ctx.baseUrl);
  assert.equal((await anon.get('/api/vault/status')).status, 401);
  assert.equal((await anon.get('/api/vault/files')).status, 401);
  assert.equal((await anon.post('/api/vault/unlock', { secret: '123456' })).status, 401);
});

test('a new account has no vault', async () => {
  const api = await freshUser();
  const res = await api.get('/api/vault/status');
  assert.equal(res.status, 200);
  assert.equal(res.body.exists, false);
});

test('setup validates the secret before storing anything', async () => {
  const api = await freshUser();
  assert.equal((await api.post('/api/vault/setup', { kind: 'pin', secret: '123' })).status, 400);
  assert.equal((await api.post('/api/vault/setup', { kind: 'password', secret: 'abc' })).status, 400);

  // Nothing was created by the failed attempts.
  const status = await api.get('/api/vault/status');
  assert.equal(status.body.exists, false);
});

test('setup stores a hash and returns an unlock token, never the secret', async () => {
  const api = await freshUser();
  const res = await api.post('/api/vault/setup', { kind: 'pin', secret: '918273' });

  assert.equal(res.status, 201);
  assert.ok(res.body.token, 'expected an unlock token');
  assert.equal(res.body.kind, 'pin');
  assert.equal(res.body.hash, undefined);
  assert.equal(res.body.salt, undefined);
  assert.ok(!JSON.stringify(res.body).includes('918273'), 'the PIN must never appear in a response');
});

test('a second setup for the same user is refused', async () => {
  const api = await freshUser();
  await api.post('/api/vault/setup', { kind: 'pin', secret: '918273' });
  const again = await api.post('/api/vault/setup', { kind: 'pin', secret: '111111' });
  assert.equal(again.status, 409);
  assert.equal(again.body.code, 'VAULT_EXISTS');
});

test('vault files are unreachable without a token', async () => {
  const api = await freshUser();
  await api.post('/api/vault/setup', { kind: 'pin', secret: '918273' });

  const res = await api.get('/api/vault/files');
  assert.equal(res.status, 403);
  assert.equal(res.body.code, 'VAULT_LOCKED');
  assert.equal(res.body.requiresUnlock, true);
});

test('a forged or tampered token is rejected', async () => {
  const api = await freshUser();
  const setup = await api.post('/api/vault/setup', { kind: 'pin', secret: '918273' });
  const token = setup.body.token;

  const forged = await api.request('/api/vault/files', { headers: vaultHeaders('not-a-real-token') });
  assert.equal(forged.status, 403);

  const tampered = await api.request('/api/vault/files', { headers: vaultHeaders(`${token.slice(0, -3)}xyz`) });
  assert.equal(tampered.status, 403);
});

test("another user's valid token does not open this vault", async () => {
  const alice = await freshUser();
  const bob = await freshUser();

  const setup = await alice.post('/api/vault/setup', { kind: 'pin', secret: '918273' });
  const aliceToken = setup.body.token;

  // Bob tries Alice's token against his own session.
  const res = await bob.request('/api/vault/files', { headers: vaultHeaders(aliceToken) });
  assert.equal(res.status, 403);
});

test('the cloud data payload never contains vault files', async () => {
  const api = await freshUser();
  await api.post('/api/vault/setup', { kind: 'pin', secret: '918273' });

  const form = new FormData();
  form.append('files', new Blob([Buffer.from('vault payload')]), 'secret.txt');
  form.append('target', 'vault');
  const setup = await api.post('/api/vault/unlock', { secret: '918273' });
  const upload = await fetch(`${ctx.baseUrl}/api/cloud/upload`, {
    method: 'POST',
    headers: { cookie: api.cookie, 'x-vault-token': setup.body.token },
    body: form,
  });
  assert.equal(upload.status, 200);

  const data = await api.get('/api/cloud/data');
  assert.equal(data.status, 200);
  assert.deepEqual(data.body.vaultFiles, [], 'cloud data must not leak vault files');
  assert.equal(typeof data.body.vaultCount, 'number');
  assert.ok(data.body.vaultCount >= 1, 'the count confirms a vault file exists without exposing it');
  assert.ok(!JSON.stringify(data.body).includes('secret.txt'), 'vault filenames must not leak');
});

test('a wrong secret is rejected and counts down the attempts', async () => {
  const api = await freshUser();
  await api.post('/api/vault/setup', { kind: 'pin', secret: '918273' });

  const wrong = await api.post('/api/vault/unlock', { secret: '000000' });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.body.code, 'VAULT_WRONG_SECRET');
  assert.equal(wrong.body.remaining, 4);
});

test('the correct secret unlocks and returns a fresh token', async () => {
  const api = await freshUser();
  await api.post('/api/vault/setup', { kind: 'pin', secret: '918273' });

  const ok = await api.post('/api/vault/unlock', { secret: '918273' });
  assert.equal(ok.status, 200);
  assert.ok(ok.body.token);
  assert.equal(ok.body.hash, undefined);

  const files = await api.request('/api/vault/files', { headers: vaultHeaders(ok.body.token) });
  assert.equal(files.status, 200);
  assert.ok(Array.isArray(files.body.files));
});

test('five wrong attempts lock the vault for a while, blocking even the right PIN', async () => {
  const api = await freshUser();
  await api.post('/api/vault/setup', { kind: 'pin', secret: '918273' });

  for (let i = 0; i < 5; i += 1) {
    await api.post('/api/vault/unlock', { secret: '999999' });
  }

  const blocked = await api.post('/api/vault/unlock', { secret: '918273' });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.body.code, 'VAULT_LOCKED_OUT');
  assert.ok(blocked.body.retryAfterMs > 0);
});

test('vault file content needs the token even for its owner', async () => {
  const api = await freshUser();
  await api.post('/api/vault/setup', { kind: 'pin', secret: '918273' });
  const unlocked = await api.post('/api/vault/unlock', { secret: '918273' });

  const form = new FormData();
  form.append('files', new Blob([Buffer.from('top secret bytes')]), 'note.txt');
  form.append('target', 'vault');
  const upload = await fetch(`${ctx.baseUrl}/api/cloud/upload`, {
    method: 'POST',
    headers: { cookie: api.cookie, 'x-vault-token': unlocked.body.token },
    body: form,
  });
  const uploaded = await upload.json();
  const id = uploaded.files[0].id;

  const withoutToken = await fetch(`${ctx.baseUrl}/api/cloud/files/${id}/download`, { headers: { cookie: api.cookie } });
  assert.equal(withoutToken.status, 403);

  const withToken = await fetch(`${ctx.baseUrl}/api/cloud/files/${id}/download`, {
    headers: { cookie: api.cookie, 'x-vault-token': unlocked.body.token },
  });
  assert.equal(withToken.status, 200);
  assert.equal(await withToken.text(), 'top secret bytes');
});

test('uploading into a locked vault is refused', async () => {
  const api = await freshUser();
  await api.post('/api/vault/setup', { kind: 'pin', secret: '918273' });

  const form = new FormData();
  form.append('files', new Blob([Buffer.from('sneaky')]), 'sneaky.txt');
  form.append('target', 'vault');
  const res = await fetch(`${ctx.baseUrl}/api/cloud/upload`, { method: 'POST', headers: { cookie: api.cookie }, body: form });
  assert.equal(res.status, 403);
  assert.equal((await res.json()).code, 'VAULT_LOCKED');
});

test('chunk upload sessions cannot be opened for a locked vault', async () => {
  const api = await freshUser();
  await api.post('/api/vault/setup', { kind: 'pin', secret: '918273' });

  const res = await api.post('/api/cloud/uploads', {
    fileName: 'big.bin',
    totalSize: 1024 * 1024,
    chunkSize: 512 * 1024,
    target: 'vault',
  });
  assert.equal(res.status, 403);
  assert.equal(res.body.code, 'VAULT_LOCKED');
});

test('one user cannot see another user has a vault', async () => {
  const alice = await freshUser();
  const bob = await freshUser();
  await alice.post('/api/vault/setup', { kind: 'password', secret: 'super-secret' });

  const bobStatus = await bob.get('/api/vault/status');
  assert.equal(bobStatus.body.exists, false);

  const aliceStatus = await alice.get('/api/vault/status');
  assert.equal(aliceStatus.body.exists, true);
  assert.equal(aliceStatus.body.kind, 'password');
  assert.equal(aliceStatus.body.hash, undefined);
  assert.equal(aliceStatus.body.salt, undefined);
});

test('a password vault works the same way as a PIN vault', async () => {
  const api = await freshUser();
  const setup = await api.post('/api/vault/setup', { kind: 'password', secret: 'correct horse battery' });
  assert.equal(setup.status, 201);

  const ok = await api.post('/api/vault/unlock', { secret: 'correct horse battery' });
  assert.equal(ok.status, 200);
  assert.ok(ok.body.token);
});


test('vault setup and unlock reject oversized secrets before hashing', async () => {
  const api = await freshUser();
  const tooLong = 'x'.repeat(257);
  const setup = await api.post('/api/vault/setup', { kind: 'password', secret: tooLong });
  assert.equal(setup.status, 400);
  assert.equal(setup.body.code, 'VAULT_SECRET_TOO_LONG');
  assert.equal((await api.get('/api/vault/status')).body.exists, false);
});

test('unlock rejects oversized input without consuming a failed attempt', async () => {
  const api = await freshUser();
  await api.post('/api/vault/setup', { kind: 'pin', secret: '918273' });
  const res = await api.post('/api/vault/unlock', { secret: 'x'.repeat(257) });
  assert.equal(res.status, 400);
  assert.equal(res.body.code, 'VAULT_SECRET_TOO_LONG');
  assert.equal((await api.get('/api/vault/status')).body.throttle.remaining, 5);
});
