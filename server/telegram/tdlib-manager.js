import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { loadTdlib, requireTdlibConfig } from './tdlib-runtime.js';

/** Per-account TDLib client registry. Never use a shared database directory. */
export class TdlibManager {
  #clients = new Map();
  #pending = new Map();
  #closing = new Map();
  #closingAll = null;

  constructor({
    dataRoot = process.env.TALECLOUD_DATA_DIR || './server/data',
    env = process.env,
    loadTdlibFn = loadTdlib,
    configFn = requireTdlibConfig,
  } = {}) {
    this.dataRoot = path.resolve(dataRoot, 'tdlib');
    this.accountMapRoot = path.join(this.dataRoot, '.account-map');
    this.env = env;
    this.loadTdlib = loadTdlibFn;
    this.getConfig = configFn;
  }

  #accountKey(userId) {
    if (userId === undefined || userId === null || String(userId).trim() === '') {
      throw new Error('A verified TaleCloud user ID is required for TDLib.');
    }
    // Opaque directory name; do not expose user identifiers in filesystem paths.
    return crypto.createHash('sha256').update(String(userId)).digest('hex');
  }

  async getClient(userId) {
    const key = this.#accountKey(userId);

    // Shutdown owns the registry until every in-flight creation has settled.
    if (this.#closingAll) {
      await this.#closingAll;
      return this.getClient(userId);
    }
    // Do not allow a new client to race with closeUser().
    if (this.#closing.has(key)) {
      await this.#closing.get(key);
      return this.getClient(userId);
    }
    if (this.#clients.has(key)) return this.#clients.get(key);
    if (this.#pending.has(key)) return this.#pending.get(key);

    const creation = (async () => {
      const { apiId, apiHash } = this.getConfig(this.env);
      const accountDir = this.#resolveAccountDir(key);
      fs.mkdirSync(accountDir, { recursive: true, mode: 0o700 });
      try { fs.chmodSync(accountDir, 0o700); } catch { /* platform may not support POSIX modes */ }

      const tdl = await this.loadTdlib();
      const createClient = tdl.createClient || tdl.default?.createClient;
      if (typeof createClient !== 'function') throw new Error('Unsupported tdl package API: createClient was not found.');

      const client = createClient({
        apiId,
        apiHash,
        databaseDirectory: path.join(accountDir, 'database'),
        filesDirectory: path.join(accountDir, 'files'),
        tdlibParameters: {
          use_message_database: true,
          use_secret_chats: false,
          system_language_code: 'en',
          application_version: '1.2.0',
          device_model: 'TaleCloud Server',
          system_version: process.platform,
        },
      });
      const record = { client, accountDir, startedAt: Date.now() };
      this.#clients.set(key, record);
      client.on?.('error', () => {
        // Do not log update payloads or authorization secrets.
      });
      return record;
    })();

    this.#pending.set(key, creation);
    try {
      return await creation;
    } finally {
      if (this.#pending.get(key) === creation) this.#pending.delete(key);
    }
  }

  #resolveAccountDir(accountKey) {
    const legacyDir = path.join(this.dataRoot, accountKey);
    if (fs.existsSync(legacyDir)) return legacyDir;

    const mapFile = path.join(this.accountMapRoot, `${accountKey}.json`);
    try {
      const parsed = JSON.parse(fs.readFileSync(mapFile, 'utf8'));
      const folder = String(parsed?.folder || '');
      if (/^[a-f0-9]{64}$/.test(folder)) return path.join(this.dataRoot, folder);
    } catch (error) {
      if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
    }
    return legacyDir;
  }

  #persistAccountDirectory(accountKey, accountDir) {
    const folder = path.basename(accountDir);
    if (!/^[a-f0-9]{64}$/.test(folder)) throw new Error('Refusing to persist an unsafe TDLib account directory.');
    fs.mkdirSync(this.accountMapRoot, { recursive: true, mode: 0o700 });
    const mapFile = path.join(this.accountMapRoot, `${accountKey}.json`);
    if (!fs.existsSync(mapFile)) fs.writeFileSync(mapFile, JSON.stringify({ folder }), { flag: 'wx', mode: 0o600 });
  }

  /**
   * Promote a temporary login client without renaming TDLib's native database.
   * A logical mapping avoids Windows EPERM errors from native database handles.
   */
  async promoteUser(fromUserId, toUserId) {
    const fromKey = this.#accountKey(fromUserId);
    const toKey = this.#accountKey(toUserId);
    if (fromKey === toKey) return this.#clients.get(toKey) || null;

    const record = this.#clients.get(fromKey);
    if (!record) throw new Error('Temporary TDLib login client was not found.');
    const establishedDir = this.#resolveAccountDir(toKey);
    if (fs.existsSync(establishedDir)) {
      await this.closeUser(fromUserId);
      fs.rmSync(record.accountDir, { recursive: true, force: true });
      return this.getClient(toUserId);
    }

    await this.closeUser(fromUserId);
    this.#persistAccountDirectory(toKey, record.accountDir);
    return this.getClient(toUserId);
  }

  async discardUser(userId) {
    const key = this.#accountKey(userId);
    await this.closeUser(userId);
    fs.rmSync(this.#resolveAccountDir(key), { recursive: true, force: true });
    fs.rmSync(path.join(this.accountMapRoot, `${key}.json`), { force: true });
  }

  async closeUser(userId) {
    const key = this.#accountKey(userId);
    if (this.#closingAll) {
      await this.#closingAll;
      return;
    }
    if (this.#closing.has(key)) {
      await this.#closing.get(key);
      return;
    }

    const closing = (async () => {
      // A pending create may publish its client immediately before resolving.
      // Wait for it, then close the resulting record as part of this shutdown.
      const pending = this.#pending.get(key);
      if (pending) await pending.catch(() => {});
      const record = this.#clients.get(key);
      if (!record) return;
      this.#clients.delete(key);
      try { await record.client.close?.(); } catch { /* shutdown is best-effort */ }
    })();

    this.#closing.set(key, closing);
    try {
      await closing;
    } finally {
      if (this.#closing.get(key) === closing) this.#closing.delete(key);
    }
  }

  async closeAll() {
    if (this.#closingAll) return this.#closingAll;

    const shutdown = (async () => {
      // Finish individual closes already in progress before collecting clients.
      await Promise.all([...this.#closing.values()]);
      // Wait for every client creation that was already pending at shutdown.
      await Promise.allSettled([...this.#pending.values()]);
      const records = [...this.#clients.values()];
      this.#clients.clear();
      await Promise.allSettled(records.map(({ client }) => client.close?.()));
    })();

    this.#closingAll = shutdown;
    try {
      await shutdown;
    } finally {
      if (this.#closingAll === shutdown) this.#closingAll = null;
    }
  }
}

export const tdlibManager = new TdlibManager();
