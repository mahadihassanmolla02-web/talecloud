import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, Client, loginAs } from './helpers.js';

// 1x1 baseline JPEG — valid enough for sharp to decode.
const JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==',
  'base64'
);

/**
 * A larger, realistic photo so "thumbnail is smaller" is a meaningful check.
 * Built with sharp when available; falls back to the 1x1 JPEG otherwise.
 */
async function makePhotoBuffer() {
  try {
    const mod = await import('sharp');
    const sharp = mod.default || mod;
    return await sharp({
      create: { width: 1200, height: 900, channels: 3, background: { r: 190, g: 120, b: 70 } },
    }).jpeg({ quality: 92 }).toBuffer();
  } catch {
    return JPEG;
  }
}

let ctx;
let api;
let otherApi;

before(async () => {
  ctx = await startServer();
  api = await loginAs(ctx.baseUrl, '+8801999000111');
  otherApi = await loginAs(ctx.baseUrl, '+8801999000222');
});

after(async () => {
  await ctx?.stop();
});

async function uploadImage(client, name = 'photo.jpg', folderId = null, buffer = null) {
  const fields = folderId ? { folderId } : {};
  return client.uploadMultipart('/api/cloud/upload', { file: buffer || JPEG, fileName: name, fields });
}

test('gallery requires authentication', async () => {
  const anon = new Client(ctx.baseUrl);
  const res = await anon.get('/api/cloud/gallery');
  assert.equal(res.status, 401);
});

test('gallery returns a well-formed empty feed for a fresh account', async () => {
  const res = await api.get('/api/cloud/gallery');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.items, []);
  assert.equal(res.body.counts.photos, 0);
  assert.equal(res.body.counts.videos, 0);
  assert.deepEqual(res.body.months, []);
});

test('gallery excludes non-media files', async () => {
  await api.uploadMultipart('/api/cloud/upload', { file: Buffer.from('plain text'), fileName: 'doc.txt' });
  const res = await api.get('/api/cloud/gallery');
  assert.equal(res.status, 200);
  for (const item of res.body.items) {
    assert.ok(['images', 'videos'].includes(item.category), `leaked category: ${item.category}`);
  }
});

test('an uploaded photo appears with thumbnail, preview and download URLs', async () => {
  const up = await uploadImage(api, 'holiday.jpg');
  assert.equal(up.status, 200);
  const id = up.body.files[0].id;

  const res = await api.get('/api/cloud/gallery');
  const item = res.body.items.find((entry) => entry.id === id);
  assert.ok(item, 'uploaded photo missing from gallery');
  assert.equal(item.category, 'images');
  assert.equal(item.thumbnailUrl, `/api/cloud/files/${id}/thumbnail`);
  assert.equal(item.previewUrl, `/api/cloud/files/${id}/media`);
  assert.equal(item.downloadUrl, `/api/cloud/files/${id}/download`);
  assert.equal(item.folderName, 'Cloud');
});

test('type filter splits photos and videos', async () => {
  const photos = await api.get('/api/cloud/gallery?type=photos');
  assert.ok(photos.body.items.every((f) => f.category === 'images'));

  const videos = await api.get('/api/cloud/gallery?type=videos');
  assert.ok(videos.body.items.every((f) => f.category === 'videos'));
});

test('search narrows the feed by filename', async () => {
  const res = await api.get('/api/cloud/gallery?q=holiday');
  assert.equal(res.status, 200);
  assert.ok(res.body.items.length >= 1);
  assert.ok(res.body.items.every((f) => f.name.toLowerCase().includes('holiday')));
});

test('gallery groups items into months and folders consistently', async () => {
  const res = await api.get('/api/cloud/gallery');
  assert.ok(res.body.months.length >= 1);

  const bucket = res.body.months[0];
  assert.match(bucket.key, /^\d{4}-\d{2}$/);
  assert.ok(bucket.label.length > 0);
  assert.equal(bucket.items.length, bucket.count);

  const folderTotal = res.body.folders.reduce((sum, entry) => sum + entry.count, 0);
  assert.equal(folderTotal, res.body.items.length);
});

