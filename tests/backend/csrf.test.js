import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, loginAs } from './helpers.js';

/**
 * Cross-site request forgery, checked at the boundary that matters.
 *
 * The session cookie is httpOnly + SameSite=Strict, which stops the textbook
 * attack. These tests cover the two cases SameSite does not: a browser that
 * ignores it, and a same-site request from a compromised sibling subdomain.
 *
 * The rule under test: a state-changing request must name an Origin that matches
 * the host it was sent to. A request with no Origin at all (curl, a native app)
 * is allowed, because it carries no cookie to abuse.
 */

let server;
before(async () => { server = await startServer(); });
after(async () => { await server?.stop(); });

const url = (path) => `${server.baseUrl}${path}`;

test('a cross-site POST with a valid session is refused', async () => {
  const api = await loginAs(server.baseUrl, '+8801980000001');
  const cookie = api.cookie;

  const res = await fetch(url('/api/cloud/folders'), {
    method: 'POST',
    headers: {
      cookie,
      'content-type': 'application/json',
      // A browser always sends this on a cross-origin POST.
      origin: 'https://evil.example',
    },
    body: JSON.stringify({ name: 'attacker folder' }),
  });

  assert.equal(res.status, 403);
  const body = await res.json();
  assert.equal(body.code, 'CSRF_ORIGIN');
  // The message must not leak the allowed list.
  assert.ok(!JSON.stringify(body).includes(server.baseUrl));
});

test('the same request from the app\'s own origin succeeds', async () => {
  const api = await loginAs(server.baseUrl, '+8801980000002');
  const res = await fetch(url('/api/cloud/folders'), {
    method: 'POST',
    headers: {
      cookie: api.cookie,
      'content-type': 'application/json',
      origin: server.baseUrl,
    },
    body: JSON.stringify({ name: 'legit folder' }),
  });
  assert.equal(res.status, 200);
});

test('the local Vite development origin is accepted by the API proxy', async () => {
  const api = await loginAs(server.baseUrl, '+8801980000099');
  const res = await fetch(url('/api/cloud/folders'), {
    method: 'POST',
    headers: {
      cookie: api.cookie,
      'content-type': 'application/json',
      origin: 'http://localhost:5173',
    },
    body: JSON.stringify({ name: 'vite dev origin' }),
  });
  assert.equal(res.status, 200);
});

test('the fallback Vite development origin on port 5174 is accepted by the API proxy', async () => {
  const api = await loginAs(server.baseUrl, '+8801980000100');
  const res = await fetch(url('/api/cloud/folders'), {
    method: 'POST',
    headers: {
      cookie: api.cookie,
      'content-type': 'application/json',
      origin: 'http://localhost:5174',
    },
    body: JSON.stringify({ name: 'vite fallback origin' }),
  });
  assert.equal(res.status, 200);
});

test('a cross-site DELETE is refused', async () => {
  const api = await loginAs(server.baseUrl, '+8801980000003');
  // Create something to try to delete.
  const created = await api.post('/api/cloud/folders', { name: 'target' });
  assert.equal(created.status, 200);

  const res = await fetch(url(`/api/cloud/folders/${created.body.folder.id}`), {
    method: 'DELETE',
    headers: { cookie: api.cookie, origin: 'https://evil.example' },
  });
  assert.equal(res.status, 403);
});

test('a cross-site multipart upload is refused', async () => {
  // Upload routes do not pass through express.json, so they were the widest gap.
  const api = await loginAs(server.baseUrl, '+8801980000004');
  const form = new FormData();
  form.append('files', new Blob(['attack']), 'attack.txt');

  const res = await fetch(url('/api/cloud/upload'), {
    method: 'POST',
    headers: { cookie: api.cookie, origin: 'https://evil.example' },
    body: form,
  });
  assert.equal(res.status, 403);
});

test('a same-site sibling subdomain is still refused', async () => {
  // SameSite=Strict would attach the cookie here; the Origin header is what
  // stops it.
  const api = await loginAs(server.baseUrl, '+8801980000005');
  const res = await fetch(url('/api/cloud/folders'), {
    method: 'POST',
    headers: {
      cookie: api.cookie,
      'content-type': 'application/json',
      origin: 'https://evil.talecloud.example',
    },
    body: JSON.stringify({ name: 'sibling' }),
  });
  assert.equal(res.status, 403);
});

test('a Referer is accepted when there is no Origin', async () => {
  // Older browsers send Referer but not Origin on some navigations.
  const api = await loginAs(server.baseUrl, '+8801980000006');
  const res = await fetch(url('/api/cloud/folders'), {
    method: 'POST',
    headers: {
      cookie: api.cookie,
      'content-type': 'application/json',
      referer: `${server.baseUrl}/files`,
    },
    body: JSON.stringify({ name: 'from referer' }),
  });
  assert.equal(res.status, 200);
});

test('a cross-site Referer with no Origin is refused', async () => {
  const api = await loginAs(server.baseUrl, '+8801980000007');
  const res = await fetch(url('/api/cloud/folders'), {
    method: 'POST',
    headers: {
      cookie: api.cookie,
      'content-type': 'application/json',
      referer: 'https://evil.example/page',
    },
    body: JSON.stringify({ name: 'nope' }),
  });
  assert.equal(res.status, 403);
});

test('a request with no Origin at all is allowed (non-browser client)', async () => {
  // curl and the mobile apps send no Origin. They also cannot be tricked into
  // sending someone else's cookie, so blocking them would break real clients for
  // no security gain.
  const api = await loginAs(server.baseUrl, '+8801980000008');
  const res = await fetch(url('/api/cloud/folders'), {
    method: 'POST',
    headers: { cookie: api.cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'no origin' }),
  });
  assert.equal(res.status, 200);
});

test('reads are never blocked by the origin check', async () => {
  const api = await loginAs(server.baseUrl, '+8801980000009');
  const res = await fetch(url('/api/cloud/data?userId=demo-8801980000009'), {
    headers: { cookie: api.cookie, origin: 'https://evil.example' },
  });
  // A cross-origin GET cannot read the response anyway (CORS), and blocking it
  // would only break caching proxies.
  assert.equal(res.status, 200);
});

test('a malformed Referer is refused rather than crashing', async () => {
  const api = await loginAs(server.baseUrl, '+8801980000010');
  const res = await fetch(url('/api/cloud/folders'), {
    method: 'POST',
    headers: { cookie: api.cookie, 'content-type': 'application/json', referer: 'not-a-url' },
    body: JSON.stringify({ name: 'x' }),
  });
  assert.equal(res.status, 403);
});

test('ALLOWED_ORIGINS lets a reverse-proxied front end through', async () => {
  // A deployment behind a proxy sees a different Host than the public origin.
  const proxied = await startServer({ ALLOWED_ORIGINS: 'https://talecloud.example' });
  try {
    const api = await loginAs(proxied.baseUrl, '+8801980000011');
    const res = await fetch(`${proxied.baseUrl}/api/cloud/folders`, {
      method: 'POST',
      headers: {
        cookie: api.cookie,
        'content-type': 'application/json',
        origin: 'https://talecloud.example',
      },
      body: JSON.stringify({ name: 'proxied' }),
    });
    assert.equal(res.status, 200);
  } finally {
    await proxied.stop();
  }
});
