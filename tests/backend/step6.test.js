
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { startServer, loginAs } from './helpers.js';

let server;
let alice;
let bob;

before(async () => {
  server = await startServer();
  alice = await loginAs(server.baseUrl, '+8801711111111');
  bob = await loginAs(server.baseUrl, '+8801722222222');
});

after(async () => {
  await server?.stop();
});

describe('Authentication gate', () => {
  it('rejects cloud data without a session', async () => {
    const response = await fetch(`${server.baseUrl}/api/cloud/data`);
    assert.equal(response.status, 401);
  });

  it('rejects folder creation without a session', async () => {
    const response = await fetch(`${server.baseUrl}/api/cloud/folders`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'nope' }),
    });
    assert.equal(response.status, 401);
  });
});

describe('New folder + folder colour', () => {
  it('creates a folder with a colour and persists it', async () => {
    const created = await alice.post('/api/cloud/folders', { name: 'Projects', color: '#3b82f6' });
    assert.equal(created.status, 200);
    assert.equal(created.body.folder.name, 'Projects');
    assert.equal(created.body.folder.color, '#3b82f6');
    assert.equal(created.body.folder.parentId, null);

    const data = await alice.get('/api/cloud/data');
    assert.ok(data.body.folders.some((folder) => folder.id === created.body.folder.id));
  });

  it('rejects an empty name and an over-long name', async () => {
    assert.equal((await alice.post('/api/cloud/folders', { name: '   ' })).status, 400);
    assert.equal((await alice.post('/api/cloud/folders', { name: 'x'.repeat(61) })).status, 400);
  });

  it('changes a folder colour through PATCH', async () => {
    const folder = (await alice.post('/api/cloud/folders', { name: 'Colour me' })).body.folder;
    const patched = await alice.patch(`/api/cloud/folders/${folder.id}`, { color: '#f43f5e' });
    assert.equal(patched.status, 200);
    assert.equal(patched.body.folder.color, '#f43f5e');
  });

  it('rejects a non-hex colour', async () => {
    const folder = (await alice.post('/api/cloud/folders', { name: 'Bad colour' })).body.folder;
    assert.equal((await alice.patch(`/api/cloud/folders/${folder.id}`, { color: 'red' })).status, 400);
  });
});

describe('Nested folders', () => {
  let root;
  let child;
  let grandchild;

  before(async () => {
    root = (await alice.post('/api/cloud/folders', { name: 'Root' })).body.folder;
    child = (await alice.post('/api/cloud/folders', { name: 'Child', parentId: root.id })).body.folder;
    grandchild = (await alice.post('/api/cloud/folders', { name: 'Grandchild', parentId: child.id })).body.folder;
  });

  it('stores parentId for each level', async () => {
    assert.equal(child.parentId, root.id);
    assert.equal(grandchild.parentId, child.id);
  });

  it('renames a folder without touching its files', async () => {
    const renamed = await alice.patch(`/api/cloud/folders/${child.id}`, { name: 'Renamed Child' });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.body.folder.name, 'Renamed Child');
    assert.equal(renamed.body.folder.parentId, root.id, 'rename must not change the parent');
  });

  it('rejects a duplicate sibling name', async () => {
    await alice.post('/api/cloud/folders', { name: 'Twin', parentId: root.id });
    const second = await alice.post('/api/cloud/folders', { name: 'Twin', parentId: null });
    const conflict = await alice.patch(`/api/cloud/folders/${second.body.folder.id}`, { name: 'Twin', parentId: root.id });
    assert.equal(conflict.status, 409);
  });

  it('moves a folder to another parent', async () => {
    const other = (await alice.post('/api/cloud/folders', { name: 'Other parent' })).body.folder;
    const moved = await alice.patch(`/api/cloud/folders/${grandchild.id}`, { parentId: other.id });
    assert.equal(moved.status, 200);
    assert.equal(moved.body.folder.parentId, other.id);
  });

  it('blocks moving a folder into itself', async () => {
    const result = await alice.patch(`/api/cloud/folders/${root.id}`, { parentId: root.id });
    assert.equal(result.status, 400);
    assert.match(result.body.error, /itself/i);
  });

  it('blocks a circular move into a descendant (3 levels deep)', async () => {
    // root -> child -> grandchild(now under Other). Re-parent grandchild back first.
    await alice.patch(`/api/cloud/folders/${grandchild.id}`, { parentId: child.id });
    const result = await alice.patch(`/api/cloud/folders/${root.id}`, { parentId: grandchild.id });
    assert.equal(result.status, 400);
    assert.match(result.body.error, /sub-folder/i);
  });

  it('excludes descendants from move targets', async () => {
    const targets = await alice.get(`/api/cloud/folders/${root.id}/move-targets`);
    assert.equal(targets.status, 200);
    const ids = targets.body.targets.map((target) => target.id);
    assert.ok(!ids.includes(child.id), 'child must not be a valid target');
    assert.ok(!ids.includes(grandchild.id), 'grandchild must not be a valid target');
    assert.ok(!ids.includes(root.id), 'self must not be a valid target');
  });

  it('rejects a parent folder that belongs to someone else', async () => {
    const bobFolder = (await bob.post('/api/cloud/folders', { name: 'Bob folder' })).body.folder;
    const attempt = await alice.post('/api/cloud/folders', { name: 'Intruder', parentId: bobFolder.id });
    assert.equal(attempt.status, 404);
    const move = await alice.patch(`/api/cloud/folders/${root.id}`, { parentId: bobFolder.id });
    assert.equal(move.status, 404);
  });
});

