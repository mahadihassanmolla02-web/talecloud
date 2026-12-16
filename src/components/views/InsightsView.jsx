import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Clock,
  Database,
  FileText,
  Folder,
  HardDrive,
  Link2,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';

/**
 * Step 10 — Insights.
 *
 * Every number on this page comes from the server's own rows. When a figure
 * cannot be computed it shows 0 rather than a reassuring guess.
 */

/** Why a file did not get a second copy, in words rather than codes. */
const MIRROR_REASON = {
  TOO_LARGE_FOR_BUCKET: 'too large for the storage plan',
  NO_SOURCE: 'no copy on the server or Telegram',
  SOURCE_MISMATCH: 'the available copy failed its checksum',
  VAULT_LOCKED: 'vault locked',
  BUDGET_REACHED: 'reached this run\'s limit',
  MIRROR_FAILED: 'the storage provider refused it',
};

const CATEGORY_LABEL = {
  documents: 'Documents',
  images: 'Images',
  videos: 'Videos',
  audio: 'Audio',
  archives: 'Archives',
  other: 'Other',
};

const CATEGORY_COLOR = {
  documents: '#3b82f6',
  images: '#8b5cf6',
  videos: '#f59e0b',
  audio: '#10b981',
  archives: '#ef4444',
  other: '#71717a',
};

function StatCard({ icon: Icon, label, value, sub, isDark, tone = 'default' }) {
  const toneClass = tone === 'warn'
    ? 'text-amber-400'
    : tone === 'good'
      ? 'text-emerald-400'
      : isDark ? 'text-white' : 'text-[#111113]';
  return (
    <div className={`rounded-xl border p-3.5 ${isDark ? 'border-white/[0.06] bg-[#141417]' : 'border-black/[0.06] bg-white'}`}>
      <div className={`flex items-center gap-1.5 mb-2 ${isDark ? 'text-[#7c7d86]' : 'text-[#6e727c]'}`}>
        <Icon className="w-3.5 h-3.5" />
        <span className="text-[10.5px] font-medium uppercase tracking-wide">{label}</span>
      </div>
      <div className={`text-[22px] font-bold tracking-[-0.02em] leading-none ${toneClass}`}>{value}</div>
      {sub && <div className={`text-[10.5px] mt-1.5 ${isDark ? 'text-[#6c6d75]' : 'text-[#878b96]'}`}>{sub}</div>}
    </div>
  );
}

