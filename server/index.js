import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import express from 'express';
import multer from 'multer';
import bigInt from 'big-integer';
import { TelegramClient, Api } from 'telegram';
import { TdlibAuthService } from './telegram/tdlib-auth.js';
import { tdlibManager } from './telegram/tdlib-manager.js';
import { TdlibSessionStore } from './telegram/tdlib-session-store.js';
import { TdlibTelegramService } from './telegram/tdlib-telegram-service.js';
import { StringSession } from 'telegram/sessions/index.js';
import { computeCheck } from 'telegram/Password.js';
import { ensureThumbnail, dropThumbnails, isThumbnailable, thumbnailCacheStats, THUMB_SIZE, getSharp } from './media/thumbnails.js';
import {
  PROVIDER_SUPABASE,
  PROVIDER_TELEGRAM,
  hasSupabaseStorage,
  providersForUpload,
  probeSupabaseBucket,
  supabaseStorageConfig,
} from './storage/providers.js';
import {
  deleteFromProviders,
  describeCopies,
  readFileBytes,
  sourcesFromFile,
  writeFileToProviders,
} from './storage/router.js';
import {
  hashSecret,
  verifySecret,
  issueVaultToken,
  verifyVaultToken,
  attemptState,
  registerFailure,
  clearFailures,
  VAULT_TOKEN_TTL_MS,
  // Telefy-style E2E helpers: wrap-record validation, recovery-key
  // normalisation, and key_material assembly.
  buildKeyMaterial,
  sanitizeWrapRecord,
  normalizeRecoveryKey,
} from './security/vault.js';
import {
  addManualProUser,
  approvePaymentRequest,
  connectSupabase,
  createCloudFile,
  createCloudFolder,
  createPaymentRequest,
  createPromoCode,
  deleteCloudFile,
  deleteCloudFolder,
  deleteChunkUpload,
  deletePromoCode,
  folderIsDescendant,
  getChunkUpload,
  getOwnedFolder,
  saveChunkUpload,
  getAdminOverview,
  getCloudFileById,
  getUserFaceGroups,
  saveUserFaceGroups,
  getCloudFolderById,
  updateCloudFolder,
  getDbStatus,
  getSettings,
  getUserProAndPaymentStatus,
  listUserCloudData,
  logActivity,
  redeemPromoCode,
  rejectPaymentRequest,
  saveSettings,
  setUserPro,
  syncLocalToSupabase,
  togglePromoCode,
  updateCloudFile,
  upsertTelegramUser,
  deleteVaultRecord,
  getVaultRecord,
  touchVaultUnlocked,
  upsertVaultRecord,
  listAllExpiredTrashedFiles,
  createShare,
  getShareByToken,
  getSharesForFile,
  listSharesForOwner,
  updateShare,
  deleteSharesForFile,
  verifyCloudSchema,
} from './store.js';

import {
  DEFAULT_CHUNK_SIZE,
  assembleChunks,
  hashAssembledFile,
  cleanupStaleUploads,
  cleanupUpload,
  ensureUploadDir,
  listReceivedChunks,
  newUploadId,
  sanitizeFileName,
  saveChunk,
  writeMeta,
} from './chunk-uploads/store.js';
import { dataDirectoryStatus } from './storage/data-dir.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const execFileAsync = promisify(execFile);
// Optional data-directory override (used by tests); defaults to server/data.
const DATA_ROOT = process.env.TALECLOUD_DATA_DIR
  ? path.resolve(String(process.env.TALECLOUD_DATA_DIR))
  : path.join(__dirname, 'data');
const UPLOADS_DIR = path.join(DATA_ROOT, 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}
const CHUNK_UPLOADS_DIR = path.join(DATA_ROOT, 'chunk-uploads');
if (!fs.existsSync(CHUNK_UPLOADS_DIR)) {
  fs.mkdirSync(CHUNK_UPLOADS_DIR, { recursive: true });
}

/**
 * Is this disk actually persistent?
 *
 * Sessions, chunked uploads and every local file copy live under DATA_ROOT. On
 * an ephemeral host (a serverless function, a container with no volume) that
 * directory is rebuilt on every request, which produces exactly two symptoms
 * and no error: "please sign in" for everyone, and "Missing chunk(s)" for every
 * upload.
 *
 * There is no portable way to prove persistence, but one thing is worth saying
 * out loud at boot rather than letting it look like a mysterious bug.
 */
