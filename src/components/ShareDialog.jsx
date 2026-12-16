import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  RotateCcw,
  Share2,
  Trash2,
  X,
} from 'lucide-react';

/**
 * Step 9 — Share dialog.
 *
 * The old "Share" button copied a `tale.cloud/s/...` URL that no server route
 * ever answered. This creates a real, revocable link backed by a stored token,
 * with an optional expiry, download cap and password.
 */

const TTL_CHOICES = [
  { id: '1h', label: '1 hour' },
  { id: '24h', label: '24 hours' },
  { id: '7d', label: '7 days' },
  { id: '30d', label: '30 days' },
  { id: 'never', label: 'No expiry' },
];

const formatWhen = (ts) => {
  if (!ts) return 'Never';
  return new Date(Number(ts)).toLocaleString('en-US', {
    day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit',
  });
};

const shareState = (share) => {
  if (share.revoked) return { label: 'Revoked', tone: 'bad' };
  if (share.expiresAt && Number(share.expiresAt) <= Date.now()) return { label: 'Expired', tone: 'bad' };
  if (share.maxDownloads !== null && share.maxDownloads !== undefined
      && Number(share.downloadCount) >= Number(share.maxDownloads)) {
    return { label: 'Limit reached', tone: 'bad' };
  }
  return { label: 'Active', tone: 'ok' };
};

