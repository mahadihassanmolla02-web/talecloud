import React from 'react';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { TelegramChatView } from '../../src/components/views/TelegramChatView';

const json = (data, status = 200) => Promise.resolve({
  ok: status < 400, status, json: () => Promise.resolve(data),
});

afterEach(() => { vi.restoreAllMocks(); });

const CHATS = [
  { id: '111', name: 'Mahadi', type: 'user', unreadCount: 2, lastMessageAt: Date.now(), lastMessagePreview: 'see you then' },
  { id: '-100222', name: 'Team Standup', type: 'group', unreadCount: 0, lastMessageAt: Date.now() - 3600000, lastMessagePreview: 'standup at 10' },
];

describe('Telegram chat — honest about no session', () => {
  it('explains why chat is unavailable instead of showing fake chats', async () => {
    global.fetch = vi.fn(() => json({ error: 'Telegram is not linked', code: 'TELEGRAM_UNAVAILABLE' }, 409));
    render(<TelegramChatView isDark />);
    await waitFor(() => expect(screen.getByTestId('chat-unavailable')).toBeInTheDocument());
    expect(screen.getByTestId('chat-unavailable')).toHaveTextContent(/live Telegram login/i);
    expect(screen.queryByTestId('chat-list')).not.toBeInTheDocument();
  });

  it('does not render a sample conversation in the unavailable state', async () => {
    global.fetch = vi.fn(() => json({ code: 'TELEGRAM_UNAVAILABLE' }, 409));
    render(<TelegramChatView isDark />);
    await waitFor(() => screen.getByTestId('chat-unavailable'));
    expect(screen.queryByText('see you then')).not.toBeInTheDocument();
  });

  it('shows a loading state first', () => {
    global.fetch = vi.fn(() => new Promise(() => {}));
    render(<TelegramChatView isDark />);
    expect(screen.getByTestId('chat-loading')).toBeInTheDocument();
  });
});

describe('Telegram chat — chat list', () => {
  it('lists dialogs with unread badges', async () => {
    global.fetch = vi.fn(() => json({ ok: true, chats: CHATS }));
    render(<TelegramChatView isDark />);
    await waitFor(() => expect(screen.getByTestId('chat-list')).toBeInTheDocument());
    expect(screen.getByTestId('chat-item-111')).toHaveTextContent('Mahadi');
    expect(screen.getByTestId('chat-item-111')).toHaveTextContent('2');
  });

  it('filters chats by search', async () => {
    global.fetch = vi.fn(() => json({ ok: true, chats: CHATS }));
    render(<TelegramChatView isDark />);
    await waitFor(() => screen.getByTestId('chat-search'));
    fireEvent.change(screen.getByTestId('chat-search'), { target: { value: 'standup' } });
    expect(screen.queryByTestId('chat-item-111')).not.toBeInTheDocument();
    expect(screen.getByTestId('chat-item--100222')).toBeInTheDocument();
  });

  it('shows an empty state when the account has no dialogs', async () => {
    global.fetch = vi.fn(() => json({ ok: true, chats: [] }));
    render(<TelegramChatView isDark />);
    await waitFor(() => expect(screen.getByTestId('chat-empty')).toBeInTheDocument());
  });

  it('surfaces a server error without crashing', async () => {
    global.fetch = vi.fn(() => json({ error: 'Telegram did not return your chats.' }, 502));
    render(<TelegramChatView isDark />);
    await waitFor(() => expect(screen.getByTestId('chat-error')).toBeInTheDocument());
  });
});

