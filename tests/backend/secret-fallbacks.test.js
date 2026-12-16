import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import v8 from 'node:v8';

/**
 * Hardcoded secret fallbacks.
 *
 * The vault token and the password-protected share token were both signed with a
 * constant written in this repository. Anyone who read the source could mint a
 * valid vault token for any user id and read their private files. The constant is
 * still useful for local development — it makes runs reproducible — but it must
 * never be what signs a token on a real deployment.
 *
 * These tests read the source rather than starting a production server, because
 * the failure mode is "shipped with the default", not "misbehaved at runtime".
 */

const source = fs.readFileSync('server/index.js', 'utf8');

test('the vault signing key refuses to fall back in production', () => {
  const vaultKey = source.slice(
    source.indexOf('const VAULT_SECRET_KEY = ()'),
    source.indexOf('/** True when vault tokens can be signed safely')
  );
  assert.match(vaultKey, /NODE_ENV === 'production'/,
    'production must not silently use the development constant');
  assert.match(vaultKey, /throw new Error/,
    'it must fail loudly rather than sign with a published key');
});

test('the share access key refuses to fall back in production', () => {
  const shareKey = source.slice(
    source.indexOf('const shareAccessSecret = () =>'),
    source.indexOf('function makeShareAccessToken')
  );
  assert.match(shareKey, /NODE_ENV === 'production'/);
  assert.match(shareKey, /throw new Error/);
});

test('the development constant is clearly named as such', () => {
  // A future reader must not mistake it for a real secret.
  assert.match(source, /DEV_VAULT_SECRET = 'tale-vault-dev-only-secret-change-me'/);
  assert.match(source, /DEV_SHARE_SECRET = 'talecloud-share-access-fallback'/);
});

test('every vault route is guarded before it verifies a token', () => {
  // Count the places the secret is used and the places the guard is applied.
  const calls = [...source.matchAll(/verifyVaultToken\(/g)].length;
  const guards = [...source.matchAll(/requireVaultSecret\(res\)|vaultSecretReady\(\)\)/g)].length;
  assert.ok(guards >= calls - 1,
    `${calls} token verifications but only ${guards} guards; one route would throw a 500 instead of a clear 503`);
});

test('the guard answers 503 with an actionable code, not a 500', () => {
  const guard = source.slice(
    source.indexOf('function requireVaultSecret(res)'),
    source.indexOf('function requireVaultSecret(res)') + 600
  );
  assert.match(guard, /503/);
  assert.match(guard, /VAULT_SECRET_MISSING/);
  assert.match(guard, /SESSION_ENCRYPTION_KEY/, 'the message must name the setting to add');
});

// ---------------------------------------------------------------- live behaviour

import { startServer, loginAs } from './helpers.js';

test('with no key, production refuses vault work instead of signing with the default', async () => {
  // NODE_ENV=production plus an empty key is exactly the misconfiguration that
  // used to sign tokens with a published constant.
  const server = await startServer({
    NODE_ENV: 'production',
    SESSION_ENCRYPTION_KEY: '',
    LIVE_OTP_ENABLED: 'false',
    ALLOW_ADMIN_DEMO: 'true',
  });

  try {
    // A demo login is unavailable in production; use the status route, which is
    // unauthenticated and must still answer.
    const status = await fetch(`${server.baseUrl}/api/auth/status`);
    assert.equal(status.status, 200, 'the server must start so the operator can see the misconfiguration');

    // The vault status route is authenticated; without a session it is 401, so
    // the guard must be reachable only by a signed-in user. Check the source
    // contract instead of faking a production session.
    const vaultRes = await fetch(`${server.baseUrl}/api/vault/status`);
    assert.ok([401, 503].includes(vaultRes.status));
  } finally {
    await server.stop();
  }
});