describe('Cross-user data protection', () => {
  it('does not let another user rename, recolour, move or delete a folder', async () => {
    const folder = (await alice.post('/api/cloud/folders', { name: 'Alice private' })).body.folder;
    assert.equal((await bob.patch(`/api/cloud/folders/${folder.id}`, { name: 'stolen' })).status, 404);
    assert.equal((await bob.patch(`/api/cloud/folders/${folder.id}`, { color: '#000000' })).status, 404);
    assert.equal((await bob.patch(`/api/cloud/folders/${folder.id}`, { parentId: null })).status, 404);
    assert.equal((await bob.del(`/api/cloud/folders/${folder.id}`)).status, 404);

    const aliceData = await alice.get('/api/cloud/data');
    const stillThere = aliceData.body.folders.find((item) => item.id === folder.id);
    assert.equal(stillThere.name, 'Alice private');
  });

  it('does not expose another user folder in search/data', async () => {
    const bobData = await bob.get('/api/cloud/data');
    const aliceData = await alice.get('/api/cloud/data');
    const bobIds = new Set(bobData.body.folders.map((folder) => folder.id));
    const overlap = aliceData.body.folders.filter((folder) => bobIds.has(folder.id));
    assert.deepEqual(overlap, []);
  });
});

describe('Deleting a folder keeps its contents', () => {
  it('lifts files and child folders to the deleted folder parent', async () => {
    const parent = (await alice.post('/api/cloud/folders', { name: 'Keep parent' })).body.folder;
    const middle = (await alice.post('/api/cloud/folders', { name: 'Middle', parentId: parent.id })).body.folder;
    const leaf = (await alice.post('/api/cloud/folders', { name: 'Leaf', parentId: middle.id })).body.folder;
    await alice.uploadMultipart('/api/cloud/upload', {
      file: 'hello',
      fileName: 'inside-middle.txt',
      fields: { target: 'cloud', folderId: middle.id },
    });

    const removed = await alice.del(`/api/cloud/folders/${middle.id}`);
    assert.equal(removed.status, 200);

    const data = await alice.get('/api/cloud/data');
    assert.ok(!data.body.folders.some((folder) => folder.id === middle.id), 'middle must be gone');
    const liftedLeaf = data.body.folders.find((folder) => folder.id === leaf.id);
    assert.equal(liftedLeaf.parentId, parent.id, 'child folder is lifted, not deleted');
    const liftedFile = data.body.files.find((file) => file.name === 'inside-middle.txt');
    assert.equal(liftedFile.folderId, parent.id, 'file is moved to the parent folder');
  });
});

function makeBuffer(size, seed = 7) {
  const buffer = Buffer.alloc(size);
  for (let index = 0; index < size; index += 1) buffer[index] = (index * seed + 13) % 251;
  return buffer;
}

const sha = (buffer) => crypto.createHash('sha256').update(buffer).digest('hex');
const CHUNK = 1024 * 1024; // 1 MB keeps the test fast; the server accepts 256 KB–32 MB

