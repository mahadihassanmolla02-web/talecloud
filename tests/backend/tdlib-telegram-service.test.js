
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TdlibTelegramService } from '../../server/telegram/tdlib-telegram-service.js';

const mock = (fn) => {
  const calls = [];
  return {
    calls,
    async invoke(req) {
      calls.push(req);
      return fn(req);
    },
  };
};

async function withTempFile(name, callback) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tdlib-upload-test-'));
  const filePath = path.join(dir, name);

  try {
    fs.writeFileSync(filePath, Buffer.from('TDLib test file content'));
    await callback(filePath);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('maps getMe profile fields', async () => {
  const c = mock(() => ({
    id: 123,
    first_name: 'A',
    last_name: 'B',
    phone_number: '123',
    usernames: { active_usernames: ['ab'] },
  }));

  assert.deepEqual(await new TdlibTelegramService().getMe(c), {
    id: '123',
    firstName: 'A',
    lastName: 'B',
    username: 'ab',
    phoneNumber: '123',
    photo: null,
  });
});

test('lists chats through getChats and getChat', async () => {
  const c = mock(req =>
    req._ === 'getChats'
      ? { chat_ids: [1] }
      : {
          id: 1,
          title: 'Cloud',
          type: { _: 'chatTypePrivate' },
          unread_count: 2,
          last_message: {
            id: 9,
            chat_id: 1,
            date: 10,
            content: { _: 'messageText', text: { text: 'Hi' } },
          },
        }
  );

  const rows = await new TdlibTelegramService().listChats(c, { limit: 999 });
  assert.equal(c.calls[0].limit, 200);
  assert.equal(rows[0].lastMessage.text, 'Hi');
});

test('lists history and normalizes text messages', async () => {
  const c = mock(() => ({
    messages: [
      { id: 20, chat_id: 4, date: 20, content: { _: 'messageText', text: { text: 'new' } } },
      { id: 10, chat_id: 4, date: 10, content: { _: 'messageText', text: { text: 'old' } } },
    ],
  }));

  const result = await new TdlibTelegramService().listMessages(c, '4', { limit: 999 });
  assert.equal(c.calls[0].limit, 100);
  assert.deepEqual(result.messages.map(x => x.text), ['old', 'new']);
});

test('sends text through TDLib and validates body', async () => {
  const c = mock(() => ({
    id: 2,
    chat_id: 3,
    content: { _: 'messageText', text: { text: 'hello' } },
  }));

  assert.equal((await new TdlibTelegramService().sendText(c, '3', 'hello')).text, 'hello');
  assert.equal(c.calls[0]._, 'sendMessage');
  await assert.rejects(() => new TdlibTelegramService().sendText(c, '3', '  '), /empty/);
});

test('deletes Telegram messages and deduplicates ids', async () => {
  const c = mock(() => ({ _: 'ok' }));
  await new TdlibTelegramService().deleteMessages(c, '5', ['11', 11, 12]);

  assert.deepEqual(c.calls[0].message_ids, [11, 12]);
  assert.equal(c.calls[0].revoke, true);
});

test('requests TDLib file download with bounded priority', async () => {
  const c = mock(() => ({ id: 9 }));
  await new TdlibTelegramService().downloadFile(c, 9, { priority: 999 });

  assert.equal(c.calls[0].priority, 32);
  await assert.rejects(() => new TdlibTelegramService().downloadFile(c, 'bad'), /file ID/);
});

test('sends local file as TDLib inputFileLocal', async () => {
  await withTempFile('x.bin', async filePath => {
    const c = mock(() => ({
      id: 77,
      chat_id: 6,
      content: { _: 'messageDocument', document: { file_name: 'x.bin' } },
    }));

    await new TdlibTelegramService().sendLocalFile(c, '6', filePath, { caption: 'x' });

    assert.equal(c.calls[0].input_message_content.document._, 'inputFileLocal');
    assert.equal(c.calls[0].input_message_content.document.path, filePath);
  });
});

test('rejects invalid identifiers and missing client', async () => {
  const s = new TdlibTelegramService();

  await assert.rejects(() => s.listMessages({ invoke() {} }, '0'), /chat ID/);
  await assert.rejects(() => s.getMessage({ invoke() {} }, '1', '-2'), /message ID/);
  await assert.rejects(() => s.getMe({}), /authenticated TDLib client/);
});

test('sends local video and photo with their TDLib input content types', async () => {
  await withTempFile('clip.mp4', async videoPath => {
    const video = mock(() => ({
      id: 78,
      chat_id: 6,
      content: { _: 'messageVideo', video: { file_name: 'clip.mp4' } },
    }));

    await new TdlibTelegramService().sendLocalFile(video, '6', videoPath, {
      caption: 'clip',
      kind: 'video',
    });

    assert.equal(video.calls[0].input_message_content._, 'inputMessageVideo');
    assert.equal(video.calls[0].input_message_content.video._, 'inputFileLocal');
  });

  await withTempFile('photo.jpg', async photoPath => {
    const photo = mock(() => ({
      id: 79,
      chat_id: 6,
      content: { _: 'messagePhoto', photo: { sizes: [] } },
    }));

    await new TdlibTelegramService().sendLocalFile(photo, '6', photoPath, {
      kind: 'photo',
    });

    assert.equal(photo.calls[0].input_message_content._, 'inputMessagePhoto');
    assert.equal(photo.calls[0].input_message_content.photo._, 'inputFileLocal');
  });
});

test('downloads a message document through TDLib and returns its completed local path', async () => {
  const c = mock(req =>
    req._ === 'getMessage'
      ? {
          id: 91,
          chat_id: 7,
          content: {
            _: 'messageDocument',
            document: {
              file_name: 'report.pdf',
              mime_type: 'application/pdf',
              document: { id: 55, size: 123 },
            },
          },
        }
      : {
          id: 55,
          size: 123,
          local: { path: '/tmp/tdlib-report.pdf', is_downloading_completed: true },
        }
  );

  const result = await new TdlibTelegramService().downloadMessageMedia(c, '7', '91');

  assert.equal(c.calls[0]._, 'getMessage');
  assert.equal(c.calls[1]._, 'downloadFile');
  assert.equal(c.calls[1].file_id, 55);
  assert.equal(result.path, '/tmp/tdlib-report.pdf');
  assert.equal(result.fileName, 'report.pdf');
  assert.equal(result.mime, 'application/pdf');
});

test('rejects TDLib media when it is not actually downloaded', async () => {
  const c = mock(req =>
    req._ === 'getMessage'
      ? {
          id: 91,
          chat_id: 7,
          content: {
            _: 'messageVideo',
            video: { file_name: 'clip.mp4', video: { id: 66, size: 900 } },
          },
        }
      : {
          id: 66,
          local: { path: '/tmp/partial.mp4', is_downloading_completed: false },
        }
  );

  await assert.rejects(
    () => new TdlibTelegramService().downloadMessageMedia(c, '7', '91'),
    /not completed/
  );
});

test('finds a unique exact Telegram file by filename', async () => {
  const c = mock(() => ({
    messages: [
      { id: 91, content: { _: 'messageDocument', document: { file_name: 'report.pdf' } } },
      { id: 92, content: { _: 'messageDocument', document: { file_name: 'other.pdf' } } },
    ],
  }));

  const result = await new TdlibTelegramService().findMessageByFileName(c, '7', 'report.pdf');

  assert.equal(result.id, 91);
  assert.equal(c.calls[0]._, 'searchChatMessages');
});

test('creates a private Telegram folder chat through TDLib', async () => {
  const c = mock(() => ({ id: -100123, title: 'My Folder' }));
  const result = await new TdlibTelegramService().createPrivateFolderChat(c, 'My Folder');

  assert.deepEqual(result, { tgChatId: '-100123', tgAccessHash: null });
  assert.equal(c.calls[0]._, 'createNewSupergroupChat');
  assert.equal(c.calls[0].is_forum, false);

  await assert.rejects(() => new TdlibTelegramService().createPrivateFolderChat(c, '  '), /title/);
});

test('retrieves raw message data for TDLib cloud import', async () => {
  const c = mock(() => ({ id: 17, chat_id: 8, content: { _: 'messageDocument' } }));
  const raw = await new TdlibTelegramService().getRawMessage(c, '8', '17');

  assert.equal(raw.id, 17);
  assert.equal(c.calls[0]._, 'getMessage');
});

test('removes a consumed media file from the TDLib local cache', async () => {
  const c = mock(() => ({ _: 'ok' }));
  await new TdlibTelegramService().deleteDownloadedFile(c, 55);

  assert.deepEqual(c.calls[0], { _: 'deleteFile', file_id: 55 });
  await assert.rejects(() => new TdlibTelegramService().deleteDownloadedFile(c, 'bad'), /file ID/);
});

test('resolves Saved Messages using TDLib chat ID, not Telegram user ID', async () => {
  const c = mock(req =>
    req._ === 'getMe'
      ? { id: 123456789 }
      : { id: 987654321, title: 'Saved Messages' }
  );

  const chatId = await new TdlibTelegramService().getSelfChatId(c);

  assert.equal(chatId, '987654321');
  assert.deepEqual(c.calls[1], {
    _: 'createPrivateChat',
    user_id: 123456789,
    force: true,
  });
});

test('rejects an invalid Telegram identity when resolving Saved Messages', async () => {
  const c = mock(() => ({ id: 0 }));
  await assert.rejects(() => new TdlibTelegramService().getSelfChatId(c), /logged-in Telegram account/);
});

test('falls back to Saved Messages when a saved folder Telegram chat no longer exists', async () => {
  const c = mock((req) => {
    if (req._ === 'getChat') throw new Error('400 CHAT_NOT_FOUND');
    if (req._ === 'getMe') return { id: 123456789 };
    if (req._ === 'createPrivateChat') return { id: 987654321, title: 'Saved Messages' };
    throw new Error(`Unexpected request ${req._}`);
  });

  const result = await new TdlibTelegramService().resolveUploadDestination(c, '-100123');
  assert.deepEqual(result, { chatId: '987654321', fallbackToSavedMessages: true });
  assert.deepEqual(c.calls.map((call) => call._), ['getChat', 'getMe', 'createPrivateChat']);
});

test('uses a valid selected folder Telegram chat without fallback', async () => {
  const c = mock((req) => ({ id: Number(req.chat_id), title: 'Folder' }));
  const result = await new TdlibTelegramService().resolveUploadDestination(c, '-100123');
  assert.deepEqual(result, { chatId: '-100123', fallbackToSavedMessages: false });
  assert.equal(c.calls[0]._, 'getChat');
});