function dataDirLooksEphemeral() {
  return !dataDirectoryStatus({ dataDir: DATA_ROOT }).persistent;
}
const DATA_DIR_STATUS = dataDirectoryStatus({ dataDir: DATA_ROOT });
if (DATA_DIR_STATUS.needsRailwayVolume) {
  console.error(
    `[TaleCloud] Railway persistent storage is NOT configured. DATA_ROOT=${DATA_ROOT}. ` +
    'Attach a Railway Volume (mount path /data) and set TALECLOUD_DATA_DIR=/data/talecloud. ' +
    'Without it, local sessions, upload chunks, and local file copies can disappear on redeploy/restart.'
  );
} else if (dataDirLooksEphemeral()) {
  console.warn(
    `[TaleCloud] DATA_ROOT is ${DATA_ROOT}, which is an ephemeral path. ` +
    'Sessions and in-progress chunked uploads may be lost. Point TALECLOUD_DATA_DIR at a mounted persistent volume.'
  );
} else if (DATA_DIR_STATUS.isRailway) {
  console.info(
    `[TaleCloud] Railway data directory configured: ${DATA_ROOT}. ` +
    'Confirm a Railway Volume is mounted at /data; this setting alone cannot create a Volume.'
  );
}
// Step 6 gallery: WebP thumbnail cache. Originals are never modified.
const THUMBNAILS_DIR = path.join(DATA_ROOT, 'thumbnails');
if (!fs.existsSync(THUMBNAILS_DIR)) {
  fs.mkdirSync(THUMBNAILS_DIR, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const safeName = file.originalname.replace(/[^\w.\-() ]+/g, '_');
    cb(null, `${Date.now()}-${crypto.randomBytes(3).toString('hex')}-${safeName}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 2 * 1024 * 1024 * 1024, files: 500 }, // up to 500 files, 2 GB each
});

const app = express();
// Authentication and all future TDLib operations must share one account registry.
const tdlibAuthService = new TdlibAuthService({ manager: tdlibManager });
const tdlibSessionStore = new TdlibSessionStore();
const tdlibTelegramService = new TdlibTelegramService();
app.use(express.json());

// ---------------------------------------------------------------- CSRF defence
//
// The session cookie is httpOnly + SameSite=Strict, which already blocks the
// classic cross-site form POST. Two gaps remain, and both have caused real
// break-ins elsewhere:
//
//   1. SameSite is a browser hint. Safari before 13 and some embedded webviews
//      ignore it, and a compromised sibling subdomain can send a same-site
//      request that SameSite will happily attach the cookie to.
//   2. The multipart upload routes do not go through express.json, so a
//      cross-origin form could reach them with a plain HTML body.
//
// So every state-changing request must also carry an Origin (or, failing that,
// Referer) that matches the host the request was actually sent to. A browser
// always sends Origin on a cross-origin POST; a non-browser client simply omits
// it, which is allowed because it has no cookie to abuse.
//
// Deliberately NOT a token: a token needs somewhere to live, and the cookie is
// the thing being protected. Origin checking needs no state at all.

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Hosts that are always acceptable, e.g. behind a proxy on a different port. */
function allowedOrigins(req) {
  const origins = new Set();
  // The app's own origin, as the browser sees it.
  const host = req.get('host');
  if (host) {
    origins.add(`http://${host}`);
    origins.add(`https://${host}`);
  }
  // An explicit allow-list for setups where the public URL differs from Host
  // (reverse proxy, custom domain, dev server on another port).
  for (const extra of String(process.env.ALLOWED_ORIGINS || '').split(',')) {
    const trimmed = extra.trim().replace(/\/+$/, '');
    if (trimmed) origins.add(trimmed);
  }

  // Vite serves the local development UI on port 5173 while the API listens
  // on port 3001. The dev proxy preserves the browser Origin, so explicitly
  // trust only the two loopback Vite origins in non-production environments.
  // Production remains governed by the request host and ALLOWED_ORIGINS.
  if (process.env.NODE_ENV !== 'production') {
    origins.add('http://localhost:5173');
    origins.add('http://127.0.0.1:5173');
    // Vite may fall back to 5174 when 5173 is already occupied. The browser
    // keeps that origin when /api requests are forwarded through the Vite proxy.
    origins.add('http://localhost:5174');
    origins.add('http://127.0.0.1:5174');
  }
  return origins;
}

app.use((req, res, next) => {
  if (SAFE_METHODS.has(req.method)) return next();

  // A request with no Origin and no Referer did not come from a browser page
  // (curl, a native app, a server-to-server call). It has no cookie to steal.
  const origin = req.get('origin');
  const referer = req.get('referer');
  if (!origin && !referer) return next();

  let source;
  try {
    source = origin || new URL(referer).origin;
  } catch {
    return res.status(403).json({ error: 'Bad request origin.', code: 'CSRF_ORIGIN' });
  }

  if (allowedOrigins(req).has(source)) return next();

  // Say what was wrong, but never echo the allowed list: that is a configuration
  // hint an attacker does not need.
  return res.status(403).json({
    error: 'This request came from a different site and was blocked.',
    code: 'CSRF_ORIGIN',
  });
});

process.on('unhandledRejection', (err) => {
  console.warn('[Tale API] Unhandled rejection:', err?.message || err);
});

process.on('uncaughtException', (err) => {
  console.warn('[Tale API] Uncaught exception:', err?.message || err);
});

const PORT = Number(process.env.PORT || 3001);
const API_ID = Number(process.env.TELEGRAM_API_ID || 0);
const API_HASH = (process.env.TELEGRAM_API_HASH || '').trim();
const LIVE_OTP_ENABLED = String(process.env.LIVE_OTP_ENABLED || 'false').toLowerCase() === 'true';
const ADMIN_PHONE = (process.env.ADMIN_PHONE || '01876598566').trim();
const ADMIN_PASSCODE = (process.env.ADMIN_PASSCODE || '').trim();
const SESSION_ENCRYPTION_KEY = (process.env.SESSION_ENCRYPTION_KEY || '').trim();
const SESSION_STORE_PATH = path.join(
  process.env.TALECLOUD_DATA_DIR ? path.resolve(String(process.env.TALECLOUD_DATA_DIR)) : path.join(__dirname, 'data'),
  'telegram-sessions.json'
);
const sessionStore = new Map();
const demoSessionStore = new Map();

function loadSessionStore() {
  try {
    const saved = JSON.parse(fs.readFileSync(SESSION_STORE_PATH, 'utf8'));
    for (const [key, value] of Object.entries(saved)) sessionStore.set(key, value);
  } catch { /* first run */ }
}
function flushSessionStore() {
  const temp = `${SESSION_STORE_PATH}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(Object.fromEntries(sessionStore)), { mode: 0o600 });
  fs.renameSync(temp, SESSION_STORE_PATH);
}
function encryptionKey() {
  if (!/^[a-f0-9]{64}$/i.test(SESSION_ENCRYPTION_KEY)) throw new Error('SESSION_ENCRYPTION_KEY must be 64 hexadecimal characters.');
  return Buffer.from(SESSION_ENCRYPTION_KEY, 'hex');
}
function saveTelegramSession(req, res, sessionString, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(sessionString, 'utf8'), cipher.final()]);
  const key = crypto.createHash('sha256').update(token).digest('hex');
  sessionStore.set(key, { userId: String(userId), iv: iv.toString('hex'), tag: cipher.getAuthTag().toString('hex'), data: encrypted.toString('hex'), createdAt: Date.now() });
  flushSessionStore();
  res.cookie('tale_tg_auth', token, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', path: '/', maxAge: 30 * 24 * 60 * 60 * 1000 });
}
function cookieValue(req, name) {
  const raw = String(req.headers.cookie || '');
  const part = raw.split(';').map(x => x.trim()).find(x => x.startsWith(`${name}=`));
  return part ? decodeURIComponent(part.slice(name.length + 1)) : '';
}
/**
 * Why a session did not resolve.
 *
 * These are genuinely different problems with different fixes, and collapsing
 * them into one silent `null` turned a configuration mistake into "every upload
 * says please sign in":
 *
 *   no_cookie   the browser is not sending tale_tg_auth (wrong origin, cleared)
 *   unknown     the store has no entry: the server restarted without its data
 *               directory, or the store file was lost
 *   wrong_key   the entry exists but will not decrypt, which means
 *               SESSION_ENCRYPTION_KEY is not the one it was written with
 */
function telegramSessionFailure(req) {
  const token = cookieValue(req, 'tale_tg_auth');
  if (!token) return 'no_cookie';
  const key = crypto.createHash('sha256').update(token).digest('hex');
  const item = sessionStore.get(key);
  if (!item) return 'unknown';
  // The row exists, so the only way this fails is the key. Try it rather than
  // assuming: reporting the wrong cause is worse than reporting none.
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(item.iv, 'hex'));
    decipher.setAuthTag(Buffer.from(item.tag, 'hex'));
    Buffer.concat([decipher.update(Buffer.from(item.data, 'hex')), decipher.final()]);
    return null;
  } catch {
    return 'wrong_key';
  }
}

function getTelegramSession(req) {
  const token = cookieValue(req, 'tale_tg_auth');
  if (!token) return null;
  const key = crypto.createHash('sha256').update(token).digest('hex');
  const item = sessionStore.get(key);
  if (!item) return null;
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(item.iv, 'hex'));
    decipher.setAuthTag(Buffer.from(item.tag, 'hex'));
    return { sessionString: Buffer.concat([decipher.update(Buffer.from(item.data, 'hex')), decipher.final()]).toString('utf8'), userId: item.userId };
  } catch {
    // The entry is there but the key is wrong. Say so once, rather than
    // returning null and leaving the operator to guess.
    if (!getTelegramSession.warnedWrongKey) {
      getTelegramSession.warnedWrongKey = true;
      console.warn('[Tale API] A stored session will not decrypt: SESSION_ENCRYPTION_KEY differs from the one it was saved with. Everyone must sign in again after restoring the original key.');
    }
    return null;
  }
}
function saveDemoSession(res, userId) {
  // Demo authentication is intentionally available only for local development.
  const token = crypto.randomBytes(32).toString('base64url');
  const key = crypto.createHash('sha256').update(token).digest('hex');
  demoSessionStore.set(key, { userId: String(userId), createdAt: Date.now() });
  res.cookie('tale_demo_auth', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/',
    maxAge: 8 * 60 * 60 * 1000,
  });
}

function getAuthenticatedUser(req) {
  const telegramAuth = getTelegramSession(req);
  if (telegramAuth?.userId) return { ...telegramAuth, mode: 'telegram' };

  // Never accept demo identities in production or while live Telegram auth is enabled.
  if (process.env.NODE_ENV !== 'production' && !LIVE_OTP_ENABLED) {
    const token = cookieValue(req, 'tale_demo_auth');
    if (token) {
      const key = crypto.createHash('sha256').update(token).digest('hex');
      const demo = demoSessionStore.get(key);
      if (demo && Date.now() - demo.createdAt < 8 * 60 * 60 * 1000) {
        return { userId: demo.userId, sessionString: '', mode: 'demo' };
      }
      demoSessionStore.delete(key);
    }
  }
  return null;
}

function requireUserAuth(req, res, next) {
  // A TDLib login is valid for every signed-in route, not only the migrated ones.
  const tdlib = tdlibSessionStore.get(cookieValue(req, TDLIB_SESSION_COOKIE));
  if (tdlib?.telegramUserId) {
    req.auth = { userId: tdlib.taleUserId || tdlib.telegramUserId, telegramUserId: tdlib.telegramUserId, mode: 'tdlib' };
    return next();
  }
  const auth = getAuthenticatedUser(req);
  if (!auth?.userId) {
    // The reason is what makes this fixable. "Please sign in" is the same
    // sentence whether the cookie is missing, the store was cleared, or the
    // encryption key changed -- three different jobs for the operator.
    const reason = telegramSessionFailure(req) || 'expired';
    return res.status(401).json({
      error: reason === 'wrong_key'
        ? 'Your saved sign-in cannot be read on this server. SESSION_ENCRYPTION_KEY does not match the one the session was saved with; sign in again, or restore the original key.'
        : reason === 'unknown'
          ? 'Your sign-in is no longer known to this server. It restarted without its data directory, or the session store was cleared. Sign in again.'
          : 'Your cloud session is unavailable. Please sign in again.',
      code: reason === 'no_cookie' ? 'NOT_SIGNED_IN' : 'SESSION_LOST',
      reason,
    });
  }
  req.auth = auth;
  next();
}

function clearTelegramSession(req, res) {
  const token = cookieValue(req, 'tale_tg_auth');
  if (token) sessionStore.delete(crypto.createHash('sha256').update(token).digest('hex'));
  const demoToken = cookieValue(req, 'tale_demo_auth');
  if (demoToken) demoSessionStore.delete(crypto.createHash('sha256').update(demoToken).digest('hex'));
  flushSessionStore();
  const cookieOptions = { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', path: '/' };
  res.clearCookie('tale_tg_auth', cookieOptions);
  res.clearCookie('tale_demo_auth', cookieOptions);
}
loadSessionStore();

const isConfigured = () => Boolean(LIVE_OTP_ENABLED && API_ID > 0 && API_HASH.length > 5 && /^[a-f0-9]{64}$/i.test(SESSION_ENCRYPTION_KEY));
const hasTelegramApiKeys = () => Boolean(API_ID > 0 && API_HASH.length > 5);

async function withTelegramClient(sessionString, fn) {
  if (!hasTelegramApiKeys() || !sessionString) return null;
  const client = new TelegramClient(new StringSession(sessionString), API_ID, API_HASH, {
    connectionRetries: 3,
    useWSS: false,
  });
  if (typeof client.setLogLevel === 'function') client.setLogLevel('none');
  await client.connect();
  try {
    return await fn(client);
  } finally {
    client.disconnect().catch(() => {});
  }
}

async function resolveTelegramPeer(client, tgChatId, tgAccessHash) {
  if (!tgChatId || tgChatId === 'me') return 'me';
  const rawChannelId = String(tgChatId).replace(/^-100/, '');
  if (tgAccessHash) {
    return new Api.InputPeerChannel({
      channelId: bigInt(rawChannelId),
      accessHash: bigInt(tgAccessHash),
    });
  }
  try {
    return await client.getInputEntity(tgChatId);
  } catch {
    try {
      await client.getDialogs({ limit: 50 });
      return await client.getInputEntity(tgChatId);
    } catch {
      return tgChatId;
    }
  }
}

async function createPrivateTelegramGroup(client, title) {
  const resChannel = await client.invoke(
    new Api.channels.CreateChannel({
      title,
      about: 'Tale Cloud private Telegram folder',
      megagroup: true,
    })
  );
  const createdChat = resChannel?.chats?.[0];
  if (!createdChat?.id) return null;
  return {
    tgChatId: `-100${String(createdChat.id)}`,
    tgAccessHash: createdChat.accessHash ? String(createdChat.accessHash) : null,
  };
}

function classifyServerCategory(mime = '', name = '') {
  const ext = (name.split('.').pop() || '').toLowerCase();
  if (mime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext))
    return 'images';
  if (mime.startsWith('video/') || ['mp4', 'mov', 'mkv', 'avi', 'webm'].includes(ext))
    return 'videos';
  if (mime.startsWith('audio/') || ['mp3', 'wav', 'flac', 'ogg', 'm4a'].includes(ext))
    return 'audio';
  if (
    mime.includes('pdf') ||
    mime.includes('word') ||
    mime.includes('text') ||
    ['pdf', 'doc', 'docx', 'txt', 'md', 'csv', 'xlsx', 'pptx'].includes(ext)
  )
    return 'documents';
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return 'archives';
  return 'other';
}

function normalizeDigits(phone = '') {
  return String(phone).replace(/\D/g, '');
}

function isAdminPhone(phone = '') {
  const inputDigits = normalizeDigits(phone);
  const adminDigits = normalizeDigits(ADMIN_PHONE);
  if (!inputDigits || !adminDigits) return false;
  const inputTail = inputDigits.slice(-10);
  const adminTail = adminDigits.slice(-10);
  return inputDigits === adminDigits || (inputTail.length === 10 && inputTail === adminTail);
}

// Ephemeral in-memory pending logins & HMAC admin tokens
const pendingAuths = new Map();

// ---------------------------------------------------------------- Schema readiness (Step 14)

/**
 * Anyone can ask whether the database is ready for the features they use.
 * A signed-in user sees feature-level readiness; an admin sees the raw checks.
 */
/**
 * Schema readiness for the signed-in user.
 *
 * This is deliberately honest about what it can and cannot see. It answers one
 * question — "will this feature work right now?" — per feature, and says which
 * migration to run when the answer is no. Local mode reports ready, because the
 * JSON store needs no migration at all.
 */
app.get('/api/cloud/schema-status', requireUserAuth, async (req, res) => {
  const result = await verifyCloudSchema();

  res.json({
    ok: true,
    mode: result.mode,
    ready: result.ready,
    canVerify: result.canVerify,
    message: result.message,
    features: result.features || {},
    broken: (result.failing || []).map((check) => ({
      label: check.label,
      detail: check.detail,
      ...(check.fix ? { fix: check.fix } : {}),
    })),
  });
});

/** Admin view: every individual check, plus which migration file fixes it. */
app.get('/api/admin/schema', requireAdmin, async (_req, res) => {
  const result = await verifyCloudSchema();
  res.json({ ok: true, ...result });
});

// ================================================================ Storage (Step 16)
//
// Supabase Storage is a second destination beside Telegram. These routes answer
// the two questions a user actually has: "where is this file?" and "can you put
// a copy somewhere else before it is too late?"

/**
 * Which providers are available on this deployment, and is the bucket healthy?
 *
 * Returned to every signed-in user so the upload panel can offer a real choice
 * instead of a switch that does nothing.
 */
app.get('/api/storage/status', requireUserAuth, async (_req, res) => {
  const config = supabaseStorageConfig();
  const configured = hasSupabaseStorage();
  let bucket = null;
  if (configured) {
    try {
      bucket = await probeSupabaseBucket();
    } catch (err) {
      bucket = { ok: false, configured: true, bucket: config.bucket, error: err?.message || 'probe failed' };
    }
  }

  res.json({
    ok: true,
    providers: {
      telegram: { available: Boolean(process.env.TELEGRAM_API_ID && process.env.TELEGRAM_API_HASH), label: 'Telegram' },
      supabase: {
        available: configured,
        healthy: configured ? Boolean(bucket?.ok) : false,
        label: 'Supabase Storage',
        bucket: configured ? config.bucket : null,
        // The real ceiling, so an operator sees why a large file did not mirror
        // instead of inferring it from a 502.
        maxFileBytes: configured ? config.maxFileBytes : null,
        bucketFileSizeLimit: bucket?.fileSizeLimit ?? null,
        // The reason matters: "bucket missing" and "bad key" need different fixes.
        error: bucket?.error || null,
      },
      local: { available: true, label: 'Server copy (local)' },
    },
    // What a new upload will do on this deployment right now.
    defaultUpload: providersForUpload('auto'),
    // Where the server keeps sessions, chunks and local copies, and whether that
    // place survives a restart. This is the difference between a working upload
    // and "Missing chunk(s)" every time, so it is reported rather than left to
    // be discovered.
    dataRoot: {
      path: DATA_ROOT,
      persistent: DATA_DIR_STATUS.persistent,
      railwayVolumeRequired: DATA_DIR_STATUS.needsRailwayVolume,
      note: DATA_DIR_STATUS.needsRailwayVolume
        ? 'Attach a Railway Volume and set TALECLOUD_DATA_DIR to its mount path before relying on resumable uploads.'
        : 'Persistence depends on the hosting provider having a real persistent volume mounted at this path.',
    },
    // Telegram is the only provider that can hold every existing file; say so
    // rather than implying old files are mirrored.
    note: configured
      ? 'New uploads can be mirrored. Existing files keep the copies they already have.'
      : 'Supabase Storage is not configured; Telegram remains the only remote destination.',
  });
});

/** Per-file copy map, for the details panel. */
app.get('/api/cloud/files/:id/copies', requireTelegramApiAuth, async (req, res) => {
  const file = await getCloudFileById(req.params.id);
  if (!file) return res.status(404).json({ error: 'File not found.' });
  if (req.auth.userId !== String(file.userId)) return res.status(403).json({ error: 'Forbidden.' });

  const described = describeCopies(file);
  res.json({
    ok: true,
    fileId: file.id,
    copies: described.copies,
    count: described.count,
    hasRemote: described.hasRemote,
    unreachable: described.unreachable,
    mirrorError: file.mirrorError || null,
    mirroredAt: file.mirroredAt || null,
  });
});

/**
 * Mirror one existing file to Supabase.
 *
 * This is the repair path for a file that was uploaded before Supabase Storage
 * existed, or whose mirror failed. It reads from whatever still has the bytes and
 * writes a new copy — it never moves or deletes the original, so a failed repair
 * cannot make things worse.
 */
app.post('/api/cloud/files/:id/mirror', requireTelegramApiAuth, async (req, res) => {
  const file = await getCloudFileById(req.params.id);
  if (!file) return res.status(404).json({ error: 'File not found.' });
  if (req.auth.userId !== String(file.userId)) return res.status(403).json({ error: 'Forbidden.' });

  if (!hasSupabaseStorage()) {
    return res.status(503).json({ error: 'Supabase Storage is not configured on this server.', code: 'STORAGE_NOT_CONFIGURED' });
  }
  if (file.supabaseKey) {
    return res.status(409).json({ error: 'This file already has a Supabase copy.', code: 'ALREADY_MIRRORED' });
  }

  // Vault files are protected by the vault token, and mirroring must not become a
  // way to read one without unlocking it.
  if (file.target === 'vault') {
    if (requireVaultSecret(res)) return;
    const payload = verifyVaultToken(vaultTokenFrom(req), { userId: req.auth.userId, secretKey: VAULT_SECRET_KEY() });
    if (!payload) {
      return res.status(403).json({ error: 'Vault is locked.', code: 'VAULT_LOCKED', requiresUnlock: true });
    }
  }

  // Where can the bytes come from right now?
  const localAbs = file.localPath ? path.join(UPLOADS_DIR, path.basename(file.localPath)) : null;
  const localExists = Boolean(localAbs && fs.existsSync(localAbs));

  let bytes = null;
  let source = null;
  if (localExists) {
    bytes = fs.readFileSync(localAbs);
    source = 'local';
  } else {
    try {
      bytes = await recoverTelegramMedia(file, req.auth);
      if (bytes) source = 'telegram';
    } catch (err) {
      return res.status(502).json({ error: `No copy available to mirror from: ${err?.message || 'Telegram failed'}`, code: 'NO_SOURCE' });
    }
  }
  if (!bytes) {
    return res.status(409).json({
      error: 'No copy of this file could be found on the server or Telegram, so there is nothing to mirror.',
      code: 'NO_SOURCE',
    });
  }

  // The bytes must match the recorded digest, or the mirror would copy corruption
  // into a second place and make it look healthy.
  if (file.sha256) {
    const actual = crypto.createHash('sha256').update(bytes).digest('hex');
    if (actual !== String(file.sha256).toLowerCase()) {
      return res.status(409).json({
        error: 'The available copy does not match this file\'s recorded checksum, so it was not mirrored.',
        code: 'SOURCE_MISMATCH',
      });
    }
  }

  // Write through a temp file so the provider adapter has a path, exactly as the
  // upload path does.
  const tempName = `mirror-${file.id}-${crypto.randomBytes(4).toString('hex')}`;
  const tempPath = path.join(UPLOADS_DIR, tempName);
  let mirrored = null;
  try {
    fs.writeFileSync(tempPath, bytes);
    mirrored = await writeFileToProviders({
      providers: [PROVIDER_SUPABASE],
      file: { id: file.id, userId: file.userId, name: file.name, mime: file.mime },
      handlers: { localFilePath: tempPath },
    });
  } finally {
    fs.unlink(tempPath, () => {});
  }

  const success = mirrored?.outcomes?.find((o) => o.ok);
  if (!success?.ref) {
    const failure = mirrored?.failed?.[0];
    await updateCloudFile(file.id, { mirrorError: failure?.error || 'Supabase mirror failed.' });
    return res.status(502).json({ error: failure?.error || 'Mirror failed.', code: 'MIRROR_FAILED', source });
  }

  const updated = await updateCloudFile(file.id, {
    supabaseKey: success.ref.key,
    supabaseBucket: success.ref.bucket,
    mirroredAt: Date.now(),
    mirrorError: null,
  });

  res.json({
    ok: true,
    fileId: file.id,
    source,
    provider: PROVIDER_SUPABASE,
    key: success.ref.key,
    mirroredAt: updated?.mirroredAt || Date.now(),
  });
});

/**
 * Backfill: mirror many of the caller's files in one request.
 *
 * The single-file mirror route above downloads from Telegram and rewrites a
 * temp file per call, which is fine for one file and hopeless for 856. This
 * route borrows the same rules and applies them in a loop:
 *
 *   - only the caller's own files, never another user's
 *   - vault files need the vault unlocked, exactly as a download would
 *   - a file that already has a Supabase copy is skipped, not re-sent
 *   - the bytes must still match the recorded digest when there is one,
 *     because copying corruption into a second place makes it look healthy
 *
 * A failure on one file never stops the batch: the caller gets a per-file
 * result and can fix the reason for the first N and run it again. `budget` is a
 * byte ceiling so one request cannot fill a bucket; the Free plan holds 1 GB
 * and a careless "mirror everything" would hit the quota mid-batch with no
 * useful message.
 */
app.post('/api/cloud/files/mirror-batch', requireTelegramApiAuth, async (req, res) => {
  if (!hasSupabaseStorage()) {
    return res.status(503).json({ error: 'Supabase Storage is not configured on this server.', code: 'STORAGE_NOT_CONFIGURED' });
  }
  if (requireVaultSecret(res)) return;

  const limit = Math.min(Math.max(Number(req.body?.limit) || 10, 1), 50);
  const budget = Math.max(Number(req.body?.budget) || 500 * 1024 * 1024, 0);
  const vaultUnlocked = Boolean(
    verifyVaultToken(vaultTokenFrom(req), { userId: req.auth.userId, secretKey: VAULT_SECRET_KEY() })
  );
  const config = supabaseStorageConfig();
  const maxFileBytes = Number(config.maxFileBytes) || 50 * 1024 * 1024;

  const data = await listUserCloudData(req.auth.userId);
  // Include vault files: they are the ones worth a second copy most, and the
  // unlock check below already gates them.
  const mine = [...(data.files || []), ...(data.trashedFiles || []), ...(data.vaultFiles || [])];
  // Oldest first: they are the ones most likely to have lost their Telegram
  // session, and the ones with the least protection today.
  const pending = mine
    .filter((f) => !f.supabaseKey)
    .sort((a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0));

  const results = [];
  let used = 0;
  let considered = 0;

  for (const file of pending) {
    if (results.filter((r) => r.ok).length >= limit) break;
    if (considered >= limit * 4) break; // do not spin through 856 rows on a doomed budget
    considered += 1;

    // Trust the bytes on disk over the recorded size. A row from before the
    // checksum work can carry a size that was never verified, and letting a
    // stale number through means reading the whole file only to have the
    // bucket refuse it after the copy was declared good.
    const localAbsForSize = file.localPath ? path.join(UPLOADS_DIR, path.basename(file.localPath)) : null;
    let size = Number(file.size) || 0;
    if (localAbsForSize && fs.existsSync(localAbsForSize)) {
      try { size = fs.statSync(localAbsForSize).size; } catch { /* keep the recorded size */ }
    }
    if (size > maxFileBytes) {
      results.push({
        id: file.id, name: file.name, ok: false, code: 'TOO_LARGE_FOR_BUCKET',
        error: `Too large for the Supabase bucket (${Math.ceil(size / 1048576)} MB, limit ${Math.floor(maxFileBytes / 1048576)} MB).`,
      });
      continue;
    }
    if (used + size > budget) {
      results.push({ id: file.id, name: file.name, ok: false, code: 'BUDGET_REACHED', error: 'Budget for this batch reached.' });
      break;
    }
    if (file.target === 'vault' && !vaultUnlocked) {
      results.push({ id: file.id, name: file.name, ok: false, code: 'VAULT_LOCKED', error: 'Unlock the vault to mirror this file.' });
      continue;
    }

    const localAbs = file.localPath ? path.join(UPLOADS_DIR, path.basename(file.localPath)) : null;
    let bytes = null;
    let source = null;
    if (localAbs && fs.existsSync(localAbs)) {
      bytes = fs.readFileSync(localAbs);
      source = 'local';
    } else {
      try {
        bytes = await recoverTelegramMedia(file, req.auth);
        if (bytes) source = 'telegram';
      } catch (err) {
        results.push({ id: file.id, name: file.name, ok: false, code: 'NO_SOURCE', error: err?.message || 'Telegram failed.' });
        continue;
      }
    }
    if (!bytes) {
      results.push({ id: file.id, name: file.name, ok: false, code: 'NO_SOURCE', error: 'No copy on the server or Telegram.' });
      continue;
    }

    // Same rule as the single-file route: never mirror bytes we cannot prove.
    if (file.sha256) {
      const actual = crypto.createHash('sha256').update(bytes).digest('hex');
      if (actual !== String(file.sha256).toLowerCase()) {
        results.push({ id: file.id, name: file.name, ok: false, code: 'SOURCE_MISMATCH', error: 'The available copy does not match the recorded checksum.' });
        continue;
      }
    }

    const tempName = `batch-${file.id}-${crypto.randomBytes(4).toString('hex')}`;
    const tempPath = path.join(UPLOADS_DIR, tempName);
    try {
      fs.writeFileSync(tempPath, bytes);
      const written = await writeFileToProviders({
        providers: [PROVIDER_SUPABASE],
        file: { id: file.id, userId: file.userId, name: file.name, mime: file.mime },
        handlers: { localFilePath: tempPath },
      });
      const success = written.outcomes.find((o) => o.ok);
      const failure = written.failed[0];
      if (success?.ref) {
        await updateCloudFile(file.id, {
          supabaseKey: success.ref.key,
          supabaseBucket: success.ref.bucket,
          mirroredAt: Date.now(),
          mirrorError: null,
        });
        used += size;
        results.push({ id: file.id, name: file.name, ok: true, source, bytes: size });
      } else {
        await updateCloudFile(file.id, { mirrorError: failure?.error || 'Supabase mirror failed.' });
        results.push({ id: file.id, name: file.name, ok: false, code: failure?.code || 'MIRROR_FAILED', error: failure?.error || 'Mirror failed.' });
      }
    } catch (err) {
      results.push({ id: file.id, name: file.name, ok: false, code: 'MIRROR_FAILED', error: err?.message || 'Mirror failed.' });
    } finally {
      fs.unlink(tempPath, () => {});
    }
  }

  const mirrored = results.filter((r) => r.ok).length;
  const remaining = pending.length - mirrored;

  res.json({
    ok: true,
    mirrored,
    attempted: results.length,
    remaining,
    bytesMirrored: used,
    budget,
    maxFileBytes,
    // Grouping the reasons is the difference between "it failed" and "it failed
    // because 30 files are too large for a Free bucket".
    reasons: results.filter((r) => !r.ok).reduce((acc, r) => {
      acc[r.code] = (acc[r.code] || 0) + 1;
      return acc;
    }, {}),
    results,
  });
});

/** Admin: is the bucket reachable, and how many files are still single-copy? */
app.get('/api/admin/storage', requireAdmin, async (_req, res) => {
  const config = supabaseStorageConfig();
  const configured = hasSupabaseStorage();
  let bucket = null;
  if (configured) {
    try {
      bucket = await probeSupabaseBucket();
    } catch (err) {
      bucket = { ok: false, configured: true, bucket: config.bucket, error: err?.message || 'probe failed' };
    }
  }
  res.json({
    ok: true,
    configured,
    bucket: configured ? config.bucket : null,
    health: bucket,
    providers: { telegram: Boolean(process.env.TELEGRAM_API_ID && process.env.TELEGRAM_API_HASH), supabase: configured },
    defaultUpload: providersForUpload('auto'),
  });
});

// ---------------------------------------------------------------- Login throttling
//
// The admin login was hardened in Step 12 but the *user* login was not: an
// attacker could hammer /api/auth/send-code and /api/auth/verify-code freely,
// burning Telegram's own flood limits on the user's behalf and probing codes.
// This applies the same shape of protection, keyed by phone number.

const LOGIN_MAX_FAILURES = Number(process.env.LOGIN_MAX_FAILURES || 6);
const LOGIN_LOCKOUT_MS = Number(process.env.LOGIN_LOCKOUT_MS || 10 * 60 * 1000);
const loginFailures = new Map(); // normalized phone -> { count, lockedUntil, lastAt }

const loginKey = (phone = '') => normalizeDigits(String(phone)).slice(-12) || 'unknown';

function loginAttemptState(phone) {
  const entry = loginFailures.get(loginKey(phone));
  if (!entry) return { locked: false, remaining: LOGIN_MAX_FAILURES };
  if (entry.lockedUntil && entry.lockedUntil > Date.now()) {
    return { locked: true, retryAfterMs: entry.lockedUntil - Date.now(), remaining: 0 };
  }
  return { locked: false, remaining: Math.max(0, LOGIN_MAX_FAILURES - entry.count) };
}

function registerLoginFailure(phone) {
  const key = loginKey(phone);
  const entry = loginFailures.get(key) || { count: 0, lockedUntil: 0, lastAt: 0 };
  entry.count += 1;
  entry.lastAt = Date.now();
  if (entry.count >= LOGIN_MAX_FAILURES) {
    entry.lockedUntil = Date.now() + LOGIN_LOCKOUT_MS;
    entry.count = 0;
  }
  loginFailures.set(key, entry);
}

const loginLocked = (res, state) => res.status(429).json({
  error: `Too many attempts for this number. Try again in ${Math.ceil(state.retryAfterMs / 60000)} minute(s).`,
  retryAfterMs: state.retryAfterMs,
});

const loginCleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of loginFailures.entries()) {
    if (!entry.lockedUntil && now - entry.lastAt > LOGIN_LOCKOUT_MS) loginFailures.delete(key);
  }
}, 5 * 60 * 1000);
if (typeof loginCleanupTimer.unref === 'function') loginCleanupTimer.unref();

// ---------------------------------------------------------------- Admin security (Step 12)
//
// The old design issued ONE HMAC token for the whole deployment. It never
// expired, was identical for every login, and could not be revoked — so a leaked
// token was valid forever. It also accepted unlimited passcode guesses.
//
// Now: per-login tokens with an expiry and a session id, revocable on demand,
// and a lockout after repeated failures.

const ADMIN_TOKEN_TTL_MS = Number(process.env.ADMIN_TOKEN_TTL_MS || 8 * 60 * 60 * 1000); // 8 hours
const ADMIN_MAX_FAILURES = Number(process.env.ADMIN_MAX_FAILURES || 5);
const ADMIN_LOCKOUT_MS = Number(process.env.ADMIN_LOCKOUT_MS || 15 * 60 * 1000); // 15 minutes

const adminSessions = new Map(); // token -> { sid, issuedAt, expiresAt }
const adminFailures = new Map(); // key (ip) -> { count, lockedUntil, lastAt }

const adminFailureKey = (req) => String(req.ip || req.headers['x-forwarded-for'] || 'local');

function adminAttemptState(req) {
  const entry = adminFailures.get(adminFailureKey(req));
  if (!entry) return { locked: false, remaining: ADMIN_MAX_FAILURES };
  if (entry.lockedUntil && entry.lockedUntil > Date.now()) {
    return { locked: true, retryAfterMs: entry.lockedUntil - Date.now(), remaining: 0 };
  }
  return { locked: false, remaining: Math.max(0, ADMIN_MAX_FAILURES - entry.count) };
}

function registerAdminFailure(req) {
  const key = adminFailureKey(req);
  const entry = adminFailures.get(key) || { count: 0, lockedUntil: 0, lastAt: 0 };
  entry.count += 1;
  entry.lastAt = Date.now();
  if (entry.count >= ADMIN_MAX_FAILURES) {
    entry.lockedUntil = Date.now() + ADMIN_LOCKOUT_MS;
    entry.count = 0;
  }
  adminFailures.set(key, entry);
}

function clearAdminFailures(req) {
  adminFailures.delete(adminFailureKey(req));
}

/** Issue a fresh, expiring admin session token. */
function issueAdminToken() {
  if (!ADMIN_PASSCODE) return null;
  const sid = crypto.randomBytes(16).toString('hex');
  const issuedAt = Date.now();
  const nonce = crypto.randomBytes(12).toString('hex');
  const secret = `${ADMIN_PASSCODE}:${normalizeDigits(ADMIN_PHONE)}:${sid}`;
  const sig = crypto.createHmac('sha256', secret).update(`tale-admin-session:${issuedAt}:${nonce}`).digest('hex');
  const token = `${sid}.${issuedAt}.${sig}`;
  adminSessions.set(token, { sid, issuedAt, expiresAt: issuedAt + ADMIN_TOKEN_TTL_MS });
  return token;
}

/** A token is valid only while its session is alive and unexpired. */
function isValidAdminToken(token) {
  if (!token || !ADMIN_PASSCODE) return false;
  const entry = adminSessions.get(token);
  if (!entry) return false;
  if (entry.expiresAt <= Date.now()) {
    adminSessions.delete(token);
    return false;
  }
  return true;
}

/** Revoke every admin session (used on logout and on passcode rotation). */
function revokeAllAdminSessions() {
  const count = adminSessions.size;
  adminSessions.clear();
  return count;
}

// Expired sessions are dropped so the map cannot grow without bound.
const adminSessionTimer = setInterval(() => {
  const now = Date.now();
  for (const [token, entry] of adminSessions.entries()) {
    if (entry.expiresAt <= now) adminSessions.delete(token);
  }
  for (const [key, entry] of adminFailures.entries()) {
    if (!entry.lockedUntil && now - entry.lastAt > ADMIN_LOCKOUT_MS) adminFailures.delete(key);
  }
}, 5 * 60 * 1000);
if (typeof adminSessionTimer.unref === 'function') adminSessionTimer.unref();

setInterval(() => {
  const now = Date.now();
  for (const [id, entry] of pendingAuths.entries()) {
    if (now - entry.createdAt > 10 * 60 * 1000) {
      entry.client.disconnect().catch(() => {});
      pendingAuths.delete(id);
    }
  }
}, 60 * 1000);

function formatUser(tgUser, fallbackPhone) {
  const first = tgUser?.firstName || '';
  const last = tgUser?.lastName || '';
  const fullName = `${first} ${last}`.trim() || tgUser?.username || 'Telegram User';
  const username = tgUser?.username ? `@${tgUser.username}` : fallbackPhone;
  const phone = tgUser?.phone ? `+${tgUser.phone}` : fallbackPhone;
  return {
    id: tgUser?.id ? String(tgUser.id) : undefined,
    name: fullName,
    handle: username,
    phone,
    mode: 'telegram',
  };
}

function mapTelegramError(err) {
  const code = err?.errorMessage || err?.message || 'UNKNOWN_ERROR';
  if (code === 'PHONE_NUMBER_INVALID') return 'Please enter a valid Telegram phone number with country code.';
  if (code === 'PHONE_CODE_INVALID') return 'That login code is incorrect. Please check Telegram and try again.';
  if (code === 'PHONE_CODE_EXPIRED') return 'That login code expired. Please request a new code.';
  if (code === 'PASSWORD_HASH_INVALID') return 'Incorrect Two-Step Verification password.';
  if (code.startsWith('FLOOD_WAIT_')) {
    const secs = code.replace('FLOOD_WAIT_', '');
    return `Too many attempts. Telegram requires waiting ${secs} seconds.`;
  }
  return `Telegram error: ${code}`;
}

function requireAdmin(req, res, next) {
  const token = req.headers['x-admin-token'];
  if (!isValidAdminToken(token)) {
    return res.status(401).json({ error: 'Admin authentication required.' });
  }
  next();
}

// ---------- TDLib Login API (parallel migration endpoint; legacy auth remains intact) ----------
// The opaque login identifier is held only in an HttpOnly cookie. The browser
// never receives a reusable TDLib session key, and OTP/2FA values are never logged.
const TDLIB_LOGIN_COOKIE = 'tale_tdlib_login';
const TDLIB_SESSION_COOKIE = 'tale_tdlib_auth';
const tdlibLoginRate = new Map();
function tdlibLoginThrottle(req, res, next) {
  const ip = String(req.ip || req.socket?.remoteAddress || 'unknown');
  const now = Date.now();
  const prior = tdlibLoginRate.get(ip) || { count: 0, resetAt: now + 60_000 };
  if (now > prior.resetAt) { prior.count = 0; prior.resetAt = now + 60_000; }
  prior.count += 1;
  tdlibLoginRate.set(ip, prior);
  const limit = req.method === 'GET' ? 120 : 20;
  if (prior.count > limit) return res.status(429).json({ error: 'Too many login requests. Please wait and try again.' });
  if (tdlibLoginRate.size > 5000) {
    for (const [key, value] of tdlibLoginRate) if (now > value.resetAt) tdlibLoginRate.delete(key);
  }
  next();
}
function tdlibLoginSessionId(req) {
  const raw = String(req.headers.cookie || '');
  const part = raw.split(';').map((item) => item.trim()).find((item) => item.startsWith(`${TDLIB_LOGIN_COOKIE}=`));
  if (!part) return '';
  try { return decodeURIComponent(part.slice(TDLIB_LOGIN_COOKIE.length + 1)); } catch { return ''; }
}
function setTdlibLoginCookie(res, value) {
  res.cookie(TDLIB_LOGIN_COOKIE, value, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/api/tdlib/auth',
    maxAge: 10 * 60 * 1000,
  });
}
function clearTdlibLoginCookie(res) {
  res.clearCookie(TDLIB_LOGIN_COOKIE, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/api/tdlib/auth',
  });
}
function setTdlibSessionCookie(res, token, maxAge) {
  res.cookie(TDLIB_SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/',
    maxAge,
  });
}
function clearTdlibSessionCookie(res) {
  res.clearCookie(TDLIB_SESSION_COOKIE, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/',
  });
}
function tdlibUserPayload(user) {
  const first = user?.first_name || user?.firstName || '';
  const last = user?.last_name || user?.lastName || '';
  const username = user?.username || user?.usernames?.active_usernames?.[0] || '';
  const rawPhone = user?.phone_number || user?.phoneNumber || user?.phone || '';
  return {
    id: String(user?.id || ''),
    name: `${first} ${last}`.trim() || username || 'Telegram User',
    handle: username ? `@${username}` : (rawPhone ? `+${rawPhone}` : '@user'),
    phone: rawPhone ? (String(rawPhone).startsWith('+') ? String(rawPhone) : `+${rawPhone}`) : '',
    mode: 'telegram',
  };
}

async function issueTdlibWebSession(res, telegramUser) {
  const userPayload = tdlibUserPayload(telegramUser);
  if (!/^\d+$/.test(userPayload.id)) throw new Error('Telegram account ID is missing.');
  // Map Telegram identity to the app's own user record; never assume both IDs are interchangeable.
  const savedUser = await upsertTelegramUser(userPayload);
  const adminMatch = isAdminPhone(savedUser.phone || userPayload.phone);
  const session = tdlibSessionStore.create(userPayload.id, savedUser.id);
  setTdlibSessionCookie(res, session.token, session.expiresAt - session.createdAt);
  return {
    telegramUserId: session.telegramUserId,
    taleUserId: session.taleUserId,
    expiresAt: session.expiresAt,
    user: { ...userPayload, id: savedUser.id, isAdmin: adminMatch },
    adminToken: adminMatch ? issueAdminToken() : null,
  };
}

app.get('/api/tdlib/auth/status', tdlibLoginThrottle, (req, res) => {
  const sessionId = tdlibLoginSessionId(req);
  if (!sessionId) return res.json({ status: 'idle' });
  try { return res.json(tdlibAuthService.getStatus(sessionId)); }
  catch { clearTdlibLoginCookie(res); return res.json({ status: 'expired' }); }
});
function getTelegramFloodWaitSeconds(error) {
  const message = String(error?.message || error?.errorMessage || '');
  const match = message.match(/(?:Too Many Requests:\\s*retry after|FLOOD_WAIT_)(\\d+)/i);
  return match ? Math.max(1, Number(match[1])) : 0;
}

function formatWaitDuration(totalSeconds) {
  const seconds = Math.max(0, Number(totalSeconds) || 0);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainingSeconds = seconds % 60;
  if (hours) return `${hours}h ${minutes}m`;
  if (minutes) return `${minutes}m ${remainingSeconds}s`;
  return `${remainingSeconds}s`;
}

app.post('/api/tdlib/auth/start', tdlibLoginThrottle, async (req, res) => {
  try {
    const phoneNumber = String(req.body?.phoneNumber || '').trim();
    const started = await tdlibAuthService.start(phoneNumber);
    setTdlibLoginCookie(res, started.authSessionId);
    return res.json({ ok: true, status: started.status });
  } catch (error) {
    const retryAfter = getTelegramFloodWaitSeconds(error);
    if (retryAfter > 0) {
      res.set('Retry-After', String(retryAfter));
      return res.status(429).json({
        code: 'TELEGRAM_FLOOD_WAIT',
        retryAfter,
        error: `Telegram has temporarily limited login requests. Please wait ${formatWaitDuration(retryAfter)} before requesting another code. This limit is set by Telegram and cannot be bypassed from the website.`,
      });
    }
    return res.status(400).json({ error: error?.message || 'Could not start TDLib login.' });
  }
});
app.post('/api/tdlib/auth/code', tdlibLoginThrottle, async (req, res) => {
  const sessionId = tdlibLoginSessionId(req);
  if (!sessionId) return res.status(401).json({ error: 'TDLib login session expired. Start again.' });
  try {
    const result = await tdlibAuthService.submitCode(sessionId, req.body?.code);
    if (result?.ok && result.user?.id) {
      const session = await issueTdlibWebSession(res, result.user);
      clearTdlibLoginCookie(res);
      return res.json({ ...result, user: session.user, adminToken: session.adminToken, session });
    }
    return res.json(result);
  } catch (error) {
    return res.status(400).json({ error: error?.message || 'Could not verify Telegram code.' });
  }
});
app.post('/api/tdlib/auth/password', tdlibLoginThrottle, async (req, res) => {
  const sessionId = tdlibLoginSessionId(req);
  if (!sessionId) return res.status(401).json({ error: 'TDLib login session expired. Start again.' });
  try {
    const result = await tdlibAuthService.submitPassword(sessionId, req.body?.password);
    if (result?.ok && result.user?.id) {
      const session = await issueTdlibWebSession(res, result.user);
      clearTdlibLoginCookie(res);
      return res.json({ ...result, user: session.user, adminToken: session.adminToken, session });
    }
    return res.json(result);
  } catch (error) {
    return res.status(400).json({ error: error?.message || 'Could not verify Telegram 2FA password.' });
  }
});
app.post('/api/tdlib/auth/cancel', tdlibLoginThrottle, async (req, res) => {
  const sessionId = tdlibLoginSessionId(req);
  if (sessionId) await tdlibAuthService.cancel(sessionId).catch(() => {});
  clearTdlibLoginCookie(res);
  return res.json({ ok: true });
});
app.get('/api/tdlib/auth/session', tdlibLoginThrottle, (req, res) => {
  const token = cookieValue(req, TDLIB_SESSION_COOKIE);
  const session = tdlibSessionStore.get(token);
  if (!session) {
    if (token) clearTdlibSessionCookie(res);
    return res.json({ authenticated: false });
  }
  return res.json({ authenticated: true, userId: session.taleUserId, telegramUserId: session.telegramUserId, expiresAt: session.expiresAt });
});
app.post('/api/tdlib/auth/logout', tdlibLoginThrottle, async (req, res) => {
  const token = cookieValue(req, TDLIB_SESSION_COOKIE);
  const session = token ? tdlibSessionStore.get(token) : null;
  if (token) tdlibSessionStore.revoke(token);
  clearTdlibSessionCookie(res);
  if (session?.telegramUserId) await tdlibManager.closeUser(session.telegramUserId).catch(() => {});
  return res.json({ ok: true });
});

/**
 * Transitional API auth: accept the new TDLib browser session first, while
 * preserving the existing GramJS/demo auth path for routes not migrated yet.
 * Migrated Telegram endpoints branch on req.auth.mode and never mix sessions.
 */
function requireTelegramApiAuth(req, res, next) {
  const token = cookieValue(req, TDLIB_SESSION_COOKIE);
  const tdlibSession = tdlibSessionStore.get(token);
  if (tdlibSession?.telegramUserId) {
    req.auth = {
      userId: tdlibSession.taleUserId || tdlibSession.telegramUserId,
      telegramUserId: tdlibSession.telegramUserId,
      mode: 'tdlib',
    };
    req.tdlibClientPromise = tdlibManager.getClient(tdlibSession.telegramUserId);
    return next();
  }
  return requireUserAuth(req, res, next);
}

async function getRequestTdlibClient(req) {
  if (req.auth?.mode !== 'tdlib') throw new Error('A TDLib-authenticated session is required.');
  const record = await (req.tdlibClientPromise || tdlibManager.getClient(req.auth.telegramUserId));
  return record.client;
}

/** Accept the mapped TaleCloud identity for cloud upload routes while legacy routes migrate. */
function requireCloudUploadAuth(req, res, next) {
  const token = cookieValue(req, TDLIB_SESSION_COOKIE);
  const tdlibSession = tdlibSessionStore.get(token);
  // A valid TDLib login is the source of truth for upload authentication.
  // Older/local sessions may not yet contain taleUserId; use the Telegram
  // account id as the stable cloud owner instead of rejecting the login and
  // falling through to the legacy GramJS cookie check.
  if (tdlibSession?.telegramUserId) {
    req.auth = {
      userId: tdlibSession.taleUserId || tdlibSession.telegramUserId,
      telegramUserId: tdlibSession.telegramUserId,
      mode: 'tdlib',
    };
    req.tdlibClientPromise = tdlibManager.getClient(tdlibSession.telegramUserId);
    return next();
  }
  return requireUserAuth(req, res, next);
}

// ---------- Public Config & Auth ----------

app.get('/api/config', async (_req, res) => {
  const settings = await getSettings();
  res.json({ settings });
});

app.get('/api/auth/status', (_req, res) => {
  res.json({
    configured: Boolean(LIVE_OTP_ENABLED && API_ID > 0 && API_HASH.length > 5),
    liveOtpEnabled: LIVE_OTP_ENABLED,
    demoLoginEnabled: process.env.NODE_ENV !== 'production' && !LIVE_OTP_ENABLED,
  });
});

// Demo login endpoint used while LIVE_OTP_ENABLED=false
app.post('/api/auth/demo-login', async (req, res) => {
  if (process.env.NODE_ENV === 'production' || LIVE_OTP_ENABLED) {
    return res.status(403).json({ error: 'Demo login is disabled. Use real Telegram OTP login.' });
  }
  const phone = String(req.body?.phoneNumber || '').trim();
  const lockState = loginAttemptState(phone);
  if (lockState.locked) return loginLocked(res, lockState);
  const adminMatch = isAdminPhone(phone);

  const digits = normalizeDigits(phone);
  const userPayload = adminMatch
    ? {
        id: 'admin-owner',
        name: 'Mahadi Hassan Molla',
        handle: '@mahadi9911',
        phone: phone || '+8801876598566',
        mode: 'demo',
      }
    : {
        id: `demo-${digits || 'guest'}`,
        name: 'Mahadi Hassan Molla',
        handle: digits.endsWith('1712345678') ? '@mahadi9911' : `@user${digits.slice(-4) || '00'}`,
        phone: phone || '+8801712345678',
        mode: 'demo',
      };

  const savedRecord = await upsertTelegramUser(userPayload);
  const adminToken = adminMatch ? issueAdminToken() : null;
  saveDemoSession(res, savedRecord.id);

  await logActivity({
    userId: savedRecord.id,
    userName: savedRecord.name,
    userHandle: savedRecord.handle,
    userPhone: savedRecord.phone,
    action: 'LOGIN',
    details: adminMatch ? 'Admin signed in' : 'User signed in (Demo OTP)',
    meta: { mode: 'demo', isAdmin: adminMatch },
  });

  res.json({
    ok: true,
    user: {
      ...userPayload,
      id: savedRecord.id,
      isPro: Boolean(savedRecord.pro),
      isAdmin: adminMatch,
    },
    adminToken,
  });
});

app.post('/api/auth/send-code', async (req, res) => {
  // Throttle first: a lockout must apply whether or not Telegram is configured.
  const rawPhone = String(req.body?.phoneNumber || '').trim();
  const normalizedPhone = rawPhone.replace(/[^\d+]/g, '');

  const lockState = loginAttemptState(normalizedPhone);
  if (lockState.locked) return loginLocked(res, lockState);

  if (!isConfigured()) {
    // A refused request is still an attempt, otherwise the cap is bypassable by
    // pointing at an unconfigured deployment.
    registerLoginFailure(normalizedPhone);
    return res.status(400).json({
      code: LIVE_OTP_ENABLED ? 'NOT_CONFIGURED' : 'LIVE_OTP_DISABLED',
      error: LIVE_OTP_ENABLED
        ? 'TELEGRAM_API_ID and TELEGRAM_API_HASH are not configured in .env yet.'
        : 'Live OTP is paused for development.',
    });
  }

  if (normalizedPhone.length < 7) {
    return res.status(400).json({ error: 'Please enter a valid phone number.' });
  }

  try {
    const client = new TelegramClient(new StringSession(''), API_ID, API_HASH, {
      connectionRetries: 3,
      useWSS: false,
    });
    if (typeof client.setLogLevel === 'function') client.setLogLevel('none');
    await client.connect();

    const { phoneCodeHash, isCodeViaApp } = await client.sendCode(
      { apiId: API_ID, apiHash: API_HASH },
      normalizedPhone
    );

    const authSessionId = crypto.randomBytes(16).toString('hex');
    pendingAuths.set(authSessionId, {
      client,
      phoneNumber: normalizedPhone,
      phoneCodeHash,
      createdAt: Date.now(),
    });

    return res.json({
      authSessionId,
      isCodeViaApp,
      phoneNumber: normalizedPhone,
    });
  } catch (err) {
    return res.status(400).json({ error: mapTelegramError(err) });
  }
});

app.post('/api/auth/verify-code', async (req, res) => {
  const { authSessionId, phoneCode, code } = req.body || {};
  const entry = pendingAuths.get(authSessionId);

  if (!entry) {
    return res.status(400).json({ error: 'Login session expired. Please request a new code.' });
  }

  const lockState = loginAttemptState(entry.phoneNumber);
  if (lockState.locked) return loginLocked(res, lockState);

  const cleanCode = String(phoneCode || code || '').replace(/\s+/g, '').trim();
  if (!cleanCode) {
    return res.status(400).json({ error: 'Please enter the verification code.' });
  }

  try {
    if (!entry.client.connected) {
      await entry.client.connect();
    }

    const result = await entry.client.invoke(
      new Api.auth.SignIn({
        phoneNumber: entry.phoneNumber,
        phoneCodeHash: entry.phoneCodeHash,
        phoneCode: cleanCode,
      })
    );

    if (result instanceof Api.auth.AuthorizationSignUpRequired) {
      return res.status(400).json({ error: 'This phone number is not registered on Telegram yet.' });
    }

    const sessionString = entry.client.session.save();
    const tgUser = result?.user || (await entry.client.getMe().catch(() => null));
    const user = formatUser(tgUser, entry.phoneNumber);
    let savedRecord = { id: user.id || `tg-${Date.now()}`, pro: false, ...user };
    try {
      savedRecord = await upsertTelegramUser(user);
    } catch (dbErr) {
      console.warn('[Tale API] upsertTelegramUser fallback:', dbErr?.message);
    }
    const adminMatch = isAdminPhone(user.phone);
    const adminToken = adminMatch ? issueAdminToken() : null;

    try {
      await logActivity({
        userId: savedRecord.id,
        userName: savedRecord.name,
        userHandle: savedRecord.handle,
        userPhone: savedRecord.phone,
        action: 'LOGIN',
        details: 'User signed in via Telegram MTProto',
        meta: { mode: 'telegram', isAdmin: adminMatch },
      });
    } catch {
      // non-fatal
    }

    saveTelegramSession(req, res, sessionString, savedRecord.id);
    loginFailures.delete(loginKey(user.phone || entry.phoneNumber));
    pendingAuths.delete(authSessionId);
    entry.client.disconnect().catch(() => {});

    return res.json({
      ok: true,
      user: { ...user, id: savedRecord.id, isPro: Boolean(savedRecord.pro), isAdmin: adminMatch },
      adminToken,
    });
  } catch (err) {
    if (err?.errorMessage === 'SESSION_PASSWORD_NEEDED') {
      try {
        const pwdInfo = await entry.client.invoke(new Api.account.GetPassword());
        return res.json({
          requiresPassword: true,
          hint: pwdInfo?.hint || '',
        });
      } catch (pwdErr) {
        return res.status(400).json({ error: mapTelegramError(pwdErr) });
      }
    }

    registerLoginFailure(entry.phoneNumber);
    const state = loginAttemptState(entry.phoneNumber);
    return res.status(400).json({
      error: mapTelegramError(err),
      ...(state.locked ? { retryAfterMs: state.retryAfterMs } : { remaining: state.remaining }),
    });
  }
});

app.post('/api/auth/verify-password', async (req, res) => {
  const { authSessionId, password } = req.body || {};
  const entry = pendingAuths.get(authSessionId);

  if (!entry) {
    return res.status(400).json({ error: 'Login session expired. Please start again.' });
  }

  if (!password) {
    return res.status(400).json({ error: 'Please enter your 2FA password.' });
  }

  try {
    if (!entry.client.connected) {
      await entry.client.connect();
    }

    const passwordSrpResult = await entry.client.invoke(new Api.account.GetPassword());
    const passwordSrpCheck = await computeCheck(passwordSrpResult, password);
    const result = await entry.client.invoke(
      new Api.auth.CheckPassword({ password: passwordSrpCheck })
    );

    const sessionString = entry.client.session.save();
    const tgUser = result?.user || (await entry.client.getMe().catch(() => null));
    const user = formatUser(tgUser, entry.phoneNumber);
    let savedRecord = { id: user.id || `tg-${Date.now()}`, pro: false, ...user };
    try {
      savedRecord = await upsertTelegramUser(user);
    } catch (dbErr) {
      console.warn('[Tale API] upsertTelegramUser fallback:', dbErr?.message);
    }
    const adminMatch = isAdminPhone(user.phone);
    const adminToken = adminMatch ? issueAdminToken() : null;

    try {
      await logActivity({
        userId: savedRecord.id,
        userName: savedRecord.name,
        userHandle: savedRecord.handle,
        userPhone: savedRecord.phone,
        action: 'LOGIN',
        details: 'User signed in via Telegram MTProto (2FA)',
        meta: { mode: 'telegram-2fa', isAdmin: adminMatch },
      });
    } catch {
      // non-fatal
    }

    saveTelegramSession(req, res, sessionString, savedRecord.id);
    pendingAuths.delete(authSessionId);
    entry.client.disconnect().catch(() => {});

    return res.json({
      ok: true,
      user: { ...user, id: savedRecord.id, isPro: Boolean(savedRecord.pro), isAdmin: adminMatch },
      adminToken,
    });
  } catch (err) {
    return res.status(400).json({ error: mapTelegramError(err) });
  }
});

app.post('/api/auth/logout', (req, res) => {
  clearTelegramSession(req, res);
  res.json({ ok: true });
});

// ---------- User Activity Tracking ----------

app.post('/api/activity', requireUserAuth, async (req, res) => {
  try {
    const entry = await logActivity({
      userId: req.auth.userId,
      userName: String(req.body?.userName || 'User'),
      userHandle: String(req.body?.userHandle || '@user'),
      userPhone: String(req.body?.userPhone || ''),
      action: String(req.body?.action || 'ACTION'),
      details: String(req.body?.details || ''),
      meta: req.body?.meta || {},
    });
    res.json({ ok: true, entry });
  } catch {
    res.json({ ok: false });
  }
});

// ---------- Pro Status, Payment Submission & Redeem ----------

app.get('/api/pro/status', requireUserAuth, async (req, res) => {
  const { user, isPro, latestPaymentRequest } = await getUserProAndPaymentStatus({
    id: req.auth.userId,
  });

  res.json({
    isPro,
    isAdmin: isAdminPhone(user?.phone || ''),
    latestPaymentRequest,
  });
});

app.post('/api/pro/payment-request', requireUserAuth, async (req, res) => {
  const method = String(req.body?.method || 'bKash').trim();
  const senderNumber = String(req.body?.senderNumber || '').trim();
  const transactionId = String(req.body?.transactionId || '').trim().toUpperCase();
  const userId = req.auth.userId;
  const userName = String(req.body?.userName || 'Guest User').trim();
  const userHandle = String(req.body?.userHandle || '@user').trim();
  const userPhone = String(req.body?.userPhone || '').trim();

  if (normalizeDigits(senderNumber).length < 6) {
    return res
      .status(400)
      .json({ error: 'Please enter the phone number you sent the payment from.' });
  }

  if (transactionId.length < 4) {
    return res.status(400).json({ error: 'Please enter a valid Transaction ID (TrxID).' });
  }

  const result = await createPaymentRequest({
    method,
    senderNumber,
    transactionId,
    userId,
    userName,
    userHandle,
    userPhone,
  });

  if (result.error) {
    return res.status(400).json({ error: result.error });
  }

  await logActivity({
    userId: result.paymentRequest.userId,
    userName: result.paymentRequest.userName,
    userHandle: result.paymentRequest.userHandle,
    userPhone: result.paymentRequest.userPhone,
    action: 'PAYMENT_SUBMITTED',
    details: `Submitted ${method} payment (${result.paymentRequest.currency}${result.paymentRequest.amount}) · TrxID: ${transactionId} · From: ${senderNumber}`,
    meta: { method, senderNumber, transactionId },
  });

  res.json({
    ok: true,
    paymentRequest: result.paymentRequest,
    message:
      'Payment submitted! Our team will verify your Transaction ID and activate Tale Pro shortly.',
  });
});

app.post('/api/pro/redeem', requireUserAuth, async (req, res) => {
  const rawCode = String(req.body?.code || '').trim().toUpperCase();
  const userId = req.auth.userId;
  const handle = req.body?.handle;

  if (!rawCode) {
    return res.status(400).json({ error: 'Please enter a promo code.' });
  }

  const result = await redeemPromoCode({ code: rawCode, userId, handle });
  if (result.error) {
    return res.status(400).json({ error: result.error });
  }

  await logActivity({
    userId: String(userId || ''),
    userName: String(req.body?.userName || 'User'),
    userHandle: String(handle || '@user'),
    action: 'PROMO_REDEEMED',
    details: `Redeemed promo code ${rawCode} for Tale Pro`,
    meta: { code: rawCode },
  });

  res.json({
    ok: true,
    message: `Code "${rawCode}" redeemed! Tale Pro is now active.`,
  });
});

// ---------- Admin Panel Endpoints ----------

app.post('/api/admin/login', (req, res) => {
  const attempt = adminAttemptState(req);
  if (attempt.locked) {
    return res.status(429).json({
      error: `Too many attempts. Try again in ${Math.ceil(attempt.retryAfterMs / 60000)} minute(s).`,
      retryAfterMs: attempt.retryAfterMs,
    });
  }

  const phone = String(req.body?.phone || '').trim();
  const passcode = String(req.body?.passcode || '').trim();
  if (!ADMIN_PASSCODE || !isAdminPhone(phone) || passcode !== ADMIN_PASSCODE) {
    registerAdminFailure(req);
    const state = adminAttemptState(req);
    return res.status(401).json({
      error: 'Unauthorized admin phone or passcode.',
      remaining: state.remaining,
      ...(state.locked ? { retryAfterMs: state.retryAfterMs } : {}),
    });
  }

  clearAdminFailures(req);
  const token = issueAdminToken();
  res.json({
    ok: true,
    token,
    expiresAt: Date.now() + ADMIN_TOKEN_TTL_MS,
    ttlMs: ADMIN_TOKEN_TTL_MS,
  });
});

/** Session status — lets the panel warn before an admin is silently logged out. */
app.get('/api/admin/session', requireAdmin, (req, res) => {
  const entry = adminSessions.get(req.headers['x-admin-token']);
  res.json({
    ok: true,
    expiresAt: entry?.expiresAt || null,
    issuedAt: entry?.issuedAt || null,
    ttlMs: ADMIN_TOKEN_TTL_MS,
  });
});

/** Log out: revoke this token. */
app.post('/api/admin/logout', (req, res) => {
  const token = req.headers['x-admin-token'];
  const removed = token ? adminSessions.delete(token) : false;
  res.json({ ok: true, revoked: removed });
});

/** Security posture for the admin panel — facts, not opinions. */
app.get('/api/admin/security', requireAdmin, async (_req, res) => {
  const dbStatus = await getDbStatus();
  res.json({
    ok: true,
    admin: {
      tokenTtlMs: ADMIN_TOKEN_TTL_MS,
      activeSessions: adminSessions.size,
      maxFailures: ADMIN_MAX_FAILURES,
      lockoutMs: ADMIN_LOCKOUT_MS,
      lockedIps: [...adminFailures.values()].filter((entry) => entry.lockedUntil > Date.now()).length,
      passcodeConfigured: Boolean(ADMIN_PASSCODE),
      phoneConfigured: Boolean(normalizeDigits(ADMIN_PHONE)),
    },
    storage: {
      mode: dbStatus.mode,
      configured: Boolean(dbStatus.configured),
    },
    // Configuration gaps that matter in production.
    warnings: [
      ...(ADMIN_PASSCODE ? [] : ['ADMIN_PASSCODE is not set — the admin panel is disabled.']),
      ...(String(ADMIN_PASSCODE).length > 0 && String(ADMIN_PASSCODE).length < 8
        ? ['ADMIN_PASSCODE is shorter than 8 characters.'] : []),
      ...(dbStatus.mode === 'supabase' ? [] : ['Running on the local JSON store, not Supabase.']),
      ...(process.env.LIVE_OTP_ENABLED === 'true' ? [] : ['LIVE_OTP_ENABLED is off — login uses demo mode.']),
    ],
  });
});

app.get('/api/admin/overview', requireAdmin, async (_req, res) => {
  const overview = await getAdminOverview();
  res.json(overview);
});

app.post('/api/admin/db/sync', requireAdmin, async (_req, res) => {
  const result = await syncLocalToSupabase();
  if (!result.ok) {
    return res.status(400).json({ error: result.error });
  }
  res.json(result);
});

app.post('/api/admin/db/connect', requireAdmin, async (req, res) => {
  const result = await connectSupabase(req.body?.url, req.body?.key);
  if (!result.ok) {
    return res.status(400).json({ error: result.error });
  }
  res.json(result);
});

app.post('/api/admin/payments/:id/approve', requireAdmin, async (req, res) => {
  const result = await approvePaymentRequest(req.params.id);
  if (!result) return res.status(404).json({ error: 'Payment request not found.' });

  await logActivity({
    userId: result.payment.userId,
    userName: result.payment.userName,
    userHandle: result.payment.userHandle,
    userPhone: result.payment.userPhone,
    action: 'PAYMENT_APPROVED',
    details: `Admin approved ${result.payment.method} TrxID ${result.payment.transactionId} & activated Pro`,
  });

  res.json({
    ok: true,
    paymentRequests: result.paymentRequests,
    users: result.users,
  });
});

app.post('/api/admin/payments/:id/reject', requireAdmin, async (req, res) => {
  const result = await rejectPaymentRequest(req.params.id);
  if (!result) return res.status(404).json({ error: 'Payment request not found.' });

  await logActivity({
    userId: result.payment.userId,
    userName: result.payment.userName,
    userHandle: result.payment.userHandle,
    userPhone: result.payment.userPhone,
    action: 'PAYMENT_REJECTED',
    details: `Admin rejected TrxID ${result.payment.transactionId}`,
  });

  res.json({ ok: true, paymentRequests: result.paymentRequests });
});

app.patch('/api/admin/settings', requireAdmin, async (req, res) => {
  const settings = await saveSettings(req.body || {});
  res.json({ ok: true, settings });
});

app.post('/api/admin/codes', requireAdmin, async (req, res) => {
  const result = await createPromoCode({
    code: req.body?.code,
    label: req.body?.label,
    maxUses: req.body?.maxUses,
  });
  if (result.error) return res.status(400).json({ error: result.error });
  res.json({ ok: true, ...result });
});

app.patch('/api/admin/codes/:code', requireAdmin, async (req, res) => {
  const promoCodes = await togglePromoCode(req.params.code, req.body?.active);
  if (!promoCodes) return res.status(404).json({ error: 'Code not found.' });
  res.json({ ok: true, promoCodes });
});

app.delete('/api/admin/codes/:code', requireAdmin, async (req, res) => {
  const promoCodes = await deletePromoCode(req.params.code);
  res.json({ ok: true, promoCodes });
});

app.post('/api/admin/users', requireAdmin, async (req, res) => {
  const name = String(req.body?.name || '').trim() || 'Telegram User';
  const handle = String(req.body?.handle || '').trim();
  const phone = String(req.body?.phone || '').trim();
  const pro = Boolean(req.body?.pro ?? true);

  if (!handle && !phone) {
    return res.status(400).json({ error: 'Provide a @username or phone number.' });
  }

  const normalizedHandle = handle
    ? handle.startsWith('@')
      ? handle
      : `@${handle}`
    : phone;

  const users = await addManualProUser({
    name,
    handle: normalizedHandle,
    phone,
    pro,
  });

  res.json({ ok: true, users });
});

app.patch('/api/admin/users/:id/pro', requireAdmin, async (req, res) => {
  const result = await setUserPro(req.params.id, req.body?.pro);
  if (!result) return res.status(404).json({ error: 'User not found.' });

  await logActivity({
    userId: result.user.id,
    userName: result.user.name,
    userHandle: result.user.handle,
    userPhone: result.user.phone,
    action: result.user.pro ? 'PRO_GRANTED' : 'PRO_REVOKED',
    details: result.user.pro ? 'Admin granted Pro access' : 'Admin revoked Pro access',
  });

  res.json({ ok: true, ...result });
});

// ---------- Telegram profile, cloud sync and bulk download ----------
app.get('/api/telegram/profile', requireTelegramApiAuth, async (req, res) => {
  try {
    if (req.auth.mode === 'tdlib') {
      const client = await getRequestTdlibClient(req);
      const profile = await tdlibTelegramService.getMe(client);
      return res.json({
        name: [profile.firstName, profile.lastName].filter(Boolean).join(' ') || 'Telegram User',
        username: profile.username ? `@${profile.username}` : '',
        photoDataUrl: '',
        id: profile.id,
        phoneNumber: profile.phoneNumber || '',
      });
    }
    const sessionString = req.auth.sessionString || '';
    if (!sessionString || !hasTelegramApiKeys()) return res.status(404).json({ error: 'Telegram profile is unavailable in demo mode.' });
    const profile = await withTelegramClient(sessionString, async (client) => {
      const me = await client.getMe();
      const photo = await client.downloadProfilePhoto(me, { isBig: true }).catch(() => null);
      const bytes = photo ? Buffer.from(photo) : null;
      return {
        name: [me.firstName, me.lastName].filter(Boolean).join(' ') || 'Telegram User',
        username: me.username ? `@${me.username}` : '',
        photoDataUrl: bytes?.length ? `data:image/jpeg;base64,${bytes.toString('base64')}` : '',
      };
    });
    return res.json(profile || {});
  } catch (error) {
    return res.status(502).json({ error: `Telegram profile could not be loaded: ${error?.message || 'Unknown error'}` });
  }
});

app.post('/api/cloud/sync', requireTelegramApiAuth, async (req, res) => {
  const sessionString = req.auth.sessionString || '';
  if (req.auth.mode !== 'tdlib' && (!sessionString || !hasTelegramApiKeys())) return res.status(409).json({ error: 'A live Telegram login and API configuration are required for Telegram sync.' });
  try {
    if (req.auth.mode === 'tdlib') {
      const client = await getRequestTdlibClient(req);
      const data = await listUserCloudData(req.auth.userId);
      const folders = data.folders.filter((folder) => folder.tgChatId);
      const known = [...data.files, ...data.trashedFiles, ...data.vaultFiles];
      const keys = new Set(known.filter((file) => file.tgMessageId).map((file) => `${String(file.tgChatId || '')}:${Number(file.tgMessageId)}`));
      let added = 0, scanned = 0, skipped = 0; const failures = [];
      for (const folder of folders) {
        try {
          let offsetId = 0;
          for (let page = 0; page < 500; page += 1) {
            const batch = await tdlibTelegramService.listMessages(client, folder.tgChatId, { limit: 100, fromMessageId: offsetId });
            const messages = batch.messages || []; if (!messages.length) break;
            for (const item of messages) {
              if (!item.media) continue; scanned += 1;
              const key = `${String(folder.tgChatId)}:${Number(item.id)}`;
              if (keys.has(key)) { skipped += 1; continue; }
              const raw = await tdlibTelegramService.getRawMessage(client, folder.tgChatId, item.id);
              if (raw.sending_state) continue; // still uploading
              const content = raw.content || {};
              const media = content.document || content.video || content.audio || content.animation || content.voice_note || content.video_note || null;
              const photo = content.photo || null;
              const name = media?.file_name || `telegram-${item.media.kind || 'file'}-${item.id}${photo ? '.jpg' : ''}`;
              const mime = media?.mime_type || (photo ? 'image/jpeg' : inferMimeFromFilename(name));
              const size = Number(media?.document?.size || media?.video?.size || media?.audio?.size || media?.animation?.size || media?.voice?.size || media?.video?.size || photo?.sizes?.at?.(-1)?.photo?.size || 0);
              const caption = String(content.caption?.text || '');
              const stale = known.filter((file) => file.tgMessageId && file.tgMessageId % 1048576 !== 0
                && String(file.tgChatId || folder.tgChatId) === String(folder.tgChatId)
                && (media
                  ? file.name === media.file_name && (!file.size || !size || file.size === size)
                  : caption === file.name || caption.endsWith(`] ${file.name}`)));
              if (stale.length) {
                // Ambiguous matches are left alone rather than imported twice.
                if (stale.length === 1) {
                  await updateCloudFile(stale[0].id, { tgChatId: String(folder.tgChatId), tgMessageId: Number(item.id) });
                  stale[0].tgMessageId = Number(item.id);
                }
                keys.add(key); skipped += 1; continue;
              }
              await createCloudFile({ userId: req.auth.userId, folderId: folder.id, name, size, mime, category: classifyServerCategory(mime, name), target: 'cloud', storageMode: 'telegram', localPath: null, tgChatId: String(folder.tgChatId), tgMessageId: Number(item.id), createdAt: raw.date ? Number(raw.date) * 1000 : Date.now() });
              keys.add(key); added += 1;
            }
            const next = Number(batch.nextOffsetId || 0); if (!next || next === offsetId || !batch.hasMore) break; offsetId = next;
          }
        } catch (error) { failures.push(`${folder.name}: ${error?.message || 'TDLib sync failed'}`); }
      }
      return res.json({ ok: true, added, scanned, skipped, recovered: 0, failedFolders: failures, mode: 'tdlib' });
    }
    const data = await listUserCloudData(req.auth.userId);
    const folderByChat = new Map(data.folders.filter((folder) => folder.tgChatId).map((folder) => [String(folder.tgChatId), folder]));
    const known = [...data.files, ...data.trashedFiles, ...data.vaultFiles];
    for (const file of data.vaultFiles) {
      if (file.tgChatId && !folderByChat.has(String(file.tgChatId))) folderByChat.set(String(file.tgChatId), { id: null, name: 'Tale Private Vault', target: 'vault', tgChatId: String(file.tgChatId), tgAccessHash: null });
    }
    for (const file of known) {
      if (file.tgChatId && !folderByChat.has(String(file.tgChatId))) folderByChat.set(String(file.tgChatId), { id: file.folderId || null, name: 'Telegram files', tgChatId: String(file.tgChatId), tgAccessHash: null });
    }
    const folders = [...folderByChat.values()];
    const folderChatById = new Map(data.folders.map((folder) => [String(folder.id), String(folder.tgChatId || '')]));
    const knownKeys = new Set(known.filter((f) => f.tgMessageId).map((f) => `${String(f.tgChatId || folderChatById.get(String(f.folderId)) || '')}:${Number(f.tgMessageId)}`));
    let added = 0, scanned = 0, skipped = 0, recovered = 0;
    const failures = [];
    await withTelegramClient(sessionString, async (client) => {
      for (const folder of folders) {
        try {
          const peer = await resolveTelegramPeer(client, folder.tgChatId, folder.tgAccessHash);
          let offsetId = 0;
          for (let page = 0; page < 500; page += 1) {
            const messages = await client.getMessages(peer, { limit: 100, ...(offsetId ? { offsetId } : {}) });
            if (!messages?.length) break;
            for (const message of messages) {
            if (!message?.id || !message.media) continue;
            const document = message.media?.document || message.document || null;
            const photo = message.media?.photo || null;
            if (!document && !photo) continue;
            scanned += 1;
            const key = `${String(folder.tgChatId)}:${Number(message.id)}`;
            if (knownKeys.has(key)) {
              skipped += 1;
              const existing = known.find((item) => `${String(item.tgChatId || folderChatById.get(String(item.folderId)) || '')}:${Number(item.tgMessageId)}` === key && !item.trashed);
              const cachedPath = existing?.localPath ? path.join(UPLOADS_DIR, path.basename(existing.localPath)) : '';
              const existingMime = existing?.mime && existing.mime !== 'application/octet-stream'
                ? existing.mime
                : inferMimeFromFilename(existing?.name || '');
              const existingIsVideo = existing?.category === 'videos' || existingMime.startsWith('video/');
              if (existing && !existingIsVideo && (!cachedPath || !fs.existsSync(cachedPath))) {
                try {
                  const mediaBuffer = await client.downloadMedia(message, {});
                  if (mediaBuffer) {
                    const recoveredName = `${Date.now()}-sync-${crypto.randomBytes(4).toString('hex')}-${path.basename(existing.name).replace(/[^\w.() -]/g, '_')}`;
                    fs.writeFileSync(path.join(UPLOADS_DIR, recoveredName), Buffer.from(mediaBuffer));
                    await updateCloudFile(existing.id, { localPath: recoveredName, storageMode: 'telegram' });
                    recovered += 1;
                  }
                } catch (recoverError) {
                  failures.push(`${existing.name}: missing local copy could not be restored (${recoverError?.message || 'download failed'})`);
                }
              }
              continue;
            }
            const attrs = document?.attributes || [];
            const filenameAttr = attrs.find((a) => a?.fileName)?.fileName;
            const caption = String(message.message || '').trim();
            const captionName = caption.match(/(?:\]|^|\s)([^\[\]\n]+\.[a-z0-9]{2,8})\s*$/i)?.[1]?.trim();
            const name = filenameAttr || captionName || (photo ? `telegram-photo-${folder.tgChatId}-${message.id}.jpg` : `telegram-file-${folder.tgChatId}-${message.id}`);
            const rawMime = document?.mimeType || (photo ? 'image/jpeg' : 'application/octet-stream');
  const mime = (!rawMime || rawMime === 'application/octet-stream') && name ? inferMimeFromFilename(name) : rawMime;
            const category = classifyServerCategory(mime, name);
            const size = Number(document?.size || photo?.sizes?.at?.(-1)?.size || 0);
            const dateValue = message.date instanceof Date ? message.date.getTime() : Number(message.date || 0) * 1000;
            await createCloudFile({
              userId: req.auth.userId, folderId: folder.id, name, size, mime, category,
              target: folder.target || 'cloud', storageMode: 'telegram', localPath: null,
              tgChatId: String(folder.tgChatId), tgMessageId: Number(message.id),
              createdAt: dateValue || Date.now(),
            });
              knownKeys.add(key); added += 1;
            }
            const nextOffset = Math.min(...messages.map((message) => Number(message?.id || Infinity)));
            if (!Number.isFinite(nextOffset) || nextOffset <= 0 || nextOffset === offsetId || messages.length < 100) break;
            offsetId = nextOffset;
          }
        } catch (error) {
          failures.push(`${folder.name}: ${error?.message || 'Telegram read failed'}`);
        }
      }
    });
    res.json({ ok: true, added, scanned, skipped, recovered, failedFolders: failures });
  } catch (error) {
    res.status(502).json({ error: `Telegram sync failed: ${error?.message || 'Unknown error'}` });
  }
});

app.post('/api/cloud/files/bulk-download', requireTelegramApiAuth, async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? [...new Set(req.body.ids.map(String))].slice(0, 500) : [];
  if (!ids.length) return res.status(400).json({ error: 'Select at least one file.' });
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'talecloud-zip-'));
  const zipPath = path.join(tempDir, 'talecloud-selected-files.zip');
  try {
    const files = [];
    let skippedE2E = 0;
    for (let i = 0; i < ids.length; i += 1) {
      const file = await getCloudFileById(ids[i]);
      if (!file || String(file.userId) !== String(req.auth.userId)) continue;
      // SECURITY (Step 7 + Step 21): vault files need an unlocked vault, and
      // e2e files cannot be added to the ZIP at all — their bytes are a TCE2
      // container only the browser can open. The client filters them out too;
      // this is the server-side backstop so a handcrafted request cannot pull
      // raw ciphertext (or locked vault files) into a bundle.
      if (file.target === 'vault') {
        const payload = verifyVaultToken(vaultTokenFrom(req), {
          userId: req.auth.userId,
          secretKey: VAULT_SECRET_KEY(),
        });
        if (!payload) {
          return res.status(403).json({ error: 'Vault is locked.', code: 'VAULT_LOCKED', requiresUnlock: true });
        }
        if (file.e2e) {
          skippedE2E += 1;
          continue;
        }
      }
      let sourcePath = file.localPath ? path.join(UPLOADS_DIR, path.basename(file.localPath)) : '';
      if (!sourcePath || !fs.existsSync(sourcePath)) {
        const chatId = file.tgChatId || (file.folderId ? (await getCloudFolderById(file.folderId))?.tgChatId : null);
        const messageId = file.tgMessageId;
        if (!messageId || !chatId) {
          throw new Error(`File unavailable: ${file.name}. Its Telegram message reference is missing.`);
        }
        let buffer;
        if (req.auth.mode === 'tdlib' && req.auth.telegramUserId) {
          const record = await tdlibManager.getClient(req.auth.telegramUserId);
          const downloaded = await tdlibTelegramService.downloadMessageMedia(record.client, chatId, messageId, { priority: 32 });
          buffer = await fs.promises.readFile(downloaded.path);
          await tdlibTelegramService.deleteDownloadedFile(record.client, downloaded.file?.id).catch((cleanupError) => console.warn('[Tale API] TDLib bulk-download cache cleanup failed:', cleanupError?.message || cleanupError));
        } else {
          if (!req.auth.sessionString || !hasTelegramApiKeys()) throw new Error('Telegram session is unavailable.');
          buffer = await withTelegramClient(req.auth.sessionString, async (client) => {
          const folder = file.folderId ? await getCloudFolderById(file.folderId) : null;
          const peer = await resolveTelegramPeer(client, chatId, folder?.tgAccessHash || null);
          const messages = await client.getMessages(peer, { ids: [Number(messageId)] });
          const message = messages?.[0];
          if (!message) throw new Error(`Telegram message not found for ${file.name}.`);
          return await client.downloadMedia(message, {});
          });
        }
        if (!buffer) throw new Error(`Telegram could not download ${file.name}.`);
        const recoveredName = `${Date.now()}-${i}-${path.basename(file.name).replace(/[^\w.() -]/g, '_')}`;
        sourcePath = path.join(tempDir, recoveredName);
        fs.writeFileSync(sourcePath, Buffer.from(buffer));
      }
      const safeName = `${String(i + 1).padStart(3, '0')}-${path.basename(file.name).replace(/[^\w.() -]/g, '_') || 'file'}`;
      const copyPath = path.join(tempDir, safeName);
      fs.copyFileSync(sourcePath, copyPath);
      files.push(copyPath);
    }
    if (!files.length) {
      if (skippedE2E > 0) {
        return res.status(400).json({
          error: 'End-to-end encrypted files cannot be downloaded as a ZIP — open them individually to decrypt.',
          code: 'E2E_FILES_IN_BULK',
          skippedE2E,
        });
      }
      return res.status(404).json({ error: 'No selected files could be found.' });
    }
    if (process.platform === 'win32') {
      const quote = (value) => `'${value.replace(/'/g, "''")}'`;
      const command = `Compress-Archive -LiteralPath @(${files.map(quote).join(',')}) -DestinationPath ${quote(zipPath)} -Force`;
      await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { timeout: 10 * 60 * 1000, maxBuffer: 10 * 1024 * 1024 });
    } else {
      await execFileAsync('zip', ['-q', '-j', zipPath, ...files], { timeout: 10 * 60 * 1000, maxBuffer: 10 * 1024 * 1024 });
    }
    res.download(zipPath, 'talecloud-selected-files.zip', () => fs.rm(tempDir, { recursive: true, force: true }, () => {}));
  } catch (error) {
    fs.rm(tempDir, { recursive: true, force: true }, () => {});
    res.status(500).json({ error: error?.message || 'Could not create ZIP download.' });
  }
});

