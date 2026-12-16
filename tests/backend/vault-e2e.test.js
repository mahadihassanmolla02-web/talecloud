import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, Client, loginAs } from './helpers.js';

/**
 * Step 21 — Telefy-style end-to-end encrypted vault.
 *
 * These tests pin the SERVER half of the contract:
 *   - key material (wrapped master keys + recovery-key hash) is stored, and
 *     only handed back after PIN or recovery-key verification;
 *   - the recovery flow mints a scope-'reset' token that can never act as a
 *     vault token (and vice versa);
 *   - e2e file records are stamped, served as opaque octets, thumbnailed
 *     nowhere, excluded from bulk ZIPs, and unshareable;
 *   - legacy vaults (no key material) behave exactly as before the update.
 *
 * The crypto itself (TCE2 container, PBKDF2 wraps) lives client-side and is
 * covered by tests/client/vaultCrypto.test.js.
 */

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

// A syntactically valid 32-char recovery key (alphabet excludes I, L, O, 0, 1).
const RECOVERY_KEY = 'ABCDEFGHABCDEFGHABCDEFGHABCDEFGH';

/** A wrap record that passes the server's shape check (it can never open it). */
function fakeWrap(seed) {
  return {
    algo: 'A256GCM',
    kdf: 'PBKDF2-SHA256',
    iterations: 600_000,
    salt: Buffer.from(`salt-${seed}`).toString('base64'),
    iv: Buffer.from(`iv-${seed}`).toString('base64'),
    wrappedKey: Buffer.from(`wrapped-key-material-${seed}`).toString('base64'),
  };
}

function keyMaterial(seed = '1') {
  return {
    pinWrap: fakeWrap(`pin-${seed}`),
    recoveryWrap: fakeWrap(`recovery-${seed}`),
    recoveryKey: RECOVERY_KEY,
  };
}

/** Ciphertext-shaped bytes: TCE2 magic + version + filler (server checks magic only). */
function tce2Bytes(payload = 'secret') {
  return Buffer.concat([Buffer.from('TCE2'), Buffer.from([1]), Buffer.from(`|${payload}`)]);
}

async function setupE2EVault(api, seed = '1') {
  const setup = await api.post('/api/vault/setup', {
    kind: 'pin',
    secret: '918273',
    keyMaterial: keyMaterial(seed),
  });
  assert.equal(setup.status, 201, JSON.stringify(setup.body));
  return setup.body;
}

// ---------------------------------------------------------------- key material storage

test('setup with key material stores it and never echoes the recovery key', async () => {
  const api = await freshUser();
  const setup = await api.post('/api/vault/setup', {
    kind: 'pin',
    secret: '918273',
    keyMaterial: keyMaterial('store'),
  });

  assert.equal(setup.status, 201);
  assert.equal(setup.body.e2e, true, 'status must advertise E2E');
  const raw = JSON.stringify(setup.body);
  assert.ok(!raw.includes(RECOVERY_KEY), 'the recovery key must never appear in a response');
  assert.ok(!raw.includes('wrapped-key-material'), 'wrap blobs must not be echoed at setup');
  assert.equal(setup.body.keyMaterial, undefined);

  const status = await api.get('/api/vault/status');
  assert.equal(status.body.e2e, true);
  assert.equal(status.body.keyMaterial, undefined, '/status exposes a boolean, never the material');
});

test('malformed key material is rejected at setup and nothing is stored', async () => {
  const api = await freshUser();
  const bad = keyMaterial('bad');
  bad.pinWrap.algo = 'ROT13'; // fails the shape check
  const res = await api.post('/api/vault/setup', { kind: 'pin', secret: '918273', keyMaterial: bad });
  assert.equal(res.status, 400);
  assert.equal(res.body.code, 'E2E_KEY_MATERIAL_INVALID');

  const status = await api.get('/api/vault/status');
  assert.equal(status.body.exists, false, 'a rejected setup must not half-create a vault');
});

test('unlock returns only the PIN wrap — never the recovery wrap', async () => {
  const api = await freshUser();
  await setupE2EVault(api, 'unlock');

  const unlock = await api.post('/api/vault/unlock', { secret: '918273' });
  assert.equal(unlock.status, 200);
  assert.ok(unlock.body.crypto?.pinWrap, 'client needs the PIN wrap to unwrap the master key');
  assert.equal(unlock.body.crypto.recoveryWrap, undefined, 'recovery wrap is exchanged only against the key');
  assert.ok(!JSON.stringify(unlock.body).includes(RECOVERY_KEY));
  assert.equal(unlock.body.e2e, true);

  const wrong = await api.post('/api/vault/unlock', { secret: '000000' });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.body.crypto, undefined, 'a failed unlock hands over nothing');
});

