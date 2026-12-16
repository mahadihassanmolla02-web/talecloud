/**
 * Cross-platform TDLib runtime boundary.
 * `tdl` is the Node binding; `tdjson` is a separate native library.
 */
let tdlModulePromise;
let configured = false;

export function resolveTdjsonPath({ env = process.env, platform = process.platform, prebuiltPath } = {}) {
  const configuredPath = String(env.TDLIB_JSON_LIBRARY || '').trim();
  if (configuredPath) return configuredPath;
  if (prebuiltPath) return prebuiltPath;
  if (platform === 'win32') return 'tdjson.dll';
  if (platform === 'darwin') return 'libtdjson.dylib';
  return '/usr/local/lib/libtdjson.so';
}

export async function getPrebuiltTdjsonPath() {
  try {
    const prebuilt = await import('prebuilt-tdlib');
    const getTdjson = prebuilt.getTdjson || prebuilt.default?.getTdjson;
    return typeof getTdjson === 'function' ? getTdjson() : undefined;
  } catch {
    return undefined;
  }
}

export async function resolveTdjsonLibrary({ env = process.env, platform = process.platform } = {}) {
  const prebuiltPath = env.TDLIB_JSON_LIBRARY ? undefined : await getPrebuiltTdjsonPath();
  return resolveTdjsonPath({ env, platform, prebuiltPath });
}

export async function loadTdlib() {
  if (!tdlModulePromise) {
    tdlModulePromise = (async () => {
      let tdl;
      try {
        tdl = await import('tdl');
      } catch (error) {
        const wrapped = new Error('TDLib Node binding is unavailable. Install the project dependency "tdl".');
        wrapped.cause = error;
        throw wrapped;
      }

      if (!configured) {
        const configure = tdl.configure || tdl.default?.configure;
        if (typeof configure !== 'function') throw new Error('Unsupported tdl package API: configure was not found.');
        const tdjson = await resolveTdjsonLibrary();
        configure({ tdjson, verbosityLevel: 1 });
        configured = true;
      }
      return tdl;
    })().catch((error) => {
      tdlModulePromise = undefined;
      throw error;
    });
  }
  return tdlModulePromise;
}

export function requireTdlibConfig(env = process.env) {
  const apiId = Number(env.TELEGRAM_API_ID);
  const apiHash = String(env.TELEGRAM_API_HASH || '').trim();
  if (!Number.isInteger(apiId) || apiId <= 0 || !apiHash) {
    throw new Error('TELEGRAM_API_ID and TELEGRAM_API_HASH must be configured for TDLib.');
  }
  return { apiId, apiHash };
}
