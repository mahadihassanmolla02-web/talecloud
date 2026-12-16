
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * The local store holds every file, user, folder and share in one JSON file.
 *
 * The module resolves its data directory at import time, so each case runs
 * in its own process with its own TALECLOUD_DATA_DIR.
 */

const STORE = fileURLToPath(new URL('../../server/store.js', import.meta.url));
const STORE_URL = pathToFileURL(STORE).href;

/** Run a snippet against a fresh data directory in a child process. */
function run(code) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tale-store-'));
  try {
    const script = `
      const store = await import(${JSON.stringify(STORE_URL)});
      const fs = await import('node:fs');
      const path = await import('node:path');
      ${code}
    `;
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      env: { ...process.env, TALECLOUD_DATA_DIR: dir },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { dir, out };
  } catch (error) {
    return { dir, failed: true, stdout: error.stdout, stderr: error.stderr };
  }
}

test('a damaged store is not read as an empty account', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tale-store-'));
  const script = `
    const store = await import(${JSON.stringify(STORE_URL)});
    const fs = await import('node:fs');
    const path = await import('node:path');
    const data = store.readLocalStore();
    data.files = [{ id: 'file-1', name: 'important.pdf' }];
    store.writeLocalStore(data);
    const p = path.join(process.env.TALECLOUD_DATA_DIR, 'store.json');
    const good = fs.readFileSync(p, 'utf8');
    fs.writeFileSync(p, good.slice(0, Math.floor(good.length / 2)));
    let outcome = 'read-as-empty';
    try { store.readLocalStore(); } catch { outcome = 'refused'; }
    const backups = fs.readdirSync(process.env.TALECLOUD_DATA_DIR).filter((n) => n.includes('corrupt'));
    console.log(JSON.stringify({ outcome, backups: backups.length }));
  `;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    env: { ...process.env, TALECLOUD_DATA_DIR: dir },
    encoding: 'utf8',
  }).trim();

  const result = JSON.parse(out.split('\n').at(-1));
  assert.equal(result.outcome, 'refused', 'damage must not look like an empty account');
  assert.equal(result.backups, 1, 'the damaged file must be kept for recovery');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the old file survives a write that dies before the rename', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tale-store-'));
  const script = `
    const store = await import(${JSON.stringify(STORE_URL)});
    const fs = await import('node:fs');
    const path = await import('node:path');
    const data = store.readLocalStore();
    data.users = [{ id: 'u1', name: 'First' }];
    store.writeLocalStore(data);
    const p = path.join(process.env.TALECLOUD_DATA_DIR, 'store.json');
    const before = fs.readFileSync(p, 'utf8');
    fs.writeFileSync(p + '.tmp', before.slice(0, 10));
    const stillThere = fs.readFileSync(p, 'utf8') === before;
    const r = store.readLocalStore();
    console.log(JSON.stringify({ stillThere, name: r.users[0]?.name }));
  `;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    env: { ...process.env, TALECLOUD_DATA_DIR: dir },
    encoding: 'utf8',
  }).trim();

  const result = JSON.parse(out.split('\n').at(-1));
  assert.equal(result.stillThere, true, 'the committed file must be untouched');
  assert.equal(result.name, 'First');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a successful write leaves no temp file behind', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tale-store-'));
  const script = `
    const store = await import(${JSON.stringify(STORE_URL)});
    const fs = await import('node:fs');
    const data = store.readLocalStore();
    store.writeLocalStore(data);
    console.log(JSON.stringify(fs.readdirSync(process.env.TALECLOUD_DATA_DIR).filter((n) => n.endsWith('.tmp'))));
  `;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    env: { ...process.env, TALECLOUD_DATA_DIR: dir },
    encoding: 'utf8',
  }).trim();

  assert.deepEqual(JSON.parse(out.split('\n').at(-1)), []);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a first run with no file is a normal empty account, not damage', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tale-store-'));
  const script = `
    const store = await import(${JSON.stringify(STORE_URL)});
    const r = store.readLocalStore();
    console.log(JSON.stringify({ files: r.files.length, users: r.users.length }));
  `;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    env: { ...process.env, TALECLOUD_DATA_DIR: dir },
    encoding: 'utf8',
  }).trim();

  const fresh = JSON.parse(out.split('\n').at(-1));
  assert.equal(fresh.files, 0);
  assert.ok(fresh.users >= 1, 'a first run gets the seeded default store');
  fs.rmSync(dir, { recursive: true, force: true });
});
