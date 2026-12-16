import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { TdlibTelegramService } from '../../server/telegram/tdlib-telegram-service.js';

const file = path.join(os.tmpdir(), 'tale-send.bin');
fs.writeFileSync(file, 'x');
const fakeClient = (outcome) => Object.assign(new EventEmitter(), {
  async invoke() {
    setTimeout(() => this.emit('update', { _: outcome, old_message_id: 7, message: { id: 2097152, chat_id: -100 }, error: { message: 'no' } }), 5);
    return { id: 7, chat_id: -100, sending_state: { _: 'messageSendingStatePending' } };
  },
});

test('upload resolves with the final message ID', async () => {
  const client = fakeClient('updateMessageSendSucceeded');
  const sent = await new TdlibTelegramService().sendLocalFile(client, -100, file);
  assert.equal(Number(sent.id), 2097152);
  assert.equal(client.listenerCount('update'), 0);
});

test('failed upload rejects', async () => {
  await assert.rejects(new TdlibTelegramService().sendLocalFile(fakeClient('updateMessageSendFailed'), -100, file), /upload failed/);
});
