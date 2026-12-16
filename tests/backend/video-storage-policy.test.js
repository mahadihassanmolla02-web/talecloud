
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const source = fs.readFileSync(
  new URL('../../server/index.js', import.meta.url),
  'utf8'
);

test('video uploads require a Telegram session or an active TDLib client', () => {
  assert.match(
    source,
    /if \(hasVideo && !\(tdlibClient \|\| \(sessionString && hasTelegramApiKeys\(\)\)\)\)/
  );
});

test('video uploads are Telegram-only and cannot silently fall back to local storage', () => {
  assert.match(source, /const requestedStorage = hasVideo\s*\? 'telegram'/);

  assert.match(
    source,
    /if \(hasVideo && uploadedFiles\.some\(\(file\) => !telegramResults\.has\(file\.filename\)\)\)/
  );

  assert.match(
    source,
    /localPath: category === 'videos' \? null : file\.filename/
  );
});

test('chunk completion reuses the assembled file instead of copying a second full-size file', () => {
  assert.match(source, /let storedPath = assembled\.path;/);

  assert.match(source, /if \(category !== 'videos'\)/);

  assert.match(
    source,
    /fs\.renameSync\(assembled\.path, storedPath\)/
  );

  assert.doesNotMatch(
    source,
    /fs\.copyFileSync\(assembled\.path, storedPath\)/
  );
});

test('video recovery does not cache downloaded bytes in Railway uploads', () => {
  const start = source.indexOf('async function recoverTelegramMedia');
  const end = source.indexOf('async function serveFileContent', start);

  assert.ok(start >= 0 && end > start, 'recovery function boundaries exist');

  const recovery = source.slice(start, end);

  assert.match(
    recovery,
    /if \(file\.category === 'videos' \|\| recoveredMime\.startsWith\('video\/'\)\) return bytes;/
  );
});
