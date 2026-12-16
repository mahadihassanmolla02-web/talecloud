import crypto from 'node:crypto';
import { tdlibManager } from './tdlib-manager.js';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

/**
 * Web-friendly login coordinator built on tdl's supported login callbacks.
 * It intentionally does not create the legacy GramJS cookie/session record.
 * The final cookie contract must be switched only alongside the route migration.
 */
export class TdlibAuthService {
  #pending = new Map();

  constructor({ manager = tdlibManager, ttlMs = 10 * 60 * 1000 } = {}) {
    this.manager = manager;
    this.ttlMs = ttlMs;
  }

  async start(phoneNumber) {
    const phone = String(phoneNumber || '').trim();
    if (!/^\+[1-9]\d{6,14}$/.test(phone)) throw new Error('Enter a valid phone number in international format.');
    const authSessionId = crypto.randomBytes(24).toString('base64url');
    const record = await this.manager.getClient(`auth-${authSessionId}`);
    const entry = {
      authSessionId, phone, record,
      code: deferred(), password: deferred(),
      status: 'starting', hint: '', error: null, user: null,
      createdAt: Date.now(),
    };
    this.#pending.set(authSessionId, entry);

    entry.loginPromise = record.client.login({
      async getPhoneNumber() { return phone; },
      async getAuthCode(retry) {
        // TDLib calls this callback again with retry=true after an invalid OTP.
        // Replace the resolved promise so the user can submit another code.
        if (retry) entry.code = deferred();
        entry.status = 'code';
        return entry.code.promise;
      },
      async getPassword(passwordHint, retry) {
        // Keep 2FA optional: TDLib only asks for this callback when the account
        // actually has Two-Step Verification enabled.
        if (retry) entry.password = deferred();
        entry.status = 'password';
        entry.hint = String(passwordHint || '');
        return entry.password.promise;
      },
    }).then(async () => {
      entry.user = await record.client.invoke({ _: 'getMe' });
      if (!entry.user?.id) throw new Error('Telegram did not return an account ID.');
      // The login directory starts with a random, short-lived key. Promote it
      // to a stable per-Telegram-account directory before reporting success.
      if (typeof this.manager.promoteUser === 'function') {
        await this.manager.promoteUser(`auth-${authSessionId}`, String(entry.user.id));
      }
      entry.status = 'ready';
    }).catch((error) => {
      entry.error = error;
      entry.status = 'error';
    });

    await this.#waitFor(entry, ['code', 'error']);
    if (entry.status === 'error') {
      await this.cancel(authSessionId);
      throw new Error(entry.error?.message || 'Telegram login could not start.');
    }
    return { authSessionId, status: 'code' };
  }

  #get(authSessionId) {
    const entry = this.#pending.get(String(authSessionId || ''));
    if (!entry || Date.now() - entry.createdAt > this.ttlMs) {
      if (entry) this.cancel(authSessionId);
      throw new Error('TDLib login session expired. Start again.');
    }
    return entry;
  }

  async submitCode(authSessionId, value) {
    const entry = this.#get(authSessionId);
    if (entry.status !== 'code') throw new Error('The login session is not waiting for a verification code.');
    const code = String(value || '').replace(/\s+/g, '');
    if (!/^\d{3,10}$/.test(code)) throw new Error('Enter the verification code received from Telegram.');
    entry.status = 'submitting-code';
    entry.code.resolve(code);
    await this.#waitFor(entry, ['code', 'password', 'ready', 'error']);
    return this.#result(entry);
  }

  async submitPassword(authSessionId, value) {
    const entry = this.#get(authSessionId);
    if (entry.status !== 'password') throw new Error('The login session is not waiting for a 2FA password.');
    const password = String(value || '');
    if (!password) throw new Error('Enter your Telegram 2FA password.');
    entry.status = 'submitting-password';
    entry.password.resolve(password);
    await this.#waitFor(entry, ['password', 'ready', 'error']);
    return this.#result(entry);
  }

  async #waitFor(entry, statuses, timeoutMs = Number(process.env.TDLIB_AUTH_STEP_TIMEOUT_MS || 90000)) {
    // TDLib may need extra time after OTP while it finalizes authorization,
    // reads getMe, closes the temporary client and persists the account map.
    // A 15-second UI timeout caused false failures while login was still running.
    const safeTimeoutMs = Number.isFinite(timeoutMs) && timeoutMs >= 15000 ? Math.min(timeoutMs, 180000) : 90000;
    const deadline = Date.now() + safeTimeoutMs;
    while (!statuses.includes(entry.status) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    if (!statuses.includes(entry.status)) throw new Error('Telegram login is still processing on the server. Do not submit another code yet; wait a little and check the login status.');
  }

  #result(entry) {
    if (entry.status === 'error') throw new Error(entry.error?.message || 'Telegram login failed.');
    if (entry.status === 'password') return { requiresPassword: true, hint: entry.hint };
    if (entry.status === 'ready') return { ok: true, user: { ...entry.user, phone_number: entry.phone } };
    if (entry.status === 'code') return { status: 'code', retry: true };
    return { status: entry.status };
  }

  getStatus(authSessionId) {
    const entry = this.#get(authSessionId);
    return { status: entry.status, hint: entry.status === 'password' ? entry.hint : undefined, user: entry.status === 'ready' ? { ...entry.user, phone_number: entry.phone } : undefined };
  }

  async cancel(authSessionId) {
    const entry = this.#pending.get(String(authSessionId || ''));
    if (!entry) return;
    this.#pending.delete(entry.authSessionId);
    // Resolve rather than reject unused callbacks so cancellation cannot create
    // an unhandled rejection when TDLib has not reached that auth step yet.
    entry.code.resolve('');
    entry.password.resolve('');
    if (typeof this.manager.discardUser === 'function') await this.manager.discardUser(`auth-${entry.authSessionId}`);
    else await this.manager.closeUser(`auth-${entry.authSessionId}`);
    // A cancelled/expired login must not leave an unbounded in-memory entry.
    entry.status = 'cancelled';
  }
}
