import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Download,
  FileText,
  Loader2,
  Lock,
  ShieldAlert,
} from 'lucide-react';

/**
 * Step 9 — the page a share link actually opens.
 *
 * Before this existed, "Share" copied a tale.cloud URL that returned nothing.
 * This page talks only to the public share API: it never sees the owner's
 * account, other files, or any listing.
 */

const formatBytes = (bytes = 0) => {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = n / 1024;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) { value /= 1024; i += 1; }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[i]}`;
};

export function SharedFilePage({ token }) {
  const [meta, setMeta] = useState(null);
  const [status, setStatus] = useState('loading'); // loading | ready | locked | error
  const [error, setError] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [accessToken, setAccessToken] = useState('');

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    fetch(`/api/public/shares/${encodeURIComponent(token)}`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) {
          setError(data?.error || 'This link is no longer available.');
          setStatus('error');
          return;
        }
        setMeta(data);
        setStatus(data.requiresPassword ? 'locked' : 'ready');
      })
      .catch(() => {
        if (!cancelled) {
          setError('Could not reach the server.');
          setStatus('error');
        }
      });
    return () => { cancelled = true; };
  }, [token]);

  const unlock = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/public/shares/${encodeURIComponent(token)}/unlock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Could not unlock this link.');
      setAccessToken(data.token || '');
      setStatus('ready');
    } catch (err) {
      setError(err?.message || 'Could not unlock this link.');
    } finally {
      setBusy(false);
    }
  };

  const downloadUrl = `/api/public/shares/${encodeURIComponent(token)}/download${accessToken ? `?access=${encodeURIComponent(accessToken)}` : ''}`;

  return (
    <div className="min-h-screen w-full bg-[#0b0b0e] text-white flex items-center justify-center p-5" data-testid="shared-file-page">
      <div className="w-full max-w-[420px] rounded-2xl border border-white/[0.08] bg-[#15151a] p-6">
        <div className="flex items-center gap-2 mb-5">
          <div className="w-7 h-7 rounded-lg bg-white text-[#0b0b0e] flex items-center justify-center text-[12px] font-bold">T</div>
          <span className="text-[12.5px] font-semibold tracking-tight">TaleCloud</span>
          <span className="ml-auto text-[10.5px] text-[#71717a]">Shared file</span>
        </div>

        {status === 'loading' && (
          <div className="py-12 text-center text-[12px] text-[#8b8b94]" data-testid="shared-loading">
            <Loader2 className="w-5 h-5 animate-spin mx-auto mb-3" />
            Opening link…
          </div>
        )}

        {status === 'error' && (
          <div className="py-10 text-center" data-testid="shared-error">
            <ShieldAlert className="w-8 h-8 mx-auto mb-3 text-rose-400" />
            <p className="text-[13px] font-semibold">{error}</p>
            <p className="text-[11px] text-[#7c7d86] mt-2 leading-relaxed">
              The owner may have revoked it, or it reached its expiry, download limit, or the file was deleted.
            </p>
          </div>
        )}

        {status === 'locked' && (
          <form onSubmit={unlock} data-testid="shared-lock-form">
            <div className="w-11 h-11 rounded-full bg-white/[0.06] flex items-center justify-center mx-auto mb-4">
              <Lock className="w-5 h-5 text-[#a1a1aa]" />
            </div>
            <h1 className="text-[14px] font-semibold text-center">This link is password protected</h1>
            <p className="text-[11.5px] text-[#7c7d86] text-center mt-1 mb-4">
              Ask the person who shared it for the password.
            </p>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              data-testid="shared-password"
              className="w-full h-10 rounded-lg px-3 text-[12.5px] bg-[#0b0b0e] border border-white/10 outline-none"
              autoFocus
            />
            {error && (
              <p className="text-[11px] text-rose-400 mt-2 inline-flex items-center gap-1" data-testid="shared-lock-error">
                <AlertTriangle className="w-3 h-3" /> {error}
              </p>
            )}
            <button type="submit" disabled={busy} data-testid="shared-unlock"
              className="mt-4 w-full h-10 rounded-full text-[12.5px] font-semibold bg-white text-[#0b0b0e] disabled:opacity-60 inline-flex items-center justify-center gap-1.5">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-3.5 h-3.5" />}
              Unlock
            </button>
          </form>
        )}

        {status === 'ready' && meta && (
          <div data-testid="shared-ready">
            <div className="w-12 h-12 rounded-xl bg-white/[0.06] flex items-center justify-center mb-4">
              <FileText className="w-5 h-5 text-[#d4d4d8]" />
            </div>
            <h1 className="text-[14.5px] font-semibold break-all" data-testid="shared-file-name">{meta.fileName}</h1>
            <div className="text-[11.5px] text-[#7c7d86] mt-1.5 space-y-0.5">
              <div>{formatBytes(meta.size)} · {meta.mime}</div>
              {meta.downloadsLeft !== null && (
                <div data-testid="shared-downloads-left">{meta.downloadsLeft} download(s) left</div>
              )}
            </div>

            {meta.allowDownload ? (
              <a href={downloadUrl} data-testid="shared-download"
                className="mt-5 w-full h-10 rounded-full text-[12.5px] font-semibold bg-white text-[#0b0b0e] inline-flex items-center justify-center gap-1.5">
                <Download className="w-4 h-4" /> Download
              </a>
            ) : (
              <div className="mt-5 rounded-lg bg-white/[0.05] px-3 py-2.5 text-[11.5px] text-[#9a9aa2] text-center" data-testid="shared-view-only">
                The owner turned off downloads — this link is view only.
              </div>
            )}

            <p className="text-[10.5px] text-[#5d5d66] mt-4 leading-relaxed">
              Only this file is shared. The owner's other files stay private.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

export default SharedFilePage;