// ---------------------------------------------------------------- recovery flow

test('a wrong recovery key fails and counts toward the throttle', async () => {
  const api = await freshUser();
  await setupE2EVault(api, 'rec1');

  const bad = await api.post('/api/vault/recover', { recoveryKey: 'ZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZ' });
  assert.equal(bad.status, 401);
  assert.equal(bad.body.code, 'RECOVERY_WRONG_KEY');
  assert.equal(bad.body.remaining, 4, 'recovery attempts share the PIN throttle');

  const malformed = await api.post('/api/vault/recover', { recoveryKey: 'too-short' });
  assert.equal(malformed.status, 400);
  assert.equal(malformed.body.code, 'RECOVERY_KEY_INVALID');
});

test('the recovery key verifies, yields a reset token and the recovery wrap', async () => {
  const api = await freshUser();
  await setupE2EVault(api, 'rec2');

  const res = await api.post('/api/vault/recover', { recoveryKey: RECOVERY_KEY });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.ok(res.body.resetToken, 'a scope-reset token is required');
  assert.ok(res.body.crypto?.recoveryWrap, 'the client unwraps the master key locally');
  assert.equal(res.body.crypto.pinWrap, undefined, 'PIN wrap is not part of recovery');
  assert.equal(res.body.kind, 'pin');
  assert.ok(!JSON.stringify(res.body).includes(RECOVERY_KEY));
});

test('a reset token cannot open files, and a vault token cannot reset the PIN', async () => {
  const api = await freshUser();
  await setupE2EVault(api, 'scope');
  const unlock = await api.post('/api/vault/unlock', { secret: '918273' });
  const recover = await api.post('/api/vault/recover', { recoveryKey: RECOVERY_KEY });

  // Vault token played as a reset token → refused (scope mismatch).
  const asReset = await api.post('/api/vault/reset-secret', {
    resetToken: unlock.body.token,
    secret: '222222',
    crypto: { pinWrap: fakeWrap('x') },
  });
  assert.equal(asReset.status, 403);
  assert.equal(asReset.body.code, 'RECOVERY_TOKEN_INVALID');

  // Reset token played as a vault token → refused the same way.
  const asVault = await api.request('/api/vault/files', { headers: vaultHeaders(recover.body.resetToken) });
  assert.equal(asVault.status, 403);
  assert.equal(asVault.body.code, 'VAULT_LOCKED');
});

test('recovery completes: the new PIN unlocks, the old one does not', async () => {
  const api = await freshUser();
  await setupE2EVault(api, 'reset');
  const recover = await api.post('/api/vault/recover', { recoveryKey: RECOVERY_KEY });

  const reset = await api.post('/api/vault/reset-secret', {
    resetToken: recover.body.resetToken,
    secret: '222222',
    kind: 'pin',
    crypto: { pinWrap: fakeWrap('new-pin') },
  });
  assert.equal(reset.status, 200, JSON.stringify(reset.body));
  assert.ok(reset.body.token, 'recovery ends with a normal unlock session');
  assert.ok(reset.body.crypto?.pinWrap, 'the re-wrapped PIN wrap is returned');

  const oldPin = await api.post('/api/vault/unlock', { secret: '918273' });
  assert.equal(oldPin.status, 401, 'the old PIN must be dead');

  const newPin = await api.post('/api/vault/unlock', { secret: '222222' });
  assert.equal(newPin.status, 200);
  assert.ok(newPin.body.crypto?.pinWrap, 'E2E survives the reset');

  // The same recovery key still works (it was never rotated).
  const again = await api.post('/api/vault/recover', { recoveryKey: RECOVERY_KEY });
  assert.equal(again.status, 200);
});

test('reset-secret rejects a missing or malformed new PIN wrap', async () => {
  const api = await freshUser();
  await setupE2EVault(api, 'guards');
  const recover = await api.post('/api/vault/recover', { recoveryKey: RECOVERY_KEY });

  const noWrap = await api.post('/api/vault/reset-secret', {
    resetToken: recover.body.resetToken,
    secret: '222222',
  });
  assert.equal(noWrap.status, 400);
  assert.equal(noWrap.body.code, 'E2E_KEY_MATERIAL_INVALID');

  const badPin = await api.post('/api/vault/reset-secret', {
    resetToken: recover.body.resetToken,
    secret: '12',
    crypto: { pinWrap: fakeWrap('y') },
  });
  assert.equal(badPin.status, 400);
});

// ---------------------------------------------------------------- enable-E2E (legacy vaults)

