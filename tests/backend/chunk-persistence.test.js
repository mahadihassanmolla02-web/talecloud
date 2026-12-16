import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  assembleChunks,
  cleanupUpload,
  ensureUploadDir,
  listReceivedChunks,
  saveChunk,
} from '../../server/chunk-uploads/store.js';

/**
 * A chunk that reports success but is not on disk becomes a mystery later.
 *
 * The screenshot that prompted this showed "Missing chunk(s): 0, 1, 2, 3..."
 * with every chunk listed -- meaning the completion step found nothing, minutes
 * after the panel had shown 100%. Whatever the cause (an ephemeral filesystem,
 * a restart, a different instance), the failure belongs at the write, where the
 * chunk can simply be sent again.
 */

const ID = 'a'.repeat(32);
const CHUNK = 8 * 1024 * 1024;

function freshRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tale-chunk-'));
  ensureUploadDir(root, ID);
  return root;
}

test('a chunk that lands is accepted', () => {
  const root = freshRoot();
  const buffer = Buffer.alloc(1024, 7);
  const result = saveChunk(root, ID, {
    index: 0, buffer, chunkSize: CHUNK, totalSize: 1024, totalChunks: 1,
  });
  assert.equal(result.ok, true);
  assert.deepEqual(listReceivedChunks(root, ID, 1), [0]);
  fs.rmSync(root, { recursive: true, force: true });
});

test('a write that does not survive is reported at once, not at completion', () => {
  const root = freshRoot();
  const buffer = Buffer.alloc(1024, 7);
  // Make the destination unwritable in a way that lets the write "succeed" and
  // the rename put an empty file in place -- the shape of a filesystem that is
  // not the one the next request will see.
  const target = path.join(root, ID, '0.part');
  const realRename = fs.renameSync;
  fs.renameSync = (from, to) => {
    realRename(from, to);
    fs.writeFileSync(to, Buffer.alloc(0)); // truncate behind our back
  };
  let result;
  try {
    result = saveChunk(root, ID, { index: 0, buffer, chunkSize: CHUNK, totalSize: 1024, totalChunks: 1 });
  } finally {
    fs.renameSync = realRename;
    fs.rmSync(root, { recursive: true, force: true });
  }
  assert.equal(result.ok, false);
  assert.equal(result.code, 'CHUNK_NOT_PERSISTED');
  assert.match(result.error, /did not persist/);
});

test('every chunk missing says the upload cannot be assembled, and what to do', () => {
  const root = freshRoot();
  const result = assembleChunks(root, ID, {
    fileName: 'x.mp4', chunkSize: CHUNK, totalSize: 3 * CHUNK, totalChunks: 3,
  });
  fs.rmSync(root, { recursive: true, force: true });

  assert.equal(result.ok, false);
  assert.equal(result.code, 'CHUNKS_LOST');
  assert.deepEqual(result.missing, [0, 1, 2]);
  // "Missing chunk(s)" alone sent the user to a Retry button that could not work.
  assert.match(result.error, /nothing to assemble/i);
  assert.match(result.error, /start the upload again/i);
});

test('a partial upload asks for a resume, not a restart', () => {
  const root = freshRoot();
  const chunkSize = 1024;
  const totalSize = 4096;
  saveChunk(root, ID, { index: 0, buffer: Buffer.alloc(chunkSize, 1), chunkSize, totalSize, totalChunks: 4 });
  saveChunk(root, ID, { index: 2, buffer: Buffer.alloc(chunkSize, 1), chunkSize, totalSize, totalChunks: 4 });

  const result = assembleChunks(root, ID, { fileName: 'x.bin', chunkSize, totalSize, totalChunks: 4 });
  fs.rmSync(root, { recursive: true, force: true });

  assert.equal(result.ok, false);
  assert.equal(result.code, 'CHUNKS_MISSING');
  assert.deepEqual(result.missing, [1, 3]);
  assert.match(result.error, /resume/i);
});

test('successful upload cleanup removes parts and assembled files before returning', () => {
  const root = freshRoot();
  fs.writeFileSync(path.join(root, ID, '0.part'), Buffer.from('chunk'));
  fs.writeFileSync(path.join(root, ID, 'assembled-video.mp4'), Buffer.from('video'));
  assert.equal(cleanupUpload(root, ID), true);
  assert.equal(fs.existsSync(path.join(root, ID)), false);
  fs.rmSync(root, { recursive: true, force: true });
});
