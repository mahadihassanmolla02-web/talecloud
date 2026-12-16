import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashSecret, verifySecret, issueVaultToken, verifyVaultToken, VAULT_TOKEN_TTL_MS } from '../../server/security/vault.js';

test('vault secret hashes verify and reject malformed or attacker-controlled scrypt parameters', () => {
  const record = hashSecret('918273');
  assert.equal(verifySecret('918273', record), true);
  assert.equal(verifySecret('000000', record), false);
  assert.equal(verifySecret('x'.repeat(257), record), false);
  assert.equal(verifySecret('918273', { ...record, algo: 'scrypt$1073741824$8$1' }), false);
  assert.equal(verifySecret('918273', { ...record, salt: 'a'.repeat(500) }), false);
});

test('vault tokens reject wrong owner, tampering, oversize and excessive lifetime', () => {
  const options = { userId: 'user-1', secretKey: 'test-secret' };
  const issued = issueVaultToken(options);
  assert.ok(verifyVaultToken(issued.token, options));
  assert.equal(verifyVaultToken(issued.token, { ...options, userId: 'user-2' }), null);
  assert.equal(verifyVaultToken(`${issued.token}x`, options), null);
  assert.equal(verifyVaultToken('x'.repeat(2049), options), null);
  const tooLong = issueVaultToken({ ...options, ttlMs: VAULT_TOKEN_TTL_MS + 1 });
  assert.equal(verifyVaultToken(tooLong.token, options), null);
});
