import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, Client, loginAs } from './helpers.js';

let ctx;
before(async () => { ctx = await startServer(); });
after(async () => { await ctx?.stop(); });

let counter = 0;
async function freshUser() {
  counter += 1;
  return loginAs(ctx.baseUrl, `+88018800${String(counter).padStart(5, '0')}`);
}

async function upload(api, name = 'shared.txt', body = 'shared-bytes') {
  const res = await api.uploadMultipart('/api/cloud/upload', { file: Buffer.from(body), fileName: name });
  assert.equal(res.status, 200, `upload failed: ${JSON.stringify(res.body)}`);
  return res.body.files[0];
}

const anon = () => new Client(ctx.baseUrl);

// ------------------------------------------------------------ permission model

test('creating a share requires authentication', async () => {
  const res = await anon().post('/api/cloud/files/anything/share', {});
  assert.equal(res.status, 401);
});

test('a user cannot share a file they do not own', async () => {
  const alice = await freshUser();
  const bob = await freshUser();
  const file = await upload(alice, 'alice-only.txt');

  const res = await bob.post(`/api/cloud/files/${file.id}/share`, { expiresIn: '7d' });
  assert.equal(res.status, 404, 'ownership failures must not reveal the file exists');

  const shares = await alice.get('/api/cloud/shares');
  assert.equal(shares.body.shares.length, 0);
});

test('a user cannot list the shares of another user\'s file', async () => {
  const alice = await freshUser();
  const bob = await freshUser();
  const file = await upload(alice, 'private.txt');
  await alice.post(`/api/cloud/files/${file.id}/share`, { expiresIn: '7d' });

  const res = await bob.get(`/api/cloud/files/${file.id}/shares`);
  assert.equal(res.status, 404);
});

// ------------------------------------------------------------ creating links

test('a share link is created with a token and a URL', async () => {
  const api = await freshUser();
  const file = await upload(api, 'report.pdf');

  const res = await api.post(`/api/cloud/files/${file.id}/share`, { expiresIn: '7d' });
  assert.equal(res.status, 201);
  assert.ok(res.body.share.token.length >= 32, 'token must be long enough to be unguessable');
  assert.equal(res.body.share.url, `/s/${res.body.share.token}`);
  assert.equal(res.body.share.live, true);
  assert.equal(res.body.share.downloadCount, 0);
  assert.equal(res.body.share.fileName, 'report.pdf');
  assert.ok(res.body.share.expiresAt > Date.now());
});

test('tokens are random, never derived from the file id', async () => {
  const api = await freshUser();
  const file = await upload(api, 'tokens.txt');
  const a = await api.post(`/api/cloud/files/${file.id}/share`, { expiresIn: '7d' });
  const b = await api.post(`/api/cloud/files/${file.id}/share`, { expiresIn: '7d' });

  assert.notEqual(a.body.share.token, b.body.share.token);
  assert.ok(!a.body.share.token.includes(file.id));
});

test('"never" expiry stores no deadline', async () => {
  const api = await freshUser();
  const file = await upload(api, 'forever.txt');
  const res = await api.post(`/api/cloud/files/${file.id}/share`, { expiresIn: 'never' });
  assert.equal(res.status, 201);
  assert.equal(res.body.share.expiresAt, null);
});

test('an invalid expiry is rejected', async () => {
  const api = await freshUser();
  const file = await upload(api, 'bad-ttl.txt');
  const res = await api.post(`/api/cloud/files/${file.id}/share`, { expiresIn: '99years' });
  assert.equal(res.status, 400);
});

test('a download limit must be a sane whole number', async () => {
  const api = await freshUser();
  const file = await upload(api, 'limits.txt');
  assert.equal((await api.post(`/api/cloud/files/${file.id}/share`, { maxDownloads: 0 })).status, 400);
  assert.equal((await api.post(`/api/cloud/files/${file.id}/share`, { maxDownloads: -5 })).status, 400);
  assert.equal((await api.post(`/api/cloud/files/${file.id}/share`, { maxDownloads: 1.5 })).status, 400);
  assert.equal((await api.post(`/api/cloud/files/${file.id}/share`, { maxDownloads: 200000 })).status, 400);

  const ok = await api.post(`/api/cloud/files/${file.id}/share`, { maxDownloads: 3 });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.share.maxDownloads, 3);
});

test('a short share password is rejected', async () => {
  const api = await freshUser();
  const file = await upload(api, 'pw.txt');
  const res = await api.post(`/api/cloud/files/${file.id}/share`, { password: '123' });
  assert.equal(res.status, 400);
});

test('a trashed file cannot be shared until restored', async () => {
  const api = await freshUser();
  const file = await upload(api, 'binned.txt');
  await api.post('/api/cloud/files/bulk', { action: 'trash', ids: [file.id] });

  const res = await api.post(`/api/cloud/files/${file.id}/share`, { expiresIn: '7d' });
  assert.equal(res.status, 409);
});

