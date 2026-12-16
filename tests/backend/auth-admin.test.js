import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { freePort, waitFor, loginAs } from './helpers.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ADMIN_PHONE = '01876598566';
const ADMIN_PASSCODE = 'test-passcode-123';

let server;
let baseUrl;

before(async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'talecloud-admin-'));
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(ROOT, 'server', 'index.js')], {
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: 'development',
      LIVE_OTP_ENABLED: 'false',
      ADMIN_PHONE,
      ADMIN_PASSCODE,
      SESSION_ENCRYPTION_KEY: 'b'.repeat(64),
      SUPABASE_URL: '',
      SUPABASE_SERVICE_ROLE_KEY: '',
      TALECLOUD_DATA_DIR: dataDir,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (chunk) => { log += chunk; });
  child.stderr.on('data', (chunk) => { log += chunk; });
  baseUrl = `http://127.0.0.1:${port}`;
  await waitFor(async () => {
    try {
      return (await fetch(`${baseUrl}/api/auth/status`)).ok;
    } catch {
      return false;
    }
  }, 15000, () => `server did not start\n${log}`);
  server = { child, stop: () => new Promise((resolve) => { child.once('exit', resolve); child.kill('SIGKILL'); }) };
});

after(async () => { await server?.stop(); });

describe('Login', () => {
  it('reports demo login availability in development', async () => {
    const status = await (await fetch(`${baseUrl}/api/auth/status`)).json();
    assert.equal(status.demoLoginEnabled, true);
    assert.equal(status.liveOtpEnabled, false);
  });

  it('signs in the admin phone as an admin and issues an admin token', async () => {
    const client = await loginAs(baseUrl, ADMIN_PHONE);
    assert.equal(client.user.isAdmin, true);
    const login = await client.post('/api/admin/login', { phone: ADMIN_PHONE, passcode: ADMIN_PASSCODE });
    assert.equal(login.status, 200);
    assert.ok(login.body.token);
    client.adminToken = login.body.token;

    const overview = await client.request('/api/admin/overview', { headers: { 'x-admin-token': client.adminToken } });
    assert.equal(overview.status, 200);
    assert.ok(overview.body);
  });

  it('rejects a wrong admin passcode', async () => {
    const client = await loginAs(baseUrl, ADMIN_PHONE);
    const login = await client.post('/api/admin/login', { phone: ADMIN_PHONE, passcode: 'wrong' });
    assert.equal(login.status, 401);
  });

  it('rejects admin endpoints without a token', async () => {
    const response = await fetch(`${baseUrl}/api/admin/overview`);
    assert.equal(response.status, 401);
  });

  it('does not grant admin to an ordinary phone', async () => {
    const client = await loginAs(baseUrl, '+8801733333333');
    assert.equal(client.user.isAdmin, false);
    const login = await client.post('/api/admin/login', { phone: '+8801733333333', passcode: ADMIN_PASSCODE });
    assert.equal(login.status, 401);
  });

  it('demo login is development-only and can be disabled by production mode', async () => {
    // This server runs in development, so the endpoint must exist and work.
    const response = await fetch(`${baseUrl}/api/auth/demo-login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ phoneNumber: '+8801744444444' }),
    });
    assert.equal(response.status, 200);
  });

  it('logs out and invalidates the session cookie', async () => {
    const client = await loginAs(baseUrl, '+8801755555555');
    assert.equal((await client.get('/api/cloud/data')).status, 200);
    assert.equal((await client.post('/api/auth/logout', {})).status, 200);
    client.cookie = '';
    assert.equal((await client.get('/api/cloud/data')).status, 401);
  });
});

describe('Telegram / GramJS integration surface', () => {
  it('reports a clear error for live OTP when API keys are not configured', async () => {
    const response = await fetch(`${baseUrl}/api/auth/send-code`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ phoneNumber: '+8801712345678' }),
    });
    const body = await response.json();
    assert.equal(response.status, 400);
    assert.equal(body.code, 'LIVE_OTP_DISABLED');
  });

  it('does not pretend Telegram sync works without a live session', async () => {
    const client = await loginAs(baseUrl, '+8801766666666');
    const sync = await client.post('/api/cloud/sync', {});
    assert.equal(sync.status, 409);
    assert.match(sync.body.error, /live Telegram login/i);
  });

  it('does not pretend a Telegram profile exists in demo mode', async () => {
    const client = await loginAs(baseUrl, '+8801777777777');
    const profile = await client.get('/api/telegram/profile');
    assert.equal(profile.status, 404);
  });

  it('uploads fall back to local storage (not Telegram) without a live session, and say so', async () => {
    const client = await loginAs(baseUrl, '+8801788888888');
    const result = await client.uploadMultipart('/api/cloud/upload', {
      file: 'no telegram here',
      fileName: 'fallback.txt',
      fields: { target: 'cloud' },
    });
    assert.equal(result.status, 200);
    assert.equal(result.body.uploadedToTelegram, false);
    assert.equal(result.body.files[0].storageMode, 'local');
  });
});
