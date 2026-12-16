import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  Users,
  Loader2,
  Radio,
  Lock,
  Download,
  Check,
  FileText,
} from 'lucide-react';

/**
 * Step 9b — Telegram chat.
 *
 * This is a read-mostly window into the Telegram account the user already linkd.
 * If Telegram is not linked, the page says so and shows nothing else — it never
 * renders sample conversations.
 */

const TYPE_ICON = { user: MessageSquare, group: Users, channel: Radio, other: MessageSquare };

const formatTime = (ts) => {
  if (!ts) return '';
  const date = new Date(Number(ts));
  const today = new Date();
  const sameDay = date.toDateString() === today.toDateString();
  return sameDay
    ? date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
    : date.toLocaleDateString('en-US', { day: 'numeric', month: 'short' });
};

export function TelegramChatView({ isDark }) {
  const [chats, setChats] = useState([]);
  const [status, setStatus] = useState('loading'); // loading | ready | unavailable | error
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [activeId, setActiveId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [savingMediaId, setSavingMediaId] = useState(null);
  const [savedMediaIds, setSavedMediaIds] = useState(() => new Set());
  const [folders, setFolders] = useState([]);
  const [selectedFolderId, setSelectedFolderId] = useState('');
  const [hasMore, setHasMore] = useState(false);
  const [nextOffsetId, setNextOffsetId] = useState(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [mediaFilter, setMediaFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('all');
  const [sizeFilter, setSizeFilter] = useState('all');

  const scrollRef = useRef(null);
  const pendingOlderScroll = useRef(null);

  const loadChats = async () => {
    setStatus('loading');
    setError('');
    try {
      const res = await fetch('/api/telegram/chats');
      const body = await res.json().catch(() => ({}));
      if (res.status === 409) {
        setStatus('unavailable');
        return;
      }
      if (!res.ok) throw new Error(body?.error || 'Could not load your chats.');
      setChats(Array.isArray(body.chats) ? body.chats : []);
      setStatus('ready');
    } catch (err) {
      setError(err?.message || 'Could not load your chats.');
      setStatus('error');
    }
  };

  useEffect(() => {
    loadChats();
    fetch('/api/cloud/data').then((res) => res.ok ? res.json() : null)
      .then((body) => setFolders(Array.isArray(body?.folders) ? body.folders : []))
      .catch(() => setFolders([]));
  }, []);

  const openChat = async (chatId) => {
    setActiveId(chatId);
    setMessages([]);
    setMessagesLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/telegram/chats/${encodeURIComponent(chatId)}/messages?limit=50`);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error || 'Could not load this conversation.');
      setMessages(Array.isArray(body.messages) ? body.messages : []);
      setHasMore(Boolean(body.hasMore));
      setNextOffsetId(body.nextOffsetId || (body.messages?.[0]?.id ?? null));
      setMediaFilter('all'); setDateFilter('all'); setSizeFilter('all');
    } catch (err) {
      setError(err?.message || 'Could not load this conversation.');
    } finally {
      setMessagesLoading(false);
    }
  };

  useEffect(() => {
    if (!scrollRef.current) return;
    if (pendingOlderScroll.current) {
      const previous = pendingOlderScroll.current;
      scrollRef.current.scrollTop = previous.top + (scrollRef.current.scrollHeight - previous.height);
      pendingOlderScroll.current = null;
    } else {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const loadOlderMessages = async () => {
    if (!activeId || !hasMore || !nextOffsetId || loadingOlder) return;
    setLoadingOlder(true); setError('');
    const node = scrollRef.current;
    if (node) pendingOlderScroll.current = { height: node.scrollHeight, top: node.scrollTop };
    try {
      const url = `/api/telegram/chats/${encodeURIComponent(activeId)}/messages?limit=50&offsetId=${encodeURIComponent(nextOffsetId)}`;
      const res = await fetch(url);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error || 'Could not load older messages.');
      const older = Array.isArray(body.messages) ? body.messages : [];
      setMessages((current) => [...older, ...current.filter((item) => !older.some((old) => String(old.id) === String(item.id)))]);
      setHasMore(Boolean(body.hasMore));
      setNextOffsetId(body.nextOffsetId || (older[0]?.id ?? null));
    } catch (err) {
      pendingOlderScroll.current = null;
      setError(err?.message || 'Could not load older messages.');
    } finally { setLoadingOlder(false); }
  };

  const saveMedia = async (message) => {
    if (!activeId || !message?.id || savingMediaId) return;
    setSavingMediaId(String(message.id));
    setError('');
    try {
      const res = await fetch(`/api/telegram/chats/${encodeURIComponent(activeId)}/messages/${encodeURIComponent(message.id)}/save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folderId: selectedFolderId || null }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error || 'Could not save this Telegram file.');
      setSavedMediaIds((previous) => new Set([...previous, String(message.id)]));
    } catch (err) {
      setError(err?.message || 'Could not save this Telegram file.');
    } finally {
      setSavingMediaId(null);
    }
  };

  const send = async (event) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text || !activeId || sending) return;
    setSending(true);
    setError('');
    const optimistic = { id: `local-${Date.now()}`, text, outgoing: true, date: Date.now(), pending: true };
    setMessages((prev) => [...prev, optimistic]);
    setDraft('');
    try {
      const res = await fetch(`/api/telegram/chats/${encodeURIComponent(activeId)}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error || 'Telegram could not send that message.');
      setMessages((prev) => prev.map((m) => (
        m.id === optimistic.id ? { ...body.message, pending: false } : m
      )));
    } catch (err) {
      // Roll the optimistic message back: the UI must never claim a message was
      // sent when Telegram refused it.
      setMessages((prev) => prev.filter((m) => m.id !== optimistic.id));
      setDraft(text);
      setError(err?.message || 'Telegram could not send that message.');
    } finally {
      setSending(false);
    }
  };

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return chats;
    return chats.filter((chat) => chat.name.toLowerCase().includes(needle));
  }, [chats, search]);

  const visibleMessages = useMemo(() => messages.filter((message) => {
    if (!message.media) return mediaFilter === 'all';
    if (mediaFilter !== 'all' && message.media.category !== mediaFilter) return false;
    const timestamp = Number(message.date || 0);
    const age = Date.now() - timestamp;
    if (dateFilter === '7d' && (!timestamp || age > 7 * 86400000)) return false;
    if (dateFilter === '30d' && (!timestamp || age > 30 * 86400000)) return false;
    const size = Number(message.media.size || 0);
    if (sizeFilter === 'small' && size > 10 * 1024 * 1024) return false;
    if (sizeFilter === 'large' && size <= 10 * 1024 * 1024) return false;
    return true;
  }), [messages, mediaFilter, dateFilter, sizeFilter]);

  const activeChat = chats.find((chat) => chat.id === activeId) || null;
  const muted = isDark ? 'text-[#7c7d86]' : 'text-[#6e727c]';
  const panel = isDark ? 'border-white/[0.06] bg-[#141417]' : 'border-black/[0.06] bg-white';

  if (status === 'loading') {
    return (
      <div className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 xl:px-8 py-8" data-testid="chat-loading">
        <div className={`flex items-center gap-2 text-[12px] ${muted}`}>
          <Loader2 className="w-4 h-4 animate-spin" /> Opening Telegram…
        </div>
      </div>
    );
  }

  if (status === 'unavailable') {
    return (
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}
        className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 xl:px-8 py-8" data-testid="chat-unavailable">
        <h1 className="text-[32px] font-bold tracking-[-0.03em] leading-tight mb-1">Telegram Chat</h1>
        <p className={`text-[12.5px] mb-6 ${muted}`}>Browse chats, preview media, save files and reply from TaleCloud.</p>

        <div className={`rounded-xl border p-6 max-w-[480px] ${panel}`}>
          <div className={`w-11 h-11 rounded-full flex items-center justify-center mb-4 ${isDark ? 'bg-white/[0.06] text-[#a1a1aa]' : 'bg-black/[0.05] text-[#555]'}`}>
            <Lock className="w-5 h-5" />
          </div>
          <h2 className="text-[14px] font-semibold mb-1.5">Chat needs a live Telegram login</h2>
          <p className={`text-[12px] leading-relaxed ${muted}`}>
            Your account is in demo mode, so there is no Telegram session to read.
            Sign in with your real Telegram number and your conversations will appear here.
          </p>
          <p className={`text-[11px] leading-relaxed mt-3 ${muted}`}>
            Nothing is shown from a sample account — an empty state is honest, a fake
            conversation is not.
          </p>
        </div>
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28 }}
      className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 xl:px-8 py-8"
      data-testid="chat-view"
    >
      <div className="flex items-start justify-between gap-4 mb-5">
        <div>
          <h1 className="text-[32px] font-bold tracking-[-0.03em] leading-tight">Telegram Chat</h1>
          <p className={`text-[12.5px] mt-1 ${muted}`}>
            {chats.length} conversation{chats.length === 1 ? '' : 's'} · preview and save Telegram media
          </p>
        </div>
        <button type="button" onClick={loadChats} data-testid="chat-refresh"
          className={`h-9 px-3 rounded-full text-[11.5px] font-medium inline-flex items-center gap-1.5 border cursor-pointer ${isDark ? 'border-white/10 hover:bg-white/5' : 'border-black/10 hover:bg-black/[0.03]'}`}>
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      {error && (
        <div className={`mb-4 rounded-lg px-3 py-2 text-[11.5px] inline-flex items-center gap-2 ${isDark ? 'bg-rose-500/10 text-rose-300' : 'bg-rose-50 text-rose-700'}`} data-testid="chat-error">
          <AlertTriangle className="w-3.5 h-3.5" /> {error}
        </div>
      )}

      {chats.length === 0 ? (
        <div className={`rounded-xl border p-10 text-center ${panel}`} data-testid="chat-empty">
          <MessageSquare className={`w-6 h-6 mx-auto mb-3 ${muted}`} />
          <div className="text-[13.5px] font-semibold">No conversations found</div>
          <p className={`text-[11.5px] mt-1.5 ${muted}`}>Your Telegram account has no dialogs to show.</p>
        </div>
      ) : (
        <div className="grid md:grid-cols-[280px_1fr] gap-3 h-[calc(100vh-260px)] min-h-[420px]">
          {/* chat list */}
          <div className={`rounded-xl border flex flex-col overflow-hidden ${panel}`} data-testid="chat-list">
            <div className={`p-2 border-b ${isDark ? 'border-white/[0.06]' : 'border-black/[0.06]'}`}>
              <div className="relative">
                <Search className={`absolute left-2.5 top-2 w-3.5 h-3.5 ${muted}`} />
                <input value={search} onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search chats" data-testid="chat-search"
                  className={`w-full h-8 pl-8 pr-2 rounded-lg text-[11.5px] outline-none ${isDark ? 'bg-[#0f0f12] border border-white/10' : 'bg-[#f7f8fa] border border-black/10'}`} />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto">
              {filtered.length === 0 ? (
                <p className={`text-[11px] text-center py-6 ${muted}`}>No match.</p>
              ) : filtered.map((chat) => {
                const Icon = TYPE_ICON[chat.type] || MessageSquare;
                const active = chat.id === activeId;
                return (
                  <button key={chat.id} type="button" onClick={() => openChat(chat.id)}
                    data-testid={`chat-item-${chat.id}`}
                    className={`w-full text-left px-2.5 py-2 flex items-start gap-2 cursor-pointer border-b last:border-b-0 ${
                      active ? (isDark ? 'bg-white/[0.07]' : 'bg-black/[0.04]') : isDark ? 'hover:bg-white/[0.03]' : 'hover:bg-black/[0.02]'
                    } ${isDark ? 'border-white/[0.04]' : 'border-black/[0.04]'}`}>
                    <Icon className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${muted}`} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1">
                        <span className="text-[11.5px] font-medium truncate flex-1">{chat.name}</span>
                        {chat.unreadCount > 0 && (
                          <span className="text-[9px] font-bold px-1 rounded-full bg-blue-500 text-white">{chat.unreadCount}</span>
                        )}
                      </div>
                      <div className={`text-[10px] truncate ${muted}`}>
                        {chat.lastMessagePreview || 'No messages'}
                      </div>
                    </div>
                    <span className={`text-[9px] shrink-0 ${muted}`}>{formatTime(chat.lastMessageAt)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* conversation */}
          <div className={`rounded-xl border flex flex-col overflow-hidden ${panel}`} data-testid="chat-conversation">
            {!activeChat ? (
              <div className={`flex-1 flex items-center justify-center text-[12px] ${muted}`} data-testid="chat-pick">
                Pick a conversation
              </div>
            ) : (
              <>
                <div className={`px-3 py-2 border-b flex items-center gap-2 ${isDark ? 'border-white/[0.06]' : 'border-black/[0.06]'}`}>
                  <span className="text-[12.5px] font-semibold truncate">{activeChat.name}</span>
                  <span className={`text-[10px] ${muted}`}>{activeChat.type}</span>
                </div>

                <div className={`px-3 py-2 border-b flex flex-wrap items-center gap-2 ${isDark ? 'border-white/[0.06]' : 'border-black/[0.06]'}`} data-testid="chat-media-filters">
                  <select aria-label="Media type filter" value={mediaFilter} onChange={(e) => setMediaFilter(e.target.value)} className={`h-7 rounded-md px-2 text-[10px] ${isDark ? 'bg-[#0f0f12] border border-white/10' : 'bg-[#f7f8fa] border border-black/10'}`}>
                    <option value="all">All messages</option><option value="images">Photos</option><option value="videos">Videos</option><option value="audio">Audio</option><option value="documents">Documents</option><option value="archives">Archives</option><option value="other">Other files</option>
                  </select>
                  <select aria-label="Date filter" value={dateFilter} onChange={(e) => setDateFilter(e.target.value)} className={`h-7 rounded-md px-2 text-[10px] ${isDark ? 'bg-[#0f0f12] border border-white/10' : 'bg-[#f7f8fa] border border-black/10'}`}><option value="all">Any date</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option></select>
                  <select aria-label="Size filter" value={sizeFilter} onChange={(e) => setSizeFilter(e.target.value)} className={`h-7 rounded-md px-2 text-[10px] ${isDark ? 'bg-[#0f0f12] border border-white/10' : 'bg-[#f7f8fa] border border-black/10'}`}><option value="all">Any size</option><option value="small">Up to 10 MB</option><option value="large">Over 10 MB</option></select>
                </div>
                <div ref={scrollRef} className="flex-1 overflow-y-auto p-3 space-y-1.5" data-testid="chat-messages">
                  {hasMore && !messagesLoading && <div className="text-center pb-2"><button type="button" onClick={loadOlderMessages} disabled={loadingOlder} data-testid="chat-load-older" className={`rounded-full border px-3 py-1.5 text-[10px] disabled:opacity-50 ${isDark ? 'border-white/10' : 'border-black/10'}`}>{loadingOlder ? 'Loading older…' : 'Load older messages'}</button></div>}
                  {messagesLoading ? (
                    <div className={`text-[11.5px] text-center py-6 ${muted}`}>
                      <Loader2 className="w-4 h-4 animate-spin inline" /> Loading…
                    </div>
                  ) : messages.length === 0 ? (
                    <p className={`text-[11.5px] text-center py-6 ${muted}`}>No messages in this chat.</p>
                  ) : visibleMessages.length === 0 ? (
                    <p className={`text-[11.5px] text-center py-6 ${muted}`}>No messages match these filters.</p>
                  ) : visibleMessages.map((message) => (
                    <div key={message.id} data-testid={`chat-msg-${message.id}`}
                      className={`flex ${message.outgoing ? 'justify-end' : 'justify-start'}`}>
                      <div className={`max-w-[75%] rounded-xl px-2.5 py-1.5 ${
                        message.outgoing
                          ? 'bg-blue-500 text-white'
                          : isDark ? 'bg-white/[0.08]' : 'bg-black/[0.05]'
                      } ${message.pending ? 'opacity-60' : ''}`}>
                        {message.text ? <p className="text-[11.5px] whitespace-pre-wrap break-words">{message.text}</p> : null}
                        {message.media && (
                          <div className="mt-2 min-w-0" data-testid={`chat-media-${message.id}`}>
                            {message.media.category === 'images' ? (
                              <a href={message.media.previewUrl} target="_blank" rel="noreferrer" aria-label={`Preview ${message.media.name}`}>
                                <img src={message.media.previewUrl} alt={message.media.name} loading="lazy" className="max-w-full max-h-64 rounded-lg object-contain bg-black/10" />
                              </a>
                            ) : message.media.category === 'videos' ? (
                              <video src={message.media.previewUrl} controls preload="metadata" className="max-w-full max-h-64 rounded-lg" aria-label={message.media.name} />
                            ) : message.media.category === 'audio' ? (
                              <audio src={message.media.previewUrl} controls preload="metadata" className="max-w-full" />
                            ) : (
                              <a href={`${message.media.previewUrl}?download=1`} className="inline-flex items-center gap-1.5 text-[10px] underline" download>
                                <FileText className="w-3 h-3" /> {message.media.name}
                              </a>
                            )}
                            <div className="flex flex-wrap items-center gap-2 mt-1.5">
                              <span className={`text-[9px] ${message.outgoing ? 'text-white/70' : muted}`}>
                                {message.media.name} · {message.media.size ? `${(message.media.size / (1024 * 1024)).toFixed(2)} MB` : 'Size unknown'}
                              </span>
                              {savedMediaIds.has(String(message.id)) ? (
                                <span className="inline-flex items-center gap-1 text-[9px] text-emerald-500"><Check className="w-3 h-3" /> Saved</span>
                              ) : (
                                <>
                                <select aria-label={`Destination folder for ${message.media.name}`} value={selectedFolderId} onChange={(e) => setSelectedFolderId(e.target.value)} disabled={savingMediaId !== null} className={`max-w-[130px] h-6 rounded-md px-1 text-[9px] ${isDark ? 'bg-[#0f0f12] border border-white/10 text-white' : 'bg-white border border-black/10 text-black'}`}>
                                  <option value="">Root folder</option>
                                  {folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
                                </select>
                                <button type="button" onClick={() => saveMedia(message)} disabled={savingMediaId !== null}
                                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[9px] font-semibold disabled:opacity-50 ${message.outgoing ? 'bg-white/15 text-white' : isDark ? 'bg-white/10 text-white' : 'bg-black/5 text-black'}`}
                                  data-testid={`chat-save-${message.id}`}>
                                  {savingMediaId === String(message.id) ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />}
                                  Save to TaleCloud
                                </button>
                                </>
                              )}
                            </div>
                          </div>
                        )}
                        <div className={`text-[9px] mt-0.5 ${message.outgoing ? 'text-white/70' : muted}`}>
                          {formatTime(message.date)}
                          {message.pending ? ' · sending' : ''}
                          {message.hasMedia && !message.media ? ' · media attachment' : ''}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <form onSubmit={send} className={`p-2 border-t flex items-center gap-2 ${isDark ? 'border-white/[0.06]' : 'border-black/[0.06]'}`}>
                  <input
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder="Write a message…"
                    maxLength={4096}
                    data-testid="chat-input"
                    className={`flex-1 h-9 px-3 rounded-full text-[12px] outline-none ${isDark ? 'bg-[#0f0f12] border border-white/10' : 'bg-[#f7f8fa] border border-black/10'}`}
                  />
                  <button type="submit" disabled={!draft.trim() || sending} data-testid="chat-send"
                    className="w-9 h-9 rounded-full bg-blue-500 text-white flex items-center justify-center disabled:opacity-40 cursor-pointer">
                    {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  </button>
                </form>
              </>
            )}
          </div>
        </div>
      )}
    </motion.div>
  );
}

export default TelegramChatView;