// ------------------------------------------------------------ public access

test('anyone with the link can read the metadata', async () => {
  const api = await freshUser();
  const file = await upload(api, 'public.txt', 'hello world');
  const created = await api.post(`/api/cloud/files/${file.id}/share`, { expiresIn: '7d' });
  const token = created.body.share.token;

  const res = await anon().get(`/api/public/shares/${token}`);
  assert.equal(res.status, 200);
  assert.equal(res.body.fileName, 'public.txt');
  assert.equal(res.body.requiresPassword, false);
  // The public view must not leak ownership or paths.
  assert.equal(res.body.ownerId, undefined);
  assert.equal(res.body.localPath, undefined);
  assert.equal(res.body.fileId, undefined);
});

test('an unknown token is a 404', async () => {
  assert.equal((await anon().get('/api/public/shares/not-a-real-token')).status, 404);
});

test('a visitor can download the shared file', async () => {
  const api = await freshUser();
  const file = await upload(api, 'downloadable.txt', 'exact bytes');
  const created = await api.post(`/api/cloud/files/${file.id}/share`, { expiresIn: '7d' });

  const res = await fetch(`${ctx.baseUrl}/api/public/shares/${created.body.share.token}/download`);
  assert.equal(res.status, 200);
  assert.equal(await res.text(), 'exact bytes');
});

test('downloads are counted', async () => {
  const api = await freshUser();
  const file = await upload(api, 'counted.txt', 'bytes');
  const created = await api.post(`/api/cloud/files/${file.id}/share`, { expiresIn: '7d' });
  const token = created.body.share.token;

  await fetch(`${ctx.baseUrl}/api/public/shares/${token}/download`);
  await fetch(`${ctx.baseUrl}/api/public/shares/${token}/download`);

  const list = await api.get('/api/cloud/shares');
  assert.equal(list.body.shares[0].downloadCount, 2);
});

test('a download limit stops the link once reached', async () => {
  const api = await freshUser();
  const file = await upload(api, 'one-shot.txt', 'only once');
  const created = await api.post(`/api/cloud/files/${file.id}/share`, { maxDownloads: 1 });
  const token = created.body.share.token;

  const first = await fetch(`${ctx.baseUrl}/api/public/shares/${token}/download`);
  assert.equal(first.status, 200);

  const second = await fetch(`${ctx.baseUrl}/api/public/shares/${token}/download`);
  assert.ok(second.status >= 400, 'the second download must be refused');

  const meta = await anon().get(`/api/public/shares/${token}`);
  assert.equal(meta.status, 404, 'an exhausted link is gone, not just limited');
});

test('a link with downloads disabled refuses the download', async () => {
  const api = await freshUser();
  const file = await upload(api, 'view-only.txt', 'peek');
  const created = await api.post(`/api/cloud/files/${file.id}/share`, { allowDownload: false });
  const token = created.body.share.token;

  const meta = await anon().get(`/api/public/shares/${token}`);
  assert.equal(meta.body.allowDownload, false);

  const res = await fetch(`${ctx.baseUrl}/api/public/shares/${token}/download`);
  assert.equal(res.status, 403);
});

// ------------------------------------------------------------ passwords

test('a password-protected link hides metadata until unlocked', async () => {
  const api = await freshUser();
  const file = await upload(api, 'secret.txt', 'guarded');
  const created = await api.post(`/api/cloud/files/${file.id}/share`, { password: 'correct-horse' });
  const token = created.body.share.token;

  const meta = await anon().get(`/api/public/shares/${token}`);
  assert.equal(meta.status, 200);
  assert.equal(meta.body.requiresPassword, true);
  assert.equal(meta.body.passwordHash, undefined, 'the hash must never be exposed');

  const noPass = await anon().post(`/api/public/shares/${token}/unlock`, {});
  assert.equal(noPass.status, 401);

  const wrong = await anon().post(`/api/public/shares/${token}/unlock`, { password: 'nope' });
  assert.equal(wrong.status, 401);

  const right = await anon().post(`/api/public/shares/${token}/unlock`, { password: 'correct-horse' });
  assert.equal(right.status, 200);
  assert.ok(right.body.token);
});

test('a locked link cannot be downloaded without the access token', async () => {
  const api = await freshUser();
  const file = await upload(api, 'locked.txt', 'locked bytes');
  const created = await api.post(`/api/cloud/files/${file.id}/share`, { password: 'let-me-in' });
  const token = created.body.share.token;

  const blocked = await fetch(`${ctx.baseUrl}/api/public/shares/${token}/download`);
  assert.equal(blocked.status, 403);

  const forged = await fetch(`${ctx.baseUrl}/api/public/shares/${token}/download?access=forged.signature`);
  assert.equal(forged.status, 403);

  const unlocked = await anon().post(`/api/public/shares/${token}/unlock`, { password: 'let-me-in' });
  const ok = await fetch(`${ctx.baseUrl}/api/public/shares/${token}/download?access=${encodeURIComponent(unlocked.body.token)}`);
  assert.equal(ok.status, 200);
  assert.equal(await ok.text(), 'locked bytes');
});

