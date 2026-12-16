/**
 * Run the real batch route against a local server that speaks the Supabase
 * Storage REST API, so the whole loop is exercised end to end in this sandbox.
 */

import express from 'express';
import { startServer, loginAs } from '../tests/backend/helpers.js';
import { setStorageClientForTests } from '../server/storage/providers.js';
import { createClient } from '@supabase/supabase-js';

const bucket = express();
bucket.use((req, _res, next) => { console.log('   [bucket]', req.method, req.originalUrl); next(); });
bucket.use(express.raw({ type: '*/*', limit: '300mb' }));
const stored = new Map();
bucket.post('/storage/v1/object/:b/*key', (req, res) => {
  const key = decodeURIComponent(req.params.b + '/' + req.params.key);
  stored.set(key, Buffer.from(req.body || []));
  res.json({ Key: key });
});
bucket.get('/storage/v1/object/:b/*key', (req, res) => {
  const key = decodeURIComponent(req.params.b + '/' + req.params.key);
  if (!stored.has(key)) return res.status(400).json({ error: 'not found' });
  res.setHeader('content-type', 'application/octet-stream');
  res.send(stored.get(key));
});
bucket.put('/storage/v1/object/:b/*key', (req, res) => {
  const key = decodeURIComponent(req.params.b + '/' + req.params.key);
  stored.set(key, Buffer.from(req.body || []));
  res.json({ Key: key });
});
bucket.post('/storage/v1/object/list/:b', (req, res) => res.json([]));
const bucketServer = await new Promise((r) => { const s = bucket.listen(0, '127.0.0.1', () => r(s)); });
const bucketUrl = `http://127.0.0.1:${bucketServer.address().port}`;

const app = await startServer({
  SUPABASE_URL: bucketUrl,
  SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
  SUPABASE_STORAGE_BUCKET: 'talecloud-files',
});
// The adapter resolves its client from the injected transport.
setStorageClientForTests(createClient(bucketUrl, 'test-service-key', { auth: { persistSession: false } }));

const api = await loginAs(app.baseUrl, '+8801960000001');
const names = ['a.txt', 'b.txt', 'c.txt'];
for (const name of names) {
  const up = await api.uploadMultipart('/api/cloud/upload', { file: `content of ${name}`, fileName: name });
  if (up.status !== 200) throw new Error(`upload ${name} failed: ${JSON.stringify(up.body)}`);
}

// Simulate pre-Supabase rows: strip the mirror columns as if these were
// uploaded before the feature existed.
process.env.TALECLOUD_DATA_DIR = app.dataDir;
const store = await import('../server/store.js');
const fresh = await api.get('/api/cloud/data');
for (const f of fresh.body.files) {
  await store.updateCloudFile(f.id, { supabaseKey: null, supabaseBucket: null, mirroredAt: null });
}
stored.clear();

const before = await api.get('/api/cloud/data');
const unmirroredBefore = before.body.files.filter((f) => !f.supabaseKey).length;

const run = await api.post('/api/cloud/files/mirror-batch', { limit: 10, budget: 50 * 1024 * 1024 });
if (run.body.results) console.log('first failure:', JSON.stringify(run.body.results.find((r) => !r.ok)));

const after = await api.get('/api/cloud/data');
const unmirroredAfter = after.body.files.filter((f) => !f.supabaseKey).length;

console.log('objects in bucket :', stored.size);
console.log('unmirrored before :', unmirroredBefore);
console.log('unmirrored after  :', unmirroredAfter);
console.log('route said        :', JSON.stringify({ mirrored: run.body.mirrored, remaining: run.body.remaining, reasons: run.body.reasons }));

// Prove a file is readable from the bucket with the local copy gone.
const target = after.body.files[0];
console.log('bucket keys       :', [...stored.keys()].map((k) => k.split('/').slice(-1)[0]).join(', '));

// Delete every local copy, then read the file back through the API. If the
// bytes survive, the second copy is real and not a bookkeeping entry.
import fs from 'node:fs';
import nodePath from 'node:path';
const uploadsDir = nodePath.join(app.dataDir, 'uploads');
const finalData = await api.get('/api/cloud/data');
let readBack = null;
for (const f of finalData.body.files) {
  const local = nodePath.join(uploadsDir, nodePath.basename(f.localPath || ''));
  if (fs.existsSync(local)) fs.unlinkSync(local);
}
const one = finalData.body.files[0];
const dl = await fetch(`${app.baseUrl}/api/cloud/files/${one.id}/download`, { headers: { cookie: api.cookie } });
readBack = await dl.text();
console.log('download after deleting local:', dl.status, JSON.stringify(readBack));
console.log('matches original        :', readBack === `content of ${one.name}`);

await app.stop();
bucketServer.close();
process.exit(unmirroredAfter === 0 ? 0 : 1);
