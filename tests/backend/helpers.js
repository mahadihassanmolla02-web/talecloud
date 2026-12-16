import { spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * Start the real TaleCloud server against a throwaway data directory.
 * TALECLOUD_DATA_DIR redirects server/data (store.json, uploads, chunk-uploads)
 * to a temp folder so tests never touch development data. No Supabase /
 * Telegram credentials are supplied, which exercises the documented
 * local-store fallback path.
 */
export async function startServer(extraEnv = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'talecloud-data-'));

  const port = await freePort();
  const child = spawn(process.execPath, [path.join(ROOT, 'server', 'index.js')], {
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: 'development',
      LIVE_OTP_ENABLED: 'false',
      SUPABASE_URL: '',
      SUPABASE_SERVICE_ROLE_KEY: '',
      SESSION_ENCRYPTION_KEY: 'a'.repeat(64),
      TALECLOUD_DATA_DIR: dataDir,
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let log = '';
  child.stdout.on('data', (chunk) => { log += chunk.toString(); });
  child.stderr.on('data', (chunk) => { log += chunk.toString(); });

  const baseUrl = `http://127.0.0.1:${port}`;
  await waitFor(async () => {
    try {
      const response = await fetch(`${baseUrl}/api/auth/status`);
      return response.ok;
    } catch {
      return false;
    }
  }, 15000, () => `Server did not start.\n${log}`);

  return {
    baseUrl,
    log: () => log,
    dataDir,
    stop: () => new Promise((resolve) => {
      child.once('exit', resolve);
      child.kill('SIGKILL');
    }),
  };
}

export function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

export async function waitFor(check, timeoutMs = 5000, message = 'condition not met') {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await check()) return true;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(typeof message === 'function' ? message() : message);
}

/** Tiny cookie-aware client bound to one user's session. */
export class Client {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.cookie = '';
  }

  async request(pathname, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (this.cookie) headers.cookie = this.cookie;
    let body = options.body;
    if (options.json !== undefined) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(options.json);
    }
    const response = await fetch(`${this.baseUrl}${pathname}`, { ...options, headers, body });
    const setCookies = response.headers.getSetCookie?.() || [];
    if (setCookies.length) this.cookie = setCookies.map((value) => value.split(';')[0]).join('; ');
    const text = await response.text();
    let payload = null;
    try { payload = text ? JSON.parse(text) : null; } catch { payload = text; }
    return { status: response.status, body: payload, headers: response.headers, raw: text };
  }

  get(pathname) { return this.request(pathname); }
  post(pathname, json) { return this.request(pathname, { method: 'POST', json }); }
  patch(pathname, json) { return this.request(pathname, { method: 'PATCH', json }); }
  del(pathname) { return this.request(pathname, { method: 'DELETE' }); }

  async putChunk(uploadId, index, buffer, sha256) {
    const headers = { 'content-type': 'application/octet-stream' };
    if (sha256) headers['x-chunk-sha256'] = sha256;
    const response = await fetch(`${this.baseUrl}/api/cloud/uploads/${uploadId}/chunks/${index}`, {
      method: 'PUT',
      headers: { ...headers, ...(this.cookie ? { cookie: this.cookie } : {}) },
      body: buffer,
    });
    const text = await response.text();
    let payload = null;
    try { payload = text ? JSON.parse(text) : null; } catch { payload = text; }
    return { status: response.status, body: payload };
  }

  async uploadMultipart(pathname, { file, fileName = 'sample.txt', fields = {} } = {}) {
    const form = new FormData();
    Object.entries(fields).forEach(([key, value]) => form.append(key, String(value)));
    form.append('files', new Blob([file]), fileName);
    const response = await fetch(`${this.baseUrl}${pathname}`, {
      method: 'POST',
      headers: this.cookie ? { cookie: this.cookie } : {},
      body: form,
    });
    const text = await response.text();
    let payload = null;
    try { payload = text ? JSON.parse(text) : null; } catch { payload = text; }
    return { status: response.status, body: payload };
  }
}

export async function loginAs(baseUrl, phoneNumber) {
  const client = new Client(baseUrl);
  const result = await client.post('/api/auth/demo-login', { phoneNumber });
  if (result.status !== 200 || !result.body?.ok) {
    throw new Error(`Demo login failed: ${result.status} ${JSON.stringify(result.body)}`);
  }
  client.user = result.body.user;
  return client;
}
