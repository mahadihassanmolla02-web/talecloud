import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, loginAs } from './helpers.js';

let server;
let alice;
let bob;

before(async () => {
  server = await startServer();
  alice = await loginAs(server.baseUrl, '+8801811111111');
  bob = await loginAs(server.baseUrl, '+8801822222222');
});

after(async () => {
  await server?.stop();
});

async function upload(client, name, content = 'x', folderId = null) {
  const fields = { target: 'cloud' };
  if (folderId) fields.folderId = folderId;
  const result = await client.uploadMultipart('/api/cloud/upload', { file: content, fileName: name, fields });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  return result.body.files[0];
}

describe('Step 5 — file rename', () => {
  it('renames a file and keeps its folder', async () => {
    const folder = (await alice.post('/api/cloud/folders', { name: 'Rename folder' })).body.folder;
    const file = await upload(alice, 'old-name.txt', 'content', folder.id);

    const renamed = await alice.patch(`/api/cloud/files/${file.id}`, { name: 'new-name.txt' });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.body.file.name, 'new-name.txt');
    assert.equal(renamed.body.file.folderId, folder.id);

    const data = await alice.get('/api/cloud/data');
    assert.ok(data.body.files.some((item) => item.id === file.id && item.name === 'new-name.txt'));
  });

  it('keeps the file bytes after a rename', async () => {
    const file = await upload(alice, 'bytes.txt', 'the original bytes');
    await alice.patch(`/api/cloud/files/${file.id}`, { name: 'bytes-renamed.txt' });
    const response = await fetch(`${server.baseUrl}/api/cloud/files/${file.id}/download`, { headers: { cookie: alice.cookie } });
    assert.equal(await response.text(), 'the original bytes');
  });

  it('rejects empty, over-long and illegal names', async () => {
    const file = await upload(alice, 'validate.txt');
    assert.equal((await alice.patch(`/api/cloud/files/${file.id}`, { name: '   ' })).status, 400);
    assert.equal((await alice.patch(`/api/cloud/files/${file.id}`, { name: 'a'.repeat(201) })).status, 400);
    assert.equal((await alice.patch(`/api/cloud/files/${file.id}`, { name: 'bad/name.txt' })).status, 400);
    assert.equal((await alice.patch(`/api/cloud/files/${file.id}`, { name: 'bad:name.txt' })).status, 400);
  });

  it('rejects a duplicate name in the same folder', async () => {
    const folder = (await alice.post('/api/cloud/folders', { name: 'Dupe files' })).body.folder;
    await upload(alice, 'one.txt', '1', folder.id);
    const second = await upload(alice, 'two.txt', '2', folder.id);
    const conflict = await alice.patch(`/api/cloud/files/${second.id}`, { name: 'one.txt' });
    assert.equal(conflict.status, 409);
  });

  it('does not let another user rename a file', async () => {
    const file = await upload(alice, 'alice-file.txt');
    assert.equal((await bob.patch(`/api/cloud/files/${file.id}`, { name: 'stolen.txt' })).status, 404);
  });
});

describe('Step 5 — file move', () => {
  it('moves a file between folders (single PATCH)', async () => {
    const source = (await alice.post('/api/cloud/folders', { name: 'Move src' })).body.folder;
    const target = (await alice.post('/api/cloud/folders', { name: 'Move dst' })).body.folder;
    const file = await upload(alice, 'move-me.txt', 'x', source.id);

    const moved = await alice.patch(`/api/cloud/files/${file.id}`, { folderId: target.id });
    assert.equal(moved.status, 200);
    assert.equal(moved.body.file.folderId, target.id);
  });

  it('moves a file back to the cloud root', async () => {
    const folder = (await alice.post('/api/cloud/folders', { name: 'Back to root' })).body.folder;
    const file = await upload(alice, 'root-me.txt', 'x', folder.id);
    const moved = await alice.patch(`/api/cloud/files/${file.id}`, { folderId: null });
    assert.equal(moved.status, 200);
    assert.equal(moved.body.file.folderId, null);
  });

  it('rejects a move into another user folder', async () => {
    const bobFolder = (await bob.post('/api/cloud/folders', { name: 'Bob dst' })).body.folder;
    const file = await upload(alice, 'not-yours.txt');
    assert.equal((await alice.patch(`/api/cloud/files/${file.id}`, { folderId: bobFolder.id })).status, 404);
  });
});

