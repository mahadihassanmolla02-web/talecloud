import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { newDb } from 'pg-mem';

const SQL_PATH = path.resolve('supabase/migrations/20261209_step8_recycle_bin.sql');
const sql = fs.readFileSync(SQL_PATH, 'utf8');
const statements = sql
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n')
  .split(';')
  .map((s) => s.trim())
  .filter(Boolean);

test('the migration adds the trashed_at column', () => {
  assert.match(sql, /alter table public\.tale_files\s+add column if not exists trashed_at bigint/i);
});

test('the migration is idempotent', () => {
  assert.match(sql, /add column if not exists/i);
  assert.match(sql, /create index if not exists/i);
  assert.match(sql, /where trashed = true\s+and trashed_at is null/i);
});

test('the migration backfills rows already sitting in the bin', () => {
  assert.match(sql, /update public\.tale_files[\s\S]*set trashed_at/i);
  assert.match(sql, /where trashed = true/i);
});

test('the migration indexes the sweep query', () => {
  assert.match(sql, /create index if not exists tale_files_trashed_at_idx/i);
  assert.match(sql, /on public\.tale_files \(trashed, trashed_at\)/i);
});

test('the column DDL is plain and applies on a bare table', async () => {
  const db = newDb();
  db.public.none('create table tale_files (id text primary key, trashed boolean)');

  // Only the plain column DDL is exercised here; pg-mem cannot run partial
  // indexes, COMMENT ON or the backfill's extract(epoch from now()).
  db.public.none('alter table tale_files add column if not exists trashed_at bigint');
  db.public.none('alter table tale_files add column if not exists trashed_at bigint'); // twice = still fine

  db.public.none("insert into tale_files (id, trashed, trashed_at) values ('a', true, 1700000000000)");
  const rows = db.public.many('select id, trashed_at from tale_files where trashed = true');
  assert.equal(rows.length, 1);
  assert.equal(Number(rows[0].trashed_at), 1700000000000);
});

test('every statement in the migration is real SQL, not a placeholder', () => {
  const meaningful = statements.filter((s) => !/^(begin|commit)$/i.test(s));
  assert.ok(meaningful.length >= 4, `expected several statements, got ${meaningful.length}`);
  for (const statement of meaningful) {
    assert.match(statement, /^(alter|update|create|comment)/i, `unexpected statement: ${statement.slice(0, 60)}`);
  }
});