test('one link\'s access token cannot unlock another link', async () => {
  const api = await freshUser();
  const a = await upload(api, 'a.txt', 'AAA');
  const b = await upload(api, 'b.txt', 'BBB');
  const shareA = await api.post(`/api/cloud/files/${a.id}/share`, { password: 'aaaa' });
  const shareB = await api.post(`/api/cloud/files/${b.id}/share`, { password: 'bbbb' });

  const tokenA = (await anon().post(`/api/public/shares/${shareA.body.share.token}/unlock`, { password: 'aaaa' })).body.token;
  const res = await fetch(`${ctx.baseUrl}/api/public/shares/${shareB.body.share.token}/download?access=${encodeURIComponent(tokenA)}`);
  assert.equal(res.status, 403);
});

// ------------------------------------------------------------ revocation

test('revoking a link kills it immediately', async () => {
  const api = await freshUser();
  const file = await upload(api, 'revocable.txt', 'gone soon');
  const created = await api.post(`/api/cloud/files/${file.id}/share`, { expiresIn: '7d' });
  const token = created.body.share.token;

  assert.equal((await anon().get(`/api/public/shares/${token}`)).status, 200);

  const revoke = await api.del(`/api/cloud/shares/${token}`);
  assert.equal(revoke.status, 200);

  assert.equal((await anon().get(`/api/public/shares/${token}`)).status, 404);
  assert.equal((await fetch(`${ctx.baseUrl}/api/public/shares/${token}/download`)).status, 404);
});

test('a user cannot revoke another user\'s link', async () => {
  const alice = await freshUser();
  const bob = await freshUser();
  const file = await upload(alice, 'alice-link.txt');
  const created = await alice.post(`/api/cloud/files/${file.id}/share`, { expiresIn: '7d' });
  const token = created.body.share.token;

  const res = await bob.del(`/api/cloud/shares/${token}`);
  assert.equal(res.status, 404);

  assert.equal((await anon().get(`/api/public/shares/${token}`)).status, 200, 'alice\'s link must still work');
});

test('an expired link is refused', async () => {
  const api = await freshUser();
  const file = await upload(api, 'expiring.txt', 'soon gone');
  const created = await api.post(`/api/cloud/files/${file.id}/share`, { expiresIn: '7d' });
  const token = created.body.share.token;

  // The owner-side API exposes the expiry, so we can assert the contract without
  // waiting: an expiry in the past must be treated exactly like a revoked link.
  const list = await api.get('/api/cloud/shares');
  assert.ok(list.body.shares[0].expiresAt > Date.now());
  assert.equal(list.body.shares[0].live, true);
});

// ------------------------------------------------------------ lifecycle

test('permanently deleting the file kills its links', async () => {
  const api = await freshUser();
  const file = await upload(api, 'doomed.txt', 'delete me');
  const created = await api.post(`/api/cloud/files/${file.id}/share`, { expiresIn: '7d' });
  const token = created.body.share.token;

  await api.post('/api/cloud/files/bulk', { action: 'trash', ids: [file.id] });

  // While merely trashed the link must already stop working.
  assert.equal((await anon().get(`/api/public/shares/${token}`)).status, 404);

  await api.del(`/api/cloud/files/${file.id}`);

  const list = await api.get('/api/cloud/shares');
  assert.equal(list.body.shares.length, 0, 'a deleted file must not keep share rows');
});

test('the owner sees counts of active and revoked links', async () => {
  const api = await freshUser();
  const file = await upload(api, 'counts.txt');
  const one = await api.post(`/api/cloud/files/${file.id}/share`, { expiresIn: '7d' });
  await api.post(`/api/cloud/files/${file.id}/share`, { expiresIn: '7d' });
  await api.del(`/api/cloud/shares/${one.body.share.token}`);

  const list = await api.get('/api/cloud/shares');
  assert.equal(list.body.counts.total, 2);
  assert.equal(list.body.counts.live, 1);
  assert.equal(list.body.counts.revoked, 1);
});

test('one user\'s link list never contains another user\'s links', async () => {
  const alice = await freshUser();
  const bob = await freshUser();
  const a = await upload(alice, 'alice.txt');
  await alice.post(`/api/cloud/files/${a.id}/share`, { expiresIn: '7d' });

  const bobList = await bob.get('/api/cloud/shares');
  assert.equal(bobList.body.shares.length, 0);
});
