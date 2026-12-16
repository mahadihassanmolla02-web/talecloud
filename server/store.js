import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const ENV_PATH = path.join(ROOT_DIR, '.env');
// TALECLOUD_DATA_DIR lets the integration tests (and isolated deployments) point
// the local JSON store at a throwaway directory instead of server/data.
const DATA_DIR = process.env.TALECLOUD_DATA_DIR
  ? path.resolve(String(process.env.TALECLOUD_DATA_DIR))
  : path.join(__dirname, 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');

function initSupabaseClient(url = '', key = '') {
  const cleanUrl = String(url || '').trim();
  const cleanKey = String(key || '').trim();
  if (!cleanUrl.startsWith('http') || cleanKey.length < 20) return null;
  return createClient(cleanUrl, cleanKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

let supabase = initSupabaseClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

export const DEFAULT_STORE = {
  vaults: [],
  settings: {
    proEnabled: true,
    showLandingProCard: true,
    currencySymbol: '৳',
    originalPrice: 990,
    salePrice: 396,
    paymentNote: 'bKash / Nagad in Bangladesh · PayPal worldwide · no sign-in needed',
    paymentMethods: {
      bkash: true,
      nagad: true,
      paypal: true,
    },
    bkashNumber: '01700-000000',
    nagadNumber: '01700-000000',
    features: {
      freeFolderLimit: 20,
      freeColorLimit: 3,
      silverGlassProOnly: true,
      linkedChannelsProOnly: true,
      autoBackupProOnly: true,
      adsForFreeUsers: true,
    },
  },
  promoCodes: [
    {
      code: 'TALEPRO',
      label: 'Launch Lifetime Pass',
      maxUses: 100,
      usedCount: 0,
      active: true,
      createdAt: Date.now(),
    },
  ],
  users: [
    {
      id: 'demo-mahadi',
      name: 'Mahadi Hassan Molla',
      handle: '@mahadi9911',
      phone: '+8801712345678',
      pro: false,
      joinedAt: Date.now(),
      lastLoginAt: Date.now(),
    },
  ],
  paymentRequests: [],
  activityLogs: [],
  folders: [],
  files: [],
  faceGroups: [],
  pendingUploads: [],
  shares: [],
};

function normalizeDigits(phone = '') {
  return String(phone).replace(/\D/g, '');
}

function mergeSettings(incoming = {}) {
  return {
    ...DEFAULT_STORE.settings,
    ...incoming,
    paymentMethods: {
      ...DEFAULT_STORE.settings.paymentMethods,
      ...(incoming.paymentMethods || {}),
    },
    features: {
      ...DEFAULT_STORE.settings.features,
      ...(incoming.features || {}),
    },
  };
}

function ensureLocalStore() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(STORE_PATH)) {
    // Same rule as every other write: never in place. A first run that is
    // interrupted must leave no file at all, not a truncated one that the next
    // read would then have to call damaged.
    const temp = `${STORE_PATH}.seed`;
    fs.writeFileSync(temp, JSON.stringify(DEFAULT_STORE, null, 2), 'utf8');
    fs.renameSync(temp, STORE_PATH);
  }
}

/**
 * A damaged store used to read as an empty one.
 *
 * A truncated write -- power loss, a full disk, a kill mid-write -- leaves
 * invalid JSON. `JSON.parse` threw, the catch returned DEFAULT_STORE, and the
 * next write made that emptiness permanent: every file, user, folder and share
 * gone, with no error anywhere. Losing the database quietly is the worst
 * possible failure for a file manager.
 *
 * So damage is now loud: the bad file is copied aside for recovery, the process
 * logs why, and the read throws instead of pretending the account is empty.
 */
function readStoreFile() {
  const raw = fs.readFileSync(STORE_PATH, 'utf8');
  try {
    return JSON.parse(raw);
  } catch (error) {
    const backupPath = `${STORE_PATH}.corrupt-${Date.now()}`;
    try { fs.copyFileSync(STORE_PATH, backupPath); } catch { /* best effort */ }
    console.error(
      `[TaleCloud] store.json is not valid JSON (${error?.message || error}). ` +
      `Nothing was loaded, because treating it as empty would erase every record. ` +
      `A copy was kept at ${backupPath}. Restore a backup, or repair the file, then restart.`
    );
    throw new Error(`The local store is damaged and was not loaded. A copy was kept at ${backupPath}.`);
  }
}

let storeDamageReported = false;

/**
 * True once the store has been found damaged in this process.
 * The health route reports it; nothing else guesses.
 */
export function localStoreIsDamaged() {
  return storeDamageReported;
}

export function readLocalStore() {
  ensureLocalStore();
  try {
    const parsed = readStoreFile();
    return {
      settings: mergeSettings(parsed.settings || {}),
      promoCodes: Array.isArray(parsed.promoCodes) ? parsed.promoCodes : DEFAULT_STORE.promoCodes,
      users: Array.isArray(parsed.users) ? parsed.users : DEFAULT_STORE.users,
      paymentRequests: Array.isArray(parsed.paymentRequests) ? parsed.paymentRequests : [],
      activityLogs: Array.isArray(parsed.activityLogs) ? parsed.activityLogs : [],
      folders: Array.isArray(parsed.folders) ? parsed.folders : [],
      files: Array.isArray(parsed.files) ? parsed.files : [],
      faceGroups: Array.isArray(parsed.faceGroups) ? parsed.faceGroups : [],
      pendingUploads: Array.isArray(parsed.pendingUploads) ? parsed.pendingUploads : [],
      vaults: Array.isArray(parsed.vaults) ? parsed.vaults : [],
      shares: Array.isArray(parsed.shares) ? parsed.shares : [],
    };
  } catch (error) {
    // A missing file is a first run. Anything else is damage and must not be
    // disguised as an empty account.
    if (error?.code === 'ENOENT') return structuredClone(DEFAULT_STORE);
    storeDamageReported = true;
    throw error;
  }
}

export function writeLocalStore(data) {
  ensureLocalStore();
  // Write to a sibling and rename. rename is atomic on every filesystem this
  // runs on, so a crash leaves either the old file or the new one, never half
  // of either. The previous code wrote in place: a kill mid-write produced
  // exactly the damaged file described above.
  const temp = `${STORE_PATH}.tmp`;
  const handle = fs.openSync(temp, 'w');
  try {
    fs.writeFileSync(handle, JSON.stringify(data, null, 2), 'utf8');
    fs.fsyncSync(handle); // the bytes must be on disk before the rename
  } finally {
    fs.closeSync(handle);
  }
  fs.renameSync(temp, STORE_PATH);
  return data;
}

// ---------- Row Mappers for Supabase ----------

const mapDbUser = (row) => ({
  id: row.id,
  name: row.name,
  handle: row.handle,
  phone: row.phone,
  pro: Boolean(row.pro),
  joinedAt: Number(row.joined_at || Date.now()),
  lastLoginAt: Number(row.last_login_at || Date.now()),
});

const mapDbPromo = (row) => ({
  code: row.code,
  label: row.label,
  maxUses: Number(row.max_uses || 0),
  usedCount: Number(row.used_count || 0),
  active: Boolean(row.active),
  createdAt: Number(row.created_at || Date.now()),
});

const mapDbPayment = (row) => ({
  id: row.id,
  userId: row.user_id,
  userName: row.user_name,
  userHandle: row.user_handle,
  userPhone: row.user_phone,
  method: row.method,
  senderNumber: row.sender_number,
  transactionId: row.transaction_id,
  amount: Number(row.amount || 0),
  currency: row.currency || '৳',
  status: row.status,
  createdAt: Number(row.created_at || Date.now()),
  reviewedAt: row.reviewed_at ? Number(row.reviewed_at) : null,
});

const mapDbActivity = (row) => ({
  id: row.id,
  userId: row.user_id,
  userName: row.user_name,
  userHandle: row.user_handle,
  userPhone: row.user_phone,
  action: row.action,
  details: row.details || '',
  meta: row.meta || {},
  createdAt: Number(row.created_at || Date.now()),
});

const mapDbFolder = (row) => ({
  id: row.id,
  userId: row.user_id,
  parentId: row.parent_id || null,
  name: row.name,
  color: row.color || 'blue',
  linked: Boolean(row.linked),
  tgChatId: row.tg_chat_id || null,
  tgAccessHash: row.tg_access_hash || null,
  createdAt: Number(row.created_at || Date.now()),
});

const mapDbFile = (row) => ({
  id: row.id,
  userId: row.user_id,
  folderId: row.folder_id || null,
  name: row.name,
  size: Number(row.size || 0),
  mime: row.mime || 'application/octet-stream',
  category: row.category || 'other',
  target: row.target || 'cloud',
  starred: Boolean(row.starred),
  // Step 13: the digest recorded when the file was stored, so integrity can be
  // checked long after the upload finished.
  sha256: row.sha256 ? String(row.sha256).toLowerCase() : null,
  shared: Boolean(row.shared),
  trashed: Boolean(row.trashed),
  // Step 8: when the file entered the bin, so the 30-day clock and the
  // "days remaining" badge have something to work from.
  trashedAt: row.trashed_at ? Number(row.trashed_at) : null,
  tag: row.tag || null,
  storageMode: row.storage_mode || 'local',
  // Step 16: where the bytes live. A row may hold more than one copy.
  supabaseKey: row.supabase_key || null,
  supabaseBucket: row.supabase_bucket || null,
  mirroredAt: row.mirrored_at ? Number(row.mirrored_at) : null,
  mirrorError: row.mirror_error || null,
  localPath: row.local_path || row.local_filename || null,
  tgChatId: row.tg_chat_id || row.telegram_chat_id || null,
  tgMessageId: (row.tg_message_id || row.telegram_message_id) ? Number(row.tg_message_id || row.telegram_message_id) : null,
  createdAt: Number(row.created_at || Date.now()),
  // Telefy-style E2E: true when the bytes on disk/Telegram are a TCE2 container
  // the server cannot read. Absent/false for every legacy row.
  e2e: row.e2e === true || row.e2e === 't' || row.e2e === 'true',
});

// ---------- Database Status Check ----------

/**
 * Step 14 — real schema verification.
 *
 * getDbStatus only proves `tale_users` is readable. Every feature added since
 * (folders, chunk uploads, vault, bin, shares, integrity) lives in its own table
 * or column, and a missing one fails at the moment a user needs it — mid-upload,
 * mid-restore, mid-share. This checks each piece individually so the answer is
 * "table X is missing" rather than "something went wrong".
 */
export async function verifyCloudSchema() {
  if (!supabase) {
    return {
      mode: 'local',
      canVerify: false,
      // The local JSON store has no migrations, so it is not "unready" — there
      // is simply nothing to verify. Reporting ready: false here made every
      // self-hosted install look broken.
      ready: true,
      message: 'Local store: no migration required. Every feature works without Supabase.',
      checks: [],
    };
  }

  const checks = [];

  // One probe per table, listing every column that table must have. A single
  // select can therefore distinguish "table missing" from "column missing",
  // which are different repairs.
  const probe = async (name, columns, feature) => {
    const { error } = await supabase.from(name).select(columns.join(',')).limit(1);
    const ok = !error;
    if (ok) {
      checks.push({ id: `table:${name}`, label: name, kind: 'table', ok: true, detail: 'Table and required columns present.' });
      return true;
    }
    const missingColumn = /column .* does not exist|Could not find the '(.*)' column/i.test(error.message);
    checks.push({
      id: `table:${name}`,
      label: name,
      kind: missingColumn ? 'column' : 'table',
      ok: false,
      feature,
      detail: missingColumn
        ? `${name} exists but a required column is missing: ${error.message}`
        : `${name} is missing or unreachable: ${error.message}`,
      columns,
    });
    return false;
  };

  await probe('tale_users', ['id', 'name'], 'login');
  const filesOk = await probe(
    'tale_files',
    ['id', 'user_id', 'trashed', 'trashed_at', 'sha256', 'thumbnail_path', 'thumbnail_status'],
    'files, recycle bin, integrity'
  );
  // Step 16 is optional: an install without Supabase Storage must not report a
  // broken schema, so this is checked separately and never sets ready=false.
  const storageColumnsOk = await probe(
    'tale_files',
    ['supabase_key', 'supabase_bucket', 'mirrored_at', 'mirror_error'],
    'supabase storage mirror'
  ).catch(() => false);
  const foldersOk = await probe('tale_folders', ['id', 'user_id', 'parent_id'], 'nested folders');
  const chunksOk = await probe(
    'tale_chunk_uploads',
    ['id', 'user_id', 'client_sha256', 'folder_id', 'target'],
    'large uploads'
  );
  // The vault stores split scrypt parameters, not a single hash column.
  const vaultOk = await probe('tale_vaults', ['user_id', 'kind', 'algo', 'salt', 'hash'], 'private vault');
  const sharesOk = await probe('tale_shares', ['id', 'file_id', 'owner_id', 'token', 'revoked'], 'sharing');
  // Step 21 (Telefy-style E2E) is optional like the storage mirror: an
  // un-migrated database keeps serving every legacy feature. Checked outside
  // `probe` on purpose so a missing e2e column never lands in `checks`/`failing`
  // and never flips `ready` to false.
  let e2eOk = false;
  try {
    const [filesE2E, vaultE2E] = await Promise.all([
      supabase.from('tale_files').select('e2e').limit(1),
      supabase.from('tale_vaults').select('key_material').limit(1),
    ]);
    e2eOk = !filesE2E.error && !vaultE2E.error;
  } catch {
    e2eOk = false;
  }

  // When a table probe fails, say which migration repairs it. These are the
  // only files the user ever needs to run.
  if (!filesOk) {
    const check = checks.find((c) => c.id === 'table:tale_files');
    check.fix = 'Run supabase/SETUP-ALL.sql (or 20261209_step8_recycle_bin.sql + 20261209_step13_file_integrity.sql).';
  }

  const failed = checks.filter((check) => !check.ok);
  const features = {
    files: filesOk,
    folders: foldersOk,
    largeUploads: chunksOk,
    vault: vaultOk,
    recycleBin: filesOk,
    sharing: sharesOk,
    integrity: filesOk,
  };

  return {
    mode: 'supabase',
    canVerify: true,
    ready: failed.length === 0,
    // Reported separately from `ready` because the mirror is an optional
    // feature: a database without it still serves every other view.
    storageMirror: storageColumnsOk,
    // Also separate: E2E is additive, so a pre-2026-12-11 database is "legacy",
    // not "broken".
    e2e: e2eOk,
    features,
    message: failed.length === 0
      ? 'Every table and column the current server needs is present.'
      : `${failed.length} item(s) need attention before those features will work in Supabase.`,
    checks,
    failing: failed,
  };
}

export async function getDbStatus() {
  if (!supabase) {
    return {
      mode: 'local',
      configured: false,
      connected: false,
      schemaReady: false,
      message: 'Using local JSON storage (set SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY in .env to enable cloud backup).',
    };
  }

  try {
    const { error } = await supabase.from('tale_users').select('id').limit(1);
    if (error) {
      return {
        mode: 'local-fallback',
        configured: true,
        connected: true,
        schemaReady: false,
        error: error.message,
        message: `Supabase error: ${error.message} — Make sure you used the service_role secret key from the same project and ran supabase/schema.sql.`,
      };
    }
    return {
      mode: 'supabase',
      configured: true,
      connected: true,
      schemaReady: true,
      message: 'Connected to Supabase PostgreSQL live cloud database.',
    };
  } catch (err) {
    return {
      mode: 'local-fallback',
      configured: true,
      connected: false,
      schemaReady: false,
      error: err?.message || 'Connection failed',
      message: 'Could not reach Supabase; using local JSON backup.',
    };
  }
}

async function canUseSupabase() {
  if (!supabase) return false;
  const status = await getDbStatus();
  return status.mode === 'supabase';
}

// ---------- Settings ----------

export async function getSettings() {
  if (await canUseSupabase()) {
    const { data, error } = await supabase
      .from('tale_settings')
      .select('config')
      .eq('id', 'default')
      .maybeSingle();

    if (!error && data?.config) {
      return mergeSettings(data.config);
    }
    if (!error && !data) {
      const defaults = mergeSettings({});
      await supabase
        .from('tale_settings')
        .upsert({ id: 'default', config: defaults, updated_at: new Date().toISOString() });
      return defaults;
    }
  }
  return readLocalStore().settings;
}

export async function saveSettings(incoming = {}) {
  const current = await getSettings();
  const next = {
    ...current,
    ...incoming,
    paymentMethods: {
      ...current.paymentMethods,
      ...(incoming.paymentMethods || {}),
    },
    features: {
      ...current.features,
      ...(incoming.features || {}),
    },
  };

  // Always update local backup too
  const local = readLocalStore();
  local.settings = next;
  writeLocalStore(local);

  if (await canUseSupabase()) {
    await supabase
      .from('tale_settings')
      .upsert({ id: 'default', config: next, updated_at: new Date().toISOString() });
  }

  return next;
}

// ---------- Users ----------

export async function upsertTelegramUser(user) {
  const now = Date.now();
  const tailPhone = normalizeDigits(user.phone || '').slice(-10);

  if (await canUseSupabase()) {
    const { data: allUsers } = await supabase.from('tale_users').select('*');
    const existing = (allUsers || []).find(
      (u) =>
        (user.id && u.id === user.id) ||
        (tailPhone && normalizeDigits(u.phone).slice(-10) === tailPhone)
    );

    if (existing) {
      const updated = {
        ...existing,
        name: user.name || existing.name,
        handle: user.handle || existing.handle,
        phone: user.phone || existing.phone,
        last_login_at: now,
      };
      await supabase.from('tale_users').update(updated).eq('id', existing.id);
      return mapDbUser(updated);
    }

    const created = {
      id: user.id || `tg-${now}`,
      name: user.name || 'Telegram User',
      handle: user.handle || user.phone || '@user',
      phone: user.phone || '',
      pro: Boolean(user.pro || false),
      joined_at: now,
      last_login_at: now,
    };
    await supabase.from('tale_users').insert(created);
    return mapDbUser(created);
  }

  const store = readLocalStore();
  const idx = store.users.findIndex(
    (u) =>
      (user.id && u.id === user.id) ||
      (tailPhone && normalizeDigits(u.phone).slice(-10) === tailPhone)
  );

  if (idx >= 0) {
    store.users[idx] = {
      ...store.users[idx],
      name: user.name || store.users[idx].name,
      handle: user.handle || store.users[idx].handle,
      phone: user.phone || store.users[idx].phone,
      lastLoginAt: now,
    };
    writeLocalStore(store);
    return store.users[idx];
  }

  const created = {
    id: user.id || `tg-${now}`,
    name: user.name || 'Telegram User',
    handle: user.handle || user.phone || '@user',
    phone: user.phone || '',
    pro: Boolean(user.pro || false),
    joinedAt: now,
    lastLoginAt: now,
  };
  store.users.unshift(created);
  writeLocalStore(store);
  return created;
}

export async function setUserPro(userId, nextPro) {
  if (await canUseSupabase()) {
    const { data: existing } = await supabase
      .from('tale_users')
      .select('*')
      .eq('id', userId)
      .maybeSingle();
    if (!existing) return null;
    await supabase.from('tale_users').update({ pro: Boolean(nextPro) }).eq('id', userId);
    const { data: list } = await supabase
      .from('tale_users')
      .select('*')
      .order('last_login_at', { ascending: false });
    return { user: mapDbUser({ ...existing, pro: Boolean(nextPro) }), users: (list || []).map(mapDbUser) };
  }

  const store = readLocalStore();
  const user = store.users.find((u) => u.id === userId);
  if (!user) return null;
  user.pro = Boolean(nextPro);
  writeLocalStore(store);
  return { user, users: store.users };
}

export async function addManualProUser({ name, handle, phone, pro = true }) {
  const user = await upsertTelegramUser({ name, handle, phone, pro });
  await setUserPro(user.id, pro);
  if (await canUseSupabase()) {
    const { data } = await supabase
      .from('tale_users')
      .select('*')
      .order('last_login_at', { ascending: false });
    return (data || []).map(mapDbUser);
  }
  return readLocalStore().users;
}

// ---------- Pro Status & Payment Requests ----------

export async function getUserProAndPaymentStatus({ id = '', handle = '', phone = '' }) {
  const tailPhone = normalizeDigits(phone).slice(-10);
  const lowerHandle = String(handle || '').toLowerCase();

  if (await canUseSupabase()) {
    const [{ data: users }, { data: payments }] = await Promise.all([
      supabase.from('tale_users').select('*'),
      supabase.from('tale_payment_requests').select('*').order('created_at', { ascending: false }),
    ]);

    const mappedUsers = (users || []).map(mapDbUser);
    const mappedPayments = (payments || []).map(mapDbPayment);

    const user =
      (id && mappedUsers.find((u) => u.id === id)) ||
      (tailPhone && mappedUsers.find((u) => normalizeDigits(u.phone).slice(-10) === tailPhone)) ||
      (lowerHandle && mappedUsers.find((u) => u.handle.toLowerCase() === lowerHandle)) ||
      null;

    const latestPaymentRequest =
      (id && mappedPayments.find((p) => p.userId === id)) ||
      (tailPhone && mappedPayments.find((p) => normalizeDigits(p.userPhone).slice(-10) === tailPhone)) ||
      (lowerHandle && mappedPayments.find((p) => p.userHandle?.toLowerCase() === lowerHandle)) ||
      null;

    return { user, isPro: Boolean(user?.pro), latestPaymentRequest };
  }

  const store = readLocalStore();
  const user =
    (id && store.users.find((u) => u.id === id)) ||
    (tailPhone && store.users.find((u) => normalizeDigits(u.phone).slice(-10) === tailPhone)) ||
    (lowerHandle && store.users.find((u) => u.handle.toLowerCase() === lowerHandle)) ||
    null;

  const latestPaymentRequest =
    (id && store.paymentRequests.find((p) => p.userId === id)) ||
    (tailPhone &&
      store.paymentRequests.find((p) => normalizeDigits(p.userPhone).slice(-10) === tailPhone)) ||
    (lowerHandle &&
      store.paymentRequests.find((p) => p.userHandle?.toLowerCase() === lowerHandle)) ||
    null;

  return { user, isPro: Boolean(user?.pro), latestPaymentRequest };
}

export async function createPaymentRequest({
  method,
  senderNumber,
  transactionId,
  userId,
  userName,
  userHandle,
  userPhone,
}) {
  const cleanTrx = String(transactionId || '').trim().toUpperCase();
  const settings = await getSettings();

  if (await canUseSupabase()) {
    const { data: existingDup } = await supabase
      .from('tale_payment_requests')
      .select('id, status')
      .eq('transaction_id', cleanTrx)
      .in('status', ['pending', 'approved'])
      .limit(1);

    if (existingDup && existingDup.length > 0) {
      return { error: 'This Transaction ID has already been submitted.' };
    }

    const savedUser = await upsertTelegramUser({
      id: userId || `guest-${normalizeDigits(senderNumber)}`,
      name: userName,
      handle: userHandle,
      phone: userPhone || senderNumber,
    });

    const row = {
      id: `pay-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      user_id: savedUser.id,
      user_name: savedUser.name,
      user_handle: savedUser.handle,
      user_phone: savedUser.phone,
      method,
      sender_number: senderNumber,
      transaction_id: cleanTrx,
      amount: Number(settings.salePrice || 396),
      currency: settings.currencySymbol || '৳',
      status: 'pending',
      created_at: Date.now(),
      reviewed_at: null,
    };

    await supabase.from('tale_payment_requests').insert(row);
    return { paymentRequest: mapDbPayment(row) };
  }

  const existingStore = readLocalStore();
  const duplicate = existingStore.paymentRequests.find(
    (p) =>
      p.transactionId.toUpperCase() === cleanTrx &&
      (p.status === 'pending' || p.status === 'approved')
  );
  if (duplicate) {
    return { error: 'This Transaction ID has already been submitted.' };
  }

  const savedUser = await upsertTelegramUser({
    id: userId || `guest-${normalizeDigits(senderNumber)}`,
    name: userName,
    handle: userHandle,
    phone: userPhone || senderNumber,
  });

  const store = readLocalStore();
  const paymentRequest = {
    id: `pay-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    userId: savedUser.id,
    userName: savedUser.name,
    userHandle: savedUser.handle,
    userPhone: savedUser.phone,
    method,
    senderNumber,
    transactionId: cleanTrx,
    amount: Number(store.settings.salePrice || 396),
    currency: store.settings.currencySymbol || '৳',
    status: 'pending',
    createdAt: Date.now(),
    reviewedAt: null,
  };
  store.paymentRequests.unshift(paymentRequest);
  writeLocalStore(store);
  return { paymentRequest };
}

export async function approvePaymentRequest(paymentId) {
  const now = Date.now();
  if (await canUseSupabase()) {
    const { data: row } = await supabase
      .from('tale_payment_requests')
      .select('*')
      .eq('id', paymentId)
      .maybeSingle();
    if (!row) return null;

    await supabase
      .from('tale_payment_requests')
      .update({ status: 'approved', reviewed_at: now })
      .eq('id', paymentId);

    const payment = mapDbPayment({ ...row, status: 'approved', reviewed_at: now });
    const { data: users } = await supabase.from('tale_users').select('*');
    const tailPhone = normalizeDigits(payment.userPhone).slice(-10);
    const targetUser =
      (payment.userId && (users || []).find((u) => u.id === payment.userId)) ||
      (tailPhone && (users || []).find((u) => normalizeDigits(u.phone).slice(-10) === tailPhone)) ||
      (payment.userHandle &&
        (users || []).find((u) => u.handle.toLowerCase() === payment.userHandle.toLowerCase())) ||
      null;

    if (targetUser) {
      await supabase.from('tale_users').update({ pro: true }).eq('id', targetUser.id);
    } else {
      await supabase.from('tale_users').insert({
        id: payment.userId || `pay-user-${now}`,
        name: payment.userName || 'Tale User',
        handle: payment.userHandle || '@user',
        phone: payment.userPhone || payment.senderNumber,
        pro: true,
        joined_at: now,
        last_login_at: now,
      });
    }

    const [{ data: updatedPayments }, { data: updatedUsers }] = await Promise.all([
      supabase.from('tale_payment_requests').select('*').order('created_at', { ascending: false }),
      supabase.from('tale_users').select('*').order('last_login_at', { ascending: false }),
    ]);

    return {
      payment,
      paymentRequests: (updatedPayments || []).map(mapDbPayment),
      users: (updatedUsers || []).map(mapDbUser),
    };
  }

  const store = readLocalStore();
  const payment = store.paymentRequests.find((p) => p.id === paymentId);
  if (!payment) return null;

  payment.status = 'approved';
  payment.reviewedAt = now;

  const tailPhone = normalizeDigits(payment.userPhone).slice(-10);
  const user =
    (payment.userId && store.users.find((u) => u.id === payment.userId)) ||
    (tailPhone && store.users.find((u) => normalizeDigits(u.phone).slice(-10) === tailPhone)) ||
    (payment.userHandle &&
      store.users.find((u) => u.handle.toLowerCase() === payment.userHandle.toLowerCase())) ||
    null;

  if (user) {
    user.pro = true;
  } else {
    store.users.unshift({
      id: payment.userId || `pay-user-${now}`,
      name: payment.userName || 'Tale User',
      handle: payment.userHandle || '@user',
      phone: payment.userPhone || payment.senderNumber,
      pro: true,
      joinedAt: now,
      lastLoginAt: now,
    });
  }

  writeLocalStore(store);
  return { payment, paymentRequests: store.paymentRequests, users: store.users };
}

export async function rejectPaymentRequest(paymentId) {
  const now = Date.now();
  if (await canUseSupabase()) {
    const { data: row } = await supabase
      .from('tale_payment_requests')
      .select('*')
      .eq('id', paymentId)
      .maybeSingle();
    if (!row) return null;

    await supabase
      .from('tale_payment_requests')
      .update({ status: 'rejected', reviewed_at: now })
      .eq('id', paymentId);

    const { data: list } = await supabase
      .from('tale_payment_requests')
      .select('*')
      .order('created_at', { ascending: false });
    return {
      payment: mapDbPayment({ ...row, status: 'rejected', reviewed_at: now }),
      paymentRequests: (list || []).map(mapDbPayment),
    };
  }

  const store = readLocalStore();
  const payment = store.paymentRequests.find((p) => p.id === paymentId);
  if (!payment) return null;
  payment.status = 'rejected';
  payment.reviewedAt = now;
  writeLocalStore(store);
  return { payment, paymentRequests: store.paymentRequests };
}

// ---------- Promo Codes ----------

export async function redeemPromoCode({ code, userId, handle }) {
  const rawCode = String(code || '').trim().toUpperCase();

  if (await canUseSupabase()) {
    const { data: promo } = await supabase
      .from('tale_promo_codes')
      .select('*')
      .eq('code', rawCode)
      .maybeSingle();

    if (!promo || !promo.active) {
      return { error: 'Invalid or inactive promo code.' };
    }
    if (promo.max_uses > 0 && promo.used_count >= promo.max_uses) {
      return { error: 'This promo code has reached its redemption limit.' };
    }

    await supabase
      .from('tale_promo_codes')
      .update({ used_count: Number(promo.used_count || 0) + 1 })
      .eq('code', rawCode);

    if (userId) {
      await supabase.from('tale_users').update({ pro: true }).eq('id', userId);
    } else if (handle) {
      const { data: users } = await supabase.from('tale_users').select('id, handle');
      const found = (users || []).find(
        (u) => u.handle.toLowerCase() === String(handle).toLowerCase()
      );
      if (found) await supabase.from('tale_users').update({ pro: true }).eq('id', found.id);
    }

    return { ok: true, code: rawCode };
  }

  const store = readLocalStore();
  const promo = store.promoCodes.find((c) => c.code.toUpperCase() === rawCode);
  if (!promo || !promo.active) {
    return { error: 'Invalid or inactive promo code.' };
  }
  if (promo.maxUses > 0 && promo.usedCount >= promo.maxUses) {
    return { error: 'This promo code has reached its redemption limit.' };
  }
  promo.usedCount += 1;
  if (userId || handle) {
    const user =
      (userId && store.users.find((u) => u.id === userId)) ||
      (handle && store.users.find((u) => u.handle.toLowerCase() === String(handle).toLowerCase()));
    if (user) user.pro = true;
  }
  writeLocalStore(store);
  return { ok: true, code: rawCode };
}

export async function createPromoCode({ code, label, maxUses }) {
  const clean = String(code || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');

  if (!clean || clean.length < 3) {
    return { error: 'Code must be at least 3 characters.' };
  }

  if (await canUseSupabase()) {
    const { data: existing } = await supabase
      .from('tale_promo_codes')
      .select('code')
      .eq('code', clean)
      .maybeSingle();
    if (existing) return { error: 'This promo code already exists.' };

    const row = {
      code: clean,
      label: label || 'Custom Pro Pass',
      max_uses: Math.max(0, Number(maxUses ?? 10)),
      used_count: 0,
      active: true,
      created_at: Date.now(),
    };
    await supabase.from('tale_promo_codes').insert(row);
    const { data: list } = await supabase
      .from('tale_promo_codes')
      .select('*')
      .order('created_at', { ascending: false });
    return { promoCode: mapDbPromo(row), promoCodes: (list || []).map(mapDbPromo) };
  }

  const store = readLocalStore();
  if (store.promoCodes.some((c) => c.code.toUpperCase() === clean)) {
    return { error: 'This promo code already exists.' };
  }
  const created = {
    code: clean,
    label: label || 'Custom Pro Pass',
    maxUses: Math.max(0, Number(maxUses ?? 10)),
    usedCount: 0,
    active: true,
    createdAt: Date.now(),
  };
  store.promoCodes.unshift(created);
  writeLocalStore(store);
  return { promoCode: created, promoCodes: store.promoCodes };
}

export async function togglePromoCode(code, active) {
  const target = String(code || '').toUpperCase();
  if (await canUseSupabase()) {
    const { data: existing } = await supabase
      .from('tale_promo_codes')
      .select('*')
      .eq('code', target)
      .maybeSingle();
    if (!existing) return null;
    await supabase.from('tale_promo_codes').update({ active: Boolean(active) }).eq('code', target);
    const { data: list } = await supabase
      .from('tale_promo_codes')
      .select('*')
      .order('created_at', { ascending: false });
    return (list || []).map(mapDbPromo);
  }

  const store = readLocalStore();
  const item = store.promoCodes.find((c) => c.code.toUpperCase() === target);
  if (!item) return null;
  if (typeof active === 'boolean') item.active = active;
  writeLocalStore(store);
  return store.promoCodes;
}

export async function deletePromoCode(code) {
  const target = String(code || '').toUpperCase();
  if (await canUseSupabase()) {
    await supabase.from('tale_promo_codes').delete().eq('code', target);
    const { data: list } = await supabase
      .from('tale_promo_codes')
      .select('*')
      .order('created_at', { ascending: false });
    return (list || []).map(mapDbPromo);
  }

  const store = readLocalStore();
  store.promoCodes = store.promoCodes.filter((c) => c.code.toUpperCase() !== target);
  writeLocalStore(store);
  return store.promoCodes;
}

// ---------- Activity Tracking (What each user is doing) ----------

export async function logActivity({
  userId = '',
  userName = 'User',
  userHandle = '@user',
  userPhone = '',
  action = 'ACTION',
  details = '',
  meta = {},
}) {
  const entry = {
    id: `act-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    userId,
    userName,
    userHandle,
    userPhone,
    action: String(action || 'ACTION').toUpperCase(),
    details: String(details || ''),
    meta: meta || {},
    createdAt: Date.now(),
  };

  // Always keep recent 300 logs in local backup too
  const store = readLocalStore();
  store.activityLogs.unshift(entry);
  if (store.activityLogs.length > 300) {
    store.activityLogs = store.activityLogs.slice(0, 300);
  }
  writeLocalStore(store);

  if (await canUseSupabase()) {
    await supabase.from('tale_activity_logs').insert({
      id: entry.id,
      user_id: entry.userId,
      user_name: entry.userName,
      user_handle: entry.userHandle,
      user_phone: entry.userPhone,
      action: entry.action,
      details: entry.details,
      meta: entry.meta,
      created_at: entry.createdAt,
    });
  }

  return entry;
}

export async function getAdminOverview() {
  const dbStatus = await getDbStatus();

  if (dbStatus.mode === 'supabase') {
    const [settings, { data: promos }, { data: users }, { data: payments }, { data: logs }] =
      await Promise.all([
        getSettings(),
        supabase.from('tale_promo_codes').select('*').order('created_at', { ascending: false }),
        supabase.from('tale_users').select('*').order('last_login_at', { ascending: false }),
        supabase.from('tale_payment_requests').select('*').order('created_at', { ascending: false }),
        supabase
          .from('tale_activity_logs')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(200),
      ]);

    const mappedPromos = (promos || []).map(mapDbPromo);
    const mappedUsers = (users || []).map(mapDbUser);
    const mappedPayments = (payments || []).map(mapDbPayment);
    const mappedLogs = (logs || []).map(mapDbActivity);

    return {
      dbStatus,
      stats: {
        totalUsers: mappedUsers.length,
        proUsers: mappedUsers.filter((u) => u.pro).length,
        activeCodes: mappedPromos.filter((c) => c.active).length,
        totalRedemptions: mappedPromos.reduce((s, c) => s + (c.usedCount || 0), 0),
        pendingPayments: mappedPayments.filter((p) => p.status === 'pending').length,
        totalActivities: mappedLogs.length,
      },
      settings,
      promoCodes: mappedPromos,
      users: mappedUsers,
      paymentRequests: mappedPayments,
      activityLogs: mappedLogs,
    };
  }

  const store = readLocalStore();
  return {
    dbStatus,
    stats: {
      totalUsers: store.users.length,
      proUsers: store.users.filter((u) => u.pro).length,
      activeCodes: store.promoCodes.filter((c) => c.active).length,
      totalRedemptions: store.promoCodes.reduce((s, c) => s + (c.usedCount || 0), 0),
      pendingPayments: store.paymentRequests.filter((p) => p.status === 'pending').length,
      totalActivities: store.activityLogs.length,
    },
    settings: store.settings,
    promoCodes: store.promoCodes,
    users: store.users,
    paymentRequests: store.paymentRequests,
    activityLogs: store.activityLogs,
  };
}

export async function syncLocalToSupabase() {
  const dbStatus = await getDbStatus();
  if (dbStatus.mode !== 'supabase') {
    return { ok: false, error: dbStatus.message };
  }

  const local = readLocalStore();

  await supabase.from('tale_settings').upsert({
    id: 'default',
    config: local.settings,
    updated_at: new Date().toISOString(),
  });

  if (local.users.length) {
    await supabase.from('tale_users').upsert(
      local.users.map((u) => ({
        id: u.id,
        name: u.name,
        handle: u.handle,
        phone: u.phone,
        pro: Boolean(u.pro),
        joined_at: u.joinedAt || Date.now(),
        last_login_at: u.lastLoginAt || Date.now(),
      }))
    );
  }

  if (local.promoCodes.length) {
    await supabase.from('tale_promo_codes').upsert(
      local.promoCodes.map((c) => ({
        code: c.code,
        label: c.label,
        max_uses: c.maxUses || 0,
        used_count: c.usedCount || 0,
        active: Boolean(c.active),
        created_at: c.createdAt || Date.now(),
      }))
    );
  }

  if (local.paymentRequests.length) {
    await supabase.from('tale_payment_requests').upsert(
      local.paymentRequests.map((p) => ({
        id: p.id,
        user_id: p.userId,
        user_name: p.userName,
        user_handle: p.userHandle,
        user_phone: p.userPhone,
        method: p.method,
        sender_number: p.senderNumber,
        transaction_id: p.transactionId,
        amount: p.amount,
        currency: p.currency,
        status: p.status,
        created_at: p.createdAt,
        reviewed_at: p.reviewedAt,
      }))
    );
  }

  if (local.activityLogs.length) {
    await supabase.from('tale_activity_logs').upsert(
      local.activityLogs.map((a) => ({
        id: a.id,
        user_id: a.userId,
        user_name: a.userName,
        user_handle: a.userHandle,
        user_phone: a.userPhone,
        action: a.action,
        details: a.details,
        meta: a.meta || {},
        created_at: a.createdAt,
      }))
    );
  }

  return {
    ok: true,
    counts: {
      users: local.users.length,
      promoCodes: local.promoCodes.length,
      paymentRequests: local.paymentRequests.length,
      activityLogs: local.activityLogs.length,
    },
  };
}

function saveSupabaseEnv(url, key) {
  let content = '';
  if (fs.existsSync(ENV_PATH)) {
    content = fs.readFileSync(ENV_PATH, 'utf8');
  }
  const setKey = (text, k, v) => {
    const regex = new RegExp(`^${k}=.*$`, 'm');
    if (regex.test(text)) {
      return text.replace(regex, `${k}=${v}`);
    }
    return `${text.trimEnd()}\n${k}=${v}\n`;
  };
  content = setKey(content, 'SUPABASE_URL', url);
  content = setKey(content, 'SUPABASE_SERVICE_ROLE_KEY', key);
  fs.writeFileSync(ENV_PATH, content, 'utf8');
  process.env.SUPABASE_URL = url;
  process.env.SUPABASE_SERVICE_ROLE_KEY = key;
}

export async function connectSupabase(url, key) {
  const cleanUrl = String(url || '').trim().replace(/\/+$/, '');
  const cleanKey = String(key || '').trim();

  if (!cleanUrl.startsWith('https://') || !cleanUrl.includes('supabase')) {
    return {
      ok: false,
      error: 'Please enter a valid Supabase Project URL (e.g. https://xxxx.supabase.co).',
    };
  }

  if (cleanKey.length < 20) {
    return {
      ok: false,
      error: 'Please enter a valid Supabase Service Role / Secret Key.',
    };
  }

  const testClient = initSupabaseClient(cleanUrl, cleanKey);
  if (!testClient) {
    return { ok: false, error: 'Could not initialize Supabase client.' };
  }

  try {
    const { error } = await testClient.from('tale_users').select('id').limit(1);
    if (error) {
      return {
        ok: false,
        error: `Supabase responded: ${error.message}. Make sure you ran the SQL schema in this exact project and used the service_role / secret key.`,
      };
    }
  } catch (err) {
    return {
      ok: false,
      error: err?.message || 'Could not reach Supabase URL.',
    };
  }

  // Activate live client, persist to .env, and auto-sync local data!
  supabase = testClient;
  saveSupabaseEnv(cleanUrl, cleanKey);
  const syncResult = await syncLocalToSupabase();

  return {
    ok: true,
    syncResult,
  };
}

// ---------- Cloud Folders & Files (Telegram + Supabase + Local) ----------

async function canUseCloudTables() {
  if (!(await canUseSupabase())) return false;
  try {
    const [{ error: fErr }, { error: fileErr }] = await Promise.all([
      supabase.from('tale_folders').select('id').limit(1),
      supabase.from('tale_files').select('id').limit(1),
    ]);
    return !fErr && !fileErr;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- Vault (Step 7)
//
// A vault row holds only a salted hash plus settings — never the PIN itself.
// Keeping this in its own table/api surface means vault secrets are not part of
// the generic cloud-data payload at all.

const mapDbVault = (row) => ({
  userId: String(row.user_id),
  kind: row.kind === 'password' ? 'password' : 'pin',
  algo: row.algo || null,
  salt: row.salt || null,
  hash: row.hash || null,
  hint: row.hint || null,
  // Telefy-style E2E: JSON string holding the client-generated wrapped master
  // keys (PIN wrap + recovery wrap) and the recovery-key scrypt record. Never
  // returned by publicVault — only handed back to the owner after a successful
  // PIN or recovery-key verification.
  keyMaterial: parseKeyMaterial(row.key_material),
  createdAt: Number(row.created_at || Date.now()),
  updatedAt: Number(row.updated_at || Date.now()),
  lastUnlockedAt: row.last_unlocked_at ? Number(row.last_unlocked_at) : null,
});

/** key_material arrives as a JSON string; a corrupt value must not break reads. */
function parseKeyMaterial(raw) {
  if (!raw) return null;
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed.pinWrap && parsed.recoveryWrap && parsed.recovery ? parsed : null;
  } catch {
    return null;
  }
}

/** Returns the raw vault record (including hash fields) or null. Server-only. */
export async function getVaultRecord(userId) {
  if (!userId) return null;

  if (await canUseCloudTables()) {
    const { data, error } = await supabase
      .from('tale_vaults')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) return null;
    return data ? mapDbVault(data) : null;
  }

  const store = readLocalStore();
  const row = (store.vaults || []).find((entry) => entry.userId === userId);
  return row || null;
}

/** Create or replace a vault. The caller must pass an already-hashed secret. */
export async function upsertVaultRecord({ userId, kind, algo, salt, hash, hint = null, keyMaterial = undefined }) {
  const now = Date.now();

  if (await canUseCloudTables()) {
    const row = {
      user_id: userId,
      kind,
      algo,
      salt,
      hash,
      hint,
      updated_at: now,
    };
    // Only touch key_material when the caller passes it, so a PIN change on a
    // legacy vault cannot silently wipe E2E wraps and vice versa.
    if (keyMaterial !== undefined) {
      row.key_material = keyMaterial ? JSON.stringify(keyMaterial) : null;
    }
    const { data, error } = await supabase
      .from('tale_vaults')
      .upsert(row, { onConflict: 'user_id' })
      .select('*')
      .single();
    if (error) throw new Error(`Could not save vault: ${error.message}`);
    return mapDbVault(data);
  }

  const store = readLocalStore();
  const vaults = Array.isArray(store.vaults) ? store.vaults : [];
  const index = vaults.findIndex((entry) => entry.userId === userId);
  const record = {
    userId,
    kind,
    algo,
    salt,
    hash,
    hint,
    // Preserve existing wraps unless the caller explicitly replaces them.
    keyMaterial: keyMaterial !== undefined
      ? keyMaterial
      : (index >= 0 ? vaults[index].keyMaterial || null : null),
    createdAt: index >= 0 ? vaults[index].createdAt : now,
    updatedAt: now,
    lastUnlockedAt: index >= 0 ? vaults[index].lastUnlockedAt || null : null,
  };
  if (index >= 0) vaults[index] = record; else vaults.push(record);
  store.vaults = vaults;
  writeLocalStore(store);
  return record;
}

export async function touchVaultUnlocked(userId) {
  const now = Date.now();
  if (await canUseCloudTables()) {
    await supabase.from('tale_vaults').update({ last_unlocked_at: now }).eq('user_id', userId);
    return;
  }
  const store = readLocalStore();
  const vaults = Array.isArray(store.vaults) ? store.vaults : [];
  const index = vaults.findIndex((entry) => entry.userId === userId);
  if (index >= 0) {
    vaults[index] = { ...vaults[index], lastUnlockedAt: now };
    store.vaults = vaults;
    writeLocalStore(store);
  }
}

export async function deleteVaultRecord(userId) {
  if (await canUseCloudTables()) {
    await supabase.from('tale_vaults').delete().eq('user_id', userId);
    return;
  }
  const store = readLocalStore();
  store.vaults = (Array.isArray(store.vaults) ? store.vaults : []).filter((entry) => entry.userId !== userId);
  writeLocalStore(store);
}

export async function listUserCloudData(userId) {
  if (!userId) return { folders: [], files: [], trashedFiles: [], vaultFiles: [] };

  let folders = [];
  let allFiles = [];
  let pendingUploads = [];

  if (await canUseCloudTables()) {
    const [{ data: fRows }, { data: fileRows }, { data: uploadRows }] = await Promise.all([
      supabase
        .from('tale_folders')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: true }),
      supabase
        .from('tale_files')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false }),
      supabase
        .from('tale_chunk_uploads')
        .select('*')
        .eq('user_id', userId)
        .eq('status', 'active')
        .order('updated_at', { ascending: false })
        .then((result) => (result.error ? { data: [] } : result)),
    ]);
    folders = (fRows || []).map(mapDbFolder);
    allFiles = (fileRows || []).map(mapDbFile);
    pendingUploads = (uploadRows || []).map((row) => ({
      uploadId: row.id,
      name: row.file_name,
      size: Number(row.total_size || 0),
      folderId: row.folder_id || null,
      target: row.target || 'cloud',
      uploadedBytes: (row.received_chunks || []).reduce((sum, index) => sum + Number(row.chunk_size || 0), 0),
      chunkSize: Number(row.chunk_size || 0),
      receivedChunks: row.received_chunks || [],
      createdAt: Number(row.created_at || Date.now()),
      updatedAt: Number(row.updated_at || Date.now()),
    }));
  } else {
    const store = readLocalStore();
    folders = store.folders.filter((f) => f.userId === userId);
    allFiles = store.files.filter((f) => f.userId === userId);
    pendingUploads = (store.pendingUploads || [])
      .filter((upload) => upload.userId === userId && upload.status === 'active')
      .map((upload) => ({
        uploadId: upload.id,
        name: upload.fileName,
        size: Number(upload.totalSize || 0),
        folderId: upload.folderId || null,
        target: upload.target || 'cloud',
        uploadedBytes: (upload.receivedChunks || []).length * Number(upload.chunkSize || 0),
        chunkSize: Number(upload.chunkSize || 0),
        receivedChunks: upload.receivedChunks || [],
        createdAt: Number(upload.createdAt || Date.now()),
        updatedAt: Number(upload.updatedAt || Date.now()),
      }));
  }

  return {
    folders,
    files: allFiles.filter((f) => f.target !== 'vault' && !f.trashed),
    trashedFiles: allFiles.filter((f) => f.target !== 'vault' && f.trashed),
    vaultFiles: allFiles.filter((f) => f.target === 'vault' && !f.trashed),
    pendingUploads,
  };
}

/**
 * Step 8: every trashed file across all users that is older than the retention
 * window. Used by the hourly sweep. Rows without a trashedAt stamp are skipped
 * (we cannot prove their age, so we never auto-delete them).
 */
export async function listAllExpiredTrashedFiles(retentionMs) {
  const cutoff = Date.now() - Number(retentionMs || 0);

  if (await canUseCloudTables()) {
    const { data, error } = await supabase
      .from('tale_files')
      .select('*')
      .eq('trashed', true)
      .not('trashed_at', 'is', null)
      .lt('trashed_at', cutoff)
      .limit(500);
    if (error) return [];
    return (data || []).map(mapDbFile);
  }

  const store = readLocalStore();
  return store.files.filter((file) => (
    file.trashed
    && Number(file.trashedAt)
    && Number(file.trashedAt) < cutoff
  ));
}

export async function createCloudFolder({
  id,
  userId,
  name,
  color = 'blue',
  linked = false,
  parentId = null,
  tgChatId = null,
  tgAccessHash = null,
}) {
  const folder = {
    id: id || `fld-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    userId,
    parentId: parentId ? String(parentId) : null,
    name,
    color,
    linked: Boolean(linked),
    tgChatId: tgChatId ? String(tgChatId) : null,
    tgAccessHash: tgAccessHash ? String(tgAccessHash) : null,
    createdAt: Date.now(),
  };

  if (await canUseCloudTables()) {
    const { error } = await supabase.from('tale_folders').insert({
      id: folder.id,
      user_id: folder.userId,
      parent_id: folder.parentId,
      name: folder.name,
      color: folder.color,
      linked: folder.linked,
      tg_chat_id: folder.tgChatId,
      tg_access_hash: folder.tgAccessHash,
      created_at: folder.createdAt,
    });
    if (error) {
      console.error('[Tale API] Supabase folder insert failed:', error.message);
      throw new Error(`Supabase folder save failed: ${error.message}`);
    }
    return folder;
  }

  const store = readLocalStore();
  store.folders.push(folder);
  writeLocalStore(store);
  return folder;
}

const EDITABLE_FOLDER_FIELDS = ['name', 'color', 'parentId', 'linked'];

export async function updateCloudFolder(folderId, userId, patch = {}) {
  if (!folderId || !userId) return null;
  const allowed = {};
  if (typeof patch.linked === 'boolean') allowed.linked = patch.linked;
  if ('tgChatId' in patch) allowed.tgChatId = patch.tgChatId ? String(patch.tgChatId) : null;
  if ('tgAccessHash' in patch) allowed.tgAccessHash = patch.tgAccessHash ? String(patch.tgAccessHash) : null;
  if (typeof patch.name === 'string') allowed.name = patch.name.trim();
  if (typeof patch.color === 'string') allowed.color = patch.color.trim() || 'blue';
  if ('parentId' in patch) allowed.parentId = patch.parentId ? String(patch.parentId) : null;

  if (await canUseCloudTables()) {
    const dbPatch = {};
    if ('linked' in allowed) dbPatch.linked = allowed.linked;
    if ('tgChatId' in allowed) dbPatch.tg_chat_id = allowed.tgChatId;
    if ('tgAccessHash' in allowed) dbPatch.tg_access_hash = allowed.tgAccessHash;
    if ('name' in allowed) dbPatch.name = allowed.name;
    if ('color' in allowed) dbPatch.color = allowed.color;
    if ('parentId' in allowed) dbPatch.parent_id = allowed.parentId;
    if (!Object.keys(dbPatch).length) return getCloudFolderById(folderId);
    const { data, error } = await supabase
      .from('tale_folders')
      .update(dbPatch)
      .eq('id', folderId)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();
    if (error || !data) return null;
    return mapDbFolder(data);
  }

  const store = readLocalStore();
  const folder = store.folders.find((item) => item.id === folderId && String(item.userId) === String(userId));
  if (!folder) return null;
  Object.assign(folder, allowed);
  writeLocalStore(store);
  return folder;
}

export async function getCloudFolderById(folderId) {
  if (!folderId) return null;
  if (await canUseCloudTables()) {
    const { data } = await supabase
      .from('tale_folders')
      .select('*')
      .eq('id', folderId)
      .maybeSingle();
    return data ? mapDbFolder(data) : null;
  }
  const store = readLocalStore();
  return store.folders.find((f) => f.id === folderId) || null;
}

// Resolve the folder an entry lives in and make sure it belongs to the caller.
export async function getOwnedFolder(folderId, userId) {
  if (!folderId) return null;
  const folder = await getCloudFolderById(folderId);
  if (!folder || String(folder.userId) !== String(userId)) return null;
  return folder;
}

// A folder may only be moved inside the caller's own tree and never into
// itself or one of its own descendants (circular move protection).
export function folderIsDescendant(folders, candidateId, ancestorId) {
  if (!candidateId || !ancestorId) return false;
  const byId = new Map(folders.map((folder) => [String(folder.id), folder]));
  const seen = new Set();
  let current = byId.get(String(candidateId)) || null;
  while (current && current.parentId) {
    const parentKey = String(current.parentId);
    if (parentKey === String(ancestorId)) return true;
    if (seen.has(parentKey)) return true; // already corrupt / cyclic data
    seen.add(parentKey);
    current = byId.get(parentKey) || null;
  }
  return false;
}

export async function folderHasChildren(folderId, userId) {
  if (!folderId) return false;
  if (await canUseCloudTables()) {
    const [{ count: folderCount }, { count: fileCount }] = await Promise.all([
      supabase.from('tale_folders').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('parent_id', folderId),
      supabase.from('tale_files').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('folder_id', folderId),
    ]);
    return Boolean(folderCount) || Boolean(fileCount);
  }
  const store = readLocalStore();
  return (
    store.folders.some((f) => String(f.userId) === String(userId) && String(f.parentId) === String(folderId)) ||
    store.files.some((f) => String(f.userId) === String(userId) && String(f.folderId) === String(folderId))
  );
}

// Delete the TaleCloud folder record without deleting Telegram files.
// Its files are moved to the root and retain their Telegram chat reference.
// Child folders are lifted to the deleted folder's parent so no folder disappears.
export async function deleteCloudFolder(folderId, userId) {
  if (!folderId || !userId) return null;
  if (await canUseCloudTables()) {
    const { data: folderRow, error: folderReadError } = await supabase
      .from('tale_folders').select('*').eq('id', folderId).eq('user_id', userId).maybeSingle();
    if (folderReadError) throw new Error(`Could not read folder: ${folderReadError.message}`);
    if (!folderRow) return null;
    const folder = mapDbFolder(folderRow);
    const filePatch = { folder_id: folder.parentId || null };
    if (folder.tgChatId) filePatch.tg_chat_id = folder.tgChatId;
    const { error: filesUpdateError } = await supabase
      .from('tale_files').update(filePatch).eq('folder_id', folderId).eq('user_id', userId);
    if (filesUpdateError) throw new Error(`Could not preserve folder files: ${filesUpdateError.message}`);
    const { error: childrenUpdateError } = await supabase
      .from('tale_folders').update({ parent_id: folder.parentId || null }).eq('parent_id', folderId).eq('user_id', userId);
    if (childrenUpdateError) throw new Error(`Could not preserve child folders: ${childrenUpdateError.message}`);

    // Resumable uploads also reference tale_folders. Move their session rows
    // to the parent/root before deleting the folder, otherwise PostgreSQL's
    // tale_chunk_uploads_folder_same_user_fkey blocks the folder deletion.
    const { error: chunksUpdateError } = await supabase
      .from('tale_chunk_uploads')
      .update({ folder_id: folder.parentId || null })
      .eq('folder_id', folderId)
      .eq('user_id', userId);
    if (chunksUpdateError) throw new Error(`Could not preserve pending uploads: ${chunksUpdateError.message}`);

    const { error: deleteError } = await supabase.from('tale_folders').delete().eq('id', folderId).eq('user_id', userId);
    if (deleteError) throw new Error(`Could not delete folder: ${deleteError.message}`);
    return { ...folder, movedFiles: true, movedChildFolders: true };
  }

  const store = readLocalStore();
  const folder = store.folders.find((item) => item.id === folderId && String(item.userId) === String(userId));
  if (!folder) return null;
  let movedChildFolders = false;
  for (const child of store.folders) {
    if (String(child.parentId) === String(folderId) && String(child.userId) === String(userId)) {
      child.parentId = folder.parentId || null;
      movedChildFolders = true;
    }
  }
  for (const file of store.files) {
    if (file.folderId === folderId && String(file.userId) === String(userId)) {
      file.folderId = folder.parentId || null;
      if (!file.tgChatId && folder.tgChatId) file.tgChatId = folder.tgChatId;
    }
  }
  store.folders = store.folders.filter((item) => item.id !== folderId);
  writeLocalStore(store);
  return { ...folder, movedFiles: true, movedChildFolders };
}

export async function createCloudFile(fileObj) {
  const fileRecord = {
    id: fileObj.id || `file-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    userId: fileObj.userId,
    folderId: fileObj.folderId || null,
    name: fileObj.name,
    size: Number(fileObj.size || 0),
    mime: fileObj.mime || 'application/octet-stream',
    category: fileObj.category || 'other',
    target: fileObj.target || 'cloud',
    starred: Boolean(fileObj.starred),
    sha256: fileObj.sha256 ? String(fileObj.sha256).toLowerCase() : null,
    shared: Boolean(fileObj.shared),
    trashed: Boolean(fileObj.trashed),
    tag: fileObj.tag || null,
    storageMode: fileObj.storageMode || 'local',
    supabaseKey: fileObj.supabaseKey || null,
    supabaseBucket: fileObj.supabaseBucket || null,
    mirroredAt: fileObj.mirroredAt || null,
    mirrorError: fileObj.mirrorError || null,
    localPath: fileObj.localPath || null,
    tgChatId: fileObj.tgChatId ? String(fileObj.tgChatId) : null,
    tgMessageId: fileObj.tgMessageId ? Number(fileObj.tgMessageId) : null,
    // Telefy-style E2E: the bytes are a TCE2 container only the client can
    // open. Forced false for cloud files — an e2e cloud file would be
    // unreadable by gallery/shares/previews with no benefit.
    e2e: fileObj.target === 'vault' && fileObj.e2e === true,
    createdAt: fileObj.createdAt || Date.now(),
  };

  if (await canUseCloudTables()) {
    const { error } = await supabase.from('tale_files').insert({
      id: fileRecord.id,
      user_id: fileRecord.userId,
      folder_id: fileRecord.folderId,
      name: fileRecord.name,
      size: fileRecord.size,
      mime: fileRecord.mime,
      category: fileRecord.category,
      target: fileRecord.target,
      starred: fileRecord.starred,
      sha256: fileRecord.sha256,
      shared: fileRecord.shared,
      trashed: fileRecord.trashed,
      tag: fileRecord.tag,
      storage_mode: fileRecord.storageMode,
      supabase_key: fileRecord.supabaseKey,
      supabase_bucket: fileRecord.supabaseBucket,
      mirrored_at: fileRecord.mirroredAt,
      mirror_error: fileRecord.mirrorError,
      local_path: fileRecord.localPath,
      tg_chat_id: fileRecord.tgChatId,
      tg_message_id: fileRecord.tgMessageId,
      e2e: fileRecord.e2e,
      created_at: fileRecord.createdAt,
    });
    if (error) {
      console.error('[Tale API] Supabase file insert failed:', error.message);
      throw new Error(`Supabase file save failed: ${error.message}`);
    }
    return fileRecord;
  }

  const store = readLocalStore();
  store.files.unshift(fileRecord);
  writeLocalStore(store);
  return fileRecord;
}

export async function getCloudFileById(fileId) {
  if (!fileId) return null;
  if (await canUseCloudTables()) {
    const { data } = await supabase
      .from('tale_files')
      .select('*')
      .eq('id', fileId)
      .maybeSingle();
    return data ? mapDbFile(data) : null;
  }
  const store = readLocalStore();
  return store.files.find((f) => f.id === fileId) || null;
}

export async function updateCloudFile(fileId, patch = {}) {
  const allowed = {};
  if (typeof patch.name === 'string') allowed.name = patch.name;
  if (typeof patch.starred === 'boolean') allowed.starred = patch.starred;
  // A digest may be filled in once, but never changed: it is the reference value
  // integrity checks are compared against. Allowing an overwrite would let a
  // forged digest legitimise a corrupted file.
  if (typeof patch.sha256 === 'string' && /^[a-f0-9]{64}$/.test(patch.sha256.toLowerCase())) {
    allowed.sha256 = patch.sha256.toLowerCase();
  }

  if (allowed.sha256 !== undefined) {
    const current = await getCloudFileById(fileId);
    if (current?.sha256) {
      delete allowed.sha256;
    }
  }
  if (typeof patch.shared === 'boolean') allowed.shared = patch.shared;
  if (typeof patch.trashed === 'boolean') allowed.trashed = patch.trashed;
  if ('trashedAt' in patch) allowed.trashedAt = patch.trashedAt ? Number(patch.trashedAt) : null;
  if ('tag' in patch) allowed.tag = patch.tag;
  if ('folderId' in patch) allowed.folderId = patch.folderId;
  if ('localPath' in patch) allowed.localPath = patch.localPath || null;
  if ('tgChatId' in patch) allowed.tgChatId = patch.tgChatId || null;
  if ('tgMessageId' in patch) allowed.tgMessageId = patch.tgMessageId ? Number(patch.tgMessageId) : null;
  if ('storageMode' in patch) allowed.storageMode = patch.storageMode || 'local';
  // Step 16: mirror bookkeeping. A key may be set once the object exists; it is
  // cleared only when the object is really gone.
  if ('supabaseKey' in patch) allowed.supabaseKey = patch.supabaseKey || null;
  if ('supabaseBucket' in patch) allowed.supabaseBucket = patch.supabaseBucket || null;
  if ('mirroredAt' in patch) allowed.mirroredAt = patch.mirroredAt ? Number(patch.mirroredAt) : null;
  if ('mirrorError' in patch) allowed.mirrorError = patch.mirrorError ? String(patch.mirrorError).slice(0, 500) : null;

  if (await canUseCloudTables()) {
    const dbPatch = {};
    if ('name' in allowed) dbPatch.name = allowed.name;
    if ('starred' in allowed) dbPatch.starred = allowed.starred;
    if ('shared' in allowed) dbPatch.shared = allowed.shared;
    if ('trashed' in allowed) dbPatch.trashed = allowed.trashed;
    if ('trashedAt' in allowed) dbPatch.trashed_at = allowed.trashedAt;
    if ('tag' in allowed) dbPatch.tag = allowed.tag;
    if ('folderId' in allowed) dbPatch.folder_id = allowed.folderId;
    if ('localPath' in allowed) dbPatch.local_path = allowed.localPath;
    if ('tgChatId' in allowed) dbPatch.tg_chat_id = allowed.tgChatId;
    if ('tgMessageId' in allowed) dbPatch.tg_message_id = allowed.tgMessageId;
    if ('storageMode' in allowed) dbPatch.storage_mode = allowed.storageMode;
    if ('supabaseKey' in allowed) dbPatch.supabase_key = allowed.supabaseKey;
    if ('supabaseBucket' in allowed) dbPatch.supabase_bucket = allowed.supabaseBucket;
    if ('mirroredAt' in allowed) dbPatch.mirrored_at = allowed.mirroredAt;
    if ('mirrorError' in allowed) dbPatch.mirror_error = allowed.mirrorError;

    const { data } = await supabase
      .from('tale_files')
      .update(dbPatch)
      .eq('id', fileId)
      .select('*')
      .maybeSingle();
    return data ? mapDbFile(data) : null;
  }

  const store = readLocalStore();
  const item = store.files.find((f) => f.id === fileId);
  if (!item) return null;
  Object.assign(item, allowed);
  writeLocalStore(store);
  return item;
}

export async function deleteCloudFile(fileId) {
  if (await canUseCloudTables()) {
    const { data } = await supabase
      .from('tale_files')
      .select('*')
      .eq('id', fileId)
      .maybeSingle();
    if (!data) return null;
    const { error } = await supabase.from('tale_files').delete().eq('id', fileId);
    if (error) throw new Error(`Supabase file delete failed: ${error.message}`);
    return mapDbFile(data);
  }

  const store = readLocalStore();
  const idx = store.files.findIndex((f) => f.id === fileId);
  if (idx < 0) return null;
  const [removed] = store.files.splice(idx, 1);
  writeLocalStore(store);
  return removed;
}


// ---------- Private Face Recognition metadata ----------
// ---------------------------------------------------------------- Sharing (Step 9)
//
// A share is a capability: an unguessable token that grants read access to one
// file. The token is stored, never derived, so it can be revoked instantly.

const mapDbShare = (row) => row && ({
  id: row.id,
  fileId: row.file_id,
  ownerId: row.owner_id,
  token: row.token,
  createdAt: Number(row.created_at) || 0,
  expiresAt: row.expires_at === null || row.expires_at === undefined ? null : Number(row.expires_at),
  passwordHash: row.password_hash || null,
  maxDownloads: row.max_downloads === null || row.max_downloads === undefined ? null : Number(row.max_downloads),
  downloadCount: Number(row.download_count) || 0,
  revoked: Boolean(row.revoked),
  allowDownload: row.allow_download === undefined ? true : Boolean(row.allow_download),
});

const shareToDbRow = (share) => ({
  id: share.id,
  file_id: share.fileId,
  owner_id: share.ownerId,
  token: share.token,
  created_at: share.createdAt,
  expires_at: share.expiresAt,
  password_hash: share.passwordHash,
  max_downloads: share.maxDownloads,
  download_count: share.downloadCount,
  revoked: share.revoked,
  allow_download: share.allowDownload,
});

export async function createShare(share) {
  if (await canUseCloudTables()) {
    const { data, error } = await supabase
      .from('tale_shares')
      .insert(shareToDbRow(share))
      .select()
      .single();
    if (error) throw new Error(`Could not create share: ${error.message}`);
    return mapDbShare(data);
  }
  const store = readLocalStore();
  store.shares.push(share);
  writeLocalStore(store);
  return share;
}

export async function getShareByToken(token) {
  if (!token) return null;
  if (await canUseCloudTables()) {
    const { data, error } = await supabase
      .from('tale_shares')
      .select('*')
      .eq('token', String(token))
      .maybeSingle();
    if (error || !data) return null;
    return mapDbShare(data);
  }
  const store = readLocalStore();
  return store.shares.find((share) => share.token === String(token)) || null;
}

export async function getSharesForFile(fileId, ownerId) {
  if (await canUseCloudTables()) {
    const { data, error } = await supabase
      .from('tale_shares')
      .select('*')
      .eq('file_id', String(fileId))
      .eq('owner_id', String(ownerId))
      .order('created_at', { ascending: false });
    if (error) return [];
    return (data || []).map(mapDbShare);
  }
  const store = readLocalStore();
  return store.shares
    .filter((share) => share.fileId === String(fileId) && share.ownerId === String(ownerId))
    .sort((a, b) => b.createdAt - a.createdAt);
}

export async function listSharesForOwner(ownerId) {
  if (await canUseCloudTables()) {
    const { data, error } = await supabase
      .from('tale_shares')
      .select('*')
      .eq('owner_id', String(ownerId))
      .order('created_at', { ascending: false });
    if (error) return [];
    return (data || []).map(mapDbShare);
  }
  const store = readLocalStore();
  return store.shares
    .filter((share) => share.ownerId === String(ownerId))
    .sort((a, b) => b.createdAt - a.createdAt);
}

export async function updateShare(token, ownerId, patch = {}) {
  const dbPatch = {};
  // `null` is a meaningful value for expiresAt, so every field is tested with
  // `!== undefined` rather than truthiness.
  if (patch.revoked !== undefined) dbPatch.revoked = Boolean(patch.revoked);
  if (patch.downloadCount !== undefined) dbPatch.download_count = Number(patch.downloadCount);
  if (patch.expiresAt !== undefined) dbPatch.expires_at = patch.expiresAt === null ? null : Number(patch.expiresAt);
  if (!Object.keys(dbPatch).length) return getShareByToken(token);

  if (await canUseCloudTables()) {
    const { data, error } = await supabase
      .from('tale_shares')
      .update(dbPatch)
      .eq('token', String(token))
      .eq('owner_id', String(ownerId)) // an owner can only change their own share
      .select()
      .maybeSingle();
    if (error) return null;
    return mapDbShare(data);
  }

  const store = readLocalStore();
  const share = store.shares.find((entry) => entry.token === String(token));
  if (!share) return null;
  if (share.ownerId !== String(ownerId)) return null;
  if (patch.revoked !== undefined) share.revoked = Boolean(patch.revoked);
  if (patch.downloadCount !== undefined) share.downloadCount = Number(patch.downloadCount);
  if (patch.expiresAt !== undefined) share.expiresAt = patch.expiresAt;
  writeLocalStore(store);
  return share;
}

/** Remove every share belonging to a file (used when the file is deleted). */
export async function deleteSharesForFile(fileId, ownerId) {
  if (await canUseCloudTables()) {
    await supabase
      .from('tale_shares')
      .delete()
      .eq('file_id', String(fileId))
      .eq('owner_id', String(ownerId));
    return;
  }
  const store = readLocalStore();
  store.shares = store.shares.filter((share) => !(share.fileId === String(fileId) && share.ownerId === String(ownerId)));
  writeLocalStore(store);
}

export async function getUserFaceGroups(userId) {
  if (await canUseCloudTables()) {
    const { data, error } = await supabase.from('tale_face_groups').select('*').eq('user_id', userId);
    if (error) throw new Error(`Face database read failed: ${error.message}`);
    return (data || []).map((row) => ({
      id: row.id, userId: row.user_id, photoIds: row.photo_ids || [],
      representativeFileId: row.representative_file_id || null,
      encryptedEmbedding: row.encrypted_embedding || '', faceCount: Number(row.face_count || 0),
      updatedAt: Number(row.updated_at || Date.now()),
    }));
  }
  return readLocalStore().faceGroups.filter((g) => g.userId === userId);
}

export async function saveUserFaceGroups(userId, groups) {
  const safeGroups = groups.map((g) => ({ ...g, userId }));
  if (await canUseCloudTables()) {
    const { error: deleteError } = await supabase.from('tale_face_groups').delete().eq('user_id', userId);
    if (deleteError) throw new Error(`Face database update failed: ${deleteError.message}`);
    if (safeGroups.length) {
      const rows = safeGroups.map((g) => ({
        id: g.id, user_id: userId, photo_ids: g.photoIds || [],
        representative_file_id: g.representativeFileId || null,
        encrypted_embedding: g.encryptedEmbedding, face_count: Number(g.faceCount || 0),
        updated_at: Date.now(),
      }));
      const { error } = await supabase.from('tale_face_groups').insert(rows);
      if (error) throw new Error(`Face database save failed: ${error.message}`);
    }
    return safeGroups;
  }
  const store = readLocalStore();
  store.faceGroups = [...store.faceGroups.filter((g) => g.userId !== userId), ...safeGroups];
  writeLocalStore(store);
  return safeGroups;
}


// ---------- Resumable chunk upload metadata ----------
// The binary chunks live on the server disk (server/data/chunk-uploads/<uploadId>).
// Only the reassembly bookkeeping is persisted here so that a browser refresh or
// a server restart can resume an interrupted upload without re-sending bytes.

const CHUNK_UPLOAD_COLUMNS = new Set([
  'id', 'user_id', 'file_name', 'total_size', 'chunk_size', 'total_chunks',
  'received_chunks', 'folder_id', 'target', 'status', 'client_sha256', 'created_at', 'updated_at',
]);

const mapDbChunkUpload = (row) => ({
  id: row.id,
  userId: row.user_id,
  fileName: row.file_name,
  totalSize: Number(row.total_size || 0),
  chunkSize: Number(row.chunk_size || 0),
  totalChunks: Number(row.total_chunks || 0),
  receivedChunks: Array.isArray(row.received_chunks) ? row.received_chunks : [],
  folderId: row.folder_id || null,
  target: row.target || 'cloud',
  status: row.status || 'active',
  clientSha256: row.client_sha256 ? String(row.client_sha256).toLowerCase() : null,
  createdAt: Number(row.created_at || Date.now()),
  updatedAt: Number(row.updated_at || Date.now()),
});

export async function getChunkUpload(uploadId, userId) {
  if (!uploadId || !userId) return null;
  if (await canUseCloudTables()) {
    const { data, error } = await supabase
      .from('tale_chunk_uploads')
      .select('*')
      .eq('id', uploadId)
      .eq('user_id', userId)
      .maybeSingle();
    if (error) {
      // Table not migrated yet: fall back to the local bookkeeping file so a
      // resumable upload still works before the SQL migration is applied.
      const local = readLocalStore().pendingUploads.find(
        (item) => item.id === uploadId && String(item.userId) === String(userId)
      );
      return local ? { ...local } : null;
    }
    return data ? mapDbChunkUpload(data) : null;
  }
  const local = readLocalStore().pendingUploads.find(
    (item) => item.id === uploadId && String(item.userId) === String(userId)
  );
  return local ? { ...local } : null;
}

export async function saveChunkUpload(upload) {
  if (!upload?.id || !upload?.userId) return null;
  const record = {
    id: String(upload.id),
    userId: String(upload.userId),
    fileName: String(upload.fileName || 'file'),
    totalSize: Number(upload.totalSize || 0),
    chunkSize: Number(upload.chunkSize || 0),
    totalChunks: Number(upload.totalChunks || 0),
    receivedChunks: [...new Set((upload.receivedChunks || []).map(Number))].sort((a, b) => a - b),
    folderId: upload.folderId ? String(upload.folderId) : null,
    target: upload.target || 'cloud',
    status: upload.status || 'active',
    // Step 2: the whole-file digest the client declared at session start.
    clientSha256: upload.clientSha256 ? String(upload.clientSha256).toLowerCase() : null,
    createdAt: Number(upload.createdAt || Date.now()),
    updatedAt: Date.now(),
  };

  if (await canUseCloudTables()) {
    const row = {
      id: record.id,
      user_id: record.userId,
      file_name: record.fileName,
      total_size: record.totalSize,
      chunk_size: record.chunkSize,
      total_chunks: record.totalChunks,
      received_chunks: record.receivedChunks,
      folder_id: record.folderId,
      target: record.target,
      status: record.status,
      client_sha256: record.clientSha256,
      created_at: record.createdAt,
      updated_at: record.updatedAt,
    };
    for (const key of Object.keys(row)) {
      if (!CHUNK_UPLOAD_COLUMNS.has(key)) delete row[key];
    }
    const { error } = await supabase.from('tale_chunk_uploads').upsert(row);
    if (error) {
      console.warn('[Tale API] chunk upload metadata (Supabase) could not be saved, using local file:', error.message);
    }
  }

  // Local copy is always kept: it is the resume source before the migration is
  // applied, and a repair path if Supabase is unavailable mid-upload.
  const store = readLocalStore();
  const existingIndex = store.pendingUploads.findIndex((item) => item.id === record.id);
  if (existingIndex >= 0) store.pendingUploads[existingIndex] = record;
  else store.pendingUploads.push(record);
  writeLocalStore(store);
  return record;
}

export async function deleteChunkUpload(uploadId, userId) {
  if (!uploadId || !userId) return false;
  if (await canUseCloudTables()) {
    await supabase.from('tale_chunk_uploads').delete().eq('id', uploadId).eq('user_id', userId);
  }
  const store = readLocalStore();
  const before = store.pendingUploads.length;
  store.pendingUploads = store.pendingUploads.filter(
    (item) => !(item.id === uploadId && String(item.userId) === String(userId))
  );
  if (store.pendingUploads.length !== before) writeLocalStore(store);
  return true;
}
