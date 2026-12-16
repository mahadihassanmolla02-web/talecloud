
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTdlib, resolveTdjsonLibrary } from '../../server/telegram/tdlib-runtime.js';

test('TDLib native library loads without opening a Telegram account session', async () => {
  const tdl = await loadTdlib();

  const execute = tdl.execute || tdl.default?.execute;

  assert.equal(typeof execute, 'function', 'tdl.execute() must be available');

  const response = execute({
    _: 'setLogVerbosityLevel',
    new_verbosity_level: 0,
  });

  assert.ok(response, 'TDLib should return a response after native initialization');

  const library = await resolveTdjsonLibrary();

  console.log('TDLib native library:', library);
  console.log('TDLib native initialization response:', response);
});