// ---------- Cloud Folders & Files (Telegram Private Folders + Supabase) ----------

const decorateFileForClient = (f) => ({
  ...f,
  previewUrl:
    f.category === 'images' || f.category === 'videos'
      ? `/api/cloud/files/${encodeURIComponent(f.id)}/media`
      : null,
  downloadUrl: `/api/cloud/files/${encodeURIComponent(f.id)}/download`,
});

/**
 * Step 6 gallery feed. Splits media into photos and videos, groups by month and
 * by folder, and attaches thumbnail URLs. Videos get duration when Telegram
 * supplied one; originals are never altered.
 */
app.get('/api/cloud/gallery', requireUserAuth, async (req, res) => {
  const data = await listUserCloudData(req.auth.userId);
  const type = String(req.query.type || 'all').toLowerCase(); // all | photos | videos
  const search = String(req.query.q || '').trim().toLowerCase();
  const folderFilter = req.query.folderId ? String(req.query.folderId) : null;

  const folderName = new Map((data.folders || []).map((f) => [f.id, f.name]));

  const decorate = (file) => {
    const mime = file.mime && file.mime !== 'application/octet-stream' ? file.mime : inferMimeFromFilename(file.name);
    const isImage = file.category === 'images';
    const isVideo = file.category === 'videos';
    return {
      id: file.id,
      name: file.name,
      size: file.size,
      mime,
      category: file.category,
      folderId: file.folderId || null,
      folderName: file.folderId ? folderName.get(file.folderId) || 'Folder' : 'Cloud',
      createdAt: file.createdAt,
      duration: file.duration || null,
      width: file.width || null,
      height: file.height || null,
      starred: Boolean(file.starred),
      // Grid tiles use the thumbnail; the fullscreen viewer uses previewUrl.
      thumbnailUrl: isImage ? `/api/cloud/files/${encodeURIComponent(file.id)}/thumbnail` : null,
      previewUrl: isImage || isVideo ? `/api/cloud/files/${encodeURIComponent(file.id)}/media` : null,
      downloadUrl: `/api/cloud/files/${encodeURIComponent(file.id)}/download`,
    };
  };

  let media = (data.files || []).filter((f) => f.category === 'images' || f.category === 'videos');
  if (type === 'photos') media = media.filter((f) => f.category === 'images');
  if (type === 'videos') media = media.filter((f) => f.category === 'videos');
  if (folderFilter) media = media.filter((f) => (f.folderId || null) === folderFilter);
  if (search) media = media.filter((f) => String(f.name).toLowerCase().includes(search));

  media.sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
  const items = media.map(decorate);

  // Group by "December 2026" for the month browser.
  const byMonth = new Map();
  for (const item of items) {
    const date = new Date(Number(item.createdAt) || Date.now());
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    if (!byMonth.has(key)) {
      byMonth.set(key, {
        key,
        label: date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
        year: date.getFullYear(),
        month: date.getMonth() + 1,
        count: 0,
        items: [],
      });
    }
    const bucket = byMonth.get(key);
    bucket.count += 1;
    bucket.items.push(item);
  }

  // Folder-wise browsing.
  const byFolder = new Map();
  for (const item of items) {
    const key = item.folderId || '__root__';
    if (!byFolder.has(key)) {
      byFolder.set(key, { folderId: item.folderId, folderName: item.folderName, count: 0 });
    }
    byFolder.get(key).count += 1;
  }

  res.json({
    ok: true,
    counts: {
      photos: (data.files || []).filter((f) => f.category === 'images').length,
      videos: (data.files || []).filter((f) => f.category === 'videos').length,
      total: items.length,
    },
    items,
    months: Array.from(byMonth.values()),
    folders: Array.from(byFolder.values()).sort((a, b) => b.count - a.count),
    thumbnails: thumbnailCacheStats(THUMBNAILS_DIR),
  });
});

