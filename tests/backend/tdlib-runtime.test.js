import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveTdjsonPath, requireTdlibConfig } from '../../server/telegram/tdlib-runtime.js';

test('TDLib library path prefers an explicit environment path', () => {
  assert.equal(
    resolveTdjsonPath({ env: { TDLIB_JSON_LIBRARY: 'D:/TaleCloud/native/tdjson.dll' }, platform: 'win32' }),
    'D:/TaleCloud/native/tdjson.dll',
  );
});

test('TDLib library path uses the prebuilt package path when supplied', () => {
  assert.equal(
    resolveTdjsonPath({ env: {}, platform: 'win32', prebuiltPath: 'C:/app/node_modules/tdjson.dll' }),
    'C:/app/node_modules/tdjson.dll',
  );
});

test('TDLib library path has platform-specific fallbacks', () => {
  assert.equal(resolveTdjsonPath({ env: {}, platform: 'win32' }), 'tdjson.dll');
  assert.equal(resolveTdjsonPath({ env: {}, platform: 'darwin' }), 'libtdjson.dylib');
  assert.equal(resolveTdjsonPath({ env: {}, platform: 'linux' }), '/usr/local/lib/libtdjson.so');
});

test('TDLib API credentials must be present and valid', () => {
  assert.deepEqual(requireTdlibConfig({ TELEGRAM_API_ID: '12345', TELEGRAM_API_HASH: 'abc123' }), {
    apiId: 12345,
    apiHash: 'abc123',
  });
  assert.throws(() => requireTdlibConfig({ TELEGRAM_API_ID: '0', TELEGRAM_API_HASH: 'abc' }), /TELEGRAM_API_ID/);
  assert.throws(() => requireTdlibConfig({ TELEGRAM_API_ID: '123' }), /TELEGRAM_API_ID/);
});
