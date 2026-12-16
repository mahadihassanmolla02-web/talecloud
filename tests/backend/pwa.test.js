import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Step 15 — PWA and offline mode.
 *
 * These tests hold the service worker to the rules that make it safe, not just
 * to "a file exists". A cache in a file manager can do real damage: replay a
 * stale list and a deleted file reappears; cache the vault and the PIN is
 * pointless; cache a POST and the server gets a phantom write. Each test below
 * pins one of those rules.
 */

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

const sw = read('public/sw.js');
const manifest = JSON.parse(read('public/manifest.webmanifest'));
const indexHtml = read('index.html');

// ------------------------------------------------------------------ manifest

test('the manifest has every field a browser needs to offer installation', () => {
  assert.ok(manifest.name, 'name is required for the install prompt');
  assert.ok(manifest.short_name, 'short_name is used under the home-screen icon');
  assert.equal(manifest.display, 'standalone', 'otherwise it opens in a browser tab');
  assert.ok(manifest.start_url, 'there is no entry point without start_url');
  assert.ok(manifest.scope, 'without scope the app can wander outside itself');
  assert.match(manifest.theme_color, /^#[0-9a-f]{6}$/i);
  assert.match(manifest.background_color, /^#[0-9a-f]{6}$/i);
});

test('the manifest declares both a 192 and a 512 icon', () => {
  const sizes = manifest.icons.map((icon) => icon.sizes);
  assert.ok(sizes.includes('192x192'), 'Chrome requires 192px to install');
  assert.ok(sizes.includes('512x512'), 'the splash screen needs 512px');
  for (const icon of manifest.icons) {
    assert.ok(fs.existsSync(path.join(ROOT, 'public', icon.src.replace(/^\//, ''))),
      `${icon.src} is declared but does not exist`);
  }
});

test('a maskable icon exists, or Android crops the icon badly', () => {
  const maskable = manifest.icons.filter((icon) => String(icon.purpose).includes('maskable'));
  assert.equal(maskable.length, 1);
  assert.equal(maskable[0].sizes, '512x512');
});

test('every icon file is a real PNG of the declared size', () => {
  for (const icon of manifest.icons) {
    const file = path.join(ROOT, 'public', icon.src.replace(/^\//, ''));
    const buf = fs.readFileSync(file);
    // PNG signature: 89 50 4E 47
    assert.equal(buf.subarray(0, 4).toString('hex'), '89504e47', `${icon.src} is not a PNG`);
    // IHDR width/height live at bytes 16..24.
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    assert.equal(`${width}x${height}`, icon.sizes, `${icon.src} is ${width}x${height}`);
  }
});

test('index.html links the manifest and the Apple tags', () => {
  assert.match(indexHtml, /rel="manifest"\s+href="\/manifest\.webmanifest"/);
  assert.match(indexHtml, /name="theme-color"/);
  assert.match(indexHtml, /rel="apple-touch-icon"/);
  assert.match(indexHtml, /apple-mobile-web-app-capable/);
});

// ------------------------------------------------------------- service worker

test('the worker never caches a non-GET request', () => {
  // A replayed POST is a phantom write: the server records an upload that the
  // user never made in this session.
  assert.match(sw, /if \(request\.method !== 'GET'\) return;/);
});

test('the vault, auth and admin routes are explicitly excluded from the cache', () => {
  assert.match(sw, /NEVER_CACHE/, 'there must be a deny-list, not just an allow-list');
  assert.match(sw, /\\\/api\\\/\(auth\|admin\|vault\)/, 'auth, admin and vault must be excluded');
  assert.match(sw, /\/api\\\/public\\\/shares/, 'public share links must never be cached');
});

test('only the file-list snapshot is cached, not the whole API', () => {
  assert.match(sw, /const SNAPSHOT_PATH = '\/api\/cloud\/data'/, 'exactly one endpoint may be cached');
  assert.match(sw, /pathname === SNAPSHOT_PATH/, 'the match must be the exact path');
});

test('range requests bypass the cache so video seeking keeps working', () => {
  // A cached 206 response replayed for a different byte range corrupts playback.
  assert.match(sw, /request\.headers\.has\('range'\)/);
});

test('a cached snapshot is stamped so the UI can show its age', () => {
  assert.match(sw, /x-talecloud-cached-at/);
  assert.match(sw, /withTimestamp/);
});

test('the worker deletes caches from previous versions', () => {
  assert.match(sw, /caches\.keys\(\)/);
  assert.match(sw, /caches\.delete/);
  assert.match(sw, /const VERSION = '/);
});

test('the offline fallback is a readable page, not a browser error', () => {
  assert.match(sw, /function offlinePage/);
  assert.match(sw, /You're offline/);
  assert.match(sw, /Try again/);
});

test('a missing shell asset does not abort the install', () => {
  // addAll() rejects as a unit: one 404 and the app can never be installed.
  assert.ok(!/cache\.addAll/.test(sw), 'addAll would make one missing icon fatal');
  assert.match(sw, /cache\.add\(/);
});

test('sign-out can wipe the cached file list', () => {
  assert.match(sw, /CLEAR_USER_DATA/);
  assert.match(sw, /caches\.delete\(DATA_CACHE\)/);
});

// -------------------------------------------------------------- registration

test('the worker is not registered in development', () => {
  const register = read('src/lib/register-sw.js');
  assert.match(register, /import\.meta\.env\.PROD/,
    'a dev-mode cache means editing a file and seeing the old one');
});

test('the worker is registered from main.jsx', () => {
  assert.match(read('src/main.jsx'), /registerServiceWorker\(\)/);
});

test('the server sends no-cache headers for the worker file', () => {
  const server = read('server/index.js');
  assert.match(server, /app\.get\('\/sw\.js'/);
  assert.match(server, /no-cache, no-store, must-revalidate/);
  assert.match(server, /Service-Worker-Allowed/);
});

// ------------------------------------------------------------- launch targets

test('an installed shortcut lands on the tab it names', () => {
  // The manifest advertises /?tab=photos and /?tab=starred. If the app ignores
  // the parameter, those shortcuts open whatever tab was open last and look
  // broken.
  const app = read('src/App.jsx');
  assert.match(app, /URLSearchParams\(window\.location\.search\)\.get\('tab'\)/,
    'App must read the tab parameter');
  assert.match(app, /manifest shortcut/,
    'and it must say why, so the next reader does not delete it');

  // Every shortcut URL in the manifest must use a tab the app actually has.
  for (const shortcut of manifest.shortcuts) {
    const match = shortcut.url.match(/tab=([a-z]+)/);
    assert.ok(match, `${shortcut.url} must name a tab`);
    assert.ok(
      ['home', 'files', 'photos', 'starred', 'trash', 'settings', 'people'].includes(match[1]),
      `${match[1]} is not a view the app renders`
    );
  }
});