describe('Chunked resumable upload', () => {
  const payload = makeBuffer(CHUNK * 2 + 1234);
  const totalChunks = Math.ceil(payload.length / CHUNK);
  let uploadId;

  it('starts an upload session', async () => {
    const started = await alice.post('/api/cloud/uploads', {
      fileName: 'report.bin',
      totalSize: payload.length,
      chunkSize: CHUNK,
      target: 'cloud',
    });
    assert.equal(started.status, 201);
    assert.equal(started.body.totalChunks, totalChunks);
    assert.deepEqual(started.body.receivedChunks, []);
    uploadId = started.body.uploadId;
  });

  it('rejects a chunk with a wrong checksum and one with a wrong size', async () => {
    const first = payload.subarray(0, CHUNK);
    const badHash = await alice.putChunk(uploadId, 0, first, 'f'.repeat(64));
    assert.equal(badHash.status, 400);
    assert.match(badHash.body.error, /checksum/i);

    const badSize = await alice.putChunk(uploadId, 0, Buffer.from('tiny'));
    assert.equal(badSize.status, 400);
    assert.match(badSize.body.error, /expected/i);
  });

  it('rejects an out-of-range chunk index', async () => {
    const result = await alice.putChunk(uploadId, 99, payload.subarray(0, CHUNK));
    assert.equal(result.status, 400);
  });

  it('accepts chunks out of order and reports progress', async () => {
    const part0 = payload.subarray(0, CHUNK);
    const part2 = payload.subarray(CHUNK * 2);
    assert.equal((await alice.putChunk(uploadId, 0, part0, sha(part0))).status, 200);
    assert.equal((await alice.putChunk(uploadId, 2, part2, sha(part2))).status, 200);

    const status = await alice.get(`/api/cloud/uploads/${uploadId}`);
    assert.deepEqual(status.body.receivedChunks, [0, 2]);
  });

  it('refuses to complete while a chunk is missing', async () => {
    const premature = await alice.post(`/api/cloud/uploads/${uploadId}/complete`, {});
    assert.equal(premature.status, 409);
    assert.deepEqual(premature.body.missingChunks, [1]);
  });

  it('resumes after a "refresh" using the same upload id', async () => {
    const resumed = await alice.post('/api/cloud/uploads', {
      fileName: 'report.bin',
      totalSize: payload.length,
      chunkSize: CHUNK,
      target: 'cloud',
      uploadId,
    });
    assert.equal(resumed.status, 200);
    assert.equal(resumed.body.resumed, true);
    assert.deepEqual(resumed.body.receivedChunks, [0, 2]);
  });

  it('completes, assembles and returns byte-identical content', async () => {
    const part1 = payload.subarray(CHUNK, CHUNK * 2);
    assert.equal((await alice.putChunk(uploadId, 1, part1, sha(part1))).status, 200);

    const completed = await alice.post(`/api/cloud/uploads/${uploadId}/complete`, {});
    assert.equal(completed.status, 200);
    assert.equal(completed.body.verifiedSize, payload.length);
    assert.equal(completed.body.files[0].name, 'report.bin');
    assert.equal(completed.body.files[0].size, payload.length);

    const download = await fetch(`${server.baseUrl}/api/cloud/files/${completed.body.fileId}/download`, {
      headers: { cookie: alice.cookie },
    });

    assert.equal(
      download.status,
      200,
      `Download failed: HTTP ${download.status} — ${await download.clone().text()}`
    );

    const bytes = Buffer.from(await download.arrayBuffer());
    assert.equal(bytes.length, payload.length);
    assert.equal(sha(bytes), sha(payload), 'downloaded bytes must match the source file exactly');
  });

  it('cleans up the session after completion', async () => {
    const status = await alice.get(`/api/cloud/uploads/${uploadId}`);
    assert.equal(status.status, 404);
    const data = await alice.get('/api/cloud/data');
    assert.deepEqual(data.body.pendingUploads, []);
  });

  it('uploads a chunked file into a nested folder', async () => {
    const parent = (await alice.post('/api/cloud/folders', { name: 'Chunk parent' })).body.folder;
    const nested = (await alice.post('/api/cloud/folders', { name: 'Chunk nested', parentId: parent.id })).body.folder;
    const started = await alice.post('/api/cloud/uploads', {
      fileName: 'nested.bin',
      totalSize: CHUNK,
      chunkSize: CHUNK,
      folderId: nested.id,
      target: 'cloud',
    });
    const part = payload.subarray(0, CHUNK);
    await alice.putChunk(started.body.uploadId, 0, part, sha(part));
    const completed = await alice.post(`/api/cloud/uploads/${started.body.uploadId}/complete`, { folderId: nested.id });
    assert.equal(completed.status, 200);
    assert.equal(completed.body.files[0].folderId, nested.id);
  });

  it('supports cancel (DELETE) and removes the session', async () => {
    const started = await alice.post('/api/cloud/uploads', {
      fileName: 'cancelled.bin',
      totalSize: CHUNK,
      chunkSize: CHUNK,
      target: 'cloud',
    });
    const cancel = await alice.del(`/api/cloud/uploads/${started.body.uploadId}`);
    assert.equal(cancel.status, 200);
    assert.equal((await alice.get(`/api/cloud/uploads/${started.body.uploadId}`)).status, 404);
  });

  it('never exposes another user upload session', async () => {
    const started = await alice.post('/api/cloud/uploads', {
      fileName: 'alice-only.bin',
      totalSize: CHUNK,
      chunkSize: CHUNK,
      target: 'cloud',
    });
    assert.equal((await bob.get(`/api/cloud/uploads/${started.body.uploadId}`)).status, 404);
    assert.equal((await bob.post(`/api/cloud/uploads/${started.body.uploadId}/complete`, {})).status, 404);
    const part = payload.subarray(0, CHUNK);
    assert.equal((await bob.putChunk(started.body.uploadId, 0, part, sha(part))).status, 404);
  });

  it('rejects an upload larger than 2 GB', async () => {
    const result = await alice.post('/api/cloud/uploads', {
      fileName: 'huge.bin',
      totalSize: 3 * 1024 * 1024 * 1024,
      chunkSize: CHUNK,
      target: 'cloud',
    });
    assert.equal(result.status, 413);
  });

  it('rejects an unknown upload target', async () => {
    const result = await alice.post('/api/cloud/uploads', {
      fileName: 'x.bin',
      totalSize: CHUNK,
      chunkSize: CHUNK,
      target: 'elsewhere',
    });
    assert.equal(result.status, 400);
  });
});