describe('Step 5 — bulk actions', () => {
  it('bulk trash moves every selected file to Trash', async () => {
    const a = await upload(alice, 'bulk-a.txt');
    const b = await upload(alice, 'bulk-b.txt');
    const result = await alice.post('/api/cloud/files/bulk', { action: 'trash', ids: [a.id, b.id] });
    assert.equal(result.status, 200);
    assert.equal(result.body.succeeded, 2);
    assert.equal(result.body.failed, 0);

    const data = await alice.get('/api/cloud/data');
    assert.ok(data.body.trashedFiles.some((file) => file.id === a.id));
    assert.ok(data.body.trashedFiles.some((file) => file.id === b.id));
  });

  it('bulk restore brings them back', async () => {
    const a = await upload(alice, 'restore-a.txt');
    await alice.post('/api/cloud/files/bulk', { action: 'trash', ids: [a.id] });
    const restored = await alice.post('/api/cloud/files/bulk', { action: 'restore', ids: [a.id] });
    assert.equal(restored.body.succeeded, 1);
    const data = await alice.get('/api/cloud/data');
    assert.ok(data.body.files.some((file) => file.id === a.id));
  });

  it('bulk move puts every file into the destination folder', async () => {
    const folder = (await alice.post('/api/cloud/folders', { name: 'Bulk move target' })).body.folder;
    const a = await upload(alice, 'mv-a.txt');
    const b = await upload(alice, 'mv-b.txt');
    const result = await alice.post('/api/cloud/files/bulk', { action: 'move', ids: [a.id, b.id], folderId: folder.id });
    assert.equal(result.body.succeeded, 2);
    const data = await alice.get('/api/cloud/data');
    assert.equal(data.body.files.find((file) => file.id === a.id).folderId, folder.id);
    assert.equal(data.body.files.find((file) => file.id === b.id).folderId, folder.id);
  });

  it('bulk move refuses to overwrite an existing name', async () => {
    const folder = (await alice.post('/api/cloud/folders', { name: 'Bulk clash' })).body.folder;
    await upload(alice, 'clash.txt', 'existing', folder.id);
    const incoming = await upload(alice, 'clash.txt', 'incoming');
    const result = await alice.post('/api/cloud/files/bulk', { action: 'move', ids: [incoming.id], folderId: folder.id });
    assert.equal(result.body.succeeded, 0);
    assert.equal(result.body.failed, 1);
    assert.match(result.body.results[0].error, /already exists/i);
  });

  it('bulk delete removes local files permanently', async () => {
    const a = await upload(alice, 'delete-a.txt');
    const result = await alice.post('/api/cloud/files/bulk', { action: 'delete', ids: [a.id] });
    assert.equal(result.body.succeeded, 1);
    const data = await alice.get('/api/cloud/data');
    assert.ok(!data.body.files.some((file) => file.id === a.id));
  });

  it('never touches another user files and reports per-file failures', async () => {
    const mine = await upload(alice, 'mine.txt');
    const theirs = await upload(bob, 'theirs.txt');
    const result = await alice.post('/api/cloud/files/bulk', { action: 'trash', ids: [mine.id, theirs.id] });
    assert.equal(result.body.succeeded, 1);
    assert.equal(result.body.failed, 1);
    const bobData = await bob.get('/api/cloud/data');
    assert.ok(bobData.body.files.some((file) => file.id === theirs.id), 'bob file must be untouched');
  });

  it('validates action and ids', async () => {
    assert.equal((await alice.post('/api/cloud/files/bulk', { action: 'nonsense', ids: ['x'] })).status, 400);
    assert.equal((await alice.post('/api/cloud/files/bulk', { action: 'trash', ids: [] })).status, 400);
  });
});

describe('Step 5 — details + folder-wise search', () => {
  it('returns every metadata field needed by a details panel', async () => {
    const folder = (await alice.post('/api/cloud/folders', { name: 'Details folder' })).body.folder;
    const file = await upload(alice, 'details.txt', 'abc', folder.id);
    const data = await alice.get('/api/cloud/data');
    const found = data.body.files.find((item) => item.id === file.id);
    for (const field of ['id', 'name', 'size', 'mime', 'category', 'folderId', 'createdAt', 'storageMode', 'downloadUrl']) {
      assert.ok(field in found, `details must include ${field}`);
    }
    assert.equal(found.size, 3);
    assert.equal(found.mime, 'text/plain');
    assert.equal(found.category, 'documents');
  });
});