test('a legacy vault unlocks exactly as before, with no crypto payload', async () => {
  const api = await freshUser();
  const setup = await api.post('/api/vault/setup', { kind: 'pin', secret: '918273' });
  assert.equal(setup.status, 201);
  assert.equal(setup.body.e2e, false, 'no key material → not E2E');

  const unlock = await api.post('/api/vault/unlock', { secret: '918273' });
  assert.equal(unlock.status, 200);
  assert.equal(unlock.body.crypto, undefined, 'legacy unlock shape is unchanged');
  assert.equal(unlock.body.e2e, false);

  const recover = await api.post('/api/vault/recover', { recoveryKey: RECOVERY_KEY });
  assert.equal(recover.status, 400);
  assert.equal(recover.body.code, 'RECOVERY_NOT_SET');
});

test('enable-e2e upgrades a legacy vault after re-verifying the PIN', async () => {
  const api = await freshUser();
  await api.post('/api/vault/setup', { kind: 'pin', secret: '918273' });

  const wrongSecret = await api.post('/api/vault/enable-e2e', {
    secret: '000000',
    keyMaterial: keyMaterial('enable'),
  });
  assert.equal(wrongSecret.status, 401);

  const badMaterial = await api.post('/api/vault/enable-e2e', {
    secret: '918273',
    keyMaterial: { ...keyMaterial('enable'), recoveryKey: 'nope' },
  });
  assert.equal(badMaterial.status, 400);
  assert.equal(badMaterial.body.code, 'E2E_KEY_MATERIAL_INVALID');

  const ok = await api.post('/api/vault/enable-e2e', {
    secret: '918273',
    keyMaterial: keyMaterial('enable'),
  });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.e2e, true);

  const again = await api.post('/api/vault/enable-e2e', {
    secret: '918273',
    keyMaterial: keyMaterial('enable2'),
  });
  assert.equal(again.status, 409);
  assert.equal(again.body.code, 'E2E_ALREADY_ENABLED');

  const unlock = await api.post('/api/vault/unlock', { secret: '918273' });
  assert.ok(unlock.body.crypto?.pinWrap, 'now the client can unwrap a master key');
});

// ---------------------------------------------------------------- e2e file behaviour

async function uploadE2E(api, token, { bytes, name = 'secret.txt', target = 'vault', e2e = 'true' } = {}) {
  const form = new FormData();
  form.append('files', new Blob([bytes ?? tce2Bytes()]), name);
  form.append('target', target);
  if (e2e !== undefined) form.append('e2e', e2e);
  return fetch(`${ctx.baseUrl}/api/cloud/upload`, {
    method: 'POST',
    headers: { cookie: api.cookie, ...vaultHeaders(token) },
    body: form,
  });
}

test('an e2e vault upload is stamped, served as opaque octets, and has no thumbnail', async () => {
  const api = await freshUser();
  await setupE2EVault(api, 'file1');
  const unlock = await api.post('/api/vault/unlock', { secret: '918273' });

  const res = await uploadE2E(api, unlock.body.token, { bytes: tce2Bytes('photo-bytes'), name: 'photo.jpg' });
  assert.equal(res.status, 200, await res.clone().text());
  const uploaded = await res.json();
  const file = uploaded.files[0];
  assert.equal(file.e2e, true, 'record carries the e2e flag');

  // Listed with the flag so the client knows to decrypt.
  const list = await api.request('/api/vault/files', { headers: vaultHeaders(unlock.body.token) });
  assert.equal(list.status, 200);
  assert.equal(list.body.files.find((f) => f.id === file.id)?.e2e, true);

  // Content: octet-stream + explicit marker, not the original image mime.
  const media = await fetch(`${ctx.baseUrl}/api/cloud/files/${file.id}/media`, {
    headers: { cookie: api.cookie, ...vaultHeaders(unlock.body.token) },
  });
  assert.equal(media.status, 200);
  assert.equal(media.headers.get('content-type'), 'application/octet-stream');
  assert.equal(media.headers.get('x-talecloud-e2e'), '1');
  assert.equal(Buffer.from(await media.arrayBuffer()).subarray(0, 4).toString('ascii'), 'TCE2');

  // Thumbnails: ciphertext is not an image — refuse before sharp ever runs.
  const thumb = await fetch(`${ctx.baseUrl}/api/cloud/files/${file.id}/thumbnail`, {
    headers: { cookie: api.cookie, ...vaultHeaders(unlock.body.token) },
  });
  assert.equal(thumb.status, 404);

  // Bulk ZIP: e2e files are skipped server-side even if asked for by id.
  // (Vault files also require the unlock token here — a locked vault cannot be
  // zipped even by its owner.)
  const bulk = await api.request('/api/cloud/files/bulk-download', {
    method: 'POST',
    json: { ids: [file.id] },
    headers: vaultHeaders(unlock.body.token),
  });
  assert.equal(bulk.status, 400);
  assert.equal(bulk.body.code, 'E2E_FILES_IN_BULK');

  // Without the token the request dies even earlier — at the vault gate.
  const bulkLocked = await api.post('/api/cloud/files/bulk-download', { ids: [file.id] });
  assert.equal(bulkLocked.status, 403);
  assert.equal(bulkLocked.body.code, 'VAULT_LOCKED');

  // Sharing an encrypted vault file is refused (as for every vault file).
  const share = await api.post(`/api/cloud/files/${file.id}/share`, { expiresIn: '7d' });
  assert.equal(share.status, 404);
});