// ---------------------------------------------------------------- Vault (Step 7)
//
// SECURITY MODEL
// The PIN is verified on the server against a scrypt hash. Unlocking returns a
// short-lived signed token that every vault route requires. Vault files are never
// included in /api/cloud/data, so a locked vault leaks nothing — not even names.

const VAULT_TOKEN_HEADER = 'x-vault-token';
/**
 * The key that signs vault tokens.
 *
 * A hardcoded fallback is a loaded gun: anyone who reads this repository could
 * mint a valid vault token for any user and read their private files. So in
 * production the process refuses to serve vault traffic without a real key; in
 * development a constant fallback keeps local runs frictionless and predictable.
 *
 * `isProduction` is read at call time, not at module load, so tests and the
 * dev server can flip NODE_ENV without a restart.
 */
const DEV_VAULT_SECRET = 'tale-vault-dev-only-secret-change-me';
const VAULT_SECRET_KEY = () => {
  if (SESSION_ENCRYPTION_KEY) return SESSION_ENCRYPTION_KEY;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('SESSION_ENCRYPTION_KEY must be set in production: it signs vault tokens.');
  }
  return DEV_VAULT_SECRET;
};

/** True when vault tokens can be signed safely on this deployment. */
const vaultSecretReady = () => Boolean(SESSION_ENCRYPTION_KEY) || process.env.NODE_ENV !== 'production';

/**
 * Refuse a vault request when the deployment cannot sign tokens safely.
 *
 * This is a configuration error, not a crash: 503 with a message an operator can
 * act on, rather than a 500 that looks like a code defect.
 */
function requireVaultSecret(res) {
  if (vaultSecretReady()) return false;
  res.status(503).json({
    error: 'The private vault is disabled until SESSION_ENCRYPTION_KEY is configured on the server.',
    code: 'VAULT_SECRET_MISSING',
  });
  return true;
}

function vaultTokenFrom(req) {
  const value = req.headers[VAULT_TOKEN_HEADER] || req.headers[VAULT_TOKEN_HEADER.toUpperCase()] || '';
  return String(Array.isArray(value) ? value[0] : value).trim();
}

/** Gate for every vault data route. Fails closed. */
function requireVaultUnlock(req, res, next) {
  // The central gate for every vault data route, so the configuration check
  // belongs here and nowhere else.
  if (requireVaultSecret(res)) return undefined;
  const token = vaultTokenFrom(req);
  const payload = verifyVaultToken(token, { userId: req.auth.userId, secretKey: VAULT_SECRET_KEY() });
  if (!payload) {
    return res.status(403).json({
      error: 'Vault is locked.',
      code: 'VAULT_LOCKED',
      requiresUnlock: true,
    });
  }
  req.vault = payload;
  next();
}

/** Public shape of the vault — deliberately excludes salt/hash/keyMaterial. */
const publicVault = (record) => (record ? {
  exists: true,
  kind: record.kind,
  hint: record.hint || null,
  // True when this vault holds client-wrapped keys (Telefy-style E2E). Only a
  // boolean — the wraps themselves are handed out solely after PIN/recovery
  // verification, never from /status.
  e2e: Boolean(record.keyMaterial),
  createdAt: record.createdAt || null,
  updatedAt: record.updatedAt || null,
  lastUnlockedAt: record.lastUnlockedAt || null,
} : { exists: false });

app.get('/api/vault/status', requireUserAuth, async (req, res) => {
  const userId = req.auth.userId;
  const record = await getVaultRecord(userId);
  const throttle = attemptState(userId);
  res.json({
    ok: true,
    ...publicVault(record),
    locked: /**
     * A locked flag tells the UI whether to show the unlock screen. We do not
     * hand out a token here — only /api/vault/unlock does that.
     */ Boolean(record),
    throttle,
  });
});

app.post('/api/vault/setup', requireUserAuth, async (req, res) => {
  // Fail before persisting a vault record if production cannot sign its token.
  // Otherwise setup could save a PIN hash and then fail while minting the token.
  if (requireVaultSecret(res)) return;
  const userId = req.auth.userId;
  const kind = String(req.body?.kind || 'pin').toLowerCase() === 'password' ? 'password' : 'pin';
  const secret = String(req.body?.secret || '');
  const hint = req.body?.hint ? String(req.body.hint).slice(0, 120) : null;
  if (secret.length > 256) return res.status(400).json({ error: 'PIN or password must be 256 characters or fewer.', code: 'VAULT_SECRET_TOO_LONG' });

  const existing = await getVaultRecord(userId);
  if (existing) {
    return res.status(409).json({ error: 'A vault already exists. Unlock it to change the code.', code: 'VAULT_EXISTS' });
  }

  if (kind === 'pin') {
    if (!/^\d{6,}$/.test(secret)) {
      return res.status(400).json({ error: 'PIN must be at least 6 digits.' });
    }
  } else if (secret.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  }

  // Telefy-style E2E (optional): the browser sends the wrapped master keys
  // (PIN wrap + recovery wrap) and the raw recovery key for server-side
  // scrypt hashing. Omitted entirely → a legacy vault that behaves exactly as
  // before this update. Present but malformed → reject now rather than store
  // material that could never unlock.
  let keyMaterial = null;
  if (req.body?.keyMaterial !== undefined) {
    keyMaterial = buildKeyMaterial({
      pinWrap: req.body.keyMaterial?.pinWrap,
      recoveryWrap: req.body.keyMaterial?.recoveryWrap,
      recoveryKey: req.body.keyMaterial?.recoveryKey,
    });
    if (!keyMaterial) {
      return res.status(400).json({ error: 'Invalid end-to-end encryption material.', code: 'E2E_KEY_MATERIAL_INVALID' });
    }
  }

  const { algo, salt, hash } = hashSecret(secret);
  const record = await upsertVaultRecord({ userId, kind, algo, salt, hash, hint, keyMaterial });

  await logActivity({
    userId,
    userName: req.auth.name || 'Tale user',
    userHandle: req.auth.handle || '',
    userPhone: req.auth.phone || '',
    action: 'VAULT_CREATED',
    details: `Private Vault created (${kind})`,
    meta: { kind },
  });

  const { token, expiresAt } = issueVaultToken({ userId, secretKey: VAULT_SECRET_KEY() });
  res.status(201).json({ ok: true, ...publicVault(record), token, expiresAt });
});

app.post('/api/vault/unlock', requireUserAuth, async (req, res) => {
  if (requireVaultSecret(res)) return;
  const userId = req.auth.userId;
  const secret = String(req.body?.secret || '');
  if (secret.length > 256) return res.status(400).json({ error: 'PIN or password must be 256 characters or fewer.', code: 'VAULT_SECRET_TOO_LONG' });

  const throttle = attemptState(userId);
  if (throttle.locked) {
    return res.status(429).json({
      error: `Too many attempts. Try again in ${Math.ceil(throttle.retryAfterMs / 60000)} minute(s).`,
      code: 'VAULT_LOCKED_OUT',
      retryAfterMs: throttle.retryAfterMs,
    });
  }

  const record = await getVaultRecord(userId);
  if (!record) {
    return res.status(404).json({ error: 'No vault exists yet.', code: 'VAULT_NOT_FOUND' });
  }

  if (!verifySecret(secret, record)) {
    const state = registerFailure(userId);
    await logActivity({
      userId,
      userName: req.auth.name || 'Tale user',
      userHandle: req.auth.handle || '',
      userPhone: req.auth.phone || '',
      action: 'VAULT_UNLOCK_FAILED',
      details: state.locked ? 'Vault unlock failed — locked out' : 'Vault unlock failed (wrong code)',
      meta: { remaining: state.remaining, locked: state.locked },
    });
    return res.status(401).json({
      error: state.locked ? 'Too many failed attempts. Vault locked for 5 minutes.' : 'Incorrect PIN or password.',
      code: state.locked ? 'VAULT_LOCKED_OUT' : 'VAULT_WRONG_SECRET',
      remaining: state.remaining,
      retryAfterMs: state.retryAfterMs,
    });
  }

  clearFailures(userId);
  await touchVaultUnlocked(userId);

  await logActivity({
    userId,
    userName: req.auth.name || 'Tale user',
    userHandle: req.auth.handle || '',
    userPhone: req.auth.phone || '',
    action: 'VAULT_UNLOCKED',
    details: 'Vault unlocked',
    meta: { kind: record.kind },
  });

  const { token, expiresAt } = issueVaultToken({ userId, secretKey: VAULT_SECRET_KEY() });
  // E2E vaults: hand back only the PIN wrap so the browser (which still has
  // the typed secret in hand) can derive the KEK and unwrap the master key
  // locally. The recovery wrap is never sent here — it is only exchanged
  // against a verified recovery key in /api/vault/recover.
  res.json({
    ok: true,
    token,
    expiresAt,
    ttlMs: VAULT_TOKEN_TTL_MS,
    ...(record.keyMaterial ? { crypto: { pinWrap: record.keyMaterial.pinWrap } } : {}),
    ...publicVault(record),
  });
});

/**
 * Telefy-style E2E upgrade for a vault created before this update (or one set
 * up without key material). Requires the current PIN/password — the caller is
 * unlocked, but the secret is not retained client-side, so it is re-entered
 * here and verified exactly like an unlock (including throttling).
 */
app.post('/api/vault/enable-e2e', requireUserAuth, async (req, res) => {
  if (requireVaultSecret(res)) return;
  const userId = req.auth.userId;
  const secret = String(req.body?.secret || '');
  if (secret.length > 256) return res.status(400).json({ error: 'PIN or password must be 256 characters or fewer.', code: 'VAULT_SECRET_TOO_LONG' });

  const throttle = attemptState(userId);
  if (throttle.locked) {
    return res.status(429).json({
      error: `Too many attempts. Try again in ${Math.ceil(throttle.retryAfterMs / 60000)} minute(s).`,
      code: 'VAULT_LOCKED_OUT',
      retryAfterMs: throttle.retryAfterMs,
    });
  }

  const record = await getVaultRecord(userId);
  if (!record) return res.status(404).json({ error: 'No vault exists yet.', code: 'VAULT_NOT_FOUND' });
  if (record.keyMaterial) {
    return res.status(409).json({ error: 'End-to-end encryption is already enabled.', code: 'E2E_ALREADY_ENABLED' });
  }
  if (!verifySecret(secret, record)) {
    const state = registerFailure(userId);
    return res.status(401).json({
      error: state.locked ? 'Too many failed attempts. Vault locked for 5 minutes.' : 'Incorrect PIN or password.',
      code: state.locked ? 'VAULT_LOCKED_OUT' : 'VAULT_WRONG_SECRET',
      remaining: state.remaining,
      retryAfterMs: state.retryAfterMs,
    });
  }

  const keyMaterial = buildKeyMaterial({
    pinWrap: req.body?.keyMaterial?.pinWrap,
    recoveryWrap: req.body?.keyMaterial?.recoveryWrap,
    recoveryKey: req.body?.keyMaterial?.recoveryKey,
  });
  if (!keyMaterial) {
    return res.status(400).json({ error: 'Invalid end-to-end encryption material.', code: 'E2E_KEY_MATERIAL_INVALID' });
  }

  clearFailures(userId);
  const updated = await upsertVaultRecord({
    userId,
    kind: record.kind,
    algo: record.algo,
    salt: record.salt,
    hash: record.hash,
    hint: record.hint,
    keyMaterial,
  });
  await logActivity({
    userId,
    userName: req.auth.name || 'Tale user',
    userHandle: req.auth.handle || '',
    userPhone: req.auth.phone || '',
    action: 'VAULT_E2E_ENABLED',
    details: 'End-to-end encryption enabled for the vault',
    meta: {},
  });
  res.json({ ok: true, ...publicVault(updated) });
});

/**
 * Step 1/2 of the forgotten-PIN recovery (Telefy-style recovery key).
 * Verifies the 32-character recovery key against its scrypt hash — subject to
 * the same per-user throttle as PIN unlock — then returns:
 *   - a short-lived 'reset' token (usable ONLY for /reset-secret), and
 *   - the recovery wrap, so the browser can unwrap the master key locally and
 *     re-wrap it under the new PIN it is about to choose.
 * The PIN wrap and PIN hash never leave the server here.
 */
app.post('/api/vault/recover', requireUserAuth, async (req, res) => {
  if (requireVaultSecret(res)) return;
  const userId = req.auth.userId;
  const normalized = normalizeRecoveryKey(req.body?.recoveryKey);
  if (!normalized) {
    return res.status(400).json({ error: 'Recovery key must be 32 characters.', code: 'RECOVERY_KEY_INVALID' });
  }

  const throttle = attemptState(userId);
  if (throttle.locked) {
    return res.status(429).json({
      error: `Too many attempts. Try again in ${Math.ceil(throttle.retryAfterMs / 60000)} minute(s).`,
      code: 'VAULT_LOCKED_OUT',
      retryAfterMs: throttle.retryAfterMs,
    });
  }

  const record = await getVaultRecord(userId);
  if (!record) return res.status(404).json({ error: 'No vault exists yet.', code: 'VAULT_NOT_FOUND' });
  if (!record.keyMaterial?.recovery) {
    // Legacy vault without a recovery key: say so plainly so the UI can offer
    // the owner the only remaining option (recreate the vault).
    return res.status(400).json({ error: 'This vault has no recovery key yet.', code: 'RECOVERY_NOT_SET' });
  }

  if (!verifySecret(normalized, record.keyMaterial.recovery)) {
    const state = registerFailure(userId);
    await logActivity({
      userId,
      userName: req.auth.name || 'Tale user',
      userHandle: req.auth.handle || '',
      userPhone: req.auth.phone || '',
      action: 'VAULT_RECOVERY_FAILED',
      details: state.locked ? 'Recovery key failed — locked out' : 'Recovery key failed (wrong key)',
      meta: { remaining: state.remaining, locked: state.locked },
    });
    return res.status(401).json({
      error: state.locked ? 'Too many failed attempts. Try again in 5 minutes.' : 'Incorrect recovery key.',
      code: state.locked ? 'VAULT_LOCKED_OUT' : 'RECOVERY_WRONG_KEY',
      remaining: state.remaining,
      retryAfterMs: state.retryAfterMs,
    });
  }

  clearFailures(userId);
  // 10 minutes: long enough to type a new PIN twice, short enough that a
  // leaked reset token is quickly worthless.
  const { token: resetToken, expiresAt } = issueVaultToken({
    userId,
    secretKey: VAULT_SECRET_KEY(),
    ttlMs: 10 * 60 * 1000,
    scope: 'reset',
  });
  await logActivity({
    userId,
    userName: req.auth.name || 'Tale user',
    userHandle: req.auth.handle || '',
    userPhone: req.auth.phone || '',
    action: 'VAULT_RECOVERY_VERIFIED',
    details: 'Recovery key verified — PIN reset authorised',
    meta: {},
  });
  res.json({
    ok: true,
    resetToken,
    resetExpiresAt: expiresAt,
    crypto: { recoveryWrap: record.keyMaterial.recoveryWrap },
    kind: record.kind,
  });
});

/**
 * Step 2/2 of recovery: exchange the 'reset' token for a new PIN/password.
 * The browser re-wraps the master key (which it just unwrapped with the
 * recovery key) under the new secret and sends the new PIN wrap along; the
 * server swaps the scrypt hash + PIN wrap and mints a normal unlock token.
 * The recovery key and its wrap stay untouched — the same key still works.
 */
app.post('/api/vault/reset-secret', requireUserAuth, async (req, res) => {
  if (requireVaultSecret(res)) return;
  const userId = req.auth.userId;

  const payload = verifyVaultToken(String(req.body?.resetToken || ''), {
    userId,
    secretKey: VAULT_SECRET_KEY(),
    scope: 'reset',
  });
  if (!payload) {
    return res.status(403).json({ error: 'Recovery session expired. Verify the recovery key again.', code: 'RECOVERY_TOKEN_INVALID' });
  }

  const record = await getVaultRecord(userId);
  if (!record) return res.status(404).json({ error: 'No vault exists yet.', code: 'VAULT_NOT_FOUND' });

  const kind = String(req.body?.kind || record.kind).toLowerCase() === 'password' ? 'password' : 'pin';
  const secret = String(req.body?.secret || '');
  if (secret.length > 256) return res.status(400).json({ error: 'PIN or password must be 256 characters or fewer.', code: 'VAULT_SECRET_TOO_LONG' });
  if (kind === 'pin') {
    if (!/^\d{6,}$/.test(secret)) return res.status(400).json({ error: 'PIN must be at least 6 digits.' });
  } else if (secret.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  }

  const newPinWrap = sanitizeWrapRecord(req.body?.crypto?.pinWrap, { label: 'pin' });
  if (!record.keyMaterial) {
    // Recovery is only defined for E2E vaults; a legacy vault has no wrap to
    // replace. Kept as an explicit error instead of a mysterious 500.
    return res.status(400).json({ error: 'This vault has no recovery key yet.', code: 'RECOVERY_NOT_SET' });
  }
  if (!newPinWrap) {
    return res.status(400).json({ error: 'Invalid encrypted key wrap for the new PIN.', code: 'E2E_KEY_MATERIAL_INVALID' });
  }

  const { algo, salt, hash } = hashSecret(secret);
  const updated = await upsertVaultRecord({
    userId,
    kind,
    algo,
    salt,
    hash,
    hint: record.hint,
    keyMaterial: { ...record.keyMaterial, pinWrap: newPinWrap },
  });

  clearFailures(userId);
  await logActivity({
    userId,
    userName: req.auth.name || 'Tale user',
    userHandle: req.auth.handle || '',
    userPhone: req.auth.phone || '',
    action: 'VAULT_SECRET_RESET',
    details: 'Vault PIN/password reset via recovery key',
    meta: { kind },
  });
  const { token, expiresAt } = issueVaultToken({ userId, secretKey: VAULT_SECRET_KEY() });
  res.json({
    ok: true,
    token,
    expiresAt,
    ttlMs: VAULT_TOKEN_TTL_MS,
    crypto: { pinWrap: updated.keyMaterial.pinWrap },
    ...publicVault(updated),
  });
});

app.post('/api/vault/lock', requireUserAuth, async (req, res) => {
  // Tokens are stateless; locking is the client dropping its token. We still
  // record it and verify the caller actually had a vault session.
  if (requireVaultSecret(res)) return;
  let hadToken = false;
  try { hadToken = Boolean(verifyVaultToken(vaultTokenFrom(req), { userId: req.auth.userId, secretKey: VAULT_SECRET_KEY() })); } catch { hadToken = false; }
  await logActivity({
    userId: req.auth.userId,
    userName: req.auth.name || 'Tale user',
    userHandle: req.auth.handle || '',
    userPhone: req.auth.phone || '',
    action: 'VAULT_LOCKED',
    details: hadToken ? 'Vault locked by user' : 'Vault lock requested while already locked',
    meta: {},
  });
  res.json({ ok: true, locked: true });
});

/** Vault files — never included in /api/cloud/data. Requires a valid token. */
app.get('/api/vault/files', requireUserAuth, requireVaultUnlock, async (req, res) => {
  const data = await listUserCloudData(req.auth.userId);
  res.json({
    ok: true,
    files: data.vaultFiles.map((f) => decorateFileForClient(f)),
    expiresAt: req.vault.exp,
  });
});

app.get('/api/cloud/data', requireTelegramApiAuth, async (req, res) => {
  const data = await listUserCloudData(req.auth.userId);
  res.json({
    folders: data.folders,
    files: data.files.map((f) => decorateFileForClient(f)),
    trashedFiles: data.trashedFiles.map((f) => decorateFileForClient(f)),
    // SECURITY (Step 7): vault file metadata is NOT part of this payload.
    // It requires GET /api/vault/files with a valid vault token, so a locked
    // vault leaks nothing — not even filenames.
    vaultFiles: [],
    vaultCount: data.vaultFiles.length,
    pendingUploads: data.pendingUploads || [],
  });
});

app.post('/api/cloud/folders', requireTelegramApiAuth, async (req, res) => {
  const userId = req.auth.userId;
  const name = String(req.body?.name || '').trim();
  const color = String(req.body?.color || 'blue').trim();
  const linked = Boolean(req.body?.linked);
  const parentId = req.body?.parentId ? String(req.body.parentId) : null;
  const sessionString = req.auth.sessionString || '';

  if (!name) {
    return res.status(400).json({ error: 'Folder name is required.' });
  }
  if (name.length > 60) {
    return res.status(400).json({ error: 'Folder name must be 60 characters or fewer.' });
  }
  if (parentId) {
    const parent = await getOwnedFolder(parentId, userId);
    if (!parent) return res.status(404).json({ error: 'Parent folder not found.' });
  }

  let tgChatId = null;
  let tgAccessHash = null;
  let telegramCreated = false;

  // If signed in with real Telegram session, create a private Telegram group!
  if (!linked && req.auth.mode === 'tdlib') {
    try {
      const client = await getRequestTdlibClient(req);
      const tgResult = await tdlibTelegramService.createPrivateFolderChat(client, name);
      tgChatId = tgResult.tgChatId;
      tgAccessHash = null;
      telegramCreated = true;
    } catch (err) {
      // A Telegram supergroup is an optional destination, not a prerequisite
      // for creating the TaleCloud folder. Keep the folder usable: TDLib uploads
      // can still go to Saved Messages until a Telegram chat is linked later.
      console.warn('[TDLib create folder chat; keeping TaleCloud folder local]', err?.message || err);
      tgChatId = null;
      tgAccessHash = null;
      telegramCreated = false;
    }
  } else if (sessionString && hasTelegramApiKeys() && !linked) {
    try {
      const tgResult = await withTelegramClient(sessionString, async (client) => createPrivateTelegramGroup(client, name));
      if (tgResult?.tgChatId) { tgChatId = tgResult.tgChatId; tgAccessHash = tgResult.tgAccessHash; telegramCreated = true; }
    } catch (err) { console.warn('[Telegram CreateChannel fallback]', err?.message || err); }
  }

  try {
    const folder = await createCloudFolder({
      id: req.body?.id,
      userId,
      name,
      color,
      linked,
      parentId,
      tgChatId,
      tgAccessHash,
    });

    res.json({ ok: true, folder, telegramCreated });
  } catch (err) {
    console.error('[Tale API] Folder creation failed:', err?.message || err);
    res.status(500).json({
      error: 'Folder could not be saved. Please check the server log and Supabase configuration.',
      details: err?.message || 'Unknown folder storage error.',
    });
  }
});

app.delete('/api/cloud/folders/:id', requireTelegramApiAuth, async (req, res) => {
  try {
    const deleted = await deleteCloudFolder(req.params.id, req.auth.userId);
    if (!deleted) return res.status(404).json({ error: 'Folder not found.' });
    // Telegram channel and its files are intentionally retained. Files are moved to root.
    res.json({ ok: true, folder: deleted, filesPreserved: true });
  } catch (err) {
    console.error('[Tale API] Folder delete failed:', err?.message || err);
    res.status(500).json({ error: err?.message || 'Folder could not be deleted.' });
  }
});

// ---------- Folder rename / recolour / move (nested folders) ----------

