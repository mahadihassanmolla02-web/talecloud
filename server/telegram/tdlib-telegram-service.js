import fs from 'node:fs';

/**
 * TDLib-only Telegram operations adapter.
 * All methods accept a tdl client and use TDLib JSON API objects via invoke().
 * No GramJS entities, sessions, or methods are accepted here.
 */

const typeOf = (value) => String(value?._ || value?.['@type'] || '');

function requireChatId(chatId) {
  const id = Number(chatId);

  if (!Number.isSafeInteger(id) || id === 0) {
    throw new Error('A valid Telegram chat ID is required.');
  }

  return id;
}

function requireMessageId(messageId) {
  const id = Number(messageId);

  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new Error('A valid Telegram message ID is required.');
  }

  return id;
}

function formattedText(text) {
  return {
    _: 'formattedText',
    text: String(text ?? ''),
    entities: [],
  };
}

export class TdlibTelegramService {
  constructor({ invokeTimeoutMs = 60_000, sendTimeoutMs = 30 * 60_000 } = {}) {
    this.sendTimeoutMs = sendTimeoutMs;
    this.invokeTimeoutMs = invokeTimeoutMs;
  }

  async #invoke(client, request) {
    if (!client || typeof client.invoke !== 'function') {
      throw new Error('An authenticated TDLib client is required.');
    }

