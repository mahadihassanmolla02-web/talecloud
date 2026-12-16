import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { newDb } from 'pg-mem';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SQL_PATH = path.join(ROOT, 'supabase/migrations/20261209_step7_private_vault.sql');

test('the Step 7 migration file exists and documents its purpose', () => {
  assert.ok(fs.existsSync(SQL_PATH), 'migration file is missing');
  const sql = fs.readFileSync(SQL_PATH, 'utf8');
  assert.match(sql, /tale_vaults/i);
  assert.match(sql, /idempotent/i);
  // The whole point of Step 7: never store the PIN in plain text.
  assert.match(sql, /never the PIN itself/i);
});

test('the migration creates the vault table with the right columns', () => {
  const sql = fs.readFileSync(SQL_PATH, 'utf8');
  for (const column of ['user_id', 'kind', 'algo', 'salt', 'hash', 'hint', 'created_at', 'updated_at', 'last_unlocked_at']) {
    assert.match(sql, new RegExp(`\\b${column}\\b`), `missing column ${column}`);
  }
  assert.match(sql, /check \(kind in \('pin', 'password'\)\)/);
});

test('the migration enables row-level security on vaults', () => {
  const sql = fs.readFileSync(SQL_PATH, 'utf8');
  assert.match(sql, /alter table public\.tale_vaults enable row level security/i);
  assert.match(sql, /create policy tale_vaults_service_role_all/i);
});

test('the migration parses and is idempotent for the parts pg-mem implements', () => {
  const sql = fs.readFileSync(SQL_PATH, 'utf8');

  // pg-mem implements a subset of Postgres. Everything below is deliberately
  // conservative: we assert the real Postgres-only constructs (RLS, policies,
  // partial indexes, checks, COMMENT ON) textually in the other tests, and let
  // pg-mem prove the plain table DDL is valid and re-runnable.
  const columnDefs = sql
    .match(/create table if not exists public\.tale_vaults \(([\s\S]*?)\n\);/i);
  assert.ok(columnDefs, 'could not find the tale_vaults column list');

  const simpleColumns = columnDefs[1]
    .split('\n')
    .map((line) => line.trim().replace(/,$/, ''))
    .filter((line) => line && !line.startsWith('--'))
    .map((line) => line.split(/\s+/).slice(0, 2).join(' '))
    .filter((line) => !/^(check|unique|primary|constraint)/i.test(line));

  const db = newDb();
  db.public.none(`create table public.tale_vaults (${simpleColumns.join(', ')});`);
  assert.doesNotThrow(() => db.public.none(`create table if not exists public.tale_vaults (${simpleColumns.join(', ')});`));

  const cols = db.public
    .many(`select column_name from information_schema.columns where table_name = 'tale_vaults'`)
    .map((row) => row.column_name);

  for (const expected of ['user_id', 'kind', 'algo', 'salt', 'hash', 'hint', 'created_at', 'updated_at', 'last_unlocked_at']) {
    assert.ok(cols.includes(expected), `tale_vaults is missing the ${expected} column`);
  }
});

test('the migration uses valid Postgres-only constructs', () => {
  const sql = fs.readFileSync(SQL_PATH, 'utf8');
  // These cannot run under pg-mem but are exactly what Postgres needs.
  assert.match(sql, /bigint not null default \(extract\(epoch from now\(\)\) \* 1000\)::bigint/);
  assert.match(sql, /create index if not exists tale_files_vault_idx[\s\S]*?where target = 'vault';/i);
  assert.match(sql, /create index if not exists tale_activity_vault_idx/i);
});

test('the migration never stores a plaintext secret column', () => {
  const sql = fs.readFileSync(SQL_PATH, 'utf8');
  // A "secret"/"pin"/"password" storage column would defeat the whole design.
  assert.doesNotMatch(sql, /\b(pin_value|plain_pin|raw_pin|password_plain|secret_value)\b/i);
});