test('an upload claiming e2e without the TCE2 magic is rejected', async () => {
  const api = await freshUser();
  await setupE2EVault(api, 'file2');
  const unlock = await api.post('/api/vault/unlock', { secret: '918273' });

  const res = await uploadE2E(api, unlock.body.token, { bytes: Buffer.from('plain pretending to be encrypted') });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).code, 'E2E_BYTES_INVALID');
});

test('the e2e flag is ignored for cloud uploads', async () => {
  const api = await freshUser();
  await setupE2EVault(api, 'file3');
  const unlock = await api.post('/api/vault/unlock', { secret: '918273' });

  // Same ciphertext, but target=cloud: no vault semantics, flag forced false.
  const res = await uploadE2E(api, unlock.body.token, { bytes: tce2Bytes(), name: 'x.bin', target: 'cloud' });
  assert.equal(res.status, 200, await res.clone().text());
  const file = (await res.json()).files[0];
  assert.equal(file.e2e, false, 'e2e is a vault-only concept');

  // And a plaintext cloud upload with no flag still works (legacy path).
  const plain = await uploadE2E(api, unlock.body.token, { bytes: Buffer.from('hello'), name: 'y.txt', target: 'cloud', e2e: undefined });
  assert.equal(plain.status, 200);
  assert.equal((await plain.json()).files[0].e2e, false);
});

test('the chunked upload path stamps e2e from the complete body', async () => {
  const api = await freshUser();
  await setupE2EVault(api, 'chunk');
  const unlock = await api.post('/api/vault/unlock', { secret: '918273' });
  const headers = { cookie: api.cookie, ...vaultHeaders(unlock.body.token) };

  const bytes = tce2Bytes('chunked-secret');
  const session = await fetch(`${ctx.baseUrl}/api/cloud/uploads`, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({ fileName: 'chunked.bin', totalSize: bytes.length, chunkSize: 8 * 1024 * 1024, target: 'vault' }),
  });
  assert.equal(session.status, 201, await session.clone().text());
  const { uploadId } = await session.json();

  const put = await fetch(`${ctx.baseUrl}/api/cloud/uploads/${uploadId}/chunks/0`, {
    method: 'PUT',
    headers: { ...headers, 'content-type': 'application/octet-stream' },
    body: bytes,
  });
  assert.equal(put.status, 200, await put.clone().text());

  const complete = await fetch(`${ctx.baseUrl}/api/cloud/uploads/${uploadId}/complete`, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({ folderId: null, target: 'vault', e2e: true }),
  });
  assert.equal(complete.status, 200, await complete.clone().text());
  const done = await complete.json();
  const file = (done.files || [])[0] || (await api.get('/api/vault/files')).body.files.find((f) => f.name === 'chunked.bin');
  assert.equal(file.e2e, true, 'complete body e2e flag reaches the record');

  // A chunked upload that lies about e2e is refused at complete.
  const session2 = await fetch(`${ctx.baseUrl}/api/cloud/uploads`, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({ fileName: 'liar.bin', totalSize: 5, chunkSize: 8 * 1024 * 1024, target: 'vault' }),
  });
  const { uploadId: id2 } = await session2.json();
  await fetch(`${ctx.baseUrl}/api/cloud/uploads/${id2}/chunks/0`, {
    method: 'PUT',
    headers: { ...headers, 'content-type': 'application/octet-stream' },
    body: Buffer.from('nope!'),
  });
  const lie = await fetch(`${ctx.baseUrl}/api/cloud/uploads/${id2}/complete`, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({ folderId: null, target: 'vault', e2e: true }),
  });
  assert.equal(lie.status, 400);
  assert.equal((await lie.json()).code, 'E2E_BYTES_INVALID');
});