app.patch('/api/cloud/folders/:id', requireTelegramApiAuth, async (req, res) => {
  const userId = req.auth.userId;
  const folderId = String(req.params.id || '');
  const folder = await getOwnedFolder(folderId, userId);
  if (!folder) return res.status(404).json({ error: 'Folder not found.' });

  const patch = {};

  if ('name' in (req.body || {})) {
    const name = String(req.body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Folder name cannot be empty.' });
    if (name.length > 60) return res.status(400).json({ error: 'Folder name must be 60 characters or fewer.' });
    const siblings = (await listUserCloudData(userId)).folders;
    const duplicate = siblings.some(
      (item) =>
        item.id !== folderId &&
        String(item.parentId || '') === String(folder.parentId || '') &&
        item.name.trim().toLowerCase() === name.toLowerCase()
    );
    if (duplicate) return res.status(409).json({ error: 'A folder with that name already exists here.' });
    patch.name = name;
  }

  if ('color' in (req.body || {})) {
    const color = String(req.body.color || '').trim();
    if (!/^#[0-9a-f]{6}$/i.test(color)) {
      return res.status(400).json({ error: 'Folder colour must be a hex value such as #3b82f6.' });
    }
    patch.color = color;
  }

  if ('parentId' in (req.body || {})) {
    const rawParent = req.body.parentId;
    const nextParentId = rawParent === null || rawParent === '' ? null : String(rawParent);
    if (nextParentId === folderId) {
      return res.status(400).json({ error: 'A folder cannot be moved inside itself.' });
    }
    if (nextParentId) {
      const parent = await getOwnedFolder(nextParentId, userId);
      if (!parent) return res.status(404).json({ error: 'Destination folder not found.' });
      const ownFolders = (await listUserCloudData(userId)).folders;
      if (folderIsDescendant(ownFolders, nextParentId, folderId)) {
        return res.status(400).json({ error: 'A folder cannot be moved inside one of its own sub-folders.' });
      }
      const duplicate = ownFolders.some(
        (item) =>
          item.id !== folderId &&
          String(item.parentId || '') === nextParentId &&
          item.name.trim().toLowerCase() === (patch.name || folder.name).trim().toLowerCase()
      );
      if (duplicate) return res.status(409).json({ error: 'A folder with that name already exists in the destination.' });
    }
    patch.parentId = nextParentId;
  }

  if (!Object.keys(patch).length) {
    return res.status(400).json({ error: 'Nothing to update. Send name, color or parentId.' });
  }

  const updated = await updateCloudFolder(folderId, userId, patch);
  if (!updated) return res.status(404).json({ error: 'Folder not found.' });
  res.json({ ok: true, folder: updated });
});

// Circular-move pre-check endpoint, useful for the UI to disable invalid targets.
app.get('/api/cloud/folders/:id/move-targets', requireTelegramApiAuth, async (req, res) => {
  const userId = req.auth.userId;
  const folder = await getOwnedFolder(req.params.id, userId);
  if (!folder) return res.status(404).json({ error: 'Folder not found.' });
  const { folders } = await listUserCloudData(userId);
  const targets = folders
    .filter((item) => item.id !== folder.id && !folderIsDescendant(folders, item.id, folder.id))
    .map((item) => ({ id: item.id, name: item.name, parentId: item.parentId || null, color: item.color }));
  res.json({ ok: true, currentParentId: folder.parentId || null, targets });
});

const activeUploadProgress = new Map();

/**
 * True when the file on disk starts with the TCE2 container magic.
 * Used to verify a client's `e2e` claim before anything is persisted.
 */
function startsWithTCE2(filePath) {
  try {
    const fd = fs.openSync(filePath, 'r');
    try {
      const buf = Buffer.alloc(4);
      const read = fs.readSync(fd, buf, 0, 4, 0);
      return read === 4 && buf.toString('ascii') === 'TCE2';
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

app.get('/api/cloud/upload-progress/:uploadId', requireCloudUploadAuth, (req, res) => {
  const key = `${req.auth.userId}:${req.params.uploadId}`;
  const progress = activeUploadProgress.get(key);
  if (!progress) return res.json({ progress: 0, status: 'Preparing upload' });
  res.json(progress);
});

// Shared Telegram delivery + metadata persistence pipeline.
// Used by both the single-shot upload route and the resumable chunked upload route
// so that file metadata, folder promotion and Telegram behaviour stay identical.
async function deliverUploads({
  userId,
  sessionString,
  tdlibClient = null,
  telegramUserId = null,
  uploadedFiles,
  folder,
  folderId,
  target,
  progressKey,
  // Step 16: which remote destinations the user asked for. Defaults to a mirror
  // of every configured provider.
  storageTarget = 'auto',
  // Step 21 (Telefy-style E2E): true when the client encrypted the bytes
  // before upload. Only honoured for vault targets — see the check below.
  e2e = false,
}) {
  const hasVideo = uploadedFiles.some((file) =>
    classifyServerCategory(file.mimetype, file.originalname) === 'videos'
  );
  if (hasVideo && !(tdlibClient || (sessionString && hasTelegramApiKeys()))) {
    throw new Error('ভিডিও Telegram-এ পাঠাতে Telegram session এবং API configuration প্রয়োজন। ভিডিও Railway-এ স্থায়ীভাবে রাখা হবে না।');
  }

  // E2E is a vault-only concept and must describe bytes that really are a
  // TCE2 container. Rejecting a mislabelled upload here — before Telegram,
  // before persistence — is far cheaper than serving undecryptable garbage
  // later. Cloud targets ignore the flag: an "encrypted" cloud file would be
  // unreadable by gallery/shares with no benefit.
  const e2eUpload = target === 'vault' && e2e === true;
  if (e2eUpload) {
    for (const file of uploadedFiles) {
      if (file.path && !startsWithTCE2(file.path)) {
        for (const f of uploadedFiles) fs.unlink(f.path, () => {});
        const err = new Error('Upload marked as end-to-end encrypted but the bytes are not a TaleCloud encrypted file.');
        err.code = 'E2E_BYTES_INVALID'; // callers map this to 400, not 500
        throw err;
      }
    }
  }

  let effectiveFolder = folder;
  let effectiveFolderId = folderId;
  let createdFolder = null;

  // Upload all files over one Telegram connection when live session exists
  const telegramResults = new Map();
  if (tdlibClient) {
    try {
      // Telegram user IDs and TDLib chat IDs are different identifier
      // domains. Resolve Saved Messages through TDLib instead of assuming the
      // numeric user ID is a valid chat ID (which produces CHAT_NOT_FOUND).
      const destination = await tdlibTelegramService.resolveUploadDestination(
        tdlibClient,
        folder?.tgChatId || null
      );
      const destinationChatId = Number(destination.chatId);
      if (!Number.isSafeInteger(destinationChatId) || destinationChatId === 0) {
        throw new Error('TDLib destination chat ID is unavailable or invalid.');
      }
      if (destination.fallbackToSavedMessages) {
        console.warn('[Tale API] Folder Telegram chat is unavailable; uploading to Saved Messages without changing folder metadata.');
      }
      for (const file of uploadedFiles) {
        const category = classifyServerCategory(file.mimetype, file.originalname);
        const caption = target === 'vault'
          ? `[Tale Private Vault] ${file.originalname}`
          : folder?.name ? `[${folder.name}] ${file.originalname}` : file.originalname;
        const sentMsg = await tdlibTelegramService.sendLocalFile(tdlibClient, destinationChatId, file.path, {
          name: file.originalname, caption,
          kind: category === 'videos' ? 'video' : category === 'images' ? 'photo' : 'document',
        });
        if (sentMsg?.id) {
          telegramResults.set(file.filename, { tgChatId: String(destinationChatId), tgMessageId: Number(sentMsg.id) });
        }
        if (progressKey) activeUploadProgress.set(progressKey, { progress: 95, status: 'Sending to Telegram' });
      }
    } catch (err) {
      const detail = String(err?.message || 'অজানা সমস্যা');
      console.error('[Tale API] TDLib file delivery failed:', detail);
      if (/InputFile is not specified/i.test(detail)) {
        const wrapped = new Error('TDLib ফাইলটি পড়তে পারেনি। Upload-এর assembled local file path যাচাই করুন।');
        wrapped.code = 'TDLIB_INPUT_FILE_MISSING';
        wrapped.cause = err;
        if (hasVideo) throw new Error(`Telegram ভিডিও আপলোড ব্যর্থ: ${wrapped.message}`);
        throw wrapped;
      }
      if (/Chat not found/i.test(detail)) {
        const wrapped = new Error('Telegram destination chat পাওয়া যায়নি। Saved Messages বা নির্বাচিত Folder-এর Telegram chat link পুনরায় resolve করতে হবে।');
        wrapped.code = 'TDLIB_CHAT_NOT_FOUND';
        wrapped.cause = err;
        if (hasVideo) throw new Error(`Telegram ভিডিও আপলোড ব্যর্থ: ${wrapped.message}`);
        throw wrapped;
      }
      if (hasVideo) throw new Error(`Telegram ভিডিও আপলোড ব্যর্থ: ${detail}`);
      throw err;
    }
  } else if (sessionString && hasTelegramApiKeys()) {
    try {
      await withTelegramClient(sessionString, async (client) => {
        // Ensure a private Telegram folder exists even if user uploaded from Home/root without choosing one
        if (!folder) {
          if (target === 'cloud') {
            const existingData = await listUserCloudData(userId);
            const existingDefault =
              existingData.folders.find((f) => f.tgChatId) ||
              existingData.folders.find((f) => f.name === 'Tale Cloud');
            if (existingDefault?.tgChatId) {
              folder = existingDefault;
              folderId = existingDefault.id;
            } else {
              const tgGroup = await createPrivateTelegramGroup(client, 'Tale Cloud');
              if (tgGroup?.tgChatId) {
                folder = await createCloudFolder({
                  userId,
                  name: 'Tale Cloud',
                  color: '#3B82F6',
                  linked: false,
                  tgChatId: tgGroup.tgChatId,
                  tgAccessHash: tgGroup.tgAccessHash,
                });
                folderId = folder.id;
                createdFolder = folder;
              }
            }
          } else if (target === 'vault') {
            const tgVaultGroup = await createPrivateTelegramGroup(client, 'Tale Private Vault').catch(() => null);
            if (tgVaultGroup?.tgChatId) {
              folder = {
                id: null,
                name: 'Tale Private Vault',
                tgChatId: tgVaultGroup.tgChatId,
                tgAccessHash: tgVaultGroup.tgAccessHash,
              };
            }
          }
        } else if (!folder.tgChatId && !folder.linked) {
          // Folder was created in demo/offline mode earlier; promote it to a real Telegram private folder!
          const tgGroup = await createPrivateTelegramGroup(client, folder.name).catch(() => null);
          if (tgGroup?.tgChatId) {
            folder.tgChatId = tgGroup.tgChatId;
            folder.tgAccessHash = tgGroup.tgAccessHash;
            await updateCloudFolder(folder.id, userId, { tgChatId: folder.tgChatId, tgAccessHash: folder.tgAccessHash, linked: true });
          }
        }

        const destination = folder?.tgChatId
          ? await resolveTelegramPeer(client, folder.tgChatId, folder.tgAccessHash)
          : 'me';

        for (const file of uploadedFiles) {
          const category = classifyServerCategory(file.mimetype, file.originalname);
          const sentMsg = await client.sendFile(destination, {
            file: file.path,
            caption:
              target === 'vault'
                ? `[Tale Private Vault] ${file.originalname}`
                : folder?.name
                  ? `[${folder.name}] ${file.originalname}`
                  : file.originalname,
            forceDocument: category !== 'images' && category !== 'videos',
            // GramJS progressCallback reports a 0..1 fraction (not uploaded/total bytes).
            // Four workers upload independent Telegram parts concurrently; GramJS
            // documents values above 16 as unstable, so keep this conservative.
            workers: Math.min(8, Math.max(1, Number(process.env.TELEGRAM_UPLOAD_WORKERS) || 4)),
            progressCallback: (fraction) => {
              if (!progressKey || !Number.isFinite(Number(fraction))) return;
              const ratio = Math.max(0, Math.min(1, Number(fraction)));
              const percent = Math.min(99, 50 + Math.floor(ratio * 49));
              activeUploadProgress.set(progressKey, { progress: percent, status: 'Sending to Telegram' });
            },
          });

          if (sentMsg?.id) {
            telegramResults.set(file.filename, {
              tgChatId: folder?.tgChatId || 'me',
              tgMessageId: Number(sentMsg.id),
            });
          }
        }
      });
    } catch (err) {
      if (hasVideo) throw new Error(`Telegram ভিডিও আপলোড ব্যর্থ: ${err?.message || 'অজানা সমস্যা'}`);
      console.warn('[Telegram sendFile fallback to local]', err?.message || err);
    }
  }

  // Videos are Telegram-only: never fall back to a permanent Railway copy or
  // a second remote provider.
  const requestedStorage = hasVideo
    ? 'telegram'
    : (['auto', 'telegram', 'supabase'].includes(String(storageTarget || '')) ? String(storageTarget) : 'auto');
  const uploadProviders = providersForUpload(requestedStorage);
  if (hasVideo && uploadedFiles.some((file) => !telegramResults.has(file.filename))) {
    throw new Error('Telegram ভিডিও গ্রহণ নিশ্চিত করেনি; কোনো ফাইল রেকর্ড করা হয়নি। আবার চেষ্টা করুন।');
  }
  if (!uploadProviders.length) {
    // Nothing remote available: the local copy on disk is the only copy. That is
    // allowed (demo mode, no Telegram keys) but must be visible in the record.
    console.warn('[Tale API] No remote storage provider is configured; keeping the local copy only.');
  }

  const createdRecords = [];
  try {
    for (const file of uploadedFiles) {
      const category = classifyServerCategory(file.mimetype, file.originalname);
      const tgMeta = telegramResults.get(file.filename);
      // Some clients send a generic octet-stream for known extensions; infer the
      // real type from the file name so previews and the details panel are correct.
      const resolvedMime =
        !file.mimetype || file.mimetype === 'application/octet-stream'
          ? inferMimeFromFilename(file.originalname)
          : file.mimetype;
      // Step 13: record the digest of the bytes we actually stored, so integrity
      // can be re-checked at any time afterwards without re-uploading.
      let storedSha256 = file.sha256 || null;
      // Telegram-only videos are not retained in local/object storage. Hashing
      // the entire assembled video again AFTER Telegram has accepted it adds a
      // second full disk read to the user's save time without protecting a
      // retained copy. Chunk uploads already validate each supplied chunk hash.
      if (!storedSha256 && file.path && category !== 'videos') {
        try {
          storedSha256 = hashAssembledFile(file.path);
        } catch {
          storedSha256 = null;
        }
      }

      let saved = await createCloudFile({
        userId,
        folderId: target === 'cloud' ? effectiveFolderId : null,
        name: file.originalname,
        size: file.size,
        mime: resolvedMime,
        category,
        target,
        storageMode: tgMeta ? 'telegram' : 'local',
        // Video originals are never retained on the Railway volume.
        localPath: category === 'videos' ? null : file.filename,
        tgChatId: tgMeta?.tgChatId || null,
        tgMessageId: tgMeta?.tgMessageId || null,
        sha256: storedSha256,
        e2e: e2eUpload,
      });

      // Step 16: the second destination. The object key embeds the file id, so
      // this has to happen after the record exists. A failure here does not undo
      // the upload: the file is already saved, and the error is recorded so the
      // UI can offer a repair instead of pretending the mirror worked.
      if (uploadProviders.includes(PROVIDER_SUPABASE) && saved?.id) {
        if (progressKey) activeUploadProgress.set(progressKey, { progress: 99, status: 'Mirroring to Supabase' });
        try {
          const mirror = await writeFileToProviders({
            providers: [PROVIDER_SUPABASE],
            file: { id: saved.id, userId, name: file.originalname, mime: resolvedMime },
            handlers: { localFilePath: file.path },
          });
          const success = mirror.outcomes.find((o) => o.ok);
          if (success?.ref) {
            saved = (await updateCloudFile(saved.id, {
              supabaseKey: success.ref.key,
              supabaseBucket: success.ref.bucket,
              mirroredAt: Date.now(),
              mirrorError: null,
            })) || saved;
          } else {
            const failure = mirror.failed[0];
            saved = (await updateCloudFile(saved.id, {
              mirrorError: failure?.error || 'Supabase mirror failed.',
            })) || saved;
            console.warn('[Tale API] Supabase mirror failed:', failure?.code || '', failure?.error);
          }
        } catch (err) {
          saved = (await updateCloudFile(saved.id, {
            mirrorError: err?.message || 'Supabase mirror failed.',
          })) || saved;
          console.warn('[Tale API] Supabase mirror threw:', err?.message || err);
        }
      }

      createdRecords.push(decorateFileForClient(saved));
    }
  } catch (err) {
    for (const file of uploadedFiles) {
      if (classifyServerCategory(file.mimetype, file.originalname) === 'videos') fs.rmSync(file.path, { force: true });
    }
    console.error('[Tale API] Upload metadata persistence failed:', err?.message || err);
    if (progressKey) activeUploadProgress.set(progressKey, { progress: 0, status: 'Failed' });
    throw err;
  }

  if (progressKey) {
    activeUploadProgress.set(progressKey, { progress: 100, status: 'Completed' });
    setTimeout(() => activeUploadProgress.delete(progressKey), 60_000);
  }
  return { createdFolder, createdRecords, effectiveFolder, effectiveFolderId };
}

app.post('/api/cloud/upload', requireCloudUploadAuth, upload.array('files', 1), async (req, res) => {
  const uploadedFiles = req.files || [];
  if (uploadedFiles.length === 0) {
    return res.status(400).json({ error: 'No files provided.' });
  }

  const userId = req.auth.userId;
  const uploadId = String(req.body?.uploadId || '').trim();
  const progressKey = uploadId ? `${userId}:${uploadId}` : null;
  if (progressKey) activeUploadProgress.set(progressKey, { progress: 50, status: 'Saving to Telegram' });
  const folderId = String(req.body?.folderId || '').trim() || null;
  const target = String(req.body?.target || 'cloud').trim();

  const vaultBlock = guardVaultWrite(req, target);
  if (vaultBlock) return res.status(vaultBlock.status).json(vaultBlock.body);
  const sessionString = req.auth.sessionString || '';

  const folder = folderId ? await getCloudFolderById(folderId) : null;
  if (folderId && (!folder || String(folder.userId) !== String(userId))) {
    for (const f of uploadedFiles) fs.unlink(f.path, () => {});
    if (progressKey) activeUploadProgress.set(progressKey, { progress: 0, status: 'Failed' });
    return res.status(404).json({ error: 'Folder not found.' });
  }

  let result;
  try {
    result = await deliverUploads({
      userId, sessionString,
      tdlibClient: req.auth.mode === 'tdlib' ? await getRequestTdlibClient(req) : null,
      telegramUserId: req.auth.telegramUserId || null,
      uploadedFiles, folder, folderId, target, progressKey,
      storageTarget: req.body?.storageTarget,
      // Step 21: multer text fields arrive as strings; accept either form.
      e2e: req.body?.e2e === true || req.body?.e2e === 'true',
    });
  } catch (err) {
    if (progressKey) activeUploadProgress.set(progressKey, { progress: 0, status: 'Failed' });
    if (err?.code === 'E2E_BYTES_INVALID') {
      // The client claimed encryption but sent plaintext — a client bug or a
      // tampered request, not a server fault.
      return res.status(400).json({ error: err.message, code: err.code });
    }
    console.error('[Tale API] Upload metadata persistence failed:', err?.message || err);
    return res.status(500).json({
      error: err?.message || 'File was uploaded but its cloud record could not be saved.',
      uploadedToTelegram: false,
    });
  }

  for (const file of uploadedFiles) {
    if (classifyServerCategory(file.mimetype, file.originalname) === 'videos') fs.rmSync(file.path, { force: true });
  }
  if (progressKey) {
    activeUploadProgress.set(progressKey, { progress: 100, status: 'Completed' });
    setTimeout(() => activeUploadProgress.delete(progressKey), 60_000);
  }
  res.json({
    ok: true,
    files: result.createdRecords,
    createdFolder: result.createdFolder,
    uploadedToTelegram: result.createdRecords.some((f) => f.storageMode === 'telegram'),
  });
});

// ---------- Resumable chunked uploads (8 MB chunks) ----------
// POST /api/cloud/uploads                 -> start or resume an upload session
// PUT  /api/cloud/uploads/:id/chunks/:i   -> send one raw chunk (validated)
// GET  /api/cloud/uploads/:id             -> session status + received chunks
// POST /api/cloud/uploads/:id/complete    -> assemble, deliver to Telegram, persist
// DELETE /api/cloud/uploads/:id           -> cancel + cleanup

const rawChunkBody = express.raw({
  type: () => true,
  limit: DEFAULT_CHUNK_SIZE + 1024 * 1024, // one chunk + protocol headroom
});

const CHUNK_MAX_TOTAL_BYTES = 2 * 1024 * 1024 * 1024;

async function validateUploadDestination(userId, folderId, target) {
  if (target !== 'cloud' && target !== 'vault') {
    return { error: 'Upload target must be "cloud" or "vault".' };
  }
  if (target === 'cloud' && folderId) {
    const folder = await getOwnedFolder(folderId, userId);
    if (!folder) return { error: 'Folder not found.' };
  }
  return { error: null };
}


/**
 * SECURITY (Step 7): uploading INTO the vault requires an unlocked vault.
 * Without this, a locked vault could be filled with new files by anyone holding
 * the user's session cookie.
 */
function guardVaultWrite(req, target) {
  if (String(target || 'cloud') !== 'vault') return null;
  if (!vaultSecretReady()) {
    return {
      status: 503,
      body: { error: 'The private vault is disabled until SESSION_ENCRYPTION_KEY is configured.', code: 'VAULT_SECRET_MISSING' },
    };
  }
  const payload = verifyVaultToken(vaultTokenFrom(req), {
    userId: req.auth.userId,
    secretKey: VAULT_SECRET_KEY(),
  });
  if (!payload) return { status: 403, body: { error: 'Vault is locked.', code: 'VAULT_LOCKED', requiresUnlock: true } };
  return null;
}

app.post('/api/cloud/uploads', requireCloudUploadAuth, async (req, res) => {
  const userId = req.auth.userId;
  const fileName = String(req.body?.fileName || '').trim();
  const totalSize = Number(req.body?.totalSize || 0);
  const chunkSize = Number(req.body?.chunkSize || DEFAULT_CHUNK_SIZE);
  const folderId = req.body?.folderId ? String(req.body.folderId) : null;
  const target = String(req.body?.target || 'cloud');
  const requestedId = req.body?.uploadId ? String(req.body.uploadId) : '';
  // Step 2: optional but strongly encouraged whole-file digest, checked after
  // assembly. Accept only a well-formed SHA-256 so it cannot be abused.
  const rawSha = String(req.body?.sha256 || '').trim().toLowerCase();
  const clientSha256 = /^[a-f0-9]{64}$/.test(rawSha) ? rawSha : null;

  if (!fileName) return res.status(400).json({ error: 'fileName is required.' });
  if (!Number.isFinite(totalSize) || totalSize <= 0) {
    return res.status(400).json({ error: 'totalSize must be a positive number of bytes.' });
  }
  if (totalSize > CHUNK_MAX_TOTAL_BYTES) {
    return res.status(413).json({ error: 'Files larger than 2 GB cannot be uploaded to Telegram.' });
  }
  if (!Number.isFinite(chunkSize) || chunkSize < 256 * 1024 || chunkSize > 32 * 1024 * 1024) {
    return res.status(400).json({ error: 'chunkSize must be between 256 KB and 32 MB.' });
  }
  const vaultBlock = guardVaultWrite(req, target);
  if (vaultBlock) return res.status(vaultBlock.status).json(vaultBlock.body);
  const destination = await validateUploadDestination(userId, folderId, target);
  if (destination.error) return res.status(400).json({ error: destination.error });

  const totalChunks = Math.ceil(totalSize / chunkSize);
  let uploadId = requestedId;

  if (uploadId) {
    const existing = await getChunkUpload(uploadId, userId);
    if (!existing) return res.status(404).json({ error: 'Upload session not found for this user.' });
    if (Number(existing.totalSize) !== totalSize || existing.fileName !== sanitizeFileName(fileName)) {
      return res.status(409).json({ error: 'Upload session does not match this file. Start a new upload.' });
    }
    const onDisk = listReceivedChunks(CHUNK_UPLOADS_DIR, uploadId, totalChunks);
    const merged = [...new Set([...(existing.receivedChunks || []), ...onDisk])].sort((a, b) => a - b);
    const saved = await saveChunkUpload({
      ...existing,
      receivedChunks: merged,
      folderId,
      target,
      totalChunks,
      chunkSize,
      status: 'active',
      clientSha256: existing.clientSha256 || clientSha256,
    });
    return res.json({
      ok: true,
      resumed: true,
      uploadId,
      chunkSize,
      totalChunks,
      receivedChunks: saved.receivedChunks,
      uploadedBytes: saved.receivedChunks.length * chunkSize > totalSize ? totalSize : saved.receivedChunks.reduce((sum, index) => sum + Math.min(chunkSize, totalSize - index * chunkSize), 0),
    });
  }

  uploadId = newUploadId();
  ensureUploadDir(CHUNK_UPLOADS_DIR, uploadId);
  writeMeta(CHUNK_UPLOADS_DIR, uploadId, { uploadId, fileName, totalSize, chunkSize, totalChunks });
  const saved = await saveChunkUpload({
    id: uploadId,
    userId,
    fileName,
    totalSize,
    chunkSize,
    totalChunks,
    receivedChunks: [],
    folderId,
    target,
    status: 'active',
    clientSha256,
  });

  res.status(201).json({
    ok: true,
    resumed: false,
    uploadId,
    checksumExpected: Boolean(clientSha256),
    chunkSize,
    totalChunks,
    receivedChunks: saved.receivedChunks,
    uploadedBytes: 0,
  });
});

app.get('/api/cloud/uploads/:id', requireCloudUploadAuth, async (req, res) => {
  const session = await getChunkUpload(req.params.id, req.auth.userId);
  if (!session) return res.status(404).json({ error: 'Upload session not found.' });
  const onDisk = listReceivedChunks(CHUNK_UPLOADS_DIR, session.id, session.totalChunks);
  const receivedChunks = [...new Set([...(session.receivedChunks || []), ...onDisk])].sort((a, b) => a - b);
  res.json({
    ok: true,
    uploadId: session.id,
    fileName: session.fileName,
    totalSize: session.totalSize,
    chunkSize: session.chunkSize,
    totalChunks: session.totalChunks,
    receivedChunks,
    status: session.status,
  });
});

app.put('/api/cloud/uploads/:id/chunks/:index', requireCloudUploadAuth, rawChunkBody, async (req, res) => {
  const userId = req.auth.userId;
  const session = await getChunkUpload(req.params.id, userId);
  if (!session) return res.status(404).json({ error: 'Upload session not found.' });
  if (session.status !== 'active') return res.status(409).json({ error: `Upload session is ${session.status}.` });

  const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  const index = Number(req.params.index);
  const result = saveChunk(CHUNK_UPLOADS_DIR, session.id, {
    index,
    buffer: body,
    sha256: req.headers['x-chunk-sha256'],
    chunkSize: session.chunkSize,
    totalSize: session.totalSize,
    totalChunks: session.totalChunks,
  });
  if (!result.ok) return res.status(400).json({ error: result.error });

  const uploadedBytes = result.received.reduce(
    (sum, chunkIndex) => sum + Math.min(session.chunkSize, session.totalSize - chunkIndex * session.chunkSize),
    0
  );
  await saveChunkUpload({ ...session, receivedChunks: result.received });
  res.json({ ok: true, index, receivedChunks: result.received, uploadedBytes });
});

app.delete('/api/cloud/uploads/:id', requireCloudUploadAuth, async (req, res) => {
  const session = await getChunkUpload(req.params.id, req.auth.userId);
  if (!session) return res.status(404).json({ error: 'Upload session not found.' });
  cleanupUpload(CHUNK_UPLOADS_DIR, session.id);
  await deleteChunkUpload(session.id, req.auth.userId);
  res.json({ ok: true, cancelled: true, uploadId: session.id });
});

app.post('/api/cloud/uploads/:id/complete', requireCloudUploadAuth, async (req, res) => {
  const userId = req.auth.userId;
  const session = await getChunkUpload(req.params.id, userId);
  if (!session) return res.status(404).json({ error: 'Upload session not found.' });
  if (session.status === 'completed' && session.fileId) {
    return res.json({ ok: true, alreadyCompleted: true, files: [], fileId: session.fileId });
  }

  let folderId = req.body?.folderId !== undefined && req.body?.folderId !== null && req.body?.folderId !== ''
    ? String(req.body.folderId)
    : session.folderId;
  if (folderId && !(await getCloudFolderById(folderId))) {
    folderId = session.folderId && (await getCloudFolderById(session.folderId)) ? session.folderId : null;
  }
  const target = String(req.body?.target || session.target || 'cloud');
  const destination = await validateUploadDestination(userId, folderId, target);
  if (destination.error) return res.status(400).json({ error: destination.error });

  const assembled = assembleChunks(CHUNK_UPLOADS_DIR, session.id, {
    fileName: session.fileName,
    chunkSize: session.chunkSize,
    totalSize: session.totalSize,
    totalChunks: session.totalChunks,
  });
  if (!assembled.ok) {
    // The code is what lets the client choose between "send the rest" and
    // "this upload is gone, start over". Without it both look like a 409.
    return res.status(409).json({
      error: assembled.error,
      code: assembled.code || 'CHUNKS_MISSING',
      missingChunks: assembled.missing || [],
    });
  }

  // Step 2: verify the WHOLE file, not just each chunk. Every chunk can be valid
  // on its own while the assembled file is still wrong (a duplicated or
  // out-of-order write). The client sends the declared digest at session start;
  // if it does not match, the upload is rejected instead of stored corrupt.
  const expectedSha = session.clientSha256 ? String(session.clientSha256).toLowerCase() : '';
  if (expectedSha) {
    const actualSha = hashAssembledFile(assembled.path);
    if (actualSha !== expectedSha) {
      cleanupUpload(CHUNK_UPLOADS_DIR, session.id);
      await deleteChunkUpload(session.id, userId).catch(() => {});
      return res.status(422).json({
        error: 'The assembled file does not match the checksum you sent. Nothing was saved — please upload again.',
        code: 'CHECKSUM_MISMATCH',
        expected: expectedSha,
        actual: actualSha,
      });
    }
  }

  
  // Keep videos temporary until Telegram confirms delivery.
  // Non-video files must be placed in UPLOADS_DIR because their
  // cloud records use localPath: filename for later downloads.
  const storedName = session.id;
  const category = classifyServerCategory(
    inferMimeFromFilename(session.fileName),
    session.fileName
  );

  let storedPath = assembled.path;

  if (category !== 'videos') {
    storedPath = path.join(UPLOADS_DIR, storedName);

    // Move the assembled file into its permanent local location.
    // Both directories are under DATA_ROOT.
    fs.renameSync(assembled.path, storedPath);
  }


  const folder = folderId ? await getOwnedFolder(folderId, userId) : null;
  const progressKey = `${userId}:${session.id}`;
  activeUploadProgress.set(progressKey, { progress: 50, status: 'Saving to Telegram' });

  let result;
  try {
    result = await deliverUploads({
      userId,
      sessionString: req.auth.sessionString || '',
      tdlibClient: req.auth.mode === 'tdlib' ? await getRequestTdlibClient(req) : null,
      telegramUserId: req.auth.telegramUserId || null,
      uploadedFiles: [{
        path: storedPath,
        originalname: session.fileName,
        mimetype: inferMimeFromFilename(session.fileName),
        size: assembled.size,
        filename: storedName,
      }],
      folder,
      folderId: target === 'cloud' ? folderId : null,
      target,
      progressKey,
      // Chunked uploads carry the same preference as single ones.
      storageTarget: req.body?.storageTarget || session.storageTarget,
      // Step 21: the e2e claim rides in the complete body (not the chunk
      // session row), so no chunk-table migration is needed. deliverUploads
      // verifies the assembled bytes really start with the TCE2 magic.
      e2e: req.body?.e2e === true || req.body?.e2e === 'true',
    });
  } catch (err) {
    activeUploadProgress.set(progressKey, { progress: 0, status: 'Failed' });
    if (err?.code === 'E2E_BYTES_INVALID') {
      return res.status(400).json({ error: err.message, code: err.code });
    }
    console.error('[Tale API] Chunked upload persistence failed:', err?.message || err);
    return res.status(500).json({ error: err?.message || 'Assembled file could not be saved.' });
  }

  activeUploadProgress.set(progressKey, { progress: 100, status: 'Completed' });
  setTimeout(() => activeUploadProgress.delete(progressKey), 60_000);

  cleanupUpload(CHUNK_UPLOADS_DIR, session.id);
  await deleteChunkUpload(session.id, userId);

  const created = result.createdRecords[0] || null;
  res.json({
    ok: true,
    files: result.createdRecords,
    createdFolder: result.createdFolder,
    uploadedToTelegram: result.createdRecords.some((file) => file.storageMode === 'telegram'),
    fileId: created?.id || null,
    verifiedSize: assembled.size,
  });
});

// Remove chunk folders abandoned for more than 48 hours (uploads that were
// started but never completed). Runs at boot and then hourly.
cleanupStaleUploads(CHUNK_UPLOADS_DIR);
const chunkCleanupTimer = setInterval(() => cleanupStaleUploads(CHUNK_UPLOADS_DIR), 60 * 60 * 1000);
if (typeof chunkCleanupTimer.unref === 'function') chunkCleanupTimer.unref();

function inferMimeFromFilename(name = '') {
  const ext = path.extname(String(name)).toLowerCase();
  const known = {
    '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif',
    '.webp': 'image/webp', '.bmp': 'image/bmp', '.svg': 'image/svg+xml', '.avif': 'image/avif',
    '.heic': 'image/heic', '.tif': 'image/tiff', '.tiff': 'image/tiff',
    '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska',
    '.avi': 'video/x-msvideo', '.m4v': 'video/x-m4v',
    '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4',
    '.flac': 'audio/flac', '.aac': 'audio/aac',
    '.pdf': 'application/pdf', '.txt': 'text/plain', '.md': 'text/markdown',
    '.csv': 'text/csv', '.json': 'application/json', '.xml': 'application/xml',
    '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript',
    '.doc': 'application/msword',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.xls': 'application/vnd.ms-excel',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.ppt': 'application/vnd.ms-powerpoint',
    '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    '.zip': 'application/zip', '.rar': 'application/vnd.rar', '.7z': 'application/x-7z-compressed',
    '.tar': 'application/x-tar', '.gz': 'application/gzip',
  };
  return known[ext] || 'application/octet-stream';
}

/**
 * Fetch a file's bytes from Telegram and cache them locally, so later previews,
 * downloads and thumbnails stay fast and keep working if Telegram is down.
 * Returns a Buffer, or null when Telegram cannot produce the media.
 */
async function recoverTelegramMedia(file, auth, { asPath = false } = {}) {
  // TDLib recovery uses the account's shared client and never falls back to
  // GramJS for a TDLib-authenticated browser session.
  if (auth?.mode === 'tdlib' && auth?.telegramUserId) {
    const folder = file.folderId ? await getCloudFolderById(file.folderId) : null;
    const chatId = file.tgChatId || folder?.tgChatId || String(auth.telegramUserId);
    const clientRecord = await tdlibManager.getClient(auth.telegramUserId);
    const client = clientRecord.client;
    let messageId = file.tgMessageId ? String(file.tgMessageId) : '';
    let downloaded = null;
    if (messageId) {
      try {
        downloaded = await tdlibTelegramService.downloadMessageMedia(client, chatId, messageId, { priority: 32 });
      } catch (storedMessageError) {
        // Telegram message IDs can become stale after a chat migration or a
        // metadata repair. A deleted TaleCloud folder must not block recovery:
        // the file row keeps its Telegram chat ID, so search that chat by name.
        console.warn('[Tale API] Stored Telegram message lookup failed; trying exact filename recovery:', storedMessageError?.message || storedMessageError);
      }
    }
    if (!downloaded) {
      const match = await tdlibTelegramService.findMessageByFileName(client, chatId, file.name);
      if (!match?.id) return null;
      messageId = String(match.id);
      downloaded = await tdlibTelegramService.downloadMessageMedia(client, chatId, messageId, { priority: 32 });
      if (String(file.tgMessageId || '') !== messageId) {
        await updateCloudFile(file.id, { tgChatId: String(chatId), tgMessageId: Number(messageId) });
      }
    }
    const stat = await fs.promises.stat(downloaded.path);
    if (!stat.isFile() || stat.size <= 0) throw new Error('TDLib downloaded an empty media file.');
    // Keep large video recovery on disk. Returning a path lets Express stream
    // the file (including HTTP Range requests) instead of buffering the whole
    // video in Node.js memory.
    const recoveredMime = file.mime && file.mime !== 'application/octet-stream'
      ? file.mime : (downloaded.mime || inferMimeFromFilename(file.name));
    const isVideo = file.category === 'videos' || recoveredMime.startsWith('video/');
    if (isVideo && asPath) {
      const cachedName = file.localPath
        ? path.basename(file.localPath)
        : `${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${String(file.name).replace(/[^\w.() -]+/g, '_')}`;
      const cachePath = path.join(UPLOADS_DIR, cachedName);
      await fs.promises.copyFile(downloaded.path, cachePath);
      await updateCloudFile(file.id, { localPath: cachedName, storageMode: 'telegram' });
      await tdlibTelegramService.deleteDownloadedFile(client, downloaded.file?.id).catch((cleanupError) => console.warn('[Tale API] TDLib recovery cache cleanup failed:', cleanupError?.message || cleanupError));
      return cachePath;
    }
    const bytes = await fs.promises.readFile(downloaded.path);
    await tdlibTelegramService.deleteDownloadedFile(client, downloaded.file?.id).catch((cleanupError) => console.warn('[Tale API] TDLib recovery cache cleanup failed:', cleanupError?.message || cleanupError));
    if (isVideo) return bytes;
    const cachedName = file.localPath
      ? path.basename(file.localPath)
      : `${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${String(file.name).replace(/[^\w.() -]+/g, '_')}`;
    const cachePath = path.join(UPLOADS_DIR, cachedName);
    await fs.promises.copyFile(downloaded.path, cachePath);
    await updateCloudFile(file.id, { localPath: cachedName, storageMode: 'telegram' });
    return bytes;
  }

  const sessionString = auth?.sessionString || '';
  if (!sessionString || !hasTelegramApiKeys()) return null;

  const folder = file.folderId ? await getCloudFolderById(file.folderId) : null;
  const peerChatId = file.tgChatId || folder?.tgChatId || 'me';
  const buffer = await withTelegramClient(sessionString, async (client) => {
    const peer = await resolveTelegramPeer(client, peerChatId, folder?.tgAccessHash || null);
    if (file.tgMessageId) {
      const msgs = await client.getMessages(peer, { ids: [file.tgMessageId] });
      if (msgs?.[0]) {
        const downloaded = await client.downloadMedia(msgs[0], {});
        if (downloaded) return downloaded;
      }
    }

    // Legacy recovery: match the exact original filename in document attributes
    // or in the caption TaleCloud attached when uploading photos.
    const matchByName = (message) => {
      const attrs = message?.media?.document?.attributes || [];
      const telegramName = attrs.find((attr) => attr?.fileName)?.fileName;
      const caption = String(message?.message || message?.text || '');
      return (telegramName && telegramName.toLowerCase() === String(file.name).toLowerCase())
        || caption.toLowerCase().includes(String(file.name).toLowerCase());
    };

    let matches = await client.getMessages(peer, { search: file.name, limit: 50 });
    let list = Array.isArray(matches) ? matches : (matches?.messages || []);
    let exact = list.filter(matchByName);
    if (exact.length !== 1) {
      matches = await client.getMessages(peer, { limit: 100 });
      list = Array.isArray(matches) ? matches : (matches?.messages || []);
      exact = list.filter(matchByName);
    }
    if (exact.length !== 1) return null;
    return await client.downloadMedia(exact[0], {});
  });

  if (!buffer) return null;
  const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);

  // For streaming callers, persist recovered video bytes once and return the
  // path. Express sendFile supports byte ranges, so seeking does not require
  // loading the complete video into memory on every request.
  const recoveredMime = file.mime && file.mime !== 'application/octet-stream'
    ? file.mime
    : inferMimeFromFilename(file.name);
  if (file.category === 'videos' || recoveredMime.startsWith('video/')) {
    if (asPath) {
      const cachedName = file.localPath
        ? path.basename(file.localPath)
        : `${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${String(file.name).replace(/[^\w.() -]+/g, '_')}`;
      const cachePath = path.join(UPLOADS_DIR, cachedName);
      await fs.promises.writeFile(cachePath, bytes);
      await updateCloudFile(file.id, { localPath: cachedName, storageMode: 'telegram' });
      return cachePath;
    }
    return bytes;
  }

  const cachedName = file.localPath
    ? path.basename(file.localPath)
    : `${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${String(file.name).replace(/[^\w.() -]+/g, '_')}`;
  const cachePath = path.join(UPLOADS_DIR, cachedName);
  fs.writeFileSync(cachePath, bytes);
  await updateCloudFile(file.id, { localPath: cachedName, storageMode: 'telegram' });
  return bytes;
}

async function serveFileContent(req, res, asDownload = false) {
  const file = await getCloudFileById(req.params.id);
  if (!file) return res.status(404).send('File not found.');
  const auth = req.auth;
  if (!auth || auth.userId !== String(file.userId)) return res.status(403).send('Forbidden.');

  // SECURITY (Step 7): vault files are reachable only with a valid vault token,
  // even for their owner. Knowing a file id is not enough.
  if (file.target === 'vault') {
    const payload = verifyVaultToken(vaultTokenFrom(req), {
      userId: auth.userId,
      secretKey: VAULT_SECRET_KEY(),
    });
    if (!payload) {
      return res.status(403).json({ error: 'Vault is locked.', code: 'VAULT_LOCKED', requiresUnlock: true });
    }
  }

  // Step 21: e2e bytes are ciphertext. Serving them under the original
  // image/video content-type would invite the browser to render garbage, so
  // they always go out as opaque binary with an explicit marker the client
  // uses to decide "fetch, decrypt, then render".
  const contentType = file.e2e
    ? 'application/octet-stream'
    : (file.mime && file.mime !== 'application/octet-stream'
      ? file.mime
      : inferMimeFromFilename(file.name));
  res.setHeader('Content-Type', contentType);
  if (file.e2e) res.setHeader('X-TaleCloud-E2E', '1');
  if (asDownload) {
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`);
  } else {
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('Vary', 'Cookie, Authorization');
    res.setHeader('X-Content-Type-Options', 'nosniff');
  }

  // Serve the retained local upload first. The same local copy is also used for previews.
  if (file.localPath) {
    const absPath = path.join(UPLOADS_DIR, path.basename(file.localPath));
    if (fs.existsSync(absPath)) return res.sendFile(absPath);
  }

  // Step 16: the second destination. Tried before Telegram because it is a
  // plain HTTPS GET: no user session to reconnect, no flood limit, and it keeps
  // working when the Telegram session has expired. Only reached when the local
  // copy is gone, so the fast path is unchanged.
  if (file.supabaseKey && hasSupabaseStorage()) {
    try {
      const remote = await readFileBytes(
        file,
        sourcesFromFile(file),
        {} // no Telegram handler: this branch is Supabase only
      );
      if (remote.ok) return res.send(remote.bytes);
      console.warn('[Tale API] Supabase Storage read failed:', remote.attempts?.[0]?.reason || 'unknown');
    } catch (err) {
      console.warn('[Tale API] Supabase Storage read threw:', err?.message || err);
    }
  }

  try {
    const recovered = await recoverTelegramMedia(file, auth, { asPath: true });
    if (recovered) {
      if (typeof recovered === 'string') return res.sendFile(recovered);
      return res.send(recovered);
    }
  } catch (err) {
    console.error('[Tale API] Telegram file recovery failed:', err?.message || err);
    // Name both destinations that were tried; "Telegram failed" alone would be
    // misleading now that a file may have had two homes.
    return res.status(502).send(
      `The file could not be retrieved from any destination (Supabase Storage, then Telegram): ${err?.message || 'Unknown error'}`
    );
  }

  return res.status(404).send('Preview unavailable: no copy of this file could be found on the server, Supabase Storage, or Telegram.');
}

app.get('/api/cloud/files/:id/media', requireTelegramApiAuth, (req, res) => serveFileContent(req, res, false));
app.get('/api/cloud/files/:id/download', requireTelegramApiAuth, (req, res) => serveFileContent(req, res, true));

/**
 * Step 4 media metadata. Exposes safe technical metadata only; EXIF GPS and
 * other potentially sensitive location fields are deliberately not returned.
 */
app.get('/api/cloud/files/:id/metadata', requireTelegramApiAuth, async (req, res) => {
  const file = await getCloudFileById(req.params.id);
  if (!file) return res.status(404).json({ error: 'File not found.' });
  if (req.auth.userId !== String(file.userId)) return res.status(403).json({ error: 'Forbidden.' });

  if (file.target === 'vault') {
    if (requireVaultSecret(res)) return;
    const payload = verifyVaultToken(vaultTokenFrom(req), {
      userId: req.auth.userId,
      secretKey: VAULT_SECRET_KEY(),
    });
    if (!payload) return res.status(403).json({ error: 'Vault is locked.', code: 'VAULT_LOCKED', requiresUnlock: true });
  }

  const mime = file.mime && file.mime !== 'application/octet-stream' ? file.mime : inferMimeFromFilename(file.name);
  const result = {
    id: file.id,
    name: file.name,
    size: Number(file.size) || 0,
    mime,
    category: file.category,
    createdAt: file.createdAt || null,
    folderName: file.folderId ? (await getCloudFolderById(file.folderId))?.name || 'Folder' : 'Cloud',
    duration: Number(file.duration) || null,
    width: Number(file.width) || null,
    height: Number(file.height) || null,
    metadataAvailable: false,
  };

  if (mime.startsWith('image/')) {
    try {
      let bytes = null;
      const localName = file.localPath ? path.basename(file.localPath) : '';
      const localPath = localName ? path.join(UPLOADS_DIR, localName) : '';
      if (localPath && fs.existsSync(localPath)) bytes = fs.readFileSync(localPath);
      if (!bytes) bytes = await recoverTelegramMedia(file, req.auth);
      const sharp = await getSharp();
      if (bytes && sharp) {
        const meta = await sharp(bytes, { failOn: 'none' }).metadata();
        result.width = meta.width || result.width;
        result.height = meta.height || result.height;
        result.format = meta.format || null;
        result.orientation = meta.orientation || null;
        result.colorSpace = meta.space || null;
        result.pages = meta.pages || 1;
        result.density = meta.density || null;
        result.metadataAvailable = true;
      }
    } catch (error) {
      console.warn('[Tale API] Media metadata unavailable:', error?.message || error);
    }
  }

  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Vary', 'Cookie, Authorization');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.json({ metadata: result });
});

/**
 * Step 6 gallery thumbnail. Returns a cached 400x400 WebP built from the
 * original; the original file itself is never modified. If sharp is missing or
 * the source cannot be decoded, we fall back to the original bytes so the grid
 * still shows something instead of a broken tile.
 */
app.get('/api/cloud/files/:id/thumbnail', requireTelegramApiAuth, async (req, res) => {
  const file = await getCloudFileById(req.params.id);
  if (!file) return res.status(404).send('File not found.');
  if (req.auth.userId !== String(file.userId)) return res.status(403).send('Forbidden.');

  if (file.target === 'vault') {
    if (requireVaultSecret(res)) return;
    const payload = verifyVaultToken(vaultTokenFrom(req), {
      userId: req.auth.userId,
      secretKey: VAULT_SECRET_KEY(),
    });
    if (!payload) {
      return res.status(403).json({ error: 'Vault is locked.', code: 'VAULT_LOCKED', requiresUnlock: true });
    }
  }

  // Step 21: sharp cannot thumbprint ciphertext — and must not try. E2E vault
  // images get their (decrypted) previews rendered client-side instead.
  if (file.e2e) return res.status(404).send('Encrypted files have no server thumbnail.');

  const mime = file.mime && file.mime !== 'application/octet-stream' ? file.mime : inferMimeFromFilename(file.name);
  if (!isThumbnailable(mime, file.name)) return res.status(415).send('Not an image.');

  const localAbs = file.localPath
    ? path.join(UPLOADS_DIR, path.basename(file.localPath))
    : null;
  const serveCached = () => {
    if (!localAbs || !fs.existsSync(localAbs)) return false;
    return ensureThumbnail({ cacheDir: THUMBNAILS_DIR, fileId: file.id, sourcePath: localAbs, size: THUMB_SIZE });
  };

  try {
    // Fast path: local copy already on disk.
    const pending = serveCached();
    const thumbPath = pending && (typeof pending.then === 'function') ? await pending : pending;
    if (thumbPath) {
      res.setHeader('Content-Type', 'image/webp');
      res.setHeader('Cache-Control', 'private, max-age=86400');
      res.setHeader('Vary', 'Cookie, Authorization');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.sendFile(thumbPath);
    }

    // Slow path follows the same storage order as previews/downloads:
    // local -> Supabase -> Telegram. This also handles Telegram-only files
    // whose parent folder was deleted (their tg_chat_id remains on the file row).
    let read = await readFileBytes(file, sourcesFromFile(file), {
      readLocal: (relativePath) => {
        const candidate = path.join(UPLOADS_DIR, path.basename(String(relativePath || '')));
        return fs.existsSync(candidate) ? fs.readFileSync(candidate) : null;
      },
      recoverTelegram: () => recoverTelegramMedia(file, req.auth),
    });
    // TDLib sessions are not governed by the legacy Telegram API-key provider
    // switch. Give the active TDLib session its direct recovery opportunity.
    if (!read.ok && req.auth?.mode === 'tdlib') {
      const telegramBytes = await recoverTelegramMedia(file, req.auth);
      if (telegramBytes?.length) read = { ok: true, bytes: telegramBytes, provider: 'telegram' };
    }
    if (read.ok && read.bytes?.length) {
      const refreshedFile = await getCloudFileById(file.id);
      const refreshedLocal = refreshedFile?.localPath
        ? path.join(UPLOADS_DIR, path.basename(refreshedFile.localPath))
        : null;
      let absPath = refreshedLocal && fs.existsSync(refreshedLocal) ? refreshedLocal
        : (localAbs && fs.existsSync(localAbs) ? localAbs : null);
      // Supabase can be the only surviving copy. Cache those bytes locally so
      // subsequent thumbnails and previews do not repeatedly fetch the object.
      if (!absPath) {
        const safeName = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${sanitizeFileName(file.name)}`;
        absPath = path.join(UPLOADS_DIR, safeName);
        await fs.promises.writeFile(absPath, read.bytes);
        await updateCloudFile(file.id, { localPath: safeName, storageMode: read.provider || file.storageMode || 'local' });
      }
      const thumbPath = await ensureThumbnail({ cacheDir: THUMBNAILS_DIR, fileId: file.id, sourcePath: absPath, size: THUMB_SIZE });
      if (thumbPath) {
        res.setHeader('Content-Type', 'image/webp');
        res.setHeader('Cache-Control', 'private, max-age=86400');
        res.setHeader('Vary', 'Cookie, Authorization');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        return res.sendFile(thumbPath);
      }
      // Decoding failed: hand back the original so the tile is not empty.
      res.setHeader('Content-Type', mime);
      res.setHeader('Cache-Control', 'private, max-age=300');
      return res.send(read.bytes);
    }
  } catch (err) {
    console.error('[Tale API] Thumbnail generation failed:', err?.message || err);
  }

  return res.status(404).send('Thumbnail unavailable.');
});