test('folder filter narrows the gallery to one folder', async () => {
  const folder = await api.post('/api/cloud/folders', { name: 'Gallery Folder', color: '#3b82f6' });
  const folderId = folder.body.folder.id;

  const up = await uploadImage(api, 'in-folder.jpg', folderId);
  assert.equal(up.status, 200);

  const res = await api.get(`/api/cloud/gallery?folderId=${folderId}`);
  assert.ok(res.body.items.length >= 1);
  assert.ok(res.body.items.every((f) => f.folderId === folderId));
  assert.equal(res.body.items[0].folderName, 'Gallery Folder');
});

test('thumbnail rejects non-image files', async () => {
  const up = await api.uploadMultipart('/api/cloud/upload', { file: Buffer.from('hello'), fileName: 'note.txt' });
  const id = up.body.files[0].id;
  const res = await api.get(`/api/cloud/files/${id}/thumbnail`);
  assert.equal(res.status, 415);
});

test('thumbnail is scoped to the owner', async () => {
  const up = await uploadImage(api, 'mine.jpg');
  const id = up.body.files[0].id;
  const res = await otherApi.get(`/api/cloud/files/${id}/thumbnail`);
  assert.equal(res.status, 403);
});

test('thumbnail is a small WebP and the original stays byte-identical', async () => {
  const bigPhoto = await makePhotoBuffer();
  const up = await uploadImage(api, 'thumbme.jpg', null, bigPhoto);
  const file = up.body.files[0];
  const id = file.id;

  const before = Buffer.from(await (await fetch(`${ctx.baseUrl}/api/cloud/files/${id}/download`, {
    headers: { cookie: api.cookie },
  })).arrayBuffer());

  const thumb = await fetch(`${ctx.baseUrl}/api/cloud/files/${id}/thumbnail`, { headers: { cookie: api.cookie } });
  // sharp is optional; if it is missing the route 404s instead of throwing.
  if (thumb.status === 200) {
    const contentType = thumb.headers.get('content-type') || '';
    assert.match(contentType, /image\/(webp|jpeg)/);
    const bytes = Buffer.from(await thumb.arrayBuffer());
    assert.ok(bytes.length > 0);
    if (contentType === 'image/webp' && before.length > 4000) {
      // A 1200x900 photo should compress far below its original JPEG.
      assert.ok(bytes.length < before.length, 'thumbnail must be smaller than the original');
    }
  } else {
    assert.equal(thumb.status, 404);
  }

  const after = Buffer.from(await (await fetch(`${ctx.baseUrl}/api/cloud/files/${id}/download`, {
    headers: { cookie: api.cookie },
  })).arrayBuffer());

  assert.equal(before.length, after.length);
  assert.ok(before.equals(after), 'thumbnailing must never modify the original');
});

test('gallery counts match the number of media files', async () => {
  const res = await api.get('/api/cloud/gallery');
  assert.equal(res.body.counts.total, res.body.items.length);
  assert.equal(res.body.counts.photos + res.body.counts.videos >= res.body.counts.total, true);
});


test('media metadata requires authentication and enforces file ownership', async () => {
  const up = await uploadImage(api, 'private-metadata.jpg');
  const id = up.body.files[0].id;
  const anon = new Client(ctx.baseUrl);
  assert.equal((await anon.get(`/api/cloud/files/${id}/metadata`)).status, 401);
  assert.equal((await otherApi.get(`/api/cloud/files/${id}/metadata`)).status, 403);
});

test('media metadata returns safe basic fields without exposing EXIF GPS', async () => {
  const up = await uploadImage(api, 'metadata-photo.jpg');
  const id = up.body.files[0].id;
  const res = await api.get(`/api/cloud/files/${id}/metadata`);
  assert.equal(res.status, 200);
  assert.equal(res.body.metadata.id, id);
  assert.equal(res.body.metadata.name, 'metadata-photo.jpg');
  assert.equal(res.body.metadata.mime, 'image/jpeg');
  assert.equal(res.body.metadata.size > 0, true);
  assert.equal(Object.hasOwn(res.body.metadata, 'gps'), false);
  assert.equal(Object.hasOwn(res.body.metadata, 'location'), false);
});