describe('Pending upload recovery (refresh recovery)', () => {
  it('lists an unfinished session so the UI can resume it after a refresh', async () => {
    const started = await alice.post('/api/cloud/uploads', {
      fileName: 'pending.bin',
      totalSize: CHUNK * 2,
      chunkSize: CHUNK,
      target: 'cloud',
    });
    const part = makeBuffer(CHUNK, 3);
    await alice.putChunk(started.body.uploadId, 0, part, sha(part));

    const data = await alice.get('/api/cloud/data');
    const pending = data.body.pendingUploads.find((item) => item.uploadId === started.body.uploadId);
    assert.ok(pending, 'unfinished upload must be reported');
    assert.equal(pending.name, 'pending.bin');
    assert.equal(pending.chunkSize, CHUNK);
    assert.deepEqual(pending.receivedChunks, [0]);

    await alice.del(`/api/cloud/uploads/${started.body.uploadId}`);
    const after = await alice.get('/api/cloud/data');
    assert.ok(!after.body.pendingUploads.some((item) => item.uploadId === started.body.uploadId));
  });
});

describe('Existing file features (regression)', () => {
  it('uploads a single file with the legacy endpoint and serves it back', async () => {
    const result = await alice.uploadMultipart('/api/cloud/upload', {
      file: 'legacy upload body',
      fileName: 'legacy.txt',
      fields: { target: 'cloud' },
    });
    assert.equal(result.status, 200);
    const file = result.body.files[0];
    assert.equal(file.name, 'legacy.txt');
    assert.equal(file.category, 'documents');

    const media = await fetch(`${server.baseUrl}${file.downloadUrl}`, { headers: { cookie: alice.cookie } });
    assert.equal(media.status, 200);
    assert.equal(await media.text(), 'legacy upload body');
  });

  it('preview/download is blocked for another user', async () => {
    const result = await alice.uploadMultipart('/api/cloud/upload', {
      file: 'private data',
      fileName: 'private.txt',
      fields: { target: 'cloud' },
    });
    const file = result.body.files[0];
    const response = await fetch(`${server.baseUrl}/api/cloud/files/${file.id}/download`, { headers: { cookie: bob.cookie } });
    assert.equal(response.status, 403);
  });

  it('stars, tags and trashes a file', async () => {
    const result = await alice.uploadMultipart('/api/cloud/upload', {
      file: 'meta',
      fileName: 'meta.txt',
      fields: { target: 'cloud' },
    });
    const id = result.body.files[0].id;
    assert.equal((await alice.patch(`/api/cloud/files/${id}`, { starred: true })).body.file.starred, true);
    assert.equal((await alice.patch(`/api/cloud/files/${id}`, { tag: 'Work' })).body.file.tag, 'Work');
    assert.equal((await alice.patch(`/api/cloud/files/${id}`, { trashed: true })).status, 200);
    const data = await alice.get('/api/cloud/data');
    assert.ok(data.body.trashedFiles.some((file) => file.id === id));
    assert.equal((await alice.patch(`/api/cloud/files/${id}`, { trashed: false })).status, 200);
  });
});