// ---------- File update: rename, star, tag, trash, move ----------

const MAX_FILE_NAME_LENGTH = 200;

app.patch('/api/cloud/files/:id', requireTelegramApiAuth, async (req, res) => {
  const userId = req.auth.userId;
  const existing = await getCloudFileById(req.params.id);
  if (!existing || userId !== String(existing.userId)) return res.status(404).json({ error: 'File not found.' });

  const patch = { ...(req.body || {}) };

  // Step 16: storage bookkeeping is not user-editable.
  //
  // supabase_key decides where the server will read bytes from on the next
  // download. A user who could set it could point their own row at another
  // user's object — the ownership check reads the row, not the key. These fields
  // change only through the upload path and /mirror, which derive them
  // server-side.
  delete patch.supabaseKey;
  delete patch.supabaseBucket;
  delete patch.mirroredAt;
  delete patch.mirrorError;
  delete patch.storageMode;
  delete patch.sha256;

  if ('name' in patch) {
    const name = String(patch.name || '').trim();
    if (!name) return res.status(400).json({ error: 'File name cannot be empty.' });
    if (name.length > MAX_FILE_NAME_LENGTH) {
      return res.status(400).json({ error: `File name must be ${MAX_FILE_NAME_LENGTH} characters or fewer.` });
    }
    if (/[\\/:*?"<>|]/.test(name)) {
      return res.status(400).json({ error: 'File name cannot contain \ / : * ? " < > |' });
    }
    const siblings = await listUserCloudData(userId);
    const allKnown = [...siblings.files, ...siblings.trashedFiles, ...siblings.vaultFiles];
    const duplicate = allKnown.some(
      (file) =>
        file.id !== existing.id &&
        String(file.folderId || '') === String(existing.folderId || '') &&
        file.name.trim().toLowerCase() === name.toLowerCase()
    );
    if (duplicate) return res.status(409).json({ error: 'A file with that name already exists in this folder.' });
    patch.name = name;
  }

  if ('folderId' in patch) {
    const nextFolderId = patch.folderId ? String(patch.folderId) : null;
    if (nextFolderId) {
      const folder = await getOwnedFolder(nextFolderId, userId);
      if (!folder) return res.status(404).json({ error: 'Destination folder not found.' });
    }
    patch.folderId = nextFolderId;
  }

  // Step 8: keep the bin clock consistent no matter which route moved the file.
  if (typeof patch.trashed === 'boolean') {
    if (patch.trashed && !existing.trashed) patch.trashedAt = Date.now();
    if (!patch.trashed) patch.trashedAt = null;
  }

  const updated = await updateCloudFile(req.params.id, patch);
  if (!updated) return res.status(404).json({ error: 'File not found.' });
  res.json({ ok: true, file: decorateFileForClient(updated) });
});

// ---------- Bulk file actions: trash, restore, move, permanent delete ----------

app.post('/api/cloud/files/bulk', requireTelegramApiAuth, async (req, res) => {
  const userId = req.auth.userId;
  const action = String(req.body?.action || '');
  const ids = Array.isArray(req.body?.ids) ? [...new Set(req.body.ids.map(String))].slice(0, 500) : [];
  if (!ids.length) return res.status(400).json({ error: 'Select at least one file.' });
  if (!['trash', 'restore', 'move', 'delete'].includes(action)) {
    return res.status(400).json({ error: 'action must be trash, restore, move or delete.' });
  }

  let targetFolderId = null;
  if (action === 'move') {
    targetFolderId = req.body?.folderId ? String(req.body.folderId) : null;
    if (targetFolderId) {
      const folder = await getOwnedFolder(targetFolderId, userId);
      if (!folder) return res.status(404).json({ error: 'Destination folder not found.' });
    }
  }

  const results = [];
  for (const id of ids) {
    const file = await getCloudFileById(id);
    if (!file || String(file.userId) !== String(userId)) {
      results.push({ id, ok: false, error: 'File not found.' });
      continue;
    }

    if (action === 'move') {
      const duplicate = (await listUserCloudData(userId)).files.some(
        (item) => item.id !== id &&
          String(item.folderId || '') === String(targetFolderId || '') &&
          item.name.trim().toLowerCase() === file.name.trim().toLowerCase()
      );
      if (duplicate) {
        results.push({ id, ok: false, error: 'A file with that name already exists at the destination.' });
        continue;
      }
      const moved = await updateCloudFile(id, { folderId: targetFolderId });
      results.push({ id, ok: Boolean(moved), file: moved ? decorateFileForClient(moved) : null });
      continue;
    }

    if (action === 'trash') {
      // Step 8: stamp the moment the file enters the bin so the 30-day
      // retention window and the "days left" badge are accurate.
      const updated = await updateCloudFile(id, { trashed: true, trashedAt: Date.now() });
      results.push({ id, ok: Boolean(updated) });
      continue;
    }

    if (action === 'restore') {
      // Restoring clears the clock so a future trash starts a fresh 30 days.
      const updated = await updateCloudFile(id, { trashed: false, trashedAt: null });
      results.push({ id, ok: Boolean(updated) });
      continue;
    }

    // Permanent delete reuses the single-file rules (Telegram copy first).
    if (vaultDeleteBlocked(req, file)) { results.push({ id, ok: false, error: 'Vault is locked.' }); continue; }
    try {
      results.push({ id, ...(await permanentlyDeleteFile(file, req.auth, req)) });
    } catch (error) {
      results.push({ id, ok: false, error: error?.message || 'Permanent delete failed.' });
    }
  }

  res.json({
    ok: true,
    action,
    succeeded: results.filter((item) => item.ok).length,
    failed: results.filter((item) => !item.ok).length,
    results,
  });
});

app.delete('/api/cloud/files/:id', requireTelegramApiAuth, async (req, res) => {
  try {
    const existing = await getCloudFileById(req.params.id);
    if (!existing || req.auth.userId !== String(existing.userId)) return res.status(404).json({ error: 'File not found.' });

    if (vaultDeleteBlocked(req, existing)) return res.status(403).json({ error: 'Vault is locked.', code: 'VAULT_LOCKED', requiresUnlock: true });
    const telegramBacked = existing.storageMode === 'telegram' || Boolean(existing.tgMessageId);
    const outcome = await permanentlyDeleteFile(existing, req.auth, req);
    if (!outcome.ok) return res.status(/^Telegram deletion failed/.test(outcome.error) ? 502 : 409).json({ error: outcome.error });
    res.json({ ok: true, deletedFromTelegram: telegramBacked, deletedFromDatabase: true });
  } catch (err) {
    console.error('[Tale API] Permanent delete failed:', err?.message || err);
    res.status(500).json({ error: err?.message || 'Permanent delete failed.' });
  }
});

// ---------------------------------------------------------------- Sharing & ACL (Step 9)
//
// Rules that matter:
//  - A share token is random (192 bits), stored, and revocable. It is never
//    derived from a file id, so guessing an id gets you nothing.
//  - Only the owner can create or list a file's shares.
//  - A share grants READ of one file. It never grants write, delete or listing.
//  - Expired, revoked, over-limit and password-protected-but-locked shares all
//    return 404/403 without leaking whether the file exists.

const SHARE_ACCESS_TTL_MS = 60 * 60 * 1000; // 1 hour

/**
 * Scoped access token for a password-protected share.
 *
 * The token is bound to the share's current password hash, so rotating or
 * clearing the password invalidates every token issued before the change
 * without needing a revocation table.
 */
/**
 * The key that signs the short-lived token a password-protected share hands out.
 *
 * Same reasoning as the vault: a published fallback lets anyone who reads the
 * source bypass the password on every protected share. Production must supply a
 * real secret; development keeps a stable fallback so the flow is reproducible.
 */
const DEV_SHARE_SECRET = 'talecloud-share-access-fallback';
const shareAccessSecret = () => {
  const configured = process.env.SESSION_ENCRYPTION_KEY || process.env.SHARE_TOKEN_SECRET;
  if (configured) return configured;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('SESSION_ENCRYPTION_KEY (or SHARE_TOKEN_SECRET) must be set in production: it signs share tokens.');
  }
  return DEV_SHARE_SECRET;
};