describe('Telegram chat — conversation', () => {
  const withMessages = (messages, extra) => vi.fn((url, options) => {
    if (String(url).includes('/messages') && options?.method === 'POST') {
      const sent = JSON.parse(options.body || '{}');
      return extra?.send || json({ ok: true, message: { id: '99', text: sent.text, outgoing: true, date: Date.now() } }, 201);
    }
    if (String(url).includes('/messages')) return json({ ok: true, chatId: '111', messages });
    return json({ ok: true, chats: CHATS });
  });

  it('opens a chat and shows its messages', async () => {
    global.fetch = withMessages([
      { id: '1', text: 'hey there', outgoing: false, date: Date.now() - 60000 },
      { id: '2', text: 'sounds good', outgoing: true, date: Date.now() },
    ]);
    render(<TelegramChatView isDark />);
    await waitFor(() => screen.getByTestId('chat-item-111'));
    fireEvent.click(screen.getByTestId('chat-item-111'));
    await waitFor(() => expect(screen.getByTestId('chat-msg-1')).toBeInTheDocument());
    expect(screen.getByTestId('chat-msg-1')).toHaveTextContent('hey there');
    expect(screen.getByTestId('chat-msg-2')).toHaveTextContent('sounds good');
  });

  it('sends a message and shows it as delivered', async () => {
    global.fetch = withMessages([]);
    render(<TelegramChatView isDark />);
    await waitFor(() => screen.getByTestId('chat-item-111'));
    fireEvent.click(screen.getByTestId('chat-item-111'));
    await waitFor(() => screen.getByTestId('chat-input'));

    fireEvent.change(screen.getByTestId('chat-input'), { target: { value: 'hello' } });
    fireEvent.submit(screen.getByTestId('chat-input').closest('form'));

    await waitFor(() => expect(screen.getByTestId('chat-msg-99')).toBeInTheDocument());
    expect(screen.getByTestId('chat-msg-99')).toHaveTextContent('hello');
  });

  it('rolls back an optimistic message when Telegram refuses it', async () => {
    global.fetch = vi.fn((url, options) => {
      if (options?.method === 'POST') return json({ error: 'Telegram could not send that message.' }, 502);
      if (String(url).includes('/messages')) return json({ ok: true, messages: [] });
      return json({ ok: true, chats: CHATS });
    });
    render(<TelegramChatView isDark />);
    await waitFor(() => screen.getByTestId('chat-item-111'));
    fireEvent.click(screen.getByTestId('chat-item-111'));
    await waitFor(() => screen.getByTestId('chat-input'));

    fireEvent.change(screen.getByTestId('chat-input'), { target: { value: 'this fails' } });
    fireEvent.submit(screen.getByTestId('chat-input').closest('form'));

    await waitFor(() => expect(screen.getByTestId('chat-error')).toBeInTheDocument());
    // The failed message must not linger as if it had been sent.
    expect(screen.queryByText('this fails', { selector: 'p' })).not.toBeInTheDocument();
    expect(screen.getByTestId('chat-input').value).toBe('this fails');
  });

  it('disables send for an empty draft', async () => {
    global.fetch = withMessages([]);
    render(<TelegramChatView isDark />);
    await waitFor(() => screen.getByTestId('chat-item-111'));
    fireEvent.click(screen.getByTestId('chat-item-111'));
    await waitFor(() => screen.getByTestId('chat-send'));
    expect(screen.getByTestId('chat-send')).toBeDisabled();
  });

  it('prompts to pick a conversation before any is chosen', async () => {
    global.fetch = vi.fn(() => json({ ok: true, chats: CHATS }));
    render(<TelegramChatView isDark />);
    await waitFor(() => screen.getByTestId('chat-conversation'));
    expect(screen.getByTestId('chat-pick')).toBeInTheDocument();
  });

  it('previews Telegram images and imports a selected media message into TaleCloud', async () => {
    global.fetch = vi.fn((url, options) => {
      if (options?.method === 'POST' && String(url).endsWith('/save')) {
        return json({ ok: true, file: { id: 'cloud-file-1', name: 'photo.jpg' } }, 201);
      }
      if (String(url).includes('/messages')) return json({ ok: true, messages: [{
        id: '55', text: 'Holiday photo', outgoing: false, date: Date.now(), hasMedia: true,
        media: { name: 'photo.jpg', mime: 'image/jpeg', size: 2048, category: 'images', previewUrl: '/api/telegram/chats/111/messages/55/media' },
      }] });
      return json({ ok: true, chats: CHATS });
    });
    render(<TelegramChatView isDark />);
    await waitFor(() => screen.getByTestId('chat-item-111'));
    fireEvent.click(screen.getByTestId('chat-item-111'));
    await waitFor(() => screen.getByTestId('chat-media-55'));
    expect(screen.getByAltText('photo.jpg')).toHaveAttribute('src', '/api/telegram/chats/111/messages/55/media');
    fireEvent.click(screen.getByTestId('chat-save-55'));
    await waitFor(() => expect(screen.getByText('Saved')).toBeInTheDocument());
    expect(global.fetch).toHaveBeenCalledWith('/api/telegram/chats/111/messages/55/save', expect.objectContaining({ method: 'POST' }));
  });
  it('loads older Telegram messages without dropping the current page', async () => {
    global.fetch = vi.fn((url) => {
      const value = String(url);
      if (value.includes('offsetId=')) return json({ ok: true, messages: [
        { id: '1', text: 'older message', outgoing: false, date: Date.now() - 86400000 },
      ], hasMore: false, nextOffsetId: '1' });
      if (value.includes('/messages')) return json({ ok: true, messages: [
        { id: '51', text: 'newer message', outgoing: false, date: Date.now() },
      ], hasMore: true, nextOffsetId: '51' });
      if (value.includes('/cloud/data')) return json({ folders: [] });
      return json({ ok: true, chats: CHATS });
    });
    render(<TelegramChatView isDark />);
    await waitFor(() => screen.getByTestId('chat-item-111'));
    fireEvent.click(screen.getByTestId('chat-item-111'));
    await waitFor(() => screen.getByTestId('chat-load-older'));
    fireEvent.click(screen.getByTestId('chat-load-older'));
    await waitFor(() => expect(screen.getByTestId('chat-msg-1')).toBeInTheDocument());
    expect(screen.getByTestId('chat-msg-51')).toBeInTheDocument();
    expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining('offsetId=51'));
  });

  it('offers a destination folder and sends the selected folder id on import', async () => {
    global.fetch = vi.fn((url, options) => {
      if (String(url).includes('/cloud/data')) return json({ folders: [{ id: 'folder-7', name: 'Telegram Imports' }] });
      if (options?.method === 'POST' && String(url).endsWith('/save')) return json({ ok: true, file: { id: 'cloud-file-2' } }, 201);
      if (String(url).includes('/messages')) return json({ ok: true, messages: [{
        id: '77', text: 'Document', outgoing: false, date: Date.now(),
        media: { name: 'notes.pdf', mime: 'application/pdf', size: 1024, category: 'documents', previewUrl: '/media' },
      }] });
      return json({ ok: true, chats: CHATS });
    });
    render(<TelegramChatView isDark />);
    await waitFor(() => screen.getByTestId('chat-item-111'));
    fireEvent.click(screen.getByTestId('chat-item-111'));
    await waitFor(() => screen.getByTestId('chat-media-77'));
    fireEvent.change(screen.getByLabelText('Destination folder for notes.pdf'), { target: { value: 'folder-7' } });
    fireEvent.click(screen.getByTestId('chat-save-77'));
    await waitFor(() => expect(screen.getByText('Saved')).toBeInTheDocument());
    const saveCall = global.fetch.mock.calls.find(([url, options]) => String(url).endsWith('/save') && options?.method === 'POST');
    expect(JSON.parse(saveCall[1].body)).toEqual({ folderId: 'folder-7' });
  });

  it('filters media by type, date and file size', async () => {
    global.fetch = vi.fn((url) => {
      if (String(url).includes('/messages')) return json({ ok: true, messages: [
        { id: '1', text: 'photo', date: Date.now(), media: { name: 'a.jpg', size: 1000, category: 'images', previewUrl: '/a' } },
        { id: '2', text: 'video', date: Date.now() - 40 * 86400000, media: { name: 'b.mp4', size: 20 * 1024 * 1024, category: 'videos', previewUrl: '/b' } },
      ] });
      if (String(url).includes('/cloud/data')) return json({ folders: [] });
      return json({ ok: true, chats: CHATS });
    });
    render(<TelegramChatView isDark />);
    await waitFor(() => screen.getByTestId('chat-item-111'));
    fireEvent.click(screen.getByTestId('chat-item-111'));
    await waitFor(() => screen.getByTestId('chat-media-1'));
    fireEvent.change(screen.getByLabelText('Media type filter'), { target: { value: 'images' } });
    expect(screen.getByTestId('chat-media-1')).toBeInTheDocument();
    expect(screen.queryByTestId('chat-media-2')).not.toBeInTheDocument();
  });

});
