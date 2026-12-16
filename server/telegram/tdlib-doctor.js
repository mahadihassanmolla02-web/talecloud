import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { loadTdlib, requireTdlibConfig, resolveTdjsonLibrary } from './tdlib-runtime.js';

const require = createRequire(import.meta.url);

function packageVersion(name) {
  try {
    const entry = require.resolve(name);
    let cursor = path.dirname(entry);
    while (cursor !== path.dirname(cursor)) {
      const packageJson = path.join(cursor, 'package.json');
      if (fs.existsSync(packageJson)) {
        const metadata = JSON.parse(fs.readFileSync(packageJson, 'utf8'));
        if (metadata.name === name) return metadata.version || 'installed';
      }
      cursor = path.dirname(cursor);
    }
    return 'installed';
  } catch {
    return null;
  }
}


/**
 * Read-only inventory of TDLib's per-account storage. This intentionally never
 * removes files: TDLib database/session state must only be changed by TDLib.
 */
export function auditTdlibStorage({
  dataRoot = process.env.TALECLOUD_DATA_DIR || './server/data',
  existsSyncFn = fs.existsSync,
  readdirSyncFn = fs.readdirSync,
  lstatSyncFn = fs.lstatSync,
} = {}) {
  const root = path.resolve(dataRoot, 'tdlib');
  const summary = {
    ok: true,
    readOnly: true,
    root,
    exists: existsSyncFn(root),
    accountCount: 0,
    fileCount: 0,
    totalBytes: 0,
    databaseBytes: 0,
    filesBytes: 0,
    otherBytes: 0,
    largestFiles: [],
    warnings: [],
    cleanupPerformed: false,
  };
  if (!summary.exists) return summary;

  const addFile = (filePath, accountKey, area) => {
    const stat = lstatSyncFn(filePath);
    if (stat.isSymbolicLink()) {
      summary.warnings.push('Skipped a symbolic link inside TDLib storage.');
      return;
    }
    if (stat.isDirectory()) {
      for (const name of readdirSyncFn(filePath)) addFile(path.join(filePath, name), accountKey, area);
      return;
    }
    if (!stat.isFile()) return;
    const bytes = stat.size;
    summary.fileCount += 1;
    summary.totalBytes += bytes;
    if (area === 'database') summary.databaseBytes += bytes;
    else if (area === 'files') summary.filesBytes += bytes;
    else summary.otherBytes += bytes;
    summary.largestFiles.push({ account: accountKey, area, bytes });
  };

  for (const accountKey of readdirSyncFn(root)) {
    if (!/^[a-f0-9]{64}$/.test(accountKey)) {
      summary.warnings.push('Skipped an unexpected entry in TDLib storage root.');
      continue;
    }
    const accountDir = path.join(root, accountKey);
    const accountStat = lstatSyncFn(accountDir);
    if (accountStat.isSymbolicLink() || !accountStat.isDirectory()) {
      summary.warnings.push('Skipped a non-directory or symbolic-link account entry.');
      continue;
    }
    summary.accountCount += 1;
    for (const area of ['database', 'files']) {
      const areaPath = path.join(accountDir, area);
      if (existsSyncFn(areaPath)) addFile(areaPath, accountKey, area);
    }
    // Count only regular files directly under account root; never traverse unknown folders.
    for (const name of readdirSyncFn(accountDir)) {
      if (name === 'database' || name === 'files') continue;
      const itemPath = path.join(accountDir, name);
      const stat = lstatSyncFn(itemPath);
      if (stat.isSymbolicLink()) {
        summary.warnings.push('Skipped a symbolic link inside a TDLib account folder.');
      } else if (stat.isFile()) {
        summary.fileCount += 1;
        summary.totalBytes += stat.size;
        summary.otherBytes += stat.size;
        summary.largestFiles.push({ account: accountKey, area: 'other', bytes: stat.size });
      }
    }
  }
  summary.largestFiles.sort((a, b) => b.bytes - a.bytes);
  summary.largestFiles = summary.largestFiles.slice(0, 10);
  return summary;
}

export async function runTdlibPreflight({
  env = process.env,
  platform = process.platform,
  arch = process.arch,
  packageVersionFn = packageVersion,
  resolveLibraryFn = resolveTdjsonLibrary,
  loadTdlibFn = loadTdlib,
  existsSyncFn = fs.existsSync,
} = {}) {
  const config = requireTdlibConfig(env);
  const tdlVersion = packageVersionFn('tdl');
  const prebuiltVersion = packageVersionFn('prebuilt-tdlib');
  if (!tdlVersion) throw new Error('Missing dependency: tdl. Install the project dependencies before starting TDLib.');
  if (platform === 'win32' && arch !== 'x64') {
    throw new Error(`Windows TDLib prebuilt runtime requires x64 Node.js; current architecture is ${arch}.`);
  }
  if (!prebuiltVersion && !env.TDLIB_JSON_LIBRARY) {
    throw new Error('Missing native TDLib library. Install prebuilt-tdlib or set TDLIB_JSON_LIBRARY to a trusted local library path.');
  }

  const tdjsonPath = await resolveLibraryFn({ env, platform });
  if (!tdjsonPath) throw new Error('Could not resolve the TDLib native library path.');
  const resolvedNativePath = path.resolve(tdjsonPath);
  if (!existsSyncFn(resolvedNativePath)) {
    throw new Error(`TDLib native library was not found: ${resolvedNativePath}`);
  }
  const tdl = await loadTdlibFn();
  const createClientAvailable = typeof (tdl.createClient || tdl.default?.createClient) === 'function';
  if (!createClientAvailable) throw new Error('The installed tdl package does not expose createClient().');

  return {
    ok: true,
    platform,
    apiIdConfigured: Number.isInteger(config.apiId),
    tdlVersion,
    prebuiltTdlibVersion: prebuiltVersion,
    nativeLibrary: resolvedNativePath,
    note: 'The Node binding and native library file were found. This preflight does not load the native library or perform a Telegram login.',
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const task = process.argv.includes('--storage-audit')
    ? Promise.resolve(auditTdlibStorage())
    : runTdlibPreflight()
  task
    .then((result) => {
      console.log(JSON.stringify(result, null, 2));
    })
    .catch((error) => {
      console.error(`[TDLib preflight] ${error.message}`);
      process.exitCode = 1;
    });
}
