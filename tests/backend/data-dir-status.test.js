import test from 'node:test';
import assert from 'node:assert/strict';
import { dataDirectoryStatus } from '../../server/storage/data-dir.js';

test('Railway without TALECLOUD_DATA_DIR is reported as non-persistent', () => {
  const result = dataDirectoryStatus({
    dataDir: '/app/server/data',
    env: { RAILWAY_ENVIRONMENT: 'production' },
  });
  assert.equal(result.persistent, false);
  assert.equal(result.needsRailwayVolume, true);
});

test('Railway with an explicit mounted-volume path is reported as configured', () => {
  const result = dataDirectoryStatus({
    dataDir: '/data/talecloud',
    env: { RAILWAY_PROJECT_ID: 'project-id', TALECLOUD_DATA_DIR: '/data/talecloud' },
  });
  assert.equal(result.persistent, true);
  assert.equal(result.needsRailwayVolume, false);
});

test('temporary directories are never reported as persistent', () => {
  const result = dataDirectoryStatus({
    dataDir: '/tmp/talecloud',
    env: { TALECLOUD_DATA_DIR: '/tmp/talecloud' },
  });
  assert.equal(result.persistent, false);
});
