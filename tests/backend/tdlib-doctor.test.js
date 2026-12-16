
import test from 'node:test';
import assert from 'node:assert/strict';
import { runTdlibPreflight } from '../../server/telegram/tdlib-doctor.js';

test('TDLib preflight refuses to continue without API credentials', async () => {
  await assert.rejects(
    runTdlibPreflight({
      env: {},
      platform: 'win32',
    }),
    /TELEGRAM_API_ID/,
  );
});

test('TDLib preflight reports missing Node binding clearly', async () => {
  await assert.rejects(
    runTdlibPreflight({
      env: {
        TELEGRAM_API_ID: '12345',
        TELEGRAM_API_HASH: 'abc',
      },
      platform: 'win32',
      packageVersionFn: (name) =>
        name === 'tdl' ? null : '0.1008071.0',
    }),
    /Missing dependency: tdl/,
  );
});

test('TDLib preflight rejects 32-bit Windows before loading native runtime', async () => {
  await assert.rejects(
    runTdlibPreflight({
      env: {
        TELEGRAM_API_ID: '12345',
        TELEGRAM_API_HASH: 'abc',
        TDLIB_JSON_LIBRARY: 'C:/tdlib/tdjson.dll',
      },
      platform: 'win32',
      arch: 'ia32',
      packageVersionFn: (name) =>
        name === 'tdl' ? '8.1.0' : '0.1008071.0',
      existsSyncFn: () => true,
      resolveLibraryFn: async () => 'C:/tdlib/tdjson.dll',
      loadTdlibFn: async () => {
        throw new Error('must not load');
      },
    }),
    /requires x64 Node.js; current architecture is ia32/,
  );
});

test('TDLib preflight accepts a complete mocked Windows x64 runtime', async () => {
  const result = await runTdlibPreflight({
    env: {
      TELEGRAM_API_ID: '12345',
      TELEGRAM_API_HASH: 'abc',
      TDLIB_JSON_LIBRARY: 'C:/tdlib/tdjson.dll',
    },
    platform: 'win32',
    arch: 'x64',
    packageVersionFn: (name) =>
      name === 'tdl' ? '8.1.0' : '0.1008071.0',
    existsSyncFn: () => true,
    resolveLibraryFn: async () => 'C:/tdlib/tdjson.dll',
    loadTdlibFn: async () => ({
      createClient() {},
    }),
  });

  assert.equal(result.ok, true);
  assert.equal(result.platform, 'win32');
  assert.equal(result.tdlVersion, '8.1.0');
  assert.equal(result.prebuiltTdlibVersion, '0.1008071.0');
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { auditTdlibStorage } from '../../server/telegram/tdlib-doctor.js';

test('TDLib storage audit reports account storage without deleting files', () => {
  const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'talecloud-audit-'));
  const account = 'a'.repeat(64);
  const database = path.join(dataRoot, 'tdlib', account, 'database');
  const files = path.join(dataRoot, 'tdlib', account, 'files');
  fs.mkdirSync(database, { recursive: true });
  fs.mkdirSync(files, { recursive: true });
  fs.writeFileSync(path.join(database, 'db.bin'), Buffer.alloc(11));
  fs.writeFileSync(path.join(files, 'media.bin'), Buffer.alloc(29));
  try {
    const result = auditTdlibStorage({ dataRoot });
    assert.equal(result.readOnly, true);
    assert.equal(result.cleanupPerformed, false);
    assert.equal(result.accountCount, 1);
    assert.equal(result.fileCount, 2);
    assert.equal(result.totalBytes, 40);
    assert.equal(result.databaseBytes, 11);
    assert.equal(result.filesBytes, 29);
    assert.equal(fs.existsSync(path.join(files, 'media.bin')), true);
  } finally { fs.rmSync(dataRoot, { recursive: true, force: true }); }
});

test('TDLib storage audit safely reports a missing storage root', () => {
  const dataRoot = path.join(os.tmpdir(), `talecloud-audit-missing-${process.pid}`);
  const result = auditTdlibStorage({ dataRoot });
  assert.equal(result.exists, false);
  assert.equal(result.accountCount, 0);
  assert.equal(result.totalBytes, 0);
  assert.equal(result.cleanupPerformed, false);
});

test('TDLib storage audit skips unexpected root entries', () => {
  const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'talecloud-audit-safe-'));
  const root = path.join(dataRoot, 'tdlib');
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, 'do-not-touch.txt'), 'keep');
  try {
    const result = auditTdlibStorage({ dataRoot });
    assert.equal(result.accountCount, 0);
    assert.ok(result.warnings.length > 0);
    assert.equal(fs.readFileSync(path.join(root, 'do-not-touch.txt'), 'utf8'), 'keep');
  } finally { fs.rmSync(dataRoot, { recursive: true, force: true }); }
});