    return client.invoke(request, {
      timeout: this.invokeTimeoutMs,
    });
  }

  async createPrivateFolderChat(client, title) {
    const name = String(title || '').trim();

    if (!name) {
      throw new Error('A Telegram folder title is required.');
    }

    if (name.length > 128) {
      throw new Error('A Telegram folder title is too long.');
    }

    const chat = await this.#invoke(client, {
      _: 'createNewSupergroupChat',
      title: name,
      is_forum: false,
      description: 'TaleCloud private Telegram folder',
      location: null,
      message_auto_delete_time: 0,
      for_import: false,
    });

    if (!chat?.id) {
      throw new Error('TDLib did not return the created Telegram chat.');
    }

    return {
      tgChatId: String(chat.id),
      tgAccessHash: null,
    };
  }

  async getRawMessage(client, chatId, messageId) {
    return this.#invoke(client, {
      _: 'getMessage',
      chat_id: requireChatId(chatId),
      message_id: requireMessageId(messageId),
    });
  }

  async getMe(client) {
    const user = await this.#invoke(client, {
      _: 'getMe',
    });

    return {
      id: String(user.id),
      firstName: user.first_name || '',
      lastName: user.last_name || '',
      username:
        user.usernames?.active_usernames?.[0] ||
        user.username ||
        '',
      phoneNumber: user.phone_number || '',
      photo: user.profile_photo?.big?.remote?.id || null,
    };
  }

  /**
   * Resolve the account's Saved Messages chat.
   */
  async getSelfChatId(client) {
    const me = await this.#invoke(client, {
      _: 'getMe',
    });

    const userId = Number(me?.id);

    if (!Number.isSafeInteger(userId) || userId <= 0) {
      throw new Error(
        'TDLib could not identify the logged-in Telegram account.'
      );
    }

    const chat = await this.#invoke(client, {
      _: 'createPrivateChat',
      user_id: userId,
      force: true,
    });

    const chatId = Number(chat?.id);

    if (!Number.isSafeInteger(chatId) || chatId === 0) {
      throw new Error(
        'TDLib could not resolve the Saved Messages chat.'
      );
    }

    return String(chatId);
  }

  /**
   * Resolve a usable upload destination. A persisted folder chat can become
   * unavailable after Telegram chat removal or a TDLib database reset. In
   * that case, preserve the TaleCloud folder metadata and safely fall back to
   * the account's Saved Messages chat for this upload.
   */
  async resolveUploadDestination(client, preferredChatId = null) {
    if (preferredChatId !== null && preferredChatId !== undefined && String(preferredChatId).trim()) {
      const preferred = requireChatId(preferredChatId);
      try {
        const chat = await this.#invoke(client, { _: 'getChat', chat_id: preferred });
        if (Number(chat?.id) === preferred) {
          return { chatId: String(preferred), fallbackToSavedMessages: false };
        }
      } catch (error) {
        const message = String(error?.message || error || '');
        const isMissingChat = /CHAT_NOT_FOUND|chat not found|chat_id_invalid|not found/i.test(message);
        if (!isMissingChat) throw error;
      }
    }

    const savedMessagesChatId = await this.getSelfChatId(client);
    return { chatId: savedMessagesChatId, fallbackToSavedMessages: Boolean(preferredChatId) };
  }

  async listChats(client, { limit = 100 } = {}) {
    const safeLimit = Math.max(
      1,
      Math.min(200, Number(limit) || 100)
    );

    const result = await this.#invoke(client, {
      _: 'getChats',
      chat_list: {
        _: 'chatListMain',
      },
      limit: safeLimit,
    });

    const ids = Array.isArray(result.chat_ids)
      ? result.chat_ids
      : [];

    const chats = await Promise.all(
      ids.map((id) =>
        this.#invoke(client, {
          _: 'getChat',
          chat_id: Number(id),
        })
      )
    );

    return chats.map((chat) => ({
      id: String(chat.id),
      title: chat.title || '',
      type: typeOf(chat.type),
      unreadCount: Number(chat.unread_count || 0),
      lastMessage: chat.last_message
        ? this.normalizeMessage(chat.last_message)
        : null,
      lastMessageAt: chat.last_message?.date
        ? new Date(chat.last_message.date * 1000).toISOString()
        : null,
    }));
  }

  normalizeMessage(message) {
    const content = message.content || {};
    const kind = typeOf(content);

    let media = null;

    if (kind === 'messagePhoto') {
      const photo = content.photo?.sizes?.at?.(-1);

      media = photo
        ? {
            kind: 'photo',
            fileId: photo.photo?.id,
            size: photo.photo?.size,
          }
        : {
            kind: 'photo',
          };
    } else if (kind === 'messageDocument') {
      media = {
        kind: 'document',
        fileId: content.document?.document?.id,
        name: content.document?.file_name || '',
      };
    } else if (kind === 'messageVideo') {
      media = {
        kind: 'video',
        fileId: content.video?.video?.id,
        name: content.video?.file_name || '',
      };
    } else if (kind === 'messageAudio') {
      media = {
        kind: 'audio',
        fileId: content.audio?.audio?.id,
        name: content.audio?.file_name || '',
      };
    } else if (kind === 'messageVoiceNote') {
      media = {
        kind: 'voice',
        fileId: content.voice_note?.voice?.id,
        size: content.voice_note?.voice?.size,
      };
    } else if (kind === 'messageVideoNote') {
      media = {
        kind: 'video',
        fileId: content.video_note?.video?.id,
        size: content.video_note?.video?.size,
      };
    } else if (kind === 'messageAnimation') {
      media = {
        kind: 'video',
        fileId: content.animation?.animation?.id,
        name: content.animation?.file_name || '',
        size: content.animation?.animation?.size,
      };
    }

    return {
      id: String(message.id),
      chatId: String(message.chat_id),
      date: message.date
        ? new Date(message.date * 1000).toISOString()
        : null,
      text: content.text?.text || content.caption?.text || '',
      senderId: message.sender_id?.user_id
        ? String(message.sender_id.user_id)
        : null,
      media,
      isOutgoing: Boolean(message.is_outgoing),
    };
  }

  async listMessages(
    client,
    chatId,
    { fromMessageId = 0, offset = 0, limit = 50 } = {}
  ) {
    const id = requireChatId(chatId);

    const safeLimit = Math.max(
      1,
      Math.min(100, Number(limit) || 50)
    );

    const result = await this.#invoke(client, {
      _: 'getChatHistory',
      chat_id: id,
      from_message_id: Number(fromMessageId) || 0,
      offset: Math.max(-99, Math.min(99, Number(offset) || 0)),
      limit: safeLimit,
      only_local: false,
    });

    const messages = Array.isArray(result.messages)
      ? result.messages
      : [];

    return {
      messages: messages
        .map((message) => this.normalizeMessage(message))
        .reverse(),
      // TDLib may return short pages; only an empty page means the end.
      hasMore: messages.length > 0,
      nextOffsetId: messages.length
        ? String(messages.at(-1).id)
        : null,
    };
  }

  async getMessage(client, chatId, messageId) {
    const message = await this.#invoke(client, {
      _: 'getMessage',
      chat_id: requireChatId(chatId),
      message_id: requireMessageId(messageId),
    });

    return this.normalizeMessage(message);
  }

  async sendText(client, chatId, text) {
    const body = String(text ?? '');

    if (!body.trim()) {
      throw new Error('Message text cannot be empty.');
    }

    if (body.length > 4096) {
      throw new Error(
        'Message text exceeds Telegram’s 4096-character limit.'
      );
    }

    const result = await this.#invoke(client, {
      _: 'sendMessage',
      chat_id: requireChatId(chatId),
      options: {
        _: 'messageSendOptions',
        disable_notification: false,
        from_background: false,
        protect_content: false,
      },
      input_message_content: {
        _: 'inputMessageText',
        text: formattedText(body),
        link_preview_options: {
          _: 'linkPreviewOptions',
          is_disabled: false,
        },
        clear_draft: true,
      },
    });

    return this.normalizeMessage(result);
  }

  async deleteMessages(client, chatId, messageIds, { revoke = true } = {}) {
    const ids = [
      ...new Set(
        (Array.isArray(messageIds) ? messageIds : [messageIds])
          .map(requireMessageId)
      ),
    ];

    if (!ids.length) {
      throw new Error('At least one Telegram message ID is required.');
    }

    return this.#invoke(client, {
      _: 'deleteMessages',
      chat_id: requireChatId(chatId),
      message_ids: ids,
      revoke: Boolean(revoke),
    });
  }

  async downloadFile(client, fileId, { priority = 16 } = {}) {
    const id = Number(fileId);

    if (!Number.isSafeInteger(id) || id <= 0) {
      throw new Error('A valid TDLib file ID is required.');
    }

    return this.#invoke(client, {
      _: 'downloadFile',
      file_id: id,
      priority: Math.max(
        1,
        Math.min(32, Number(priority) || 16)
      ),
      offset: 0,
      limit: 0,
      synchronous: true,
    });
  }

  async deleteDownloadedFile(client, fileId) {
    const id = Number(fileId);

    if (!Number.isSafeInteger(id) || id <= 0) {
      throw new Error('A valid TDLib file ID is required.');
    }

    return this.#invoke(client, {
      _: 'deleteFile',
      file_id: id,
    });
  }

  async findMessageByFileName(
    client,
    chatId,
    fileName,
    { limit = 100 } = {}
  ) {
    const safeName = String(fileName || '').trim();

    if (!safeName) return null;

    const result = await this.#invoke(client, {
      _: 'searchChatMessages',
      chat_id: requireChatId(chatId),
      query: safeName,
      from_message_id: 0,
      offset: 0,
      limit: Math.max(1, Math.min(100, Number(limit) || 100)),
      filter: null,
      message_thread_id: 0,
      saved_messages_topic_id: null,
      sender_id: null,
    });

    const messages = Array.isArray(result.messages)
      ? result.messages
      : [];

    const exact = messages.filter((message) => {
      const content = message.content || {};

      const name =
        content.document?.file_name ||
        content.video?.file_name ||
        content.audio?.file_name ||
        '';

      const caption = content.caption?.text || '';

      return (
        name.toLowerCase() === safeName.toLowerCase() ||
        caption.toLowerCase().includes(safeName.toLowerCase())
      );
    });

    return exact.length === 1 ? exact[0] : null;
  }

  async downloadMessageMedia(
    client,
    chatId,
    messageId,
    { priority = 32 } = {}
  ) {
    const message = await this.#invoke(client, {
      _: 'getMessage',
      chat_id: requireChatId(chatId),
      message_id: requireMessageId(messageId),
    });

    const content = message.content || {};
    const kind = typeOf(content);

    let file = null;

    if (kind === 'messagePhoto') {
      const sizes = content.photo?.sizes || [];
      file = sizes.map((size) => size.photo).filter(Boolean).at(-1) || null;
    } else if (kind === 'messageDocument') {
      file = content.document?.document || null;
    } else if (kind === 'messageVideo') {
      file = content.video?.video || null;
    } else if (kind === 'messageAudio') {
      file = content.audio?.audio || null;
    } else if (kind === 'messageVoiceNote') {
      file = content.voice_note?.voice || null;
    } else if (kind === 'messageVideoNote') {
      file = content.video_note?.video || null;
    } else if (kind === 'messageAnimation') {
      file = content.animation?.animation || null;
    }

    if (!file?.id) {
      throw new Error(
        'This Telegram message does not contain a supported downloadable file.'
      );
    }

    const downloaded = await this.downloadFile(client, file.id, {
      priority,
    });

    const local = downloaded?.local || file.local || {};

    if (!local.is_downloading_completed || !local.path) {
      throw new Error(
        'TDLib has not completed the media download. Try again shortly.'
      );
    }

    return {
      message,
      file: downloaded,
      path: local.path,
      size: Number(
        downloaded?.size ||
        file.size ||
        local.downloaded_size ||
        0
      ),
      mime:
        content.document?.mime_type ||
        content.video?.mime_type ||
        content.audio?.mime_type ||
        '',
      fileName:
        content.document?.file_name ||
        content.video?.file_name ||
        content.audio?.file_name ||
        '',
      kind,
    };
  }

  async sendLocalFile(
    client,
    chatId,
    filePath,
    {
      name = '',
      caption = '',
      kind = 'document',
    } = {}
  ) {
    const id = requireChatId(chatId);
    const localPath = String(filePath || '');

    if (!localPath || localPath.includes('\0')) {
      throw new Error('A local file path is required.');
    }

    if (!fs.existsSync(localPath)) {
      throw new Error(
        `TDLib upload file does not exist: ${localPath}`
      );
    }

    const fileStat = fs.statSync(localPath);

    if (!fileStat.isFile()) {
      throw new Error(
        `TDLib upload path is not a file: ${localPath}`
      );
    }

    if (fileStat.size <= 0) {
      throw new Error('TDLib cannot upload an empty file.');
    }

    const inputFile = {
      _: 'inputFileLocal',
      path: localPath,
    };

    let media;

    if (kind === 'video') {
      media = {
        _: 'inputMessageVideo',
        video: inputFile,
        thumbnail: null,
        cover: null,
        start_timestamp: 0,
        added_sticker_file_ids: [],
        duration: 0,
        width: 0,
        height: 0,
        supports_streaming: true,
        caption: formattedText(caption),
        show_caption_above_media: false,
        self_destruct_type: null,
        has_spoiler: false,
      };
    } else if (kind === 'photo') {
      media = {
        _: 'inputMessagePhoto',
        photo: inputFile,
        thumbnail: null,
        video: null,
        added_sticker_file_ids: [],
        width: 0,
        height: 0,
        caption: formattedText(caption),
        show_caption_above_media: false,
        self_destruct_type: null,
        has_spoiler: false,
      };
    } else {
      media = {
        _: 'inputMessageDocument',
        document: inputFile,
        thumbnail: null,
        disable_content_type_detection: false,
        caption: formattedText(caption),
      };
    }

    const result = await this.#sendAndConfirm(client, {
      _: 'sendMessage',
      chat_id: id,
      options: {
        _: 'messageSendOptions',
        disable_notification: false,
        from_background: false,
        protect_content: false,
      },
      input_message_content: media,
    });

    return this.normalizeMessage(result);
  }

  /**
   * sendMessage only queues the upload and returns a temporary ID. Resolve with
   * the final message once TDLib confirms it; the local file must survive until then.
   */
  async #sendAndConfirm(client, request) {
    const early = new Map();
    let key = null;
    let settle = null;
    const onUpdate = (update) => {
      if (update?._ !== 'updateMessageSendSucceeded' && update?._ !== 'updateMessageSendFailed') return;
      const id = `${update.message?.chat_id}:${update.old_message_id}`;
      early.set(id, update);
      if (id === key) settle(update);
    };
    // Listen before sending so a very fast confirmation cannot be missed.
    client?.on?.('update', onUpdate);
    let timer;
    try {
      const queued = await this.#invoke(client, request);
      if (queued?.sending_state?._ !== 'messageSendingStatePending') return queued;
      if (typeof client.on !== 'function') throw new Error('TDLib client cannot confirm uploads.');
      const update = await new Promise((resolve, reject) => {
        settle = resolve;
        key = `${queued.chat_id}:${queued.id}`;
        if (early.has(key)) return resolve(early.get(key));
        timer = setTimeout(() => {
          this.#invoke(client, { _: 'deleteMessages', chat_id: queued.chat_id, message_ids: [queued.id], revoke: true }).catch(() => {});
          reject(new Error('Telegram upload was not confirmed in time.'));
        }, this.sendTimeoutMs);
      });
      if (update._ === 'updateMessageSendFailed') {
        throw new Error(`Telegram upload failed: ${update.error?.message || update.error_message || 'unknown error'}`);
      }
      return update.message;
    } finally {
      clearTimeout(timer);
      if (client?.off) client.off('update', onUpdate);
      else client?.removeListener?.('update', onUpdate);
    }
  }

  /**
   * Delete by stored ID. Older records hold temporary (or legacy) IDs, which are
   * not multiples of 2^20; for those, find exactly one message with this file name.
   */
  async deleteStoredMessage(client, chatId, messageId, fileName) {
    let id = Number(messageId);
    if (id % 1048576 !== 0) {
      const name = String(fileName || '').trim().toLowerCase();
      const found = await this.#invoke(client, {
        _: 'searchChatMessages', chat_id: requireChatId(chatId), query: name,
        from_message_id: 0, offset: 0, limit: 100, filter: null,
      });
      const exact = (found.messages || []).filter(({ content = {} }) => {
        const file = content.document?.file_name || content.video?.file_name || content.audio?.file_name || '';
        const caption = String(content.caption?.text || '').toLowerCase();
        return file.toLowerCase() === name || caption === name || caption.endsWith(`] ${name}`);
      });
      if (!name || exact.length !== 1) {
        throw new Error('The saved message ID is outdated and the file could not be matched safely; it was kept.');
      }
      id = exact[0].id;
    }
    return this.deleteMessages(client, chatId, [id], { revoke: true });
  }
}

export const tdlibTelegramService = new TdlibTelegramService();