export function InsightsView({ isDark, onNavigate }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/cloud/insights');
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error || 'Could not load insights.');
      setData(body);
    } catch (err) {
      setError(err?.message || 'Could not load insights.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  // Step 13: integrity is checked on demand — reading every file is expensive and
  // should not happen on every page view.
  const [integrity, setIntegrity] = useState(null);
  const [integrityLoading, setIntegrityLoading] = useState(false);
  const [repairing, setRepairing] = useState(null);

  const loadIntegrity = async () => {
    setIntegrityLoading(true);
    try {
      const res = await fetch('/api/cloud/integrity');
      const body = await res.json().catch(() => ({}));
      if (res.ok) setIntegrity(body);
    } catch {
      // Leave the previous result on screen rather than pretending all is well.
    } finally {
      setIntegrityLoading(false);
    }
  };

  const repairFile = async (id) => {
    setRepairing(id);
    try {
      await fetch(`/api/cloud/files/${encodeURIComponent(id)}/repair`, { method: 'POST' });
      await loadIntegrity();
    } catch {
      // The refresh below shows the file is still broken.
    } finally {
      setRepairing(null);
    }
  };

  // Step 18: backfill. Mirroring 856 files one at a time through the details
  // panel is not a real option, so the page drives the batch route and reports
  // what actually happened instead of a spinner that means nothing.
  // 'checking' | 'ready' | 'failed'. A bare null cannot tell "still loading"
  // from "the request failed", so the panel sat on "Checking…" forever when the
  // status route answered 403 or the network blinked.
  const [storageState, setStorageState] = useState('checking');
  const [storage, setStorage] = useState(null);
  const [mirroring, setMirroring] = useState(false);
  const [mirrorRun, setMirrorRun] = useState(null);

  const loadStorage = () => {
    let cancelled = false;
    setStorageState('checking');
    fetch('/api/storage/status')
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`The server answered ${res.status}.`))))
      .then((body) => {
        if (cancelled) return;
        setStorage(body);
        setStorageState('ready');
      })
      .catch(() => {
        if (cancelled) return;
        // Say it failed. Retrying on a timer would hide the cause, which is
        // usually a session that expired or a server that is down.
        setStorageState('failed');
      });
    return () => { cancelled = true; };
  };

  useEffect(loadStorage, []);

  const runBackfill = async () => {
    setMirroring(true);
    try {
      const res = await fetch('/api/cloud/files/mirror-batch', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ limit: 10, budget: 200 * 1024 * 1024 }),
      });
      const body = await res.json().catch(() => ({}));
      setMirrorRun({ status: res.status, ...body });
    } catch (err) {
      setMirrorRun({ status: 0, error: err?.message || 'The request did not complete.' });
    } finally {
      setMirroring(false);
    }
  };

  const peak = useMemo(
    () => Math.max(1, ...(data?.activity || []).map((day) => day.bytes)),
    [data]
  );

  if (loading) {
    return (
      <div className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 xl:px-8 py-8" data-testid="insights-loading">
        <div className={`flex items-center gap-2 text-[12px] ${isDark ? 'text-[#7c7d86]' : 'text-[#6e727c]'}`}>
          <Loader2 className="w-4 h-4 animate-spin" /> Measuring your storage…
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 xl:px-8 py-8" data-testid="insights-error">
        <div className={`rounded-xl border px-4 py-3 text-[12px] inline-flex items-center gap-2 ${isDark ? 'border-rose-500/25 bg-rose-500/10 text-rose-300' : 'border-rose-200 bg-rose-50 text-rose-700'}`}>
          <AlertTriangle className="w-4 h-4" /> {error}
          <button type="button" onClick={load} className="underline ml-2 cursor-pointer">Retry</button>
        </div>
      </div>
    );
  }

  const muted = isDark ? 'text-[#7c7d86]' : 'text-[#6e727c]';
  const panel = isDark ? 'border-white/[0.06] bg-[#141417]' : 'border-black/[0.06] bg-white';

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28 }}
      className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 xl:px-8 py-8"
      data-testid="insights-view"
    >
      <div className="flex items-start justify-between gap-4 mb-6">
        <div>
          <h1 className="text-[32px] font-bold tracking-[-0.03em] leading-tight">Insights</h1>
          <p className={`text-[12.5px] mt-1 ${muted}`}>
            Where your space goes — computed from your actual files.
          </p>
        </div>
        <button type="button" onClick={load} data-testid="insights-refresh"
          className={`h-9 px-3 rounded-full text-[11.5px] font-medium inline-flex items-center gap-1.5 border cursor-pointer ${isDark ? 'border-white/10 hover:bg-white/5' : 'border-black/10 hover:bg-black/[0.03]'}`}>
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      {/* top stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 mb-5">
        <StatCard icon={HardDrive} label="Total stored" value={data.storage.totalHuman}
          sub={`${data.counts.files} live · ${data.counts.trashedFiles} in bin`} isDark={isDark} />
        <StatCard icon={FileText} label="Live files" value={data.counts.files}
          sub={`${data.counts.folders} folder${data.counts.folders === 1 ? '' : 's'}`} isDark={isDark} />
        <StatCard icon={Trash2} label="Reclaimable" value={data.storage.reclaimableHuman}
          sub={data.counts.trashedFiles ? 'empty the bin to free this' : 'bin is empty'} isDark={isDark}
          tone={data.counts.trashedFiles ? 'warn' : 'default'} />
        <StatCard icon={Link2} label="Active links" value={data.counts.liveShares}
          sub={`${data.counts.shareDownloads} download${data.counts.shareDownloads === 1 ? '' : 's'}`} isDark={isDark} />
      </div>

      <div className="grid lg:grid-cols-2 gap-3 mb-3">
        {/* composition */}
        <div className={`rounded-xl border p-4 ${panel}`} data-testid="insights-categories">
          <div className="flex items-center gap-1.5 mb-3">
            <BarChart3 className={`w-3.5 h-3.5 ${muted}`} />
            <h2 className="text-[12.5px] font-semibold">What's taking space</h2>
          </div>
          {data.categories.length === 0 ? (
            <p className={`text-[11.5px] py-6 text-center ${muted}`}>No files yet.</p>
          ) : (
            <>
              <div className="flex h-2 rounded-full overflow-hidden mb-3" data-testid="insights-category-bar">
                {data.categories.map((cat) => (
                  <div key={cat.category} style={{
                    width: `${Math.max(cat.share, 1)}%`,
                    background: CATEGORY_COLOR[cat.category] || CATEGORY_COLOR.other,
                  }} title={`${CATEGORY_LABEL[cat.category] || cat.category}: ${cat.share}%`} />
                ))}
              </div>
              <div className="space-y-1.5">
                {data.categories.map((cat) => (
                  <div key={cat.category} className="flex items-center gap-2 text-[11.5px]" data-testid={`insight-cat-${cat.category}`}>
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ background: CATEGORY_COLOR[cat.category] || CATEGORY_COLOR.other }} />
                    <span className="flex-1 truncate">{CATEGORY_LABEL[cat.category] || cat.category}</span>
                    <span className={muted}>{cat.count} file{cat.count === 1 ? '' : 's'}</span>
                    <span className="font-medium tabular-nums w-16 text-right">{cat.human}</span>
                    <span className={`tabular-nums w-11 text-right ${muted}`}>{cat.share}%</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {/* activity */}
        <div className={`rounded-xl border p-4 ${panel}`} data-testid="insights-activity">
          <div className="flex items-center gap-1.5 mb-3">
            <Clock className={`w-3.5 h-3.5 ${muted}`} />
            <h2 className="text-[12.5px] font-semibold">Last 14 days</h2>
            <span className={`ml-auto text-[10.5px] ${muted}`}>
              {data.activity.reduce((sum, day) => sum + day.count, 0)} files added
            </span>
          </div>
          <div className="flex items-end gap-1 h-24">
            {data.activity.map((day) => (
              <div key={day.date} className="flex-1 flex flex-col items-center gap-1" title={`${day.date}: ${day.count} file(s)`}>
                <div
                  className="w-full rounded-sm transition-all"
                  style={{
                    height: `${Math.max(2, (day.bytes / peak) * 88)}px`,
                    background: day.bytes > 0
                      ? (isDark ? 'rgba(96,165,250,0.85)' : 'rgba(59,130,246,0.85)')
                      : (isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)'),
                  }}
                  data-testid={`insight-day-${day.date}`}
                />
              </div>
            ))}
          </div>
          <div className={`flex justify-between text-[9.5px] mt-1.5 ${muted}`}>
            <span>{data.activity[0]?.date.slice(5)}</span>
            <span>today</span>
          </div>
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-3">
        {/* largest */}
        <div className={`rounded-xl border p-4 ${panel}`} data-testid="insights-largest">
          <div className="flex items-center gap-1.5 mb-2.5">
            <Folder className={`w-3.5 h-3.5 ${muted}`} />
            <h2 className="text-[12.5px] font-semibold">Largest files</h2>
          </div>
          {data.largest.length === 0 ? (
            <p className={`text-[11.5px] py-5 text-center ${muted}`}>Nothing stored yet.</p>
          ) : (
            <div className="space-y-1">
              {data.largest.map((file) => (
                <div key={file.id} className="flex items-center gap-2 text-[11.5px] py-1" data-testid={`insight-large-${file.id}`}>
                  <span className="flex-1 truncate">{file.name}</span>
                  <span className={`text-[10px] ${muted}`}>{CATEGORY_LABEL[file.category] || file.category || 'other'}</span>
                  <span className="font-medium tabular-nums">{file.human}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* security posture */}
        <div className={`rounded-xl border p-4 ${panel}`} data-testid="insights-security">
          <div className="flex items-center gap-1.5 mb-2.5">
            <ShieldCheck className={`w-3.5 h-3.5 ${muted}`} />
            <h2 className="text-[12.5px] font-semibold">Security posture</h2>
          </div>
          <div className="space-y-2 text-[11.5px]">
            <button type="button" onClick={() => onNavigate?.('vault')}
              className="w-full flex items-center gap-2 text-left cursor-pointer" data-testid="insights-vault-row">
              <Lock className={`w-3 h-3 ${data.security?.vaultEnabled ? 'text-emerald-400' : muted}`} />
              <span className="flex-1">Vault</span>
              <span className={data.security?.vaultEnabled ? 'text-emerald-400' : muted}>
                {data.security?.vaultEnabled
                  ? `${data.vault.fileCount} file${data.vault.fileCount === 1 ? '' : 's'} · ${data.vault.human}`
                  : 'not set up'}
              </span>
              <ArrowUpRight className={`w-3 h-3 ${muted}`} />
            </button>

            <div className="flex items-center gap-2" data-testid="insights-links-no-expiry">
              <Clock className={`w-3 h-3 ${data.security?.sharesWithoutExpiry > 0 ? 'text-amber-400' : muted}`} />
              <span className="flex-1">Links with no expiry</span>
              <span className={data.security?.sharesWithoutExpiry > 0 ? 'text-amber-400' : muted}>
                {data.security?.sharesWithoutExpiry}
              </span>
            </div>

            <div className="flex items-center gap-2" data-testid="insights-links-no-password">
              <Link2 className={`w-3 h-3 ${muted}`} />
              <span className="flex-1">Links without a password</span>
              <span className={muted}>{data.security?.sharesWithoutPassword}</span>
            </div>

            <div className="flex items-center gap-2" data-testid="insights-bin-warning">
              <Trash2 className={`w-3 h-3 ${data.counts.expiringSoon > 0 ? 'text-rose-400' : muted}`} />
              <span className="flex-1">Bin items expiring in 3 days</span>
              <span className={data.counts.expiringSoon > 0 ? 'text-rose-400' : muted}>
                {data.counts.expiringSoon}
              </span>
            </div>
          </div>

          {data.security?.sharesWithoutExpiry > 0 && (
            <p className={`text-[10.5px] mt-2.5 leading-relaxed ${muted}`}>
              Links without an expiry work forever. Give them a deadline or revoke them when done.
            </p>
          )}
        </div>
      </div>

      {/* Step 13 — integrity */}
      <div className={`rounded-xl border p-4 mt-3 ${panel}`} data-testid="insights-integrity">
        <div className="flex items-center gap-1.5 mb-2">
          <ShieldCheck className={`w-3.5 h-3.5 ${muted}`} />
          <h2 className="text-[12.5px] font-semibold">File integrity</h2>
          <button
            type="button"
            onClick={loadIntegrity}
            disabled={integrityLoading}
            data-testid="integrity-check"
            className={`ml-auto h-7 px-2.5 rounded-full text-[10.5px] font-medium cursor-pointer disabled:opacity-50 ${
              isDark ? 'bg-white/10 hover:bg-white/15' : 'bg-black/5 hover:bg-black/10'
            }`}
          >
            {integrityLoading ? 'Checking…' : integrity ? 'Check again' : 'Run a check'}
          </button>
        </div>

        {!integrity ? (
          <p className={`text-[11.5px] ${muted}`} data-testid="integrity-idle">
            Verify that every stored file still matches what was uploaded.
          </p>
        ) : integrityLoading ? (
          <p className={`text-[11.5px] ${muted}`}>Reading every file…</p>
        ) : (
          <div data-testid="integrity-result">
            <div className="flex flex-wrap items-center gap-3 text-[11.5px]">
              <span className="inline-flex items-center gap-1 text-emerald-400">
                {integrity.healthy} healthy
              </span>
              <span className={integrity.problems.length ? 'text-rose-400 inline-flex items-center gap-1' : `${muted}`}>
                {integrity.problems.length} problem{integrity.problems.length === 1 ? '' : 's'}
              </span>
              <span className={`text-[10.5px] ${muted}`}>
                checked {new Date(integrity.checkedAt).toLocaleTimeString()}
              </span>
            </div>

            {integrity.problems.length === 0 ? (
              <p className={`text-[11px] mt-2 ${muted}`} data-testid="integrity-all-good">
                Every file with a local copy matches its recorded size and digest.
              </p>
            ) : (
              <div className="mt-2 space-y-1" data-testid="integrity-problems">
                {integrity.problems.map((problem) => (
                  <div key={problem.id} className="flex items-start gap-2 text-[11px] py-1">
                    <AlertTriangle className="w-3 h-3 text-rose-400 shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{problem.name}</div>
                      <div className={`text-[10px] ${muted}`}>{problem.detail}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => repairFile(problem.id)}
                      disabled={repairing === problem.id}
                      data-testid={`integrity-repair-${problem.id}`}
                      className={`h-6 px-2 rounded-full text-[10px] font-semibold shrink-0 cursor-pointer disabled:opacity-50 ${
                        isDark ? 'bg-white/10 hover:bg-white/15' : 'bg-black/5 hover:bg-black/10'
                      }`}
                    >
                      {repairing === problem.id ? 'Repairing…' : 'Repair'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Step 18 — a second copy for files that have one copy today */}
      <div className={`rounded-xl border p-4 mt-3 ${panel}`} data-testid="insights-mirror">
        <div className="flex items-center gap-1.5 mb-2">
          <Database className={`w-3.5 h-3.5 ${muted}`} />
          <h2 className="text-[12.5px] font-semibold">Second copy</h2>
          {storageState === 'ready' && storage?.providers?.supabase?.available ? (
            <button
              type="button"
              onClick={runBackfill}
              disabled={mirroring}
              data-testid="mirror-run"
              className={`ml-auto h-7 px-2.5 rounded-full text-[10.5px] font-medium cursor-pointer disabled:opacity-50 ${
                isDark ? 'bg-white/10 hover:bg-white/15' : 'bg-black/5 hover:bg-black/10'
              }`}
            >
              {mirroring ? 'Mirroring…' : 'Mirror 10 files'}
            </button>
          ) : null}
        </div>

        {storageState === 'checking' ? (
          <p className={`text-[11.5px] ${muted}`} data-testid="mirror-checking">
            Checking where this deployment can store files…
          </p>
        ) : storageState === 'failed' ? (
          <div className="flex items-start gap-2" data-testid="mirror-status-failed">
            <p className="text-[11.5px] text-rose-400 flex-1">
              Could not ask the server where files can be stored. Nothing was mirrored.
            </p>
            <button
              type="button"
              onClick={loadStorage}
              className={`h-6 px-2 rounded-full text-[10px] font-semibold shrink-0 cursor-pointer ${
                isDark ? 'bg-white/10 hover:bg-white/15' : 'bg-black/5 hover:bg-black/10'
              }`}
            >
              Retry
            </button>
          </div>
        ) : !storage?.providers?.supabase?.available ? (
          <p className={`text-[11.5px] ${muted}`} data-testid="mirror-unconfigured">
            Supabase Storage is not configured, so every file has a single remote copy.
            {storage.providers?.supabase?.error ? ` ${storage.providers.supabase.error}` : ''}
          </p>
        ) : !mirrorRun ? (
          <p className={`text-[11.5px] ${muted}`} data-testid="mirror-idle">
            Keeps a copy of your files somewhere other than Telegram. Ten at a time,
            oldest first, up to 200 MB per run.
          </p>
        ) : mirrorRun.status !== 200 ? (
          <p className="text-[11.5px] text-rose-400" data-testid="mirror-error">
            {mirrorRun.error || `The server answered ${mirrorRun.status}.`}
          </p>
        ) : (
          <div data-testid="mirror-result">
            <div className="flex flex-wrap items-center gap-3 text-[11.5px]">
              <span className="inline-flex items-center gap-1 text-emerald-400">
                {mirrorRun.mirrored} mirrored
              </span>
              <span className={muted}>{mirrorRun.remaining} still single-copy</span>
              <span className={`text-[10.5px] ${muted}`}>
                {(mirrorRun.bytesMirrored / 1048576).toFixed(1)} MB sent
              </span>
            </div>
            {Object.entries(mirrorRun.reasons || {}).length ? (
              <ul className="mt-2 space-y-0.5" data-testid="mirror-reasons">
                {Object.entries(mirrorRun.reasons).map(([code, count]) => (
                  <li key={code} className={`text-[10.5px] ${muted}`}>
                    {count} × {MIRROR_REASON[code] || code}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        )}
      </div>
    </motion.div>
  );
}

export default InsightsView;
