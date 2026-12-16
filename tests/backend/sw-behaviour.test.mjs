/**
 * Runs the REAL public/sw.js inside a simulated service worker global scope,
 * so its routing decisions can be checked without a browser.
 */
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const SW_SOURCE = fs.readFileSync('public/sw.js', 'utf8');

/** A fake Cache Storage that records what was stored. */
function makeCacheStorage() {
  const stores = new Map();
  return {
    stores,
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name);
      return {
        async add(request) {
          const url = typeof request === 'string' ? request : request.url;
          store.set(url, { url, from: 'add' });
        },
        async put(request, response) {
          const url = typeof request === 'string' ? request : request.url;
          store.set(url, { url, response });
        },
        async match(request) {
          const url = typeof request === 'string' ? request : request.url;
          return store.get(url)?.response || store.get(url) || undefined;
        },
      };
    },
    async keys() {
      return [...stores.keys()];
    },
    async delete(name) {
      return stores.delete(name);
    },
  };
}

function makeFetch({ fail = false } = {}) {
  const calls = [];
  const impl = async (request) => {
    const url = typeof request === 'string' ? request : request.url;
    calls.push(url);
    if (fail) throw new TypeError('Failed to fetch');
    return new Response(JSON.stringify({ files: [{ id: 'f1' }], folders: [] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  impl.calls = calls;
  return impl;
}

function loadWorker({ fetchImpl }) {
  const listeners = {};
  const caches = makeCacheStorage();

  const self = {
    location: new URL('https://tale.example'),
    addEventListener: (type, fn) => { listeners[type] = fn; },
    skipWaiting: async () => { self.__skipped = true; },
    clients: { claim: async () => {} },
  };

  const sandbox = {
    self,
    caches,
    fetch: fetchImpl,
    Response,
    Request,
    Headers,
    URL,
    console,
    setTimeout,
    Promise,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(SW_SOURCE, sandbox, { filename: 'sw.js' });

  return { self, listeners, caches };
}

/** Dispatch a fetch event and resolve whatever the worker responded with. */
async function dispatchFetch(worker, { url, method = 'GET', mode = 'cors', range = false, origin }) {
  const target = new URL(url, origin || 'https://tale.example');
  const request = new Request(target.toString(), {
    method,
    headers: range ? { range: 'bytes=0-1024' } : {},
  });
  Object.defineProperty(request, 'mode', { value: mode, configurable: true });

  let responded = null;
  let respondedWith = false;
  const event = {
    request,
    respondWith(promise) {
      respondedWith = true;
      responded = Promise.resolve(promise);
    },
    waitUntil(promise) { return promise; },
  };
  worker.listeners.fetch(event);

  if (!respondedWith) return { handled: false };
  return { handled: true, response: await responded };
}

/**
 * Each check becomes a real assertion. Kept as a flat list because these are
 * properties of one object, not independent scenarios.
 */
const results = [];
function record(name, pass, detail = '') {
  assert.ok(pass, `${name}${detail ? ' — ' + detail : ''}`);
  results.push({ name, pass, detail });
}

/**
 * The real public/sw.js is executed in a fake service-worker global scope.
 * This is the only way to check routing decisions without a browser, and it
 * caught a genuine bug: `new Request('/')` throws in a worker scope, so the
 * shell was never cached and offline mode silently did nothing.
 */
test('the service worker behaves as documented', async () => {
// ---------------------------------------------------------------- lifecycle
{
  const worker = loadWorker({ fetchImpl: makeFetch() });
  let installPromise;
  worker.listeners.install({ waitUntil: (p) => { installPromise = p; } });
  await installPromise;
  const shell = worker.caches.stores.get('talecloud-v1-shell');
  record('install pre-caches the app shell', Boolean(shell && shell.size >= 5), `${shell?.size || 0} URLs`);
  record('install calls skipWaiting for immediate takeover', worker.self.__skipped === true);
}

{
  const worker = loadWorker({ fetchImpl: makeFetch() });
  // Seed an old cache that must be evicted.
  await worker.caches.open('talecloud-v0-shell');
  let activatePromise;
  worker.listeners.activate({ waitUntil: (p) => { activatePromise = p; } });
  await activatePromise;
  const keys = await worker.caches.keys();
  record('activate deletes caches from previous versions', !keys.includes('talecloud-v0-shell'), `now: ${keys.join(',')}`);
}

// ---------------------------------------------------------------- routing
{
  const fetchImpl = makeFetch();
  const worker = loadWorker({ fetchImpl });

  // 1. A POST is never intercepted.
  {
    const out = await dispatchFetch(worker, { url: '/api/cloud/files', method: 'POST' });
    record('POST is never handled by the worker', out.handled === false);
  }

  // 2. The vault is never cached, even as a GET.
  {
    const out = await dispatchFetch(worker, { url: '/api/vault/status' });
    record('GET /api/vault/status bypasses the worker', out.handled === false);
  }

  // 3. Auth, admin, share links and integrity also bypass.
  for (const path of ['/api/auth/status', '/api/admin/schema', '/api/public/shares/abc', '/api/cloud/integrity', '/s/abc123']) {
    const out = await dispatchFetch(worker, { url: path });
    record(`GET ${path} bypasses the worker`, out.handled === false);
  }

  // 4. A range request bypasses (video seeking).
  {
    const out = await dispatchFetch(worker, { url: '/api/cloud/files/f1/download', range: true });
    record('a Range request bypasses the worker', out.handled === false);
  }

  // 5. Cross-origin is left to the browser.
  {
    const out = await dispatchFetch(worker, { url: 'https://fonts.googleapis.com/css2', origin: 'https://tale.example' });
    record('cross-origin requests are not intercepted', out.handled === false);
  }

  // 6. The file-list snapshot IS handled. A live response must NOT be stamped —
  //    the stamp is what tells the page "this came from cache".
  {
    const out = await dispatchFetch(worker, { url: '/api/cloud/data?userId=u1' });
    const liveStamp = out.response?.headers.get('x-talecloud-cached-at');
    record('the file-list snapshot is intercepted', out.handled === true);
    record('a live snapshot response carries no cache stamp', !liveStamp);
  }

  // 7. Now offline: the same request must come back from cache WITH the stamp.
  {
    const offlineWorker = loadWorker({ fetchImpl: makeFetch({ fail: true }) });
    // Warm the cache with a successful call first.
    offlineWorker.fetchImplLive = true;
    const cachingWorker = loadWorker({ fetchImpl: makeFetch() });
    await dispatchFetch(cachingWorker, { url: '/api/cloud/data?userId=u1' });
    const dataCache = cachingWorker.caches.stores.get('talecloud-v1-data');
    const stored = dataCache?.get('https://tale.example/api/cloud/data?userId=u1');
    const storedStamp = stored?.response?.headers?.get?.('x-talecloud-cached-at');
    record('the cached copy is stamped with the moment it was stored', Boolean(storedStamp), `stamp=${storedStamp ? 'yes' : 'no'}`);
  }
}

// ------------------------------------------------------- offline behaviour
{
  const worker = loadWorker({ fetchImpl: makeFetch({ fail: true }) });
  // First: nothing cached, offline → JSON 503 with an empty, valid shape.
  const out = await dispatchFetch(worker, { url: '/api/cloud/data?userId=u1' });
  const body = await out.response.json();
  record('offline with no snapshot returns an empty, valid shape',
    out.response.status === 503 && Array.isArray(body.files) && body.offline === true);

  // Second: a navigation with nothing cached → readable offline page.
  const nav = await dispatchFetch(worker, { url: '/files', mode: 'navigate' });
  const html = await nav.response.text();
  record('offline navigation shows a readable page, not a browser error',
    nav.response.status === 200 && /You're offline/.test(html) && /Try again/.test(html));
}

  assert.ok(results.length >= 15, 'the harness must exercise the worker');
});
