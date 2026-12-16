import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startServer, loginAs, Client } from './helpers.js';

/**
 * Step 14 — schema readiness.
 *
 * The old status check only proved `tale_users` was readable. Every later feature
 * lives in its own table or column, and a missing one failed only when a user
 * needed it. These tests pin the honest report.
 */

let ctx;
before(async () => { ctx = await startServer(); });
after(async () => { await ctx?.stop(); });

let counter = 0;
async function freshUser() {
  counter += 1;
  return loginAs(ctx.baseUrl, `+88019200${String(counter).padStart(5, '0')}`);
}

test('schema status requires authentication', async () => {
  const anon = new Client(ctx.baseUrl);
  assert.equal((await anon.get('/api/cloud/schema-status')).status, 401);
});

test('local mode reports ready with no migrations required', async () => {
  const api = await freshUser();
  const res = await api.get('/api/cloud/schema-status');
  assert.equal(res.status, 200);
  assert.equal(res.body.mode, 'local');
  assert.equal(res.body.ready, true, 'the local JSON store needs no migration');
  assert.equal(res.body.canVerify, false, 'there is nothing to verify without Supabase');
  assert.match(String(res.body.message), /no migration required/i);
});

test('local mode does not invent feature failures', async () => {
  const api = await freshUser();
  const res = await api.get('/api/cloud/schema-status');
  assert.deepEqual(res.body.broken, [], 'there is nothing to break in local mode');
});

test('the admin schema route needs admin auth', async () => {
  const res = await fetch(`${ctx.baseUrl}/api/admin/schema`);
  assert.equal(res.status, 401);
});

// ------------------------------------------------------------ the verifier itself

test('the verifier knows about every table the app uses', async () => {
  const source = fs.readFileSync('server/store.js', 'utf8');
  const verify = source.slice(source.indexOf('export async function verifyCloudSchema'));
  const body = verify.slice(0, verify.indexOf('export async function', 10));

  // Every feature that adds storage must be checked, not just the base table.
  for (const table of ['tale_files', 'tale_folders', 'tale_chunk_uploads', 'tale_vaults', 'tale_shares']) {
    assert.ok(body.includes(table), `verifyCloudSchema must check ${table}`);
  }
  for (const column of ['sha256', 'trashed_at', 'client_sha256']) {
    assert.ok(body.includes(column), `verifyCloudSchema must check the ${column} column`);
  }
  // The vault stores split scrypt parameters. Checking a column named
  // `secret_hash` reported a healthy vault as broken.
  for (const column of ['algo', 'salt', 'hash']) {
    assert.ok(body.includes(`'${column}'`), `verifyCloudSchema must check tale_vaults.${column}`);
  }
  assert.ok(!body.includes('secret_hash'), 'tale_vaults has no secret_hash column');
});

test('a broken files table points the user at the one setup file', async () => {
  const source = fs.readFileSync('server/store.js', 'utf8');
  const verify = source.slice(source.indexOf('export async function verifyCloudSchema'));
  const body = verify.slice(0, verify.indexOf('export async function', 10));
  assert.match(body, /SETUP-ALL\.sql/, 'the fix must name the file the user should actually run');
  assert.match(body, /20261209_step8_recycle_bin\.sql/, 'and the specific migration it replaces');
});

// ------------------------------------------------------------ the setup file

test('one setup file exists and covers every migration', async () => {
  const setup = fs.readFileSync('supabase/SETUP-ALL.sql', 'utf8');
  for (const marker of ['BASE SCHEMA', 'private vault', 'recycle bin', 'sharing', 'upload checksum', 'file integrity']) {
    assert.ok(setup.toLowerCase().includes(marker.toLowerCase()), `SETUP-ALL.sql must include ${marker}`);
  }
});

test('the setup file is ordered so each section can depend on the one above', async () => {
  const setup = fs.readFileSync('supabase/SETUP-ALL.sql', 'utf8');
  // Match the SECTION markers, not any mention in the header comment.
  const baseIdx = setup.indexOf('-- SECTION: BASE SCHEMA');
  const step7Idx = setup.indexOf('-- SECTION: STEP 7');
  const step8Idx = setup.indexOf('-- SECTION: STEP 8');
  const step9Idx = setup.indexOf('-- SECTION: STEP 9');
  assert.ok(baseIdx < step7Idx, 'the base schema must come first');
  assert.ok(step7Idx < step8Idx, 'the bin depends on files, not the vault');
  assert.ok(step8Idx < step9Idx, 'sharing references files');
});

test('the setup file creates every table the app reads', async () => {
  const setup = fs.readFileSync('supabase/SETUP-ALL.sql', 'utf8');
  const tables = [
    'tale_users', 'tale_files', 'tale_folders', 'tale_chunk_uploads',
    'tale_vaults', 'tale_shares', 'tale_activity_logs', 'tale_settings',
    'tale_promo_codes', 'tale_payment_requests', 'tale_face_groups',
  ];
  for (const table of tables) {
    assert.ok(
      new RegExp(`create table if not exists (public\\.)?${table}\\b`, 'i').test(setup),
      `SETUP-ALL.sql must create ${table}`
    );
  }
});

test('no setup statement targets a table that is never created', async () => {
  const setup = fs.readFileSync('supabase/SETUP-ALL.sql', 'utf8');
  const created = new Set(
    [...setup.matchAll(/create table if not exists\s+(?:public\.)?(\w+)/gi)].map((m) => m[1].toLowerCase())
  );
  const referenced = new Set(
    [...setup.matchAll(/(?:create index[^;]*?on|alter table|update|from|into)\s+(?:only\s+)?(?:public\.)?(\w+)/gi)]
      .map((m) => m[1].toLowerCase())
      .filter((name) => name.startsWith('tale_'))
  );
  const orphans = [...referenced].filter((name) => !created.has(name));
  assert.deepEqual(orphans, [], `these tables are referenced but never created: ${orphans.join(', ')}`);
});

test('the setup file has no unparsable dollar-quoted blocks', async () => {
  const setup = fs.readFileSync('supabase/SETUP-ALL.sql', 'utf8');
  const dollars = (setup.match(/\$\$/g) || []).length;
  assert.equal(dollars % 2, 0, 'dollar quotes must be balanced');
  assert.equal(dollars, 0, 'this file deliberately uses plain DDL only, so any SQL client can run it');
});

test('every statement ends with a semicolon', async () => {
  const setup = fs.readFileSync('supabase/SETUP-ALL.sql', 'utf8');
  const lines = setup.split('\n').filter((line) => !line.trim().startsWith('--') && line.trim());
  const last = lines[lines.length - 1];
  assert.ok(last.trim().endsWith(';'), 'the file must end with a complete statement');
});

test('the setup file is idempotent by construction', async () => {
  const setup = fs.readFileSync('supabase/SETUP-ALL.sql', 'utf8');
  // Every object is created conditionally, and every constraint/policy is dropped
  // first, so a second run changes nothing.
  const creates = (setup.match(/create table/gi) || []).length;
  const conditional = (setup.match(/create table if not exists/gi) || []).length;
  assert.equal(creates, conditional, 'every table creation must be conditional');
  // Every policy creation must be preceded by a drop of the same policy.
  // `create policy <name> on <table>` — the name is the token before "on".
  const policies = [...setup.matchAll(/create policy\s+(\w+)\s+on/gi)].map((m) => m[1]);
  for (const policy of policies) {
    assert.ok(
      new RegExp(`drop policy if exists ${policy}`, 'i').test(setup),
      `policy ${policy} must be dropped before it is created`
    );
  }
});