export function ShareDialog({ open, file, isDark, onClose, onShared }) {
  const [ttl, setTtl] = useState('7d');
  const [maxDownloads, setMaxDownloads] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [allowDownload, setAllowDownload] = useState(true);
  const [shares, setShares] = useState([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');

  const shareUrl = (token) => `${window.location.origin}/s/${token}`;

  useEffect(() => {
    if (!open || !file?.id) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    fetch(`/api/cloud/files/${encodeURIComponent(file.id)}/shares`, { credentials: 'same-origin' })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data?.error || 'Could not load existing links.');
        return data;
      })
      .then((data) => {
        if (cancelled) return;
        setShares(Array.isArray(data?.shares) ? data.shares : []);
      })
      .catch((err) => {
        if (!cancelled) setError(err?.message || 'Could not load existing links.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [open, file?.id]);

  useEffect(() => {
    if (!open) {
      setPassword('');
      setMaxDownloads('');
      setTtl('7d');
      setAllowDownload(true);
      setCopied('');
    }
  }, [open]);

  const liveShares = useMemo(() => shares.filter((s) => shareState(s).tone === 'ok'), [shares]);

  if (!open || !file) return null;

  const copy = async (text, key) => {
    try {
      if (navigator.clipboard) await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(''), 1800);
    } catch {
      setError('Copy failed — select the link and copy it manually.');
    }
  };

  const create = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/cloud/files/${encodeURIComponent(file.id)}/share`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          expiresIn: ttl,
          maxDownloads: maxDownloads === '' ? null : Number(maxDownloads),
          password: password || undefined,
          allowDownload,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Could not create the link.');
      setShares((prev) => [data.share, ...prev]);
      setPassword('');
      await copy(shareUrl(data.share.token), data.share.token);
      onShared?.(data.share);
    } catch (err) {
      setError(err?.message || 'Could not create the link.');
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (token) => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/cloud/shares/${encodeURIComponent(token)}`, { method: 'DELETE', credentials: 'same-origin' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Could not revoke the link.');
      setShares((prev) => prev.map((s) => (s.token === token ? { ...s, revoked: true } : s)));
    } catch (err) {
      setError(err?.message || 'Could not revoke the link.');
    } finally {
      setBusy(false);
    }
  };

  const panel = isDark ? 'bg-[#17171a] border-white/[0.08] text-white' : 'bg-white border-black/[0.08] text-[#111113]';
  const muted = isDark ? 'text-[#8b8b94]' : 'text-[#6e727c]';
  const field = `w-full h-9 rounded-lg px-3 text-[12.5px] outline-none ${isDark ? 'bg-[#0f0f12] border border-white/10 text-white' : 'bg-[#f7f8fa] border border-black/10 text-[#111113]'}`;

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" role="dialog" aria-modal="true" data-testid="share-dialog">
      <div className={`w-full max-w-[520px] max-h-[88vh] overflow-y-auto rounded-2xl border p-5 ${panel}`}>
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold inline-flex items-center gap-2">
              <Share2 className="w-4 h-4" /> Share a file
            </h2>
            <p className={`text-[11.5px] mt-1 truncate ${muted}`}>{file.name}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close share dialog"
            className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer ${isDark ? 'hover:bg-white/10' : 'hover:bg-black/5'}`}>
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* create */}
        <div className={`rounded-xl border p-3 mb-4 ${isDark ? 'border-white/[0.07] bg-[#1c1c20]' : 'border-black/[0.07] bg-[#fafbfc]'}`}>
          <div className="grid grid-cols-2 gap-2 mb-2">
            <label className="block">
              <span className={`text-[10.5px] font-medium block mb-1 ${muted}`}>Link expires</span>
              <select value={ttl} onChange={(e) => setTtl(e.target.value)} data-testid="share-ttl" className={field} disabled={busy}>
                {TTL_CHOICES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
            </label>
            <label className="block">
              <span className={`text-[10.5px] font-medium block mb-1 ${muted}`}>Download limit</span>
              <input value={maxDownloads} onChange={(e) => setMaxDownloads(e.target.value.replace(/\D/g, ''))}
                placeholder="Unlimited" inputMode="numeric" data-testid="share-max-downloads"
                className={field} disabled={busy} />
            </label>
          </div>

          <label className="block mb-2">
            <span className={`text-[10.5px] font-medium block mb-1 ${muted}`}>Password (optional)</span>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Leave empty for a public link"
                data-testid="share-password"
                className={`${field} pr-9`}
                disabled={busy}
              />
              <button type="button" onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className={`absolute right-2 top-1.5 w-6 h-6 rounded flex items-center justify-center cursor-pointer ${muted}`}>
                {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
          </label>

          <label className="flex items-center gap-2 text-[11.5px] cursor-pointer">
            <input type="checkbox" checked={allowDownload} onChange={(e) => setAllowDownload(e.target.checked)}
              data-testid="share-allow-download" className="accent-blue-500" />
            Allow download <span className={muted}>(off = view only)</span>
          </label>

          <button type="button" onClick={create} disabled={busy} data-testid="share-create"
            className="mt-3 w-full h-9 rounded-full text-[12.5px] font-semibold text-white bg-blue-500 hover:bg-blue-600 disabled:opacity-60 inline-flex items-center justify-center gap-1.5 cursor-pointer">
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />}
            Create link & copy
          </button>
        </div>

        {error && (
          <div className={`mb-3 rounded-lg px-3 py-2 text-[11.5px] inline-flex items-start gap-2 ${isDark ? 'bg-rose-500/10 text-rose-300' : 'bg-rose-50 text-rose-700'}`} data-testid="share-error">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" /> {error}
          </div>
        )}

        {/* existing */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="text-[12px] font-semibold">Existing links</span>
            <span className={`text-[10.5px] ${muted}`}>{liveShares.length} active · {shares.length} total</span>
          </div>

          {loading ? (
            <div className={`text-[11.5px] py-4 text-center ${muted}`} data-testid="share-loading">
              <Loader2 className="w-4 h-4 animate-spin inline" /> Loading…
            </div>
          ) : shares.length === 0 ? (
            <div className={`text-[11.5px] py-4 text-center ${muted}`} data-testid="share-none">
              No links yet — the file is private.
            </div>
          ) : (
            <div className="space-y-2">
              {shares.map((share) => {
                const state = shareState(share);
                return (
                  <div key={share.token} data-testid={`share-row-${share.token}`}
                    className={`rounded-lg border p-2.5 ${isDark ? 'border-white/[0.07]' : 'border-black/[0.07]'}`}>
                    <div className="flex items-center gap-2">
                      <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                        state.tone === 'ok'
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : isDark ? 'bg-white/10 text-[#9a9aa2]' : 'bg-black/5 text-[#6e727c]'
                      }`}>{state.label}</span>
                      {share.hasPassword && (
                        <span className={`text-[10px] inline-flex items-center gap-0.5 ${muted}`}>
                          <Lock className="w-2.5 h-2.5" /> protected
                        </span>
                      )}
                      <span className={`text-[10px] inline-flex items-center gap-0.5 ${muted}`}>
                        <Download className="w-2.5 h-2.5" />
                        {share.downloadCount}{share.maxDownloads ? `/${share.maxDownloads}` : ''}
                      </span>
                      <span className={`text-[10px] inline-flex items-center gap-0.5 ml-auto ${muted}`}>
                        <Clock className="w-2.5 h-2.5" /> {formatWhen(share.expiresAt)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 mt-2">
                      <input readOnly value={shareUrl(share.token)} data-testid={`share-url-${share.token}`}
                        className={`${field} h-7 text-[10.5px] flex-1`} onFocus={(e) => e.target.select()} />
                      <button type="button" onClick={() => copy(shareUrl(share.token), share.token)}
                        aria-label="Copy link" data-testid={`share-copy-${share.token}`}
                        className={`h-7 px-2 rounded-lg text-[10.5px] font-medium inline-flex items-center gap-1 cursor-pointer ${isDark ? 'bg-white/10 hover:bg-white/15' : 'bg-black/5 hover:bg-black/10'}`}>
                        {copied === share.token ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        {copied === share.token ? 'Copied' : 'Copy'}
                      </button>
                      {share.revoked ? (
                        <span className={`h-7 px-2 text-[10.5px] inline-flex items-center ${muted}`}>Revoked</span>
                      ) : (
                        <button type="button" onClick={() => revoke(share.token)} disabled={busy}
                          aria-label="Revoke link" data-testid={`share-revoke-${share.token}`}
                          className="h-7 px-2 rounded-lg text-[10.5px] font-medium text-rose-400 hover:bg-rose-500/10 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50">
                          <Trash2 className="w-3 h-3" /> Revoke
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <p className={`text-[10.5px] mt-3 leading-relaxed ${muted}`}>
          Anyone with the link can open this file. Revoking stops it immediately — even if the link was already shared.
        </p>
      </div>
    </div>
  );
}

export default ShareDialog;
