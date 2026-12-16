/*
 * Tale Cloud service worker (Step 15).
 *
 * What it does, and what it deliberately refuses to do
 * ---------------------------------------------------
 * The app is a file manager for someone else's data, so the cache has to be
 * conservative. Three rules:
 *
 *   1. The app shell (HTML, JS, CSS, icons) is cached so the app opens with no
 *      network. It is versioned, and a new build replaces it on next load.
 *
 *   2. GET /api/cloud/data is cached as a read-only snapshot. Opening the app
 *      offline shows the last known file and folder list, clearly labelled
 *      "offline copy" by the UI. It is never written back to the server, so a
 *      stale list can never resurrect a deleted file.
 *
 *   3. Everything else is network-first and NOT cached: mutations, auth, the
 *      vault, public share links, admin routes, uploads. A cached vault response
 *      would defeat the point of the vault, and a cached POST is meaningless.
 *
 * Range requests (video/audio seeking) bypass the cache entirely — replaying a
 * partial 206 response from cache corrupts playback.
 */

const VERSION = 'talecloud-v1';
const SHELL_CACHE = `${VERSION}-shell`;
const DATA_CACHE = `${VERSION}-data`;

// The offline snapshot is only trusted for a short while: after this the UI is
// told the copy is old, so the user knows why a file may be missing.
const SNAPSHOT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

const SHELL_URLS = [
  '/',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/maskable-512.png',
  '/icons/apple-touch-icon.png',
  '/icons/favicon-32.png',
];

/** Routes that must never be cached, whoever asks and however they ask. */
const NEVER_CACHE = [
  /^\/api\/(auth|admin|vault)\b/,
  /^\/api\/public\/shares\b/,
  /^\/s\//,
  /^\/api\/cloud\/(shares|integrity|trash|data\/purge)\b/,
];

/** Only this exact endpoint is cached, and only as a read-only snapshot. */
const SNAPSHOT_PATH = '/api/cloud/data';

const isCacheableSnapshot = (url) => url.pathname === SNAPSHOT_PATH;

const mustNeverCache = (url) => NEVER_CACHE.some((pattern) => pattern.test(url.pathname));

// ------------------------------------------------------------------ install

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      // `addAll` rejects the whole install if one URL 404s, which would leave the
      // app permanently un-installable. Add them individually and tolerate a
      // missing icon.
      // A worker global scope has no document, so `new Request('/')` fails with
      // "Failed to parse URL". Every shell URL is resolved against the worker's
      // own origin first. Missing this bug meant the shell was never cached and
      // offline mode silently did nothing.
      const origin = self.location.origin;
      await Promise.all(
        SHELL_URLS.map(async (path) => {
          try {
            await cache.add(new Request(new URL(path, origin).toString(), { cache: 'reload' }));
          } catch (error) {
            // A missing shell asset is not fatal; the app still works online.
          }
        })
      );
      // Take over immediately: an old worker serving an old bundle after a
      // deploy is worse than a page reload.
      await self.skipWaiting();
    })()
  );
});

// ----------------------------------------------------------------- activate

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Delete caches from previous versions. Anything not in the current
      // allowlist is dead weight on the user's disk.
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => !key.startsWith(VERSION))
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

// ------------------------------------------------------------------- fetch

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Only GET can be cached. A POST/PUT/DELETE replayed from cache would be a
  // phantom write.
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Cross-origin (fonts, Telegram CDN) is left entirely to the browser.
  if (url.origin !== self.location.origin) return;

  // Range requests drive video and audio seeking. A cached 206 is not reusable.
  if (request.headers.has('range')) return;

  if (mustNeverCache(url)) return;

  if (isCacheableSnapshot(url)) {
    event.respondWith(networkFirstSnapshot(request));
    return;
  }

  if (url.pathname.startsWith('/api/')) {
    // Other API GETs stay online-only. Caching a stale file list under a
    // different query string is how a file manager shows ghosts.
    return;
  }

  event.respondWith(shellStrategy(request));
});

// ------------------------------------------------------------------ strategies

/**
 * Navigations and static assets: serve from cache instantly, refresh in the
 * background. The user never waits on a spinner for the shell, and the next
 * load picks up a new build.
 */
async function shellStrategy(request) {
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(request);

  // Every SPA route resolves to the same index.html.
  const isNavigation = request.mode === 'navigate';
  // Absolute, for the same reason as the install above: a relative key never
  // matches what was stored.
  const shellKey = new URL('/', self.location.origin).toString();
  const fallbackKey = isNavigation ? shellKey : request;

  const network = fetch(request)
    .then(async (response) => {
      if (response && response.ok && response.type === 'basic') {
        cache.put(fallbackKey, response.clone());
      }
      return response;
    })
    .catch(() => null);

  if (cached) return cached;

  const fresh = await network;
  if (fresh) return fresh;

  // Offline and nothing cached: for a navigation, hand back the shell if we have
  // it, otherwise a minimal page that explains the situation rather than the
  // browser's dinosaur.
  if (isNavigation) {
    const shell = await cache.match(shellKey);
    if (shell) return shell;
    return offlinePage();
  }

  return new Response('', { status: 504, statusText: 'Offline' });
}

/** Latest list when online, last good list when not. */
async function networkFirstSnapshot(request) {
  const cache = await caches.open(DATA_CACHE);
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      cache.put(request, withTimestamp(response.clone()));
    }
    return response;
  } catch (error) {
    const cached = await cache.match(request);
    if (cached) return cached;
    return new Response(
      JSON.stringify({ offline: true, files: [], folders: [], trashedFiles: [], pendingUploads: [] }),
      { status: 503, headers: { 'content-type': 'application/json' } }
    );
  }
}

/**
 * Tag a cached response with the moment it was stored. The client reads this
 * header to say "offline copy from 3 hours ago" instead of pretending the data
 * is live.
 */
function withTimestamp(response) {
  const headers = new Headers(response.headers);
  headers.set('x-talecloud-cached-at', String(Date.now()));
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function offlinePage() {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Offline — Tale Cloud</title>
<style>
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0e0e10;
       color:#fff;font:15px/1.5 Inter,system-ui,-apple-system,sans-serif;padding:24px}
  .card{max-width:380px;text-align:center;background:#18181b;border:1px solid rgba(255,255,255,.1);
        border-radius:24px;padding:28px}
  h1{font-size:17px;margin:0 0 8px}
  p{color:rgba(255,255,255,.65);font-size:13px;margin:0 0 18px}
  button{height:40px;padding:0 20px;border:0;border-radius:999px;background:#3b82f6;color:#fff;
         font-size:13px;font-weight:600;cursor:pointer}
</style></head><body><div class="card">
<h1>You're offline</h1>
<p>Tale Cloud could not reach the server and this page was not saved for offline use.
Reconnect, then reopen the app.</p>
<button onclick="location.reload()">Try again</button>
</div></body></html>`;
  return new Response(html, {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });
}

// ------------------------------------------------------------------ messages

/**
 * The page asks how old the offline snapshot is, and can force a cache drop for
 * a user who signs out — a different account must never see the previous
 * account's cached file list.
 */
self.addEventListener('message', (event) => {
  const data = event.data || {};

  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }

  if (data.type === 'CLEAR_USER_DATA') {
    event.waitUntil(
      (async () => {
        await caches.delete(DATA_CACHE);
        event.source?.postMessage({ type: 'USER_DATA_CLEARED' });
      })()
    );
  }
});

self.TALE_SNAPSHOT_MAX_AGE_MS = SNAPSHOT_MAX_AGE_MS;