function makeShareAccessToken(shareToken, passwordHash = '') {
  const payload = JSON.stringify({ t: shareToken, exp: Date.now() + SHARE_ACCESS_TTL_MS });
  const body = Buffer.from(payload, 'utf8').toString('base64url');
  const mac = crypto
    .createHmac('sha256', `${shareAccessSecret()}:${passwordHash || ''}`)
    .update(body)
    .digest('base64url');
  return `${body}.${mac}`;
}

function verifyShareAccessToken(token, share) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return false;
  const [body, mac] = token.split('.');
  const expected = crypto
    .createHmac('sha256', `${shareAccessSecret()}:${share.passwordHash || ''}`)
    .update(body)
    .digest('base64url');
  if (mac.length !== expected.length) return false;
  if (!crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return false;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (payload.t !== share.token) return false;
    if (Number(payload.exp) <= Date.now()) return false;
    return true;
  } catch {
    return false;
  }
}

const SHARE_TTL_OPTIONS = { '1h': 3600e3, '24h': 86400e3, '7d': 7 * 86400e3, '30d': 30 * 86400e3, never: null };

const newShareToken = () => crypto.randomBytes(24).toString('base64url');

const shareIsLive = (share) => {
  if (!share || share.revoked) return false;
  if (share.expiresAt && Number(share.expiresAt) <= Date.now()) return false;
  if (share.maxDownloads !== null && share.maxDownloads !== undefined
      && Number(share.downloadCount) >= Number(share.maxDownloads)) return false;
  return true;
};

/** Normalise a share for its owner (never returns the raw file path). */
const shareForOwner = (share, file) => ({
  id: share.id,
  token: share.token,
  fileId: share.fileId,
  fileName: file?.name || null,
  createdAt: share.createdAt,
  expiresAt: share.expiresAt,
  maxDownloads: share.maxDownloads,
  downloadCount: share.downloadCount,
  revoked: share.revoked,
  allowDownload: share.allowDownload,
  hasPassword: Boolean(share.passwordHash),
  live: shareIsLive(share),
  url: `/s/${share.token}`,
});

/** Public view of a share — deliberately thin. */
const shareForVisitor = (share, file) => ({
  ok: true,
  fileName: file?.name || null,
  size: file?.size || 0,
  mime: file?.mime || 'application/octet-stream',
  category: file?.category || null,
  createdAt: share.createdAt,
  expiresAt: share.expiresAt,
  allowDownload: share.allowDownload !== false,
  requiresPassword: Boolean(share.passwordHash),
  downloadsLeft: share.maxDownloads === null || share.maxDownloads === undefined
    ? null
    : Math.max(0, Number(share.maxDownloads) - Number(share.downloadCount)),
});

/** Create a share link for one of my files. */
app.post('/api/cloud/files/:id/share', requireTelegramApiAuth, async (req, res) => {
  const userId = req.auth.userId;
  const file = await getCloudFileById(req.params.id);
  if (!file || String(file.userId) !== String(userId) || file.target === 'vault') {
    return res.status(404).json({ error: 'File not found.' });
  }
  if (file.trashed) {
    return res.status(409).json({ error: 'Restore this file before sharing it.' });
  }

  const ttlKey = String(req.body?.expiresIn || '7d');
  if (!(ttlKey in SHARE_TTL_OPTIONS)) {
    return res.status(400).json({ error: `expiresIn must be one of: ${Object.keys(SHARE_TTL_OPTIONS).join(', ')}` });
  }
  const ttl = SHARE_TTL_OPTIONS[ttlKey];

  const maxDownloadsRaw = req.body?.maxDownloads;
  let maxDownloads = null;
  if (maxDownloadsRaw !== undefined && maxDownloadsRaw !== null && maxDownloadsRaw !== '') {
    const parsed = Number(maxDownloadsRaw);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100000) {
      return res.status(400).json({ error: 'maxDownloads must be a whole number between 1 and 100000.' });
    }
    maxDownloads = parsed;
  }

  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (password && password.length < 4) {
    return res.status(400).json({ error: 'A share password needs at least 4 characters.' });
  }

  const share = {
    id: `shr_${crypto.randomUUID()}`,
    fileId: file.id,
    ownerId: userId,
    token: newShareToken(),
    createdAt: Date.now(),
    expiresAt: ttl ? Date.now() + ttl : null,
    passwordHash: password ? hashSecret(password) : null,
    maxDownloads,
    downloadCount: 0,
    revoked: false,
    allowDownload: req.body?.allowDownload !== false,
  };

  await createShare(share);
  await logActivity({
    userId,
    userName: req.auth.name || 'Tale user',
    userHandle: req.auth.handle || '',
    userPhone: req.auth.phone || '',
    action: 'FILE_SHARED',
    details: `Shared "${file.name}"${ttl ? ` for ${ttlKey}` : ' with no expiry'}${maxDownloads ? `, max ${maxDownloads} downloads` : ''}${password ? ', password protected' : ''}`,
    meta: { fileId: file.id, shareId: share.id },
  });

  res.status(201).json({ ok: true, share: shareForOwner(share, file) });
});

/** List the share links I created for a file. */
app.get('/api/cloud/files/:id/shares', requireTelegramApiAuth, async (req, res) => {
  const userId = req.auth.userId;
  const file = await getCloudFileById(req.params.id);
  if (!file || String(file.userId) !== String(userId)) return res.status(404).json({ error: 'File not found.' });
  const shares = await getSharesForFile(file.id, userId);
  res.json({ ok: true, shares: shares.map((share) => shareForOwner(share, file)) });
});

/** Every link I have created, across files. */
app.get('/api/cloud/shares', requireTelegramApiAuth, async (req, res) => {
  const shares = await listSharesForOwner(req.auth.userId);
  const files = await Promise.all(shares.map((share) => getCloudFileById(share.fileId)));
  res.json({
    ok: true,
    shares: shares.map((share, index) => shareForOwner(share, files[index])),
    counts: {
      total: shares.length,
      live: shares.filter((share) => shareIsLive(share)).length,
      revoked: shares.filter((share) => share.revoked).length,
    },
  });
});

/** Revoke one of my links. Irreversible — a new link needs a new token. */
app.delete('/api/cloud/shares/:token', requireTelegramApiAuth, async (req, res) => {
  const updated = await updateShare(req.params.token, req.auth.userId, { revoked: true });
  // Another user's token simply does not exist from this caller's point of view.
  if (!updated) return res.status(404).json({ error: 'Share link not found.' });
  res.json({ ok: true, revoked: true });
});

// ---------- Public (unauthenticated) share access ----------

/** Metadata for a share link, so the page can show a name before unlocking. */
app.get('/api/public/shares/:token', async (req, res) => {
  const share = await getShareByToken(req.params.token);
  if (!shareIsLive(share)) return res.status(404).json({ error: 'This link is no longer available.' });
  const file = await getCloudFileById(share.fileId);
  if (!file || file.trashed) return res.status(404).json({ error: 'This link is no longer available.' });
  res.json(shareForVisitor(share, file));
});

/** Unlock a password-protected share; returns a scoped, short-lived token. */
app.post('/api/public/shares/:token/unlock', async (req, res) => {
  const share = await getShareByToken(req.params.token);
  if (!shareIsLive(share)) return res.status(404).json({ error: 'This link is no longer available.' });

  if (!share.passwordHash) {
    return res.json({ ok: true, token: makeShareAccessToken(share.token, share.passwordHash) });
  }

  const password = String(req.body?.password || '');
  if (!password) return res.status(401).json({ error: 'This link needs a password.' });
  if (!verifySecret(password, share.passwordHash)) {
    return res.status(401).json({ error: 'Wrong password.' });
  }
  res.json({ ok: true, token: makeShareAccessToken(share.token, share.passwordHash) });
});

/** Download the shared file. Counts against the download limit. */
app.get('/api/public/shares/:token/download', async (req, res) => {
  const share = await getShareByToken(req.params.token);
  if (!shareIsLive(share)) return res.status(404).json({ error: 'This link is no longer available.' });

  if (share.allowDownload === false) {
    return res.status(403).json({ error: 'The owner has turned off downloads for this link.' });
  }
  if (share.passwordHash) {
    const presented = String(req.query.access || req.headers['x-share-access'] || '');
    if (!verifyShareAccessToken(presented, share)) {
      return res.status(403).json({ error: 'Unlock this link first.' });
    }
  }

  const file = await getCloudFileById(share.fileId);
  if (!file || file.trashed) return res.status(404).json({ error: 'This link is no longer available.' });

  // Count the download before sending, so a limit cannot be bypassed by
  // opening many connections at once. Downloads are always counted (the owner
  // needs the number); the cap only applies when one was set.
  const next = Number(share.downloadCount) + 1;
  if (share.maxDownloads !== null && share.maxDownloads !== undefined
      && next > Number(share.maxDownloads)) {
    return res.status(410).json({ error: 'This link has reached its download limit.' });
  }
  await updateShare(share.token, share.ownerId, { downloadCount: next });

  if (file.localPath) {
    const absPath = path.join(UPLOADS_DIR, path.basename(file.localPath));
    if (fs.existsSync(absPath)) {
      res.setHeader('Content-Type', file.mime || 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(file.name)}"`);
      return fs.createReadStream(absPath).pipe(res);
    }
  }
  return res.redirect(file.telegramLink || file.downloadUrl || '/');
});

// ---------------------------------------------------------------- File integrity (Step 13)
//
// Files arrive through several paths: direct multipart, chunked assembly, and
// Telegram recovery. Nothing ever checked, later, whether a stored file was still
// the file that was uploaded. If a local copy is lost or truncated, the app has
// no way to say so — the user only finds out when a download fails.
//
// This adds a real check: compare the bytes on disk with the size and digest
// recorded at upload time, and report exactly which files are affected.

/** One file's integrity state, computed from what is actually on disk. */
async function inspectFileIntegrity(file) {
  const recordedSize = Number(file.size) || 0;
  const result = {
    id: file.id,
    name: file.name,
    recordedSize,
    recordedSha256: file.sha256 || null,
    localPresent: false,
    actualSize: null,
    actualSha256: null,
    state: 'unknown',
    detail: '',
  };

  if (!file.localPath) {
    result.state = 'telegram-only';
    result.detail = 'No local copy retained; content is fetched from Telegram on demand.';
    return result;
  }

  const absPath = path.join(UPLOADS_DIR, path.basename(file.localPath));
  if (!fs.existsSync(absPath)) {
    result.state = 'missing-local';
    result.detail = 'The local copy is gone. Download will try Telegram; if that fails the file is unreadable.';
    return result;
  }

  result.localPresent = true;
  const stat = fs.statSync(absPath);
  result.actualSize = stat.size;

  if (recordedSize && stat.size !== recordedSize) {
    result.state = 'size-mismatch';
    result.detail = `On disk ${stat.size} byte(s); recorded ${recordedSize}.`;
    return result;
  }

  if (result.recordedSha256) {
    result.actualSha256 = hashAssembledFile(absPath);
    if (result.actualSha256 !== result.recordedSha256) {
      result.state = 'checksum-mismatch';
      result.detail = 'The file on disk no longer matches the digest recorded at upload.';
      return result;
    }
    result.state = 'verified';
    result.detail = 'Size and SHA-256 both match the upload record.';
    return result;
  }

  result.state = 'size-verified';
  result.detail = 'Size matches; no digest was recorded for this file, so content cannot be proven.';
  return result;
}

/** Verify every file the user owns. Optional `?ids=` narrows it. */
app.get('/api/cloud/integrity', requireUserAuth, async (req, res) => {
  const data = await listUserCloudData(req.auth.userId);
  const wanted = String(req.query.ids || '').split(',').map((id) => id.trim()).filter(Boolean);
  const pool = [...data.files, ...data.vaultFiles, ...data.trashedFiles]
    .filter((file) => !wanted.length || wanted.includes(file.id));

  // Vault files stay locked: verifying their bytes is fine, but only while the
  // vault is unlocked, because the report reveals their names.
  if (requireVaultSecret(res)) return;
  const vaultLocked = !verifyVaultToken(vaultTokenFrom(req), {
    userId: req.auth.userId,
    secretKey: VAULT_SECRET_KEY(),
  });
  const scoped = pool.filter((file) => file.target !== 'vault' || !vaultLocked);

  const results = [];
  for (const file of scoped) {
    results.push(await inspectFileIntegrity(file));
  }

  const counts = results.reduce((acc, item) => {
    acc[item.state] = (acc[item.state] || 0) + 1;
    return acc;
  }, {});

  res.json({
    ok: true,
    checkedAt: Date.now(),
    counts,
    healthy: results.filter((item) => ['verified', 'size-verified', 'telegram-only'].includes(item.state)).length,
    problems: results.filter((item) => ['missing-local', 'size-mismatch', 'checksum-mismatch'].includes(item.state)),
    files: results,
  });
});

/**
 * Repair one file: re-fetch its bytes from Telegram and rewrite the local copy.
 * This is the only safe automatic fix — we never invent bytes we cannot obtain.
 */
app.post('/api/cloud/files/:id/repair', requireTelegramApiAuth, async (req, res) => {
  const file = await getCloudFileById(req.params.id);
  if (!file || file.userId !== req.auth.userId) return res.status(404).json({ error: 'File not found.' });

  if (file.target === 'vault') {
    if (requireVaultSecret(res)) return;
    const payload = verifyVaultToken(vaultTokenFrom(req), {
      userId: req.auth.userId,
      secretKey: VAULT_SECRET_KEY(),
    });
    if (!payload) return res.status(403).json({ error: 'Vault is locked.', code: 'VAULT_LOCKED', requiresUnlock: true });
  }

  let bytes;
  try {
    bytes = await recoverTelegramMedia(file, req.auth);
  } catch (err) {
    return res.status(502).json({ error: `Telegram could not supply the file: ${err?.message || 'unknown error'}` });
  }
  if (!bytes || !bytes.length) {
    return res.status(409).json({
      error: 'No copy is available from Telegram either, so this file cannot be repaired.',
      code: 'NO_SOURCE',
    });
  }

  const recordedSha = file.sha256 ? String(file.sha256).toLowerCase() : null;
  const downloadedSha = crypto.createHash('sha256').update(bytes).digest('hex');
  if (recordedSha && recordedSha !== downloadedSha) {
    return res.status(409).json({
      error: 'Telegram returned different bytes than were recorded for this file. Refusing to overwrite.',
      code: 'SOURCE_MISMATCH',
      expected: recordedSha,
      actual: downloadedSha,
    });
  }

  const isVideo = file.category === 'videos' || String(file.mime || inferMimeFromFilename(file.name)).startsWith('video/');
  if (isVideo) {
    return res.json({ ok: true, repaired: true, telegramVerified: true, localCopyCreated: false, storageMode: 'telegram' });
  }

  const storedName = file.localPath
    ? path.basename(file.localPath)
    : `${Date.now()}-${crypto.randomBytes(3).toString('hex')}-${sanitizeFileName(file.name)}`;
  fs.writeFileSync(path.join(UPLOADS_DIR, storedName), bytes);

  const updated = await updateCloudFile(file.id, { localPath: storedName });
  await logActivity({
    userId: req.auth.userId,
    userName: req.auth.name || 'Tale user',
    userHandle: req.auth.handle || '',
    userPhone: req.auth.phone || '',
    action: 'FILE_REPAIRED',
    details: `Restored ${bytes.length} byte(s) of "${file.name}" from Telegram`,
    meta: { fileId: file.id },
  });

  res.json({
    ok: true,
    repaired: true,
    bytes: bytes.length,
    sha256: downloadedSha,
    file: decorateFileForClient(updated || file),
  });
});

// ---------------------------------------------------------------- Insights (Step 10)
//
// Everything here is derived from real rows — no estimates, no invented numbers.
// If a figure cannot be computed it is reported as 0 rather than guessed.

const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];

