import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** Durable web-session index. TDLib authorization data stays in TDLib's account directory. */
export class TdlibSessionStore {
  constructor({
    filePath = path.resolve(process.env.TALECLOUD_DATA_DIR || './server/data', 'tdlib-web-sessions.json'),
    ttlMs = 30 * 24 * 60 * 60 * 1000,
    now = () => Date.now(),
  } = {}) {
    this.filePath = filePath;
    this.ttlMs = ttlMs;
    this.now = now;
    this.sessions = new Map();
    this.load();
  }

  #tokenKey(token) {
    const value = String(token || '');
    if (!/^[A-Za-z0-9_-]{40,100}$/.test(value)) return '';
    return crypto.createHash('sha256').update(value).digest('hex');
  }

  load() {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
      for (const [key, row] of Object.entries(parsed)) {
        if (/^[a-f0-9]{64}$/.test(key) && row && typeof row.telegramUserId === 'string'
          && /^\d+$/.test(row.telegramUserId) && Number.isFinite(row.expiresAt) && row.expiresAt > this.now()) {
          this.sessions.set(key, row);
        }
      }
      this.#flush();
    } catch (error) {
      if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) {
        throw new Error(`Could not load TDLib web sessions: ${error.message}`);
      }
    }
  }

  #flush() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true, mode: 0o700 });
    const temp = `${this.filePath}.${process.pid}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(Object.fromEntries(this.sessions)), { mode: 0o600 });
    try { fs.chmodSync(temp, 0o600); } catch { /* Windows ACLs govern file access */ }
    fs.renameSync(temp, this.filePath);
    try { fs.chmodSync(this.filePath, 0o600); } catch { /* Windows ACLs govern file access */ }
  }

  create(telegramUserId, taleUserId = telegramUserId) {
    const id = String(telegramUserId ?? '');
    const appId = String(taleUserId ?? '');
    if (!/^\d+$/.test(id)) throw new Error('A verified Telegram account ID is required.');
    if (!appId || appId.length > 160) throw new Error('A TaleCloud user ID is required.');
    const token = crypto.randomBytes(32).toString('base64url');
    const key = this.#tokenKey(token);
    const createdAt = this.now();
    const record = { telegramUserId: id, taleUserId: appId, createdAt, expiresAt: createdAt + this.ttlMs };
    this.sessions.set(key, record);
    this.#flush();
    return { token, ...record };
  }

  get(token) {
    const key = this.#tokenKey(token);
    if (!key) return null;
    const row = this.sessions.get(key);
    if (!row) return null;
    if (row.expiresAt <= this.now()) {
      this.sessions.delete(key);
      this.#flush();
      return null;
    }
    return { telegramUserId: row.telegramUserId, taleUserId: row.taleUserId || row.telegramUserId, createdAt: row.createdAt, expiresAt: row.expiresAt };
  }

  revoke(token) {
    const key = this.#tokenKey(token);
    if (!key || !this.sessions.has(key)) return false;
    this.sessions.delete(key);
    this.#flush();
    return true;
  }

  prune() {
    const now = this.now();
    let changed = false;
    for (const [key, row] of this.sessions) {
      if (!row || row.expiresAt <= now) { this.sessions.delete(key); changed = true; }
    }
    if (changed) this.#flush();
    return changed;
  }
}
