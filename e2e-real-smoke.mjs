/**
 * One-off integration smoke (not part of the suite): drives the REAL server
 * with the REAL client crypto — setup → unlock → unwrap → encrypt → upload →
 * download → decrypt → recover → reset — exactly as App.jsx does.
 * Run: node e2e-real-smoke.mjs
 */
import { startServer, loginAs } from './tests/backend/helpers.js';
import {
  createVaultCrypto,
  unwrapMasterKey,
  wrapMasterKey,
  normalizeRecoveryKey,
  encryptFileForUpload,
  decryptFileBytes,
} from './src/lib/vaultCrypto.js';

const assert = (cond, msg) => { if (!cond) { console.error('FAIL:', msg); process.exit(1); } };

const ctx = await startServer();
try {
  const api = await loginAs(ctx.baseUrl, '+8801900099999');

  // 1. setup with REAL wraps
  const bundle = await createVaultCrypto('918273');
  const setup = await api.post('/api/vault/setup', {
    kind: 'pin',
    secret: '918273',
    keyMaterial: {
      pinWrap: bundle.pinWrap,
      recoveryWrap: bundle.recoveryWrap,
      recoveryKey: bundle.recoveryKey,
    },
  });
  assert(setup.status === 201, `setup 201, got ${setup.status} ${JSON.stringify(setup.body)}`);
  assert(setup.body.e2e === true, 'setup advertises e2e');
  assert(!JSON.stringify(setup.body).includes(bundle.recoveryKey), 'recovery key never echoed');

  // 2. unlock → unwrap master key with the typed PIN (as App does)
  const unlock = await api.post('/api/vault/unlock', { secret: '918273' });
  assert(unlock.status === 200, 'unlock 200');
  const mk = await unwrapMasterKey(unlock.body.crypto.pinWrap, '918273');
  assert(mk && Buffer.from(mk).equals(Buffer.from(bundle.masterKey)), 'unwrapped master key matches');
  console.log('✓ setup + unlock + local unwrap');

  // 3. encrypt a file client-side and upload it
  const original = new TextEncoder().encode('E2E smoke payload — গোপন ফাইল');
  const plainFile = new File([original], 'secret-note.txt', { type: 'text/plain' });
  const encryptedFile = await encryptFileForUpload(plainFile, mk);
  const head = new Uint8Array(await encryptedFile.slice(0, 4).arrayBuffer());
  assert(new TextDecoder().decode(head) === 'TCE2', 'encrypted file starts with TCE2');

  const form = new FormData();
  form.append('files', encryptedFile, encryptedFile.name);
  form.append('target', 'vault');
  form.append('e2e', 'true');
  const up = await fetch(`${ctx.baseUrl}/api/cloud/upload`, {
    method: 'POST',
    headers: { cookie: api.cookie, 'x-vault-token': unlock.body.token },
    body: form,
  });
  const uploaded = await up.json();
  assert(up.status === 200, `upload 200, got ${up.status} ${JSON.stringify(uploaded)}`);
  const fileId = uploaded.files[0].id;
  assert(uploaded.files[0].e2e === true, 'record stamped e2e');
  console.log('✓ encrypted upload stamped e2e');

  // 4. download the ciphertext and decrypt it locally
  const dl = await fetch(`${ctx.baseUrl}/api/cloud/files/${fileId}/download`, {
    headers: { cookie: api.cookie, 'x-vault-token': unlock.body.token },
  });
  assert(dl.headers.get('x-talecloud-e2e') === '1', 'download marked e2e');
  const { blob, mime } = await decryptFileBytes(await dl.blob(), mk);
  const roundtrip = new TextDecoder().decode(new Uint8Array(await blob.arrayBuffer()));
  assert(roundtrip === new TextDecoder().decode(original), 'decrypted content matches original');
  assert(mime === 'text/plain', 'mime preserved through the container');
  console.log('✓ download → decrypt → original bytes restored');

  // 5. recovery flow with the REAL recovery key → new PIN → same master key
  const recover = await api.post('/api/vault/recover', { recoveryKey: bundle.recoveryKey });
  assert(recover.status === 200, `recover 200, got ${recover.status}`);
  const recoveredMk = await unwrapMasterKey(
    recover.body.crypto.recoveryWrap,
    normalizeRecoveryKey(bundle.recoveryKey)
  );
  assert(recoveredMk && Buffer.from(recoveredMk).equals(Buffer.from(bundle.masterKey)), 'recovery unwrap matches');

  const newPinWrap = await wrapMasterKey(recoveredMk, '222222');
  const reset = await api.post('/api/vault/reset-secret', {
    resetToken: recover.body.resetToken,
    secret: '222222',
    kind: 'pin',
    crypto: { pinWrap: newPinWrap },
  });
  assert(reset.status === 200, `reset 200, got ${reset.status}`);

  assert((await api.post('/api/vault/unlock', { secret: '918273' })).status === 401, 'old PIN dead');
  const reunlock = await api.post('/api/vault/unlock', { secret: '222222' });
  assert(reunlock.status === 200, 'new PIN works');
  const mk2 = await unwrapMasterKey(reunlock.body.crypto.pinWrap, '222222');
  assert(mk2 && Buffer.from(mk2).equals(Buffer.from(bundle.masterKey)), 'master key survives the reset');

  // and the OLD file still decrypts with the same master key
  const dl2 = await fetch(`${ctx.baseUrl}/api/cloud/files/${fileId}/download`, {
    headers: { cookie: api.cookie, 'x-vault-token': reunlock.body.token },
  });
  const { blob: blob2 } = await decryptFileBytes(await dl2.blob(), mk2);
  assert(new TextDecoder().decode(new Uint8Array(await blob2.arrayBuffer())) === roundtrip, 'old file opens after reset');
  console.log('✓ recovery → new PIN → master key + old files intact');

  console.log('\nE2E REAL-CRYPTO SMOKE: ALL PASS');
} finally {
  await ctx.stop();
}