const humanBytes = (bytes = 0) => {
  const n = Math.max(0, Number(bytes) || 0);
  if (n < 1024) return `${n} B`;
  let value = n / 1024;
  let unit = 1;
  while (value >= 1024 && unit < BYTE_UNITS.length - 1) { value /= 1024; unit += 1; }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${BYTE_UNITS[unit]}`;
};

/** Bucket a list of {createdAt,size} into the last N days. */
function dailyBuckets(rows, days = 14) {
  const buckets = [];
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const byDay = new Map();
  for (const row of rows) {
    const stamp = Number(row.createdAt) || 0;
    if (!stamp) continue;
    const day = new Date(stamp);
    day.setHours(0, 0, 0, 0);
    const key = day.getTime();
    const entry = byDay.get(key) || { count: 0, bytes: 0 };
    entry.count += 1;
    entry.bytes += Number(row.size) || 0;
    byDay.set(key, entry);
  }
  for (let i = days - 1; i >= 0; i -= 1) {
    const day = new Date(now.getTime() - i * 86400000);
    const entry = byDay.get(day.getTime()) || { count: 0, bytes: 0 };
    buckets.push({
      date: day.toISOString().slice(0, 10),
      count: entry.count,
      bytes: entry.bytes,
    });
  }
  return buckets;
}

/** Storage usage, composition and the state of every recent feature. */
app.get('/api/cloud/insights', requireUserAuth, async (req, res) => {
  const userId = req.auth.userId;
  const data = await listUserCloudData(userId);
  const shares = await listSharesForOwner(userId);

  const live = data.files;
  const vault = data.vaultFiles;
  const trashed = data.trashedFiles;

  const totalBytes = [...live, ...vault, ...trashed].reduce((sum, file) => sum + (Number(file.size) || 0), 0);
  const liveBytes = live.reduce((sum, file) => sum + (Number(file.size) || 0), 0);
  const vaultBytes = vault.reduce((sum, file) => sum + (Number(file.size) || 0), 0);
  const trashBytes = trashed.reduce((sum, file) => sum + (Number(file.size) || 0), 0);

  // Composition by category — the biggest slice is what the user actually stores.
  const byCategory = new Map();
  for (const file of live) {
    const key = file.category || 'other';
    const entry = byCategory.get(key) || { category: key, count: 0, bytes: 0 };
    entry.count += 1;
    entry.bytes += Number(file.size) || 0;
    byCategory.set(key, entry);
  }
  const categories = [...byCategory.values()]
    .sort((a, b) => b.bytes - a.bytes)
    .map((entry) => ({
      ...entry,
      share: liveBytes ? Math.round((entry.bytes / liveBytes) * 1000) / 10 : 0,
      human: humanBytes(entry.bytes),
    }));

  // Largest files are the ones worth cleaning up, so surface the top 5.
  const largest = [...live]
    .sort((a, b) => (Number(b.size) || 0) - (Number(a.size) || 0))
    .slice(0, 5)
    .map((file) => ({
      id: file.id,
      name: file.name,
      size: file.size,
      human: humanBytes(file.size),
      category: file.category,
      createdAt: file.createdAt,
    }));

  const liveShares = shares.filter((share) => shareIsLive(share));
  const totalDownloads = shares.reduce((sum, share) => sum + (Number(share.downloadCount) || 0), 0);

  const expiringSoon = trashed.filter((file) => {
    const stamped = Number(file.trashedAt) || 0;
    if (!stamped) return false;
    const daysLeft = (stamped + TRASH_RETENTION_MS - Date.now()) / 86400000;
    return daysLeft > 0 && daysLeft <= 3;
  }).length;

  const vaultRecord = await getVaultRecord(userId);

  res.json({
    ok: true,
    generatedAt: Date.now(),
    storage: {
      totalBytes,
      totalHuman: humanBytes(totalBytes),
      liveBytes,
      liveHuman: humanBytes(liveBytes),
      vaultBytes,
      vaultHuman: humanBytes(vaultBytes),
      trashBytes,
      trashHuman: humanBytes(trashBytes),
      // Share of total space that is reclaimable right now.
      reclaimableBytes: trashBytes,
      reclaimableHuman: humanBytes(trashBytes),
    },
    counts: {
      files: live.length,
      folders: data.folders.length,
      vaultFiles: vault.length,
      trashedFiles: trashed.length,
      expiringSoon,
      shares: shares.length,
      liveShares: liveShares.length,
      shareDownloads: totalDownloads,
    },
    categories,
    largest,
    activity: dailyBuckets([...live, ...trashed], 14),
    vault: {
      configured: Boolean(vaultRecord),
      fileCount: vault.length,
      bytes: vaultBytes,
      human: humanBytes(vaultBytes),
    },
    security: {
      // Facts the user can act on, not a vague score.
      vaultEnabled: Boolean(vaultRecord),
      sharesWithoutExpiry: shares.filter((share) => shareIsLive(share) && !share.expiresAt).length,
      sharesWithoutPassword: shares.filter((share) => shareIsLive(share) && !share.passwordHash).length,
      downloadsDisabledLinks: shares.filter((share) => shareIsLive(share) && share.allowDownload === false).length,
    },
  });
});

// ---------------------------------------------------------------- Telegram Chat (Step 9b)
//
// A read-mostly window into the Telegram account the user already linked. It is
// deliberately NOT a full messenger:
//  - every route needs a live Telegram session (no session = 409, never fake data)
//  - only the user's own dialogs are reachable
//  - sends are limited to plain text, with a length cap
//  - nothing is cached to disk, so an unlinked account leaves no residue

const TG_CHAT_LIMIT = 60;
const TG_MESSAGE_LIMIT = 100;
const TG_TEXT_MAX = 4096;

const tgUnavailable = (res) => res.status(409).json({
  error: 'Telegram is not linked on this account. Sign in with Telegram to use chat.',
  code: 'TELEGRAM_UNAVAILABLE',
});

const chatTypeOf = (dialog) => {
  if (dialog.isUser) return 'user';
  if (dialog.isGroup) return 'group';
  if (dialog.isChannel) return 'channel';
  return 'other';
};

/** List the account's dialogs (chats), newest activity first. */
app.get('/api/telegram/chats', requireTelegramApiAuth, async (req, res) => {
  const sessionString = req.auth.sessionString || '';
  if (req.auth.mode !== 'tdlib' && (!sessionString || !hasTelegramApiKeys())) return tgUnavailable(res);

  try {
    if (req.auth.mode === 'tdlib') {
      const client = await getRequestTdlibClient(req);
      const rows = await tdlibTelegramService.listChats(client, { limit: TG_CHAT_LIMIT });
      const chats = rows.map((chat) => ({
        id: chat.id, name: chat.title || 'Untitled chat', type: chat.type.replace(/^chatType/, '').toLowerCase(),
        unreadCount: chat.unreadCount, lastMessageAt: chat.lastMessageAt ? Date.parse(chat.lastMessageAt) : null,
        lastMessagePreview: (chat.lastMessage?.text || '').slice(0, 140) || null,
      }));
      return res.json({ ok: true, chats });
    }
    const chats = await withTelegramClient(sessionString, async (client) => {
      const dialogs = await client.getDialogs({ limit: TG_CHAT_LIMIT });
      return dialogs.map((dialog) => ({
        id: String(dialog.id),
        name: dialog.name || dialog.title || 'Untitled chat',
        type: chatTypeOf(dialog),
        unreadCount: Number(dialog.unreadCount) || 0,
        lastMessageAt: dialog.message?.date ? dialog.message.date * 1000 : null,
        lastMessagePreview: (dialog.message?.message || '').slice(0, 140) || null,
      }));
    });
    if (!chats) return tgUnavailable(res);
    res.json({ ok: true, chats });
  } catch (error) {
    console.error('[Tale API] Telegram chat list failed:', error?.message || error);
    res.status(502).json({ error: 'Telegram did not return your chats. Try again shortly.' });
  }
});

/** Read recent messages from one chat. */
app.get('/api/telegram/chats/:id/messages', requireTelegramApiAuth, async (req, res) => {
  const chatId = String(req.params.id || '');
  if (!/^-?\d{1,25}$/.test(chatId)) {
    return res.status(400).json({ error: 'Chat id must be numeric.' });
  }

  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), TG_MESSAGE_LIMIT);
  const offsetId = req.query.offsetId ? Number(req.query.offsetId) : 0;
  if (req.query.offsetId && (!Number.isSafeInteger(offsetId) || offsetId < 1)) {
    return res.status(400).json({ error: 'Invalid message pagination cursor.' });
  }
  const sessionString = req.auth.sessionString || '';
  if (req.auth.mode !== 'tdlib' && (!sessionString || !hasTelegramApiKeys())) return tgUnavailable(res);

  try {
    if (req.auth.mode === 'tdlib') {
      const client = await getRequestTdlibClient(req);
      const result = await tdlibTelegramService.listMessages(client, chatId, { limit, fromMessageId: offsetId });
      const messages = result.messages.map((message) => ({
        id: message.id, text: message.text || '', outgoing: message.isOutgoing,
        date: message.date ? Date.parse(message.date) : null, fromId: message.senderId,
        hasMedia: Boolean(message.media),
        media: message.media ? { ...message.media, previewUrl: null } : null,
      }));
      return res.json({ ok: true, chatId, messages, hasMore: result.hasMore, nextOffsetId: result.nextOffsetId });
    }
    const messages = await withTelegramClient(sessionString, async (client) => {
      await findOwnedTelegramDialog(client, chatId);
      const peer = await resolveTelegramPeer(client, chatId, null);
      const history = await client.getMessages(peer, { limit, ...(offsetId ? { offsetId } : {}) });
      return (history || []).map((message) => {
        const media = telegramMediaDetails(message, chatId);
        return {
          id: String(message.id),
          text: message.message || '',
          outgoing: Boolean(message.out),
          date: message.date ? message.date * 1000 : null,
          fromId: message.senderId ? String(message.senderId) : null,
          hasMedia: Boolean(media),
          media: media ? { ...media, previewUrl: `/api/telegram/chats/${encodeURIComponent(chatId)}/messages/${encodeURIComponent(message.id)}/media` } : null,
        };
      }).reverse(); // oldest first, so the UI renders top-down
    });
    if (!messages) return tgUnavailable(res);
    res.json({ ok: true, chatId, messages, hasMore: messages.length === limit, nextOffsetId: messages.length ? messages[0].id : null });
  } catch (error) {
    console.error('[Tale API] Telegram messages failed:', error?.message || error);
    res.status(502).json({ error: 'Telegram did not return this conversation. Try again shortly.' });
  }
});

/** Send plain text to a chat. */
app.post('/api/telegram/chats/:id/messages', requireTelegramApiAuth, async (req, res) => {
  const chatId = String(req.params.id || '');
  if (!/^-?\d{1,25}$/.test(chatId)) {
    return res.status(400).json({ error: 'Chat id must be numeric.' });
  }
  const text = String(req.body?.text || '').trim();
  if (!text) return res.status(400).json({ error: 'Message text is required.' });
  if (text.length > TG_TEXT_MAX) {
    return res.status(400).json({ error: `Messages are limited to ${TG_TEXT_MAX} characters.` });
  }

  const sessionString = req.auth.sessionString || '';
  if (req.auth.mode !== 'tdlib' && (!sessionString || !hasTelegramApiKeys())) return tgUnavailable(res);

  try {
    if (req.auth.mode === 'tdlib') {
      const client = await getRequestTdlibClient(req);
      const sent = await tdlibTelegramService.sendText(client, chatId, text);
      await logActivity({ userId: req.auth.userId, userName: 'Telegram User', action: 'TELEGRAM_MESSAGE_SENT', details: `Sent a ${text.length}-character message to chat ${chatId}`, meta: { chatId } });
      return res.status(201).json({ ok: true, message: { id: sent.id, text: sent.text, outgoing: true, date: sent.date ? Date.parse(sent.date) : Date.now() } });
    }
    const sent = await withTelegramClient(sessionString, async (client) => {
      await findOwnedTelegramDialog(client, chatId);
      const peer = await resolveTelegramPeer(client, chatId, null);
      return client.sendMessage(peer, { message: text });
    });
    if (sent === null) return tgUnavailable(res);

    await logActivity({
      userId: req.auth.userId,
      userName: req.auth.name || 'Tale user',
      userHandle: req.auth.handle || '',
      userPhone: req.auth.phone || '',
      action: 'TELEGRAM_MESSAGE_SENT',
      details: `Sent a ${text.length}-character message to chat ${chatId}`,
      meta: { chatId },
    });

    res.status(201).json({
      ok: true,
      message: {
        id: sent?.id ? String(sent.id) : null,
        text,
        outgoing: true,
        date: Date.now(),
      },
    });
  } catch (error) {
    console.error('[Tale API] Telegram send failed:', error?.message || error);
    res.status(502).json({ error: 'Telegram could not send that message.' });
  }
});

// ---------------------------------------------------------------- Recycle Bin (Step 8)
//
// Files move to the bin first; only an explicit permanent delete removes the
// Telegram copy. Step 8 adds: a retention clock, "empty the bin", and an hourly
// sweep that purges anything past its window.

const TRASH_RETENTION_DAYS = Number(process.env.TALECLOUD_TRASH_RETENTION_DAYS || 30);
const TRASH_RETENTION_MS = Math.max(1, TRASH_RETENTION_DAYS) * 24 * 60 * 60 * 1000;

const daysLeftFor = (file) => {
  const stamped = Number(file.trashedAt) || 0;
  if (!stamped) return TRASH_RETENTION_DAYS; // legacy row: treat as freshly binned
  const left = stamped + TRASH_RETENTION_MS - Date.now();
  return Math.max(0, Math.ceil(left / (24 * 60 * 60 * 1000)));
};

const expiresAtFor = (file) => {
  const stamped = Number(file.trashedAt) || 0;
  return stamped ? stamped + TRASH_RETENTION_MS : null;
};

/** True when the bin copy is older than the retention window. */
const isExpired = (file) => {
  const stamped = Number(file.trashedAt) || 0;
  if (!stamped) return false; // never auto-delete a row whose age we do not know
  return Date.now() - stamped > TRASH_RETENTION_MS;
};

/**
 * Permanently remove one file, Telegram copy first. Returns {ok, error?}.
 * A stored Telegram copy is kept when the session cannot confirm deletion, so a
 * storage outage can never orphan data.
 */
async function permanentlyDeleteFile(file, auth, req = null) {
  const sessionString = auth?.sessionString || '';
  const folder = file.folderId ? await getCloudFolderById(file.folderId) : null;
  const messageId = file.tgMessageId || null;
  const chatId = file.tgChatId || folder?.tgChatId || null;
  const telegramBacked = file.storageMode === 'telegram' || Boolean(messageId);

  // TDLib-authenticated users do not have a legacy GramJS sessionString.
  // Use the exact TDLib session that authenticated this request instead.
  if (auth?.mode === 'tdlib' && telegramBacked) {
    if (!req || !messageId || !chatId) {
      return { ok: false, error: 'Telegram message reference is incomplete; the file was kept.' };
    }
    try {
      const client = await getRequestTdlibClient(req);
      await tdlibTelegramService.deleteStoredMessage(client, chatId, messageId, file.name);
    } catch (error) {
      return { ok: false, error: `Telegram deletion failed: ${error?.message || 'unknown error'}` };
    }
  } else if (telegramBacked && (!sessionString || !hasTelegramApiKeys())) {
    return { ok: false, error: 'Telegram session unavailable; the file was kept.' };
  }

  if (auth?.mode !== 'tdlib' && (telegramBacked || (chatId && sessionString && hasTelegramApiKeys()))) {
    try {
      const remote = await withTelegramClient(sessionString, async (client) => {
        const peer = await resolveTelegramPeer(client, chatId || 'me', folder?.tgAccessHash || null);
        if (messageId) {
          await client.deleteMessages(peer, [messageId], { revoke: true });
          return true;
        }
        const matches = await client.getMessages(peer, { search: file.name, limit: 50 });
        const list = Array.isArray(matches) ? matches : (matches?.messages || []);
        const exact = list.filter((message) => {
          const attrs = message?.media?.document?.attributes || [];
          const telegramName = attrs.find((attr) => attr?.fileName)?.fileName;
          return telegramName && telegramName.toLowerCase() === String(file.name).toLowerCase();
        });
        if (exact.length > 1) throw new Error('Multiple Telegram files share this filename; refusing to guess.');
        if (exact.length === 1) {
          await client.deleteMessages(peer, [exact[0].id], { revoke: true });
          return true;
        }
        return false;
      });
      if (telegramBacked && !remote) {
        return { ok: false, error: 'Telegram copy could not be located; the file was kept.' };
      }
    } catch (error) {
      return { ok: false, error: `Telegram deletion failed: ${error?.message || 'unknown error'}` };
    }
  }

  if (file.supabaseKey) {
    const mirror = await deleteFromProviders({ sources: { supabaseKey: file.supabaseKey, supabaseBucket: file.supabaseBucket }, handlers: {} });
    if (!mirror.ok) return { ok: false, error: `Supabase copy could not be deleted: ${mirror.failed[0]?.error || 'unknown error'}` };
  }

  const removed = await deleteCloudFile(file.id);
  if (!removed) return { ok: false, error: 'File not found.' };
  // A deleted file must never keep a working share URL.
  await deleteSharesForFile(file.id, file.userId);
  if (removed.localPath) {
    const absPath = path.join(UPLOADS_DIR, path.basename(removed.localPath));
    fs.unlink(absPath, () => {});
  }
  dropThumbnails(THUMBNAILS_DIR, file.id);
  return { ok: true };
}

/** Permanently deleting a vault file needs the vault to be unlocked. */
function vaultDeleteBlocked(req, file) {
  return file.target === 'vault' && !verifyVaultToken(vaultTokenFrom(req), { userId: req.auth.userId, secretKey: VAULT_SECRET_KEY() });
}

/** The owner's still-valid TDLib login, so the sweep can delete on their behalf. */
function sweepAuthFor(userId) {
  for (const row of tdlibSessionStore.sessions.values()) {
    if (row.expiresAt > Date.now() && String(row.taleUserId || row.telegramUserId) === String(userId)) {
      return { mode: 'tdlib', userId: String(userId), telegramUserId: row.telegramUserId };
    }
  }
  return {};
}

/** Trash overview: counts, retention policy and per-file days remaining. */
app.get('/api/cloud/trash', requireUserAuth, async (req, res) => {
  const data = await listUserCloudData(req.auth.userId);
  const items = data.trashedFiles
    .map((file) => ({
      ...decorateFileForClient(file),
      trashedAt: file.trashedAt || null,
      expiresAt: expiresAtFor(file),
      daysLeft: daysLeftFor(file),
      expired: isExpired(file),
    }))
    .sort((a, b) => Number(b.trashedAt || 0) - Number(a.trashedAt || 0));

  res.json({
    ok: true,
    retentionDays: TRASH_RETENTION_DAYS,
    counts: {
      files: items.length,
      expired: items.filter((item) => item.expired).length,
      expiringSoon: items.filter((item) => !item.expired && item.daysLeft <= 3).length,
    },
    items,
  });
});

/** Empty the bin: permanently delete every trashed file. */
app.post('/api/cloud/trash/empty', requireTelegramApiAuth, async (req, res) => {
  const data = await listUserCloudData(req.auth.userId);
  const targets = data.trashedFiles;
  const results = [];

  for (const file of targets) {
    const outcome = await permanentlyDeleteFile(file, req.auth, req);
    results.push({ id: file.id, name: file.name, ...outcome });
  }

  const succeeded = results.filter((r) => r.ok).length;
  await logActivity({
    userId: req.auth.userId,
    userName: req.auth.name || 'Tale user',
    userHandle: req.auth.handle || '',
    userPhone: req.auth.phone || '',
    action: 'TRASH_EMPTIED',
    details: `Emptied the bin: ${succeeded}/${results.length} file(s) permanently deleted`,
    meta: { attempted: results.length, succeeded },
  });

  res.json({
    ok: true,
    attempted: results.length,
    succeeded,
    failed: results.length - succeeded,
    results,
  });
});

/** Permanently delete several trashed files at once (explicit ids). */
app.post('/api/cloud/trash/purge', requireTelegramApiAuth, async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String).slice(0, 500) : [];
  if (!ids.length) return res.status(400).json({ error: 'ids must be a non-empty array.' });

  const data = await listUserCloudData(req.auth.userId);
  const byId = new Map(data.trashedFiles.map((file) => [file.id, file]));
  const results = [];

  for (const id of ids) {
    const file = byId.get(id);
    // Anything not currently in this user's bin is simply not found — the id
    // cannot be used to delete a live file by mistake.
    if (!file) {
      results.push({ id, ok: false, error: 'Not in the bin.' });
      continue;
    }
    const outcome = await permanentlyDeleteFile(file, req.auth, req);
    results.push({ id, name: file.name, ...outcome });
  }

  const succeeded = results.filter((r) => r.ok).length;
  res.json({ ok: true, attempted: results.length, succeeded, failed: results.length - succeeded, results });
});

/**
 * Hourly sweep. Deleting from Telegram takes time, so this runs in the
 * background and is deliberately conservative: rows without a trashedAt stamp
 * are never auto-deleted, and a file survives if Telegram cannot confirm.
 */
async function purgeExpiredTrash() {
  try {
    const result = await listAllExpiredTrashedFiles(TRASH_RETENTION_MS);
    if (!result.length) return;
    let removed = 0;
    for (const file of result) {
      const auth = sweepAuthFor(file.userId); // without a live login the file is kept
      const outcome = await permanentlyDeleteFile(file, auth, { auth });
      if (outcome.ok) removed += 1;
    }
    if (removed) console.log(`[Tale API] Trash sweep removed ${removed} expired file(s).`);
  } catch (error) {
    console.warn('[Tale API] Trash sweep failed:', error?.message || error);
  }
}

// Hourly by default; overridable so the sweep can be exercised in tests.
const TRASH_SWEEP_MS = Number(process.env.TALECLOUD_TRASH_SWEEP_MS || 60 * 60 * 1000);
const trashSweepTimer = setInterval(purgeExpiredTrash, TRASH_SWEEP_MS);
if (typeof trashSweepTimer.unref === 'function') trashSweepTimer.unref();

// ---------- Local server-side Face Recognition ----------
const FACE_DATA_DIR = path.join(DATA_ROOT, 'face-recognition');
fs.mkdirSync(FACE_DATA_DIR, { recursive: true });
const FACE_KEY_PATH = path.join(FACE_DATA_DIR, 'encryption.key');
function faceEncryptionKey() {
  if (!fs.existsSync(FACE_KEY_PATH)) fs.writeFileSync(FACE_KEY_PATH, crypto.randomBytes(32), { mode: 0o600, flag: 'wx' });
  return fs.readFileSync(FACE_KEY_PATH);
}
function encryptFaceEmbedding(embedding) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', faceEncryptionKey(), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(embedding)), cipher.final()]);
  return [iv.toString('hex'), cipher.getAuthTag().toString('hex'), body.toString('hex')].join(':');
}
function decryptFaceEmbedding(value) {
  const [iv, tag, body] = String(value || '').split(':');
  if (!iv || !tag || !body) return null;
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', faceEncryptionKey(), Buffer.from(iv, 'hex'));
    decipher.setAuthTag(Buffer.from(tag, 'hex'));
    return JSON.parse(Buffer.concat([decipher.update(Buffer.from(body, 'hex')), decipher.final()]).toString('utf8'));
  } catch { return null; }
}
function cosineSimilarity(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return -1;
  let dot = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i]; }
  return dot / (Math.sqrt(aa) * Math.sqrt(bb) || 1);
}

app.get('/api/people/groups', requireUserAuth, async (req, res) => {
  try {
    const groups = await getUserFaceGroups(req.auth.userId);
    res.json({ groups: groups.map((g) => ({
      id: g.id, photoIds: g.photoIds || [], representativeFileId: g.representativeFileId,
      faceCount: g.faceCount || 0,
    })) });
  } catch (err) { res.status(500).json({ error: err?.message || 'Could not load people.' }); }
});

app.post('/api/people/scan', requireUserAuth, async (req, res) => {
  const userId = String(req.auth.userId);
  const tempInput = path.join(FACE_DATA_DIR, `scan-${crypto.randomBytes(8).toString('hex')}.json`);
  try {
    const data = await listUserCloudData(userId);
    const photos = data.files.filter((f) => f.category === 'images' && f.target !== 'vault' && !f.trashed);
    const scanItems = photos.map((f) => ({
      id: f.id, path: f.localPath ? path.join(UPLOADS_DIR, path.basename(f.localPath)) : '',
    })).filter((f) => f.path && fs.existsSync(f.path));
    if (!scanItems.length) return res.json({ groups: [], scanned: 0, unavailable: photos.length, faces: 0, message: 'No locally cached image files are available to scan. Re-upload or restore missing local copies first.' });

    fs.writeFileSync(tempInput, JSON.stringify(scanItems));
    const python = process.env.PYTHON_BIN || (process.platform === 'win32' ? 'python' : 'python3');
    const scriptPath = path.join(__dirname, 'face-recognition', 'scan_faces.py');
    let output;
    try {
      ({ stdout: output } = await execFileAsync(python, [scriptPath, tempInput], { timeout: 30 * 60 * 1000, maxBuffer: 40 * 1024 * 1024 }));
    } catch (err) {
      const detail = err?.stderr || err?.message || 'Face model could not start.';
      return res.status(503).json({ error: `Face Recognition is not installed or failed to start. ${String(detail).slice(0, 1200)}` });
    }
    const result = JSON.parse(output);
    const oldGroups = await getUserFaceGroups(userId);
    const groups = oldGroups.map((g) => ({
      id: g.id, photoIds: [...(g.photoIds || [])], representativeFileId: g.representativeFileId,
      faceCount: Number(g.faceCount || 0), embedding: decryptFaceEmbedding(g.encryptedEmbedding),
    })).filter((g) => Array.isArray(g.embedding));
    const alreadyGroupedPhotos = new Set(groups.flatMap((g) => g.photoIds));

    for (const face of (result.faces || [])) {
      if (alreadyGroupedPhotos.has(face.fileId)) continue;
      let best = null, bestScore = -1;
      for (const group of groups) {
        const score = cosineSimilarity(face.embedding, group.embedding);
        if (score > bestScore) { bestScore = score; best = group; }
      }
      if (best && bestScore >= 0.48) {
        const n = Math.max(1, best.faceCount);
        best.embedding = best.embedding.map((v, i) => (v * n + face.embedding[i]) / (n + 1));
        best.faceCount = n + 1;
        if (!best.photoIds.includes(face.fileId)) best.photoIds.push(face.fileId);
      } else {
        groups.push({ id: `person-${crypto.randomBytes(8).toString('hex')}`, photoIds: [face.fileId], representativeFileId: face.fileId, faceCount: 1, embedding: face.embedding });
      }
    }

    const persisted = groups.map((g) => ({
      id: g.id, userId, photoIds: g.photoIds, representativeFileId: g.representativeFileId,
      faceCount: g.faceCount, encryptedEmbedding: encryptFaceEmbedding(g.embedding),
    }));
    await saveUserFaceGroups(userId, persisted);
    res.json({
      groups: persisted.map((g) => ({ id: g.id, photoIds: g.photoIds, representativeFileId: g.representativeFileId, faceCount: g.faceCount })),
      scanned: result.scanned || scanItems.length, unavailable: Math.max(0, photos.length - scanItems.length),
      faces: (result.faces || []).length,
    });
  } catch (err) {
    console.error('[Tale API] Face scan failed:', err?.message || err);
    res.status(500).json({ error: err?.message || 'Face scan failed.' });
  } finally { fs.unlink(tempInput, () => {}); }
});

// ---------------------------------------------------------------- Telegram Media Browser (Step 3)
// Browse media in the signed-in user's own dialogs, preview it through an
// authenticated endpoint, and explicitly import selected messages into Cloud.
// Telegram session strings and peer access hashes never leave the server.

const TG_MEDIA_MAX_BYTES = 100 * 1024 * 1024;

async function findOwnedTelegramDialog(client, chatId) {
  const dialogs = await client.getDialogs({ limit: 200 });
  const dialog = (dialogs || []).find((item) => String(item.id) === String(chatId));
  if (!dialog) throw new Error('This conversation is not available in your Telegram dialog list.');
  return dialog;
}

function telegramMediaDetails(message, chatId) {
  const document = message?.media?.document || message?.document || null;
  const photo = message?.media?.photo || null;
  if (!document && !photo) return null;
  const attributes = document?.attributes || [];
  const fileName = attributes.find((item) => item?.fileName)?.fileName;
  const video = attributes.some((item) => item?.className === 'DocumentAttributeVideo' || item?.roundMessage);
  const audio = attributes.some((item) => item?.className === 'DocumentAttributeAudio');
  const rawMime = document?.mimeType || (photo ? 'image/jpeg' : 'application/octet-stream');
  const mime = (!rawMime || rawMime === 'application/octet-stream') && fileName ? inferMimeFromFilename(fileName) : rawMime;
  const extension = mime === 'image/jpeg' ? '.jpg' : (mime.split('/')[1] ? `.${mime.split('/')[1].replace(/[^a-z0-9]/gi, '')}` : '');
  const name = fileName || (photo ? `telegram-photo-${chatId}-${message.id}${extension}` : `telegram-media-${chatId}-${message.id}${extension}`);
  const size = Number(document?.size || photo?.sizes?.at?.(-1)?.size || 0);
  return {
    name: sanitizeFileName(name) || `telegram-media-${message.id}`,
    mime,
    size,
    category: photo ? 'images' : video ? 'videos' : audio ? 'audio' : classifyServerCategory(mime, name),
    kind: photo ? 'photo' : video ? 'video' : audio ? 'audio' : 'file',
  };
}

async function downloadTelegramMessageMedia(client, chatId, messageId) {
  await findOwnedTelegramDialog(client, chatId);
  const peer = await resolveTelegramPeer(client, chatId, null);
  const found = await client.getMessages(peer, { ids: [Number(messageId)] });
  const message = found?.[0];
  if (!message || !message.media) throw new Error('Media message was not found in this conversation.');
  const details = telegramMediaDetails(message, chatId);
  if (!details) throw new Error('This Telegram message does not contain a supported file.');
  if (details.size > TG_MEDIA_MAX_BYTES) throw new Error('Files over 100 MB cannot be previewed or imported from Telegram in this update.');
  const downloaded = await client.downloadMedia(message, {});
  if (!downloaded) throw new Error('Telegram could not download this media.');
  const bytes = Buffer.from(downloaded);
  if (bytes.length > TG_MEDIA_MAX_BYTES) throw new Error('Downloaded media exceeds the 100 MB limit for this update.');
  return { message, details: { ...details, size: bytes.length }, bytes };
}

app.get('/api/telegram/chats/:id/messages/:messageId/media', requireTelegramApiAuth, async (req, res) => {
  const chatId = String(req.params.id || '');
  const messageId = String(req.params.messageId || '');
  if (!/^-?\d{1,25}$/.test(chatId) || !/^\d{1,15}$/.test(messageId)) {
    return res.status(400).json({ error: 'Invalid Telegram chat or message id.' });
  }
  if (req.auth.mode !== 'tdlib' && (!req.auth.sessionString || !hasTelegramApiKeys())) return tgUnavailable(res);
  try {
    let media;
    if (req.auth.mode === 'tdlib') {
      const record = await tdlibManager.getClient(req.auth.telegramUserId);
      const downloaded = await tdlibTelegramService.downloadMessageMedia(record.client, chatId, messageId, { priority: 32 });
      if (Number(downloaded.size) > TG_MEDIA_MAX_BYTES) throw new Error('Downloaded media exceeds the 100 MB limit for this update.');
      const stat = await fs.promises.stat(downloaded.path);
      if (stat.size > TG_MEDIA_MAX_BYTES) throw new Error('Downloaded media exceeds the 100 MB limit for this update.');
      const bytes = await fs.promises.readFile(downloaded.path);
      await tdlibTelegramService.deleteDownloadedFile(record.client, downloaded.file?.id).catch((cleanupError) => console.warn('[Tale API] TDLib preview cache cleanup failed:', cleanupError?.message || cleanupError));
      const content = downloaded.message.content || {};
      const rawName = content.document?.file_name || content.video?.file_name || content.audio?.file_name || `telegram-media-${messageId}`;
      const mime = downloaded.mime || inferMimeFromFilename(rawName);
      media = { bytes, details: { name: sanitizeFileName(rawName), mime } };
    } else {
      media = await withTelegramClient(req.auth.sessionString, (client) => downloadTelegramMessageMedia(client, chatId, messageId));
    }
    if (!media) return tgUnavailable(res);
    const asDownload = req.query.download === '1';
    res.setHeader('Content-Type', media.details.mime || 'application/octet-stream');
    res.setHeader('Content-Length', String(media.bytes.length));
    res.setHeader('Content-Disposition', `${asDownload ? 'attachment' : 'inline'}; filename="${media.details.name.replace(/["\\\r\n]/g, '_')}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.send(media.bytes);
  } catch (error) {
    const status = /not available in your Telegram dialog|not found|does not contain|over 100 MB|exceeds the 100 MB/i.test(error?.message || '') ? 404 : 502;
    res.status(status).json({ error: error?.message || 'Telegram media could not be loaded.' });
  }
});

app.post('/api/telegram/chats/:id/messages/:messageId/save', requireTelegramApiAuth, async (req, res) => {
  const chatId = String(req.params.id || '');
  const messageId = String(req.params.messageId || '');
  if (!/^-?\d{1,25}$/.test(chatId) || !/^\d{1,15}$/.test(messageId)) {
    return res.status(400).json({ error: 'Invalid Telegram chat or message id.' });
  }
  if (req.auth.mode !== 'tdlib' && (!req.auth.sessionString || !hasTelegramApiKeys())) return tgUnavailable(res);
  const folderId = req.body?.folderId ? String(req.body.folderId) : null;
  const folder = folderId ? await getOwnedFolder(folderId, req.auth.userId) : null;
  if (folderId && !folder) return res.status(404).json({ error: 'Destination folder was not found.' });

  // Telegram media is downloaded straight to a temporary disk file. This avoids
  // holding large videos/documents in Node memory while importing them.
  const diskName = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}-telegram-import.tmp`;
  const diskPath = path.join(os.tmpdir(), diskName);
  try {
    let imported;
    if (req.auth.mode === 'tdlib') {
      const client = await getRequestTdlibClient(req);
      const message = await tdlibTelegramService.getRawMessage(client, chatId, messageId);
      const content = message.content || {};
      const kind = String(content._ || '');
      const mediaFile = kind === 'messageDocument' ? content.document?.document
        : kind === 'messageVideo' ? content.video?.video
        : kind === 'messagePhoto' ? content.photo?.sizes?.at?.(-1)?.photo
        : kind === 'messageAudio' ? content.audio?.audio
        : kind === 'messageAnimation' ? content.animation?.animation
        : kind === 'messageVoiceNote' ? content.voice_note?.voice
        : kind === 'messageVideoNote' ? content.video_note?.video : null;
      if (!mediaFile) throw new Error('This Telegram message does not contain a supported file.');
      const rawName = content.document?.file_name || content.video?.file_name || content.audio?.file_name || `telegram-media-${messageId}`;
      const mime = content.document?.mime_type || content.video?.mime_type || content.audio?.mime_type || inferMimeFromFilename(rawName);
      const size = Number(mediaFile.size || 0);
      const category = classifyServerCategory(mime, rawName);
      const isVideo = category === 'videos' || String(mime).startsWith('video/') || kind === 'messageVideo' || kind === 'messageVideoNote' || kind === 'messageAnimation';
      const maxImportBytes = 2 * 1024 * 1024 * 1024;
      if (size > maxImportBytes) throw new Error('Telegram media exceeds the 2 GB import limit.');
      // Videos remain Telegram-backed: do not download/copy them to Railway uploads.
      if (isVideo) imported = { details: { name: sanitizeFileName(rawName), mime, size, category }, sha256: null, isVideo: true };
      else {
        const downloaded = await tdlibTelegramService.downloadMessageMedia(client, chatId, messageId, { priority: 32 });
        const stat = await fs.promises.stat(downloaded.path);
        if (!stat.isFile() || stat.size <= 0 || stat.size > maxImportBytes) throw new Error('Telegram media is empty or exceeds the 2 GB import limit.');
        await fs.promises.copyFile(downloaded.path, diskPath);
        await tdlibTelegramService.deleteDownloadedFile(client, downloaded.file?.id).catch((cleanupError) => console.warn('[Tale API] TDLib import cache cleanup failed:', cleanupError?.message || cleanupError));
        const hash = crypto.createHash('sha256');
        for await (const chunk of fs.createReadStream(diskPath)) hash.update(chunk);
        imported = { details: { name: sanitizeFileName(downloaded.fileName || rawName), mime: downloaded.mime || mime, size: stat.size, category }, sha256: hash.digest('hex'), isVideo: false };
      }
    } else {
      imported = await withTelegramClient(req.auth.sessionString, async (client) => {
        await findOwnedTelegramDialog(client, chatId);
        const peer = await resolveTelegramPeer(client, chatId, null);
        const found = await client.getMessages(peer, { ids: [Number(messageId)] });
        const message = found?.[0];
        if (!message || !message.media) throw new Error('Media message was not found in this conversation.');
        const details = telegramMediaDetails(message, chatId);
        if (!details) throw new Error('This Telegram message does not contain a supported file.');
        const maxImportBytes = 2 * 1024 * 1024 * 1024;
        if (details.size > maxImportBytes) throw new Error('Telegram media exceeds the 2 GB import limit.');
        await client.downloadMedia(message, { outputFile: diskPath });
        const stat = await fs.promises.stat(diskPath);
        if (!stat.isFile() || stat.size <= 0 || stat.size > maxImportBytes) throw new Error('Telegram returned an empty or oversized media file.');
        const hash = crypto.createHash('sha256');
        for await (const chunk of fs.createReadStream(diskPath)) hash.update(chunk);
        return { details: { ...details, size: stat.size }, sha256: hash.digest('hex') };
      });
    }
    if (!imported) return tgUnavailable(res);

    const existingData = await listUserCloudData(req.auth.userId);
    const duplicate = [...(existingData.files || []), ...(existingData.trashedFiles || []), ...(existingData.vaultFiles || [])]
      .find((file) => String(file.tgChatId || '') === chatId && Number(file.tgMessageId) === Number(messageId));
    if (duplicate) {
      fs.unlink(diskPath, () => {});
      return res.status(409).json({ error: 'This Telegram file is already saved in TaleCloud.', fileId: duplicate.id });
    }

    const isImportedVideo = Boolean(imported.isVideo) || imported.details.category === 'videos' || String(imported.details.mime || '').startsWith('video/');
    const finalName = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}-${path.basename(imported.details.name).replace(/[^\w.() -]/g, '_')}`;
    const finalPath = path.join(UPLOADS_DIR, finalName);
    if (isImportedVideo) await fs.promises.unlink(diskPath).catch(() => {});
    else await fs.promises.rename(diskPath, finalPath);
    let file;
    try {
      file = await createCloudFile({
        userId: req.auth.userId,
        folderId: folderId || null,
        name: imported.details.name,
        size: imported.details.size,
        mime: imported.details.mime,
        category: imported.details.category,
        target: 'cloud',
        storageMode: 'telegram',
        localPath: isImportedVideo ? null : finalName,
        tgChatId: chatId,
        tgMessageId: Number(messageId),
        sha256: imported.sha256,
      });
    } catch (error) {
      if (!isImportedVideo) fs.unlink(finalPath, () => {});
      throw error;
    }
    await logActivity({
      userId: req.auth.userId,
      userName: req.auth.name || 'Tale user',
      userHandle: req.auth.handle || '',
      userPhone: req.auth.phone || '',
      action: 'TELEGRAM_MEDIA_IMPORTED',
      details: `Saved ${imported.details.name} from Telegram to TaleCloud`,
      meta: { chatId, messageId, fileId: file?.id || null },
    }).catch((activityError) => console.warn('[Tale API] Telegram import activity log failed:', activityError?.message || activityError));
    res.status(201).json({ ok: true, file: { id: file?.id, name: imported.details.name, size: imported.details.size, category: imported.details.category, folderId: folderId || null } });
  } catch (error) {
    fs.unlink(diskPath, () => {});
    const status = /not available in your Telegram dialog|not found|does not contain|exceeds the 2 GB/i.test(error?.message || '') ? 404 : 502;
    res.status(status).json({ error: error?.message || 'Telegram file could not be saved.' });
  }
});

// ---------- Serve TaleCloud Frontend ----------
const DIST_DIR = path.join(__dirname, '..', 'dist');

// Service worker and manifest headers (Step 15).
//
// The worker file itself must never be cached long: a stale /sw.js keeps users
// on a stale build for as long as the browser keeps it, because the update check
// compares bytes. The manifest is equally load-bearing for installability.
app.get('/sw.js', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  // A service worker registered from a path is scoped to that path; serving it
  // with the right type avoids a strict MIME check in some browsers.
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Service-Worker-Allowed', '/');
  next();
});

app.get('/manifest.webmanifest', (req, res, next) => {
  res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  next();
});

app.use(express.static(DIST_DIR));

// React SPA fallback
app.use((req, res, next) => {
  if (req.path === '/api' || req.path.startsWith('/api/')) {
    return next();
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return next();
  }

  res.sendFile(path.join(DIST_DIR, 'index.html'), (err) => {
    if (err) next(err);
  });
});

// ---------- Start Server ----------
app.listen(PORT, '0.0.0.0', async () => {
  const db = await getDbStatus();

  console.log(
    `[Tale API] Listening on http://0.0.0.0:${PORT} (DB: ${db.mode})`
  );
});
