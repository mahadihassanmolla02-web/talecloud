import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  ArrowLeft,
  Check,
  Clock,
  Copy,
  CreditCard,
  Database,
  Dice5,
  Download,
  KeyRound,
  Lock,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  ShieldCheck,
  Sliders,
  Sparkles,
  Ticket,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { TelegramLogo } from './TelegramLogo';

function ToggleSwitch({ checked, onChange, isDark }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className={`w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer shrink-0 ${
        checked
          ? 'bg-[#3b82f6]'
          : isDark
            ? 'bg-white/15'
            : 'bg-black/15'
      }`}
    >
      <span
        className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </button>
  );
}

export function AdminPanel({
  isDark = true,
  initialToken = '',
  adminPhone = '',
  embedded = false,
  onBack,
  onConfigUpdated,
  onShowToast,
}) {
  const [adminToken, setAdminToken] = useState(
    () =>
      initialToken ||
      localStorage.getItem('tale_admin_token') ||
      sessionStorage.getItem('tale_admin_token') ||
      ''
  );
  const [passcode, setPasscode] = useState('');
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  const [activeSection, setActiveSection] = useState('features');
  const [security, setSecurity] = useState(null);
  const [securityLoading, setSecurityLoading] = useState(false);
  const [overview, setOverview] = useState(null);
  const [settingsForm, setSettingsForm] = useState(null);
  const [saving, setSaving] = useState(false);

  // Promo code creation form
  const [newCode, setNewCode] = useState('');
  const [newCodeLabel, setNewCodeLabel] = useState('');
  const [newCodeMaxUses, setNewCodeMaxUses] = useState('25');

  // Users search & manual grant
  const [userSearch, setUserSearch] = useState('');
  const [manualName, setManualName] = useState('');
  const [manualHandle, setManualHandle] = useState('');
  const [manualPhone, setManualPhone] = useState('');

  // Payment requests filter & search
  const [paymentSearch, setPaymentSearch] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('all');

  // Activity logs & DB backup
  const [activitySearch, setActivitySearch] = useState('');
  const [syncingDb, setSyncingDb] = useState(false);
  const [showSupabaseForm, setShowSupabaseForm] = useState(false);
  const [supaUrl, setSupaUrl] = useState('');
  const [supaKey, setSupaKey] = useState('');
  const [supaError, setSupaError] = useState('');
  const [connectingSupa, setConnectingSupa] = useState(false);

  const bgMain = isDark ? 'bg-[#0e0e10] text-white' : 'bg-[#f6f7f9] text-[#111113]';
  const cardSurface = isDark
    ? 'bg-[#17171a] border border-white/[0.06]'
    : 'bg-white border border-black/[0.06] shadow-xs';
  const inputSurface = isDark
    ? 'bg-[#222226] border border-white/[0.07] text-white placeholder:text-[#6c6d75]'
    : 'bg-[#f2f3f6] border border-black/[0.06] text-[#111113] placeholder:text-[#878b96]';
  const muted = isDark ? 'text-[#7c7d86]' : 'text-[#6e727c]';

  const loadOverview = async (tokenToUse = adminToken) => {
    if (!tokenToUse) return;
    try {
      const res = await fetch('/api/admin/overview', {
        headers: { 'x-admin-token': tokenToUse },
      });
      if (res.status === 401) {
        localStorage.removeItem('tale_admin_token');
        sessionStorage.removeItem('tale_admin_token');
        setAdminToken('');
        return;
      }
      const data = await res.json();
      setOverview(data);
      setSettingsForm(data.settings);
    } catch {
      onShowToast('Failed to load admin overview.');
    }
  };

  useEffect(() => {
    if (adminToken) {
      loadOverview(adminToken);
    }
  }, [adminToken]);
  // Step 12: fetch the security posture when the section is opened.
  useEffect(() => {
    if (!adminToken || activeSection !== 'security') return;
    let cancelled = false;
    setSecurityLoading(true);
    fetch('/api/admin/security', { headers: { 'x-admin-token': adminToken } })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => { if (!cancelled) setSecurity(data); })
      .catch(() => { if (!cancelled) setSecurity(null); })
      .finally(() => { if (!cancelled) setSecurityLoading(false); });
    return () => { cancelled = true; };
  }, [adminToken, activeSection]);

  const handleAdminLogout = async () => {
    try {
      await fetch('/api/admin/logout', { method: 'POST', headers: { 'x-admin-token': adminToken } });
    } catch {
      // Even if the request fails, drop the local token: the admin asked to leave.
    }
    // The token is persisted in storage, so clearing state alone would leave the
    // admin signed in after a page reload. Remove both copies.
    localStorage.removeItem('tale_admin_token');
    sessionStorage.removeItem('tale_admin_token');
    setAdminToken('');
    setSecurity(null);
    setActiveSection('features');
  };

  const handleAdminLogin = async (e) => {
    e.preventDefault();
    setAuthError('');
    setAuthLoading(true);
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: adminPhone, passcode }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data?.error || 'Incorrect passcode.');
        setAuthLoading(false);
        return;
      }
      localStorage.setItem('tale_admin_token', data.token);
      sessionStorage.setItem('tale_admin_token', data.token);
      setAdminToken(data.token);
      setPasscode('');
    } catch {
      setAuthError('Could not connect to Tale API server.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSaveSettings = async () => {
    if (!settingsForm) return;
    setSaving(true);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-token': adminToken,
        },
        body: JSON.stringify(settingsForm),
      });
      const data = await res.json();
      if (res.ok) {
        setOverview((prev) => ({ ...prev, settings: data.settings }));
        if (onConfigUpdated) onConfigUpdated(data.settings);
        onShowToast('Premium settings saved & published live!');
      } else {
        onShowToast(data?.error || 'Save failed.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleCreateCode = async (e) => {
    e.preventDefault();
    if (!newCode.trim()) return;
    const res = await fetch('/api/admin/codes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-token': adminToken,
      },
      body: JSON.stringify({
        code: newCode,
        label: newCodeLabel || 'Pro Lifetime Pass',
        maxUses: Number(newCodeMaxUses || 0),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      onShowToast(data?.error || 'Could not create promo code.');
      return;
    }
    setNewCode('');
    setNewCodeLabel('');
    loadOverview();
    onShowToast(`Promo code "${data.promoCode.code}" created!`);
  };

  const handleToggleCode = async (code, currentActive) => {
    await fetch(`/api/admin/codes/${encodeURIComponent(code)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-token': adminToken,
      },
      body: JSON.stringify({ active: !currentActive }),
    });
    loadOverview();
  };

  const handleDeleteCode = async (code) => {
    await fetch(`/api/admin/codes/${encodeURIComponent(code)}`, {
      method: 'DELETE',
      headers: { 'x-admin-token': adminToken },
    });
    loadOverview();
    onShowToast(`Deleted code "${code}".`);
  };

  const handleToggleUserPro = async (userId, nextPro) => {
    const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}/pro`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-token': adminToken,
      },
      body: JSON.stringify({ pro: nextPro }),
    });
    if (res.ok) {
      loadOverview();
      onShowToast(nextPro ? 'Pro access granted to user!' : 'Pro access revoked.');
    }
  };

  const handleAddProUser = async (e) => {
    e.preventDefault();
    if (!manualHandle.trim() && !manualPhone.trim()) return;
    const res = await fetch('/api/admin/users', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-token': adminToken,
      },
      body: JSON.stringify({
        name: manualName.trim() || 'Telegram User',
        handle: manualHandle.trim(),
        phone: manualPhone.trim(),
        pro: true,
      }),
    });
    if (res.ok) {
      setManualName('');
      setManualHandle('');
      setManualPhone('');
      loadOverview();
      onShowToast('User added with Pro access!');
    }
  };

  const handleApprovePayment = async (paymentId) => {
    const res = await fetch(`/api/admin/payments/${encodeURIComponent(paymentId)}/approve`, {
      method: 'POST',
      headers: { 'x-admin-token': adminToken },
    });
    if (res.ok) {
      loadOverview();
      onShowToast('Payment verified & Pro activated for user!');
    } else {
      onShowToast('Could not approve payment.');
    }
  };

  const handleRejectPayment = async (paymentId) => {
    const res = await fetch(`/api/admin/payments/${encodeURIComponent(paymentId)}/reject`, {
      method: 'POST',
      headers: { 'x-admin-token': adminToken },
    });
    if (res.ok) {
      loadOverview();
      onShowToast('Payment marked as rejected.');
    }
  };

  const handleSyncSupabase = async () => {
    setSyncingDb(true);
    try {
      const res = await fetch('/api/admin/db/sync', {
        method: 'POST',
        headers: { 'x-admin-token': adminToken },
      });
      const data = await res.json();
      if (!res.ok) {
        onShowToast(data?.error || 'Supabase not configured yet.');
        return;
      }
      onShowToast(
        `Synced to Supabase (${data.counts.users} users, ${data.counts.paymentRequests} payments, ${data.counts.activityLogs} logs)!`
      );
      loadOverview();
    } catch {
      onShowToast('Sync failed.');
    } finally {
      setSyncingDb(false);
    }
  };

  const handleDownloadBackup = () => {
    if (!overview) return;
    const blob = new Blob([JSON.stringify(overview, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tale-cloud-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onShowToast('Downloaded full database backup (.json).');
  };

  const handleConnectSupabase = async (e) => {
    e.preventDefault();
    setSupaError('');
    setConnectingSupa(true);
    try {
      const res = await fetch('/api/admin/db/connect', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-token': adminToken,
        },
        body: JSON.stringify({ url: supaUrl, key: supaKey }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSupaError(data?.error || 'Could not connect to Supabase.');
        setConnectingSupa(false);
        return;
      }
      setShowSupabaseForm(false);
      setSupaUrl('');
      setSupaKey('');
      onShowToast('Supabase connected & local data synced!');
      loadOverview();
    } catch {
      setSupaError('Server error while connecting to Supabase.');
    } finally {
      setConnectingSupa(false);
    }
  };

  const generateRandomCode = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = 'TFY-';
    for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
    setNewCode(out);
  };

  // Passcode Lock Screen
  if (!adminToken) {
    return (
      <div className={`${embedded ? 'py-16 px-5' : `min-h-screen p-5 ${bgMain}`} flex items-center justify-center`}>
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          className={`w-full max-w-[420px] rounded-[28px] p-7 ${cardSurface}`}
        >
          {!embedded && (
            <button
              type="button"
              onClick={onBack}
              className={`inline-flex items-center gap-1.5 text-[12px] font-medium mb-5 cursor-pointer ${muted} hover:opacity-100`}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Tale Cloud
            </button>
          )}

          <div className="flex items-center gap-3 mb-4">
            <TelegramLogo variant="blue" size={34} />
            <div>
              <h1 className="text-[20px] font-bold tracking-tight">Tale Admin Panel</h1>
              <p className={`text-[12px] ${muted}`}>Manage Pro services, pricing &amp; users</p>
            </div>
          </div>

          <form onSubmit={handleAdminLogin} className="space-y-3 mt-5">
            <div>
              <label className={`block text-[11.5px] font-medium mb-1.5 ${muted}`}>
                Admin Passcode
              </label>
              <input
                autoFocus
                type="password"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Enter admin passcode"
                className={`w-full h-11 px-4 rounded-2xl outline-none text-[13.5px] ${inputSurface}`}
              />
            </div>

            {authError && <p className="text-[12px] text-rose-400">{authError}</p>}

            <p className={`text-[11px] ${muted}`}>
              Default passcode in <code>.env</code> is <code>admin1234</code> (you can change it in{' '}
              <code>ADMIN_PASSCODE</code>).
            </p>

            <button
              type="submit"
              disabled={authLoading}
              className={`w-full h-11 rounded-full text-[13px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer ${
                isDark ? 'bg-white text-[#111113]' : 'bg-[#141416] text-white'
              }`}
            >
              <KeyRound className="w-4 h-4" />
              {authLoading ? 'Unlocking...' : 'Unlock Admin Panel'}
            </button>
          </form>
        </motion.div>
      </div>
    );
  }

  const filteredUsers = (overview?.users || []).filter((u) => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      u.name?.toLowerCase().includes(q) ||
      u.handle?.toLowerCase().includes(q) ||
      u.phone?.toLowerCase().includes(q)
    );
  });

  const filteredPayments = (overview?.paymentRequests || []).filter((p) => {
    if (paymentFilter !== 'all' && p.status !== paymentFilter) return false;
    const q = paymentSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      p.transactionId?.toLowerCase().includes(q) ||
      p.senderNumber?.toLowerCase().includes(q) ||
      p.userName?.toLowerCase().includes(q) ||
      p.userHandle?.toLowerCase().includes(q) ||
      p.userPhone?.toLowerCase().includes(q)
    );
  });

  const pendingPaymentsCount = overview?.stats?.pendingPayments ?? 0;
  const dbStatus = overview?.dbStatus;

  const filteredLogs = (overview?.activityLogs || []).filter((log) => {
    const q = activitySearch.trim().toLowerCase();
    if (!q) return true;
    return (
      log.userName?.toLowerCase().includes(q) ||
      log.userHandle?.toLowerCase().includes(q) ||
      log.userPhone?.toLowerCase().includes(q) ||
      log.action?.toLowerCase().includes(q) ||
      log.details?.toLowerCase().includes(q)
    );
  });

  const lockAdmin = () => {
    localStorage.removeItem('tale_admin_token');
    sessionStorage.removeItem('tale_admin_token');
    setAdminToken('');
  };

  return (
    <div className={embedded ? '' : `min-h-screen ${bgMain}`}>
      {/* Header */}
      {!embedded ? (
        <header
          className={`sticky top-0 z-30 backdrop-blur-md border-b ${
            isDark ? 'bg-[#0e0e10]/85 border-white/[0.06]' : 'bg-white/85 border-black/[0.06]'
          }`}
        >
          <div className="max-w-[1040px] mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <TelegramLogo variant="blue" size={28} />
              <div>
                <div className="text-[14px] font-bold flex items-center gap-2">
                  <span>Tale Admin</span>
                  <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-400">
                    Pro Control
                  </span>
                </div>
                <div className={`text-[11px] ${muted}`}>Manage premium services &amp; access</div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onBack}
                className={`h-9 px-3.5 rounded-full text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                  isDark ? 'bg-white/[0.07] hover:bg-white/[0.12]' : 'bg-black/[0.05] hover:bg-black/[0.09]'
                }`}
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to App
              </button>
              <button
                type="button"
                onClick={lockAdmin}
                className="h-9 px-3.5 rounded-full text-[12px] font-medium text-rose-400 hover:bg-rose-500/10 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                Lock
              </button>
            </div>
          </div>
        </header>
      ) : (
        <div className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 xl:px-8 pt-8 pb-2 flex items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-[32px] font-bold tracking-[-0.03em] leading-tight">Admin Panel</h1>
              <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-blue-500/15 text-blue-400">
                Pro Control
              </span>
            </div>
            <p className={`text-[12.5px] mt-1 ${muted}`}>
              Manage Pro pricing, promo codes, feature flags &amp; user access.
            </p>
          </div>

          <button
            type="button"
            onClick={lockAdmin}
            className="h-9 px-3.5 rounded-full text-[12px] font-medium text-rose-400 hover:bg-rose-500/10 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Lock className="w-3.5 h-3.5" />
            Lock
          </button>
        </div>
      )}

      <main className={`${embedded ? 'w-full max-w-[1600px] px-4 sm:px-6 xl:px-8 py-6' : 'w-full max-w-[1600px] px-4 sm:px-6 xl:px-8 py-8'} mx-auto`}>
        {/* Supabase / Database Status & Backup Bar */}
        {dbStatus && (
          <div
            className={`rounded-2xl p-4 mb-5 border ${
              dbStatus.mode === 'supabase'
                ? isDark
                  ? 'bg-emerald-500/10 border-emerald-500/20'
                  : 'bg-emerald-50 border-emerald-200'
                : isDark
                  ? 'bg-amber-500/10 border-amber-500/20'
                  : 'bg-amber-50 border-amber-200'
            }`}
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start sm:items-center gap-3">
                <span
                  className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                    dbStatus.mode === 'supabase'
                      ? 'bg-emerald-500/20 text-emerald-400'
                      : 'bg-amber-500/20 text-amber-400'
                  }`}
                >
                  <Database className="w-4 h-4" />
                </span>
                <div>
                  <div className="text-[13px] font-semibold flex items-center gap-2">
                    <span>
                      {dbStatus.mode === 'supabase'
                        ? 'Supabase PostgreSQL Connected'
                        : 'Local JSON Backup Mode'}
                    </span>
                  </div>
                  <div className={`text-[11.5px] mt-0.5 ${muted}`}>{dbStatus.message}</div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {dbStatus.mode !== 'supabase' ? (
                  <button
                    type="button"
                    onClick={() => setShowSupabaseForm((v) => !v)}
                    className="h-8 px-3.5 rounded-full text-[11.5px] font-semibold bg-blue-500 hover:bg-blue-600 text-white inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Database className="w-3.5 h-3.5" />
                    {showSupabaseForm ? 'Close' : 'Connect Supabase'}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={syncingDb}
                    onClick={handleSyncSupabase}
                    className="h-8 px-3.5 rounded-full text-[11.5px] font-semibold bg-emerald-500 hover:bg-emerald-600 text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncingDb ? 'animate-spin' : ''}`} />
                    Sync Local → Supabase
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleDownloadBackup}
                  className={`h-8 px-3.5 rounded-full text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                    isDark
                      ? 'bg-white/10 hover:bg-white/15 text-white'
                      : 'bg-black/10 hover:bg-black/15 text-[#111113]'
                  }`}
                >
                  <Download className="w-3.5 h-3.5" />
                  Export Backup (.json)
                </button>
              </div>
            </div>

            {showSupabaseForm && dbStatus.mode !== 'supabase' && (
              <form
                onSubmit={handleConnectSupabase}
                className={`mt-4 pt-4 border-t grid grid-cols-1 sm:grid-cols-2 gap-3 ${
                  isDark ? 'border-white/10' : 'border-black/10'
                }`}
              >
                <div>
                  <label className={`block text-[11px] font-medium mb-1 ${muted}`}>
                    Supabase Project URL (Settings → Data API)
                  </label>
                  <input
                    type="url"
                    required
                    value={supaUrl}
                    onChange={(e) => setSupaUrl(e.target.value)}
                    placeholder="https://xxxxxxxxxxxx.supabase.co"
                    className={`w-full h-10 px-3.5 rounded-xl text-[12.5px] outline-none ${inputSurface}`}
                  />
                </div>
                <div>
                  <label className={`block text-[11px] font-medium mb-1 ${muted}`}>
                    Service Role / Secret Key (Settings → API Keys)
                  </label>
                  <input
                    type="password"
                    required
                    value={supaKey}
                    onChange={(e) => setSupaKey(e.target.value)}
                    placeholder="sb_secret_... or eyJhbGci..."
                    className={`w-full h-10 px-3.5 rounded-xl text-[12.5px] font-mono outline-none ${inputSurface}`}
                  />
                </div>
                {supaError && (
                  <div className="sm:col-span-2 text-[11.5px] text-rose-400">{supaError}</div>
                )}
                <div className="sm:col-span-2 flex items-center justify-end gap-2">
                  <button
                    type="submit"
                    disabled={connectingSupa}
                    className="h-9 px-5 rounded-full text-[12px] font-semibold bg-emerald-500 hover:bg-emerald-600 text-white cursor-pointer disabled:opacity-60"
                  >
                    {connectingSupa ? 'Testing & Connecting...' : 'Save & Connect Live'}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {/* Stats Bento Row */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 mb-7">
          {[
            { label: 'Total Users', value: overview?.stats?.totalUsers ?? '—', icon: Users, accent: 'text-blue-400' },
            { label: 'Pro Members', value: overview?.stats?.proUsers ?? '—', icon: Sparkles, accent: 'text-emerald-400' },
            { label: 'Pending Payments', value: overview?.stats?.pendingPayments ?? '—', icon: Clock, accent: 'text-amber-400' },
            { label: 'Active Codes', value: overview?.stats?.activeCodes ?? '—', icon: Ticket, accent: 'text-violet-400' },
          ].map((stat) => (
            <div key={stat.label} className={`rounded-2xl p-4 sm:p-5 ${cardSurface}`}>
              <div className="flex items-center justify-between mb-2">
                <span className={`text-[11.5px] font-medium ${muted}`}>{stat.label}</span>
                <stat.icon className={`w-4 h-4 ${stat.accent}`} />
              </div>
              <div className="text-[28px] font-bold tracking-tight">{stat.value}</div>
            </div>
          ))}
        </div>

        {/* Navigation Pills */}
        <div className="flex flex-wrap items-center gap-2 mb-6">
          {[
            { id: 'features', label: 'Premium Features', icon: Sliders },
            { id: 'payments', label: 'Payments', icon: Receipt, badge: pendingPaymentsCount },
            { id: 'activity', label: 'Activity Logs', icon: Activity },
            { id: 'pricing', label: 'Pricing & Gateways', icon: CreditCard },
            { id: 'codes', label: 'Promo Codes', icon: Ticket },
            { id: 'users', label: 'Users & Pro Access', icon: Users },
            { id: 'security', label: 'Security', icon: ShieldCheck },
          ].map((tab) => {
            const active = activeSection === tab.id;
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSection(tab.id)}
                className={`h-9 px-4 rounded-full text-[12.5px] font-medium inline-flex items-center gap-2 transition-colors cursor-pointer ${
                  active
                    ? isDark
                      ? 'bg-white text-[#111113]'
                      : 'bg-[#141416] text-white'
                    : isDark
                      ? 'bg-[#17171a] text-[#9a9aa2] hover:text-white border border-white/[0.06]'
                      : 'bg-white text-[#5e636e] hover:text-[#111113] border border-black/[0.06]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
                {tab.badge > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold leading-none ${
                      active
                        ? 'bg-blue-500 text-white'
                        : 'bg-amber-500/20 text-amber-400'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Section 1: Premium Feature Flags */}
        {activeSection === 'features' && settingsForm && (
          <div className={`rounded-[24px] p-6 space-y-6 ${cardSurface}`}>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-[18px] font-bold">Premium Service Rules</h2>
                <p className={`text-[12px] mt-0.5 ${muted}`}>
                  Decide which features are locked behind Tale Pro and set free tier limits.
                </p>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveSettings}
                className={`h-9 px-5 rounded-full text-[12.5px] font-semibold cursor-pointer ${
                  isDark ? 'bg-white text-[#111113]' : 'bg-[#141416] text-white'
                }`}
              >
                {saving ? 'Saving...' : 'Save changes'}
              </button>
            </div>

            <div className="divide-y divide-white/[0.06]">
              {[
                {
                  key: 'silverGlassProOnly',
                  title: 'Silver Glass Interface — Pro only',
                  desc: 'When enabled, only Pro users can permanently enable Silver Glass in Settings.',
                },
                {
                  key: 'linkedChannelsProOnly',
                  title: 'Linked Groups & Channels — Pro only',
                  desc: 'Lock linking Telegram groups and channels as read-only folders to Pro.',
                },
                {
                  key: 'autoBackupProOnly',
                  title: 'Auto Folder Backup & 4 GB Uploads — Pro only',
                  desc: 'Restrict automatic background folder sync & premium upload perks to Pro.',
                },
                {
                  key: 'adsForFreeUsers',
                  title: 'Show banner ads for Free users',
                  desc: 'Pro users never see ads. Toggle whether free users see the small banner.',
                },
              ].map((row) => (
                <div key={row.key} className="py-4 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13.5px] font-semibold">{row.title}</div>
                    <div className={`text-[11.5px] mt-0.5 ${muted}`}>{row.desc}</div>
                  </div>
                  <ToggleSwitch
                    checked={Boolean(settingsForm.features?.[row.key])}
                    isDark={isDark}
                    onChange={(val) =>
                      setSettingsForm((prev) => ({
                        ...prev,
                        features: { ...prev.features, [row.key]: val },
                      }))
                    }
                  />
                </div>
              ))}

              <div className="py-4 flex items-center justify-between gap-4">
                <div>
                  <div className="text-[13.5px] font-semibold">Show Pro Promo Card on Landing Page</div>
                  <div className={`text-[11.5px] mt-0.5 ${muted}`}>
                    Displays the Tale Pro Lifetime deal card inside the Sign in box.
                  </div>
                </div>
                <ToggleSwitch
                  checked={Boolean(settingsForm.showLandingProCard)}
                  isDark={isDark}
                  onChange={(val) =>
                    setSettingsForm((prev) => ({ ...prev, showLandingProCard: val }))
                  }
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div>
                <label className={`block text-[11.5px] font-medium mb-1.5 ${muted}`}>
                  Free Plan Folder Limit
                </label>
                <input
                  type="number"
                  min={1}
                  value={settingsForm.features.freeFolderLimit}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({
                      ...prev,
                      features: {
                        ...prev.features,
                        freeFolderLimit: Number(e.target.value || 1),
                      },
                    }))
                  }
                  className={`w-full h-11 px-4 rounded-2xl outline-none text-[13.5px] ${inputSurface}`}
                />
              </div>
              <div>
                <label className={`block text-[11.5px] font-medium mb-1.5 ${muted}`}>
                  Free Folder Colours (out of 10)
                </label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={settingsForm.features.freeColorLimit}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({
                      ...prev,
                      features: {
                        ...prev.features,
                        freeColorLimit: Math.min(10, Math.max(1, Number(e.target.value || 1))),
                      },
                    }))
                  }
                  className={`w-full h-11 px-4 rounded-2xl outline-none text-[13.5px] ${inputSurface}`}
                />
              </div>
            </div>
          </div>
        )}

        {/* Section 1.5: Payment Verification Queue (Sender Number + TrxID) */}
        {activeSection === 'payments' && (
          <div className={`rounded-[24px] p-6 space-y-5 ${cardSurface}`}>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-[18px] font-bold">Payment Verification Queue</h2>
                <p className={`text-[12px] mt-0.5 ${muted}`}>
                  Verify user sender numbers &amp; Transaction IDs (TrxID) and activate Pro in one click.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className={`h-9 px-3.5 rounded-full flex items-center gap-2 ${inputSurface}`}>
                  <Search className="w-3.5 h-3.5 opacity-60" />
                  <input
                    type="text"
                    value={paymentSearch}
                    onChange={(e) => setPaymentSearch(e.target.value)}
                    placeholder="Search TrxID or phone"
                    className="bg-transparent outline-none text-[12px] w-40"
                  />
                </div>
                <div className="flex items-center gap-1">
                  {['all', 'pending', 'approved', 'rejected'].map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setPaymentFilter(st)}
                      className={`h-8 px-3 rounded-full text-[11px] font-semibold capitalize cursor-pointer ${
                        paymentFilter === st
                          ? isDark
                            ? 'bg-white text-[#111113]'
                            : 'bg-[#141416] text-white'
                          : isDark
                            ? 'bg-white/[0.06] text-[#9a9aa2] hover:text-white'
                            : 'bg-black/[0.05] text-[#5e636e]'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {filteredPayments.length === 0 ? (
              <div
                className={`rounded-2xl p-8 text-center border border-dashed ${
                  isDark ? 'border-white/10 text-[#7c7d86]' : 'border-black/10 text-[#6e727c]'
                }`}
              >
                <Receipt className="w-7 h-7 mx-auto mb-2 opacity-60" />
                <div className="text-[13.5px] font-semibold">No payment requests yet</div>
                <div className="text-[11.5px] mt-1">
                  When users submit their bKash/Nagad sender number and Transaction ID, they will appear here.
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredPayments.map((p) => {
                  const statusColor =
                    p.status === 'approved'
                      ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/20'
                      : p.status === 'rejected'
                        ? 'bg-rose-500/15 text-rose-400 border-rose-500/20'
                        : 'bg-amber-500/15 text-amber-400 border-amber-500/20';

                  return (
                    <div
                      key={p.id}
                      className={`rounded-2xl p-4 sm:p-5 border transition-colors ${
                        isDark
                          ? 'bg-white/[0.03] border-white/[0.06]'
                          : 'bg-[#f6f7f9] border-black/[0.06]'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[14px] font-bold">{p.userName}</span>
                            <span className={`text-[11.5px] ${muted}`}>{p.userHandle}</span>
                            <span
                              className={`text-[10.5px] font-semibold px-2.5 py-0.5 rounded-full border capitalize ${statusColor}`}
                            >
                              {p.status}
                            </span>
                          </div>
                          <div className={`text-[11px] mt-0.5 ${muted}`}>
                            Account: {p.userPhone || 'N/A'} · Submitted{' '}
                            {new Date(p.createdAt).toLocaleString()}
                          </div>
                        </div>

                        <div className="text-right">
                          <div className="text-[16px] font-bold">
                            {p.currency}
                            {p.amount}
                          </div>
                          <div className="text-[11px] font-semibold text-blue-400">{p.method}</div>
                        </div>
                      </div>

                      {/* Highlighted Verification Grid: Sender Number + Transaction ID */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mb-3.5">
                        <div
                          className={`rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 ${
                            isDark ? 'bg-[#1e1e23]' : 'bg-white border border-black/[0.05]'
                          }`}
                        >
                          <div>
                            <div className={`text-[10px] uppercase tracking-wider ${muted}`}>
                              Sender Number ({p.method})
                            </div>
                            <div className="text-[13px] font-mono font-semibold mt-0.5">
                              {p.senderNumber}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(p.senderNumber).catch(() => {});
                              onShowToast(`Copied sender ${p.senderNumber}`);
                            }}
                            className={`p-1.5 rounded-lg cursor-pointer ${
                              isDark ? 'hover:bg-white/10 text-white/60' : 'hover:bg-black/5 text-black/60'
                            }`}
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div
                          className={`rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 ${
                            isDark ? 'bg-[#1e1e23]' : 'bg-white border border-black/[0.05]'
                          }`}
                        >
                          <div>
                            <div className={`text-[10px] uppercase tracking-wider ${muted}`}>
                              Transaction ID (TrxID)
                            </div>
                            <div className="text-[13.5px] font-mono font-bold text-blue-400 mt-0.5">
                              {p.transactionId}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(p.transactionId).catch(() => {});
                              onShowToast(`Copied TrxID ${p.transactionId}`);
                            }}
                            className={`p-1.5 rounded-lg cursor-pointer ${
                              isDark ? 'hover:bg-white/10 text-white/60' : 'hover:bg-black/5 text-black/60'
                            }`}
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {p.status === 'pending' && (
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => handleRejectPayment(p.id)}
                            className="h-8 px-3.5 rounded-full text-[11.5px] font-semibold bg-rose-500/15 text-rose-400 hover:bg-rose-500/25 inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                            Reject
                          </button>
                          <button
                            type="button"
                            onClick={() => handleApprovePayment(p.id)}
                            className="h-8 px-4 rounded-full text-[11.5px] font-semibold bg-emerald-500 hover:bg-emerald-600 text-white inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Verify &amp; Activate Pro
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Section 2: Pricing & Payment Methods */}
        {activeSection === 'pricing' && settingsForm && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className={`lg:col-span-7 rounded-[24px] p-6 space-y-4 ${cardSurface}`}>
              <div className="flex items-center justify-between mb-2">
                <div>
                  <h2 className="text-[18px] font-bold">Pro Pricing &amp; Payments</h2>
                  <p className={`text-[12px] ${muted}`}>
                    Updates the Landing Page and Upgrade modal in real time.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveSettings}
                  className={`h-9 px-5 rounded-full text-[12.5px] font-semibold cursor-pointer ${
                    isDark ? 'bg-white text-[#111113]' : 'bg-[#141416] text-white'
                  }`}
                >
                  {saving ? 'Saving...' : 'Save pricing'}
                </button>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className={`block text-[11px] font-medium mb-1 ${muted}`}>Currency</label>
                  <input
                    type="text"
                    value={settingsForm.currencySymbol}
                    onChange={(e) =>
                      setSettingsForm((p) => ({ ...p, currencySymbol: e.target.value }))
                    }
                    className={`w-full h-10 px-3.5 rounded-xl outline-none text-[13px] ${inputSurface}`}
                  />
                </div>
                <div>
                  <label className={`block text-[11px] font-medium mb-1 ${muted}`}>
                    Original Price
                  </label>
                  <input
                    type="number"
                    value={settingsForm.originalPrice}
                    onChange={(e) =>
                      setSettingsForm((p) => ({ ...p, originalPrice: Number(e.target.value) }))
                    }
                    className={`w-full h-10 px-3.5 rounded-xl outline-none text-[13px] ${inputSurface}`}
                  />
                </div>
                <div>
                  <label className={`block text-[11px] font-medium mb-1 ${muted}`}>
                    Offer Price
                  </label>
                  <input
                    type="number"
                    value={settingsForm.salePrice}
                    onChange={(e) =>
                      setSettingsForm((p) => ({ ...p, salePrice: Number(e.target.value) }))
                    }
                    className={`w-full h-10 px-3.5 rounded-xl outline-none text-[13px] ${inputSurface}`}
                  />
                </div>
              </div>

              <div>
                <label className={`block text-[11px] font-medium mb-1 ${muted}`}>
                  Payment Subtitle
                </label>
                <input
                  type="text"
                  value={settingsForm.paymentNote}
                  onChange={(e) =>
                    setSettingsForm((p) => ({ ...p, paymentNote: e.target.value }))
                  }
                  className={`w-full h-10 px-3.5 rounded-xl outline-none text-[13px] ${inputSurface}`}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className={`block text-[11px] font-medium mb-1 ${muted}`}>
                    bKash Personal / Merchant
                  </label>
                  <input
                    type="text"
                    value={settingsForm.bkashNumber}
                    onChange={(e) =>
                      setSettingsForm((p) => ({ ...p, bkashNumber: e.target.value }))
                    }
                    className={`w-full h-10 px-3.5 rounded-xl outline-none text-[13px] ${inputSurface}`}
                  />
                </div>
                <div>
                  <label className={`block text-[11px] font-medium mb-1 ${muted}`}>
                    Nagad Number
                  </label>
                  <input
                    type="text"
                    value={settingsForm.nagadNumber}
                    onChange={(e) =>
                      setSettingsForm((p) => ({ ...p, nagadNumber: e.target.value }))
                    }
                    className={`w-full h-10 px-3.5 rounded-xl outline-none text-[13px] ${inputSurface}`}
                  />
                </div>
              </div>

              <div className="pt-2">
                <div className={`text-[11.5px] font-medium mb-2.5 ${muted}`}>
                  Accepted Payment Gateways
                </div>
                <div className="flex flex-wrap gap-3">
                  {['bkash', 'nagad', 'paypal'].map((method) => {
                    const active = settingsForm.paymentMethods?.[method];
                    return (
                      <button
                        key={method}
                        type="button"
                        onClick={() =>
                          setSettingsForm((p) => ({
                            ...p,
                            paymentMethods: {
                              ...p.paymentMethods,
                              [method]: !active,
                            },
                          }))
                        }
                        className={`h-9 px-4 rounded-full text-[12px] font-semibold uppercase tracking-wide cursor-pointer border ${
                          active
                            ? 'bg-blue-500/15 border-blue-500 text-blue-400'
                            : isDark
                              ? 'border-white/10 text-white/40'
                              : 'border-black/10 text-black/40'
                        }`}
                      >
                        {method} {active ? '✓' : ''}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Live Card Preview */}
            <div className={`lg:col-span-5 rounded-[24px] p-6 ${cardSurface}`}>
              <div className={`text-[11px] font-semibold uppercase tracking-wider mb-3 ${muted}`}>
                Live Card Preview
              </div>
              <div className="rounded-2xl border border-blue-400/50 bg-blue-50 text-[#111113] p-4 flex items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-[#141416] text-white flex items-center justify-center shrink-0">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-[12px] font-semibold">Tale Pro Lifetime</div>
                    <div className="text-[12px] flex items-center gap-1.5 mt-0.5">
                      <span className="line-through text-[#8b909b]">
                        {settingsForm.currencySymbol}
                        {settingsForm.originalPrice}
                      </span>
                      <span className="font-bold">
                        {settingsForm.currencySymbol}
                        {settingsForm.salePrice}
                      </span>
                      <span className="text-[#5e636e]">once</span>
                    </div>
                    <p className="text-[10px] text-[#6a6f7a] mt-0.5">{settingsForm.paymentNote}</p>
                  </div>
                </div>
                <span className="shrink-0 bg-[#141416] text-white text-[11px] font-medium px-3 py-1.5 rounded-full">
                  Buy now
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Section 3: Promo Codes */}
        {activeSection === 'codes' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <form
              onSubmit={handleCreateCode}
              className={`lg:col-span-5 rounded-[24px] p-6 space-y-3.5 ${cardSurface}`}
            >
              <h2 className="text-[17px] font-bold">Create Promo Code</h2>
              <p className={`text-[12px] ${muted}`}>
                Users can redeem these codes in Settings → Redeem a code.
              </p>

              <div>
                <label className={`block text-[11px] font-medium mb-1 ${muted}`}>Code</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newCode}
                    onChange={(e) => setNewCode(e.target.value.toUpperCase())}
                    placeholder="e.g. TALE2026"
                    className={`flex-1 h-10 px-3.5 rounded-xl outline-none text-[13px] font-semibold uppercase ${inputSurface}`}
                  />
                  <button
                    type="button"
                    onClick={generateRandomCode}
                    title="Generate random code"
                    className={`h-10 px-3 rounded-xl flex items-center justify-center cursor-pointer ${
                      isDark ? 'bg-white/10 hover:bg-white/15' : 'bg-black/5 hover:bg-black/10'
                    }`}
                  >
                    <Dice5 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div>
                <label className={`block text-[11px] font-medium mb-1 ${muted}`}>Label</label>
                <input
                  type="text"
                  value={newCodeLabel}
                  onChange={(e) => setNewCodeLabel(e.target.value)}
                  placeholder="VIP Lifetime Pass"
                  className={`w-full h-10 px-3.5 rounded-xl outline-none text-[13px] ${inputSurface}`}
                />
              </div>

              <div>
                <label className={`block text-[11px] font-medium mb-1 ${muted}`}>
                  Max Uses (0 = Unlimited)
                </label>
                <input
                  type="number"
                  min={0}
                  value={newCodeMaxUses}
                  onChange={(e) => setNewCodeMaxUses(e.target.value)}
                  className={`w-full h-10 px-3.5 rounded-xl outline-none text-[13px] ${inputSurface}`}
                />
              </div>

              <button
                type="submit"
                className={`w-full h-10 rounded-full text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                  isDark ? 'bg-white text-[#111113]' : 'bg-[#141416] text-white'
                }`}
              >
                <Plus className="w-4 h-4" />
                Generate Code
              </button>
            </form>

            <div className={`lg:col-span-7 rounded-[24px] p-6 ${cardSurface}`}>
              <h2 className="text-[17px] font-bold mb-4">Active &amp; Past Codes</h2>
              <div className="space-y-2.5">
                {(overview?.promoCodes || []).map((item) => (
                  <div
                    key={item.code}
                    className={`rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 ${
                      isDark ? 'bg-white/[0.03] border border-white/[0.05]' : 'bg-[#f6f7f9] border border-black/[0.05]'
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[13.5px] font-bold">{item.code}</span>
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                            item.active
                              ? 'bg-emerald-500/15 text-emerald-400'
                              : 'bg-rose-500/15 text-rose-400'
                          }`}
                        >
                          {item.active ? 'Active' : 'Paused'}
                        </span>
                      </div>
                      <div className={`text-[11px] mt-0.5 ${muted}`}>
                        {item.label} · Used {item.usedCount} /{' '}
                        {item.maxUses === 0 ? '∞' : item.maxUses}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(item.code).catch(() => {});
                          onShowToast(`Copied "${item.code}"`);
                        }}
                        className="p-2 rounded-lg hover:bg-white/10 cursor-pointer"
                        title="Copy code"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleCode(item.code, item.active)}
                        className={`px-3 py-1 rounded-full text-[11px] font-semibold cursor-pointer ${
                          isDark ? 'bg-white/10 hover:bg-white/15' : 'bg-black/5 hover:bg-black/10'
                        }`}
                      >
                        {item.active ? 'Pause' : 'Enable'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteCode(item.code)}
                        className="p-2 rounded-lg text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                        title="Delete"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Section 4: Users & Pro Access */}
        {activeSection === 'security' && (
          <div className="space-y-5" data-testid="admin-security">
            <div className={`rounded-[24px] p-5 ${cardSurface}`}>
              <div className="flex items-center gap-2 mb-1">
                <ShieldCheck className="w-4 h-4" />
                <h3 className="text-[14px] font-semibold">Session security</h3>
              </div>
              <p className={`text-[11.5px] mb-4 ${muted}`}>
                Admin tokens are per-login, expire automatically, and can be revoked.
              </p>
              {securityLoading ? (
                <p className={`text-[12px] ${muted}`}>Loading…</p>
              ) : security ? (
                <div className="grid sm:grid-cols-2 gap-3">
                  {[
                    { label: 'Token lifetime', value: `${Math.round((security.admin?.tokenTtlMs || 0) / 3600000)} h` },
                    { label: 'Active sessions', value: security.admin?.activeSessions ?? 0 },
                    { label: 'Failed attempts allowed', value: security.admin?.maxFailures ?? 0 },
                    { label: 'Lockout window', value: `${Math.round((security.admin?.lockoutMs || 0) / 60000)} min` },
                    { label: 'Locked addresses', value: security.admin?.lockedIps ?? 0 },
                    { label: 'Storage mode', value: security.storage?.mode || 'unknown' },
                  ].map((item) => (
                    <div key={item.label} className={`rounded-xl px-3 py-2.5 ${isDark ? 'bg-white/[0.04]' : 'bg-black/[0.03]'}`}>
                      <div className={`text-[10px] uppercase tracking-wide ${muted}`}>{item.label}</div>
                      <div className="text-[13px] font-semibold mt-0.5">{item.value}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className={`text-[12px] ${muted}`}>Security details are unavailable.</p>
              )}
            </div>

            <div className={`rounded-[24px] p-5 ${cardSurface}`}>
              <h3 className="text-[14px] font-semibold mb-3">Configuration warnings</h3>
              {security?.warnings?.length ? (
                <ul className="space-y-2" data-testid="admin-security-warnings">
                  {security.warnings.map((warning) => (
                    <li key={warning} className={`flex items-start gap-2 text-[11.5px] rounded-lg px-3 py-2 ${isDark ? 'bg-amber-500/10 text-amber-300' : 'bg-amber-50 text-amber-800'}`}>
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      {warning}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={`text-[11.5px] ${muted}`} data-testid="admin-security-clean">
                  No configuration problems detected.
                </p>
              )}
            </div>

            <div className={`rounded-[24px] p-5 ${cardSurface}`}>
              <h3 className="text-[14px] font-semibold mb-1">End this session</h3>
              <p className={`text-[11.5px] mb-3 ${muted}`}>
                Revokes the token on this device. Other admin sessions stay signed in.
              </p>
              <button
                type="button"
                data-testid="admin-logout"
                onClick={handleAdminLogout}
                className="h-9 px-4 rounded-full text-[12px] font-semibold bg-rose-500 text-white hover:bg-rose-600 cursor-pointer"
              >
                Sign out of admin
              </button>
            </div>
          </div>
        )}

        {activeSection === 'users' && (
          <div className="space-y-5">
            {/* Quick Pre-grant Pro User */}
            <form
              onSubmit={handleAddProUser}
              className={`rounded-[24px] p-5 flex flex-col md:flex-row items-stretch md:items-end gap-3 ${cardSurface}`}
            >
              <div className="flex-1">
                <label className={`block text-[11px] font-medium mb-1 ${muted}`}>Name</label>
                <input
                  type="text"
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  placeholder="Customer name"
                  className={`w-full h-10 px-3.5 rounded-xl outline-none text-[12.5px] ${inputSurface}`}
                />
              </div>
              <div className="flex-1">
                <label className={`block text-[11px] font-medium mb-1 ${muted}`}>
                  Telegram @username
                </label>
                <input
                  type="text"
                  value={manualHandle}
                  onChange={(e) => setManualHandle(e.target.value)}
                  placeholder="@username"
                  className={`w-full h-10 px-3.5 rounded-xl outline-none text-[12.5px] ${inputSurface}`}
                />
              </div>
              <div className="flex-1">
                <label className={`block text-[11px] font-medium mb-1 ${muted}`}>
                  Phone (optional)
                </label>
                <input
                  type="text"
                  value={manualPhone}
                  onChange={(e) => setManualPhone(e.target.value)}
                  placeholder="+8801..."
                  className={`w-full h-10 px-3.5 rounded-xl outline-none text-[12.5px] ${inputSurface}`}
                />
              </div>
              <button
                type="submit"
                className={`h-10 px-5 rounded-full text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer ${
                  isDark ? 'bg-white text-[#111113]' : 'bg-[#141416] text-white'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                Add Pro User
              </button>
            </form>

            {/* Users List */}
            <div className={`rounded-[24px] p-6 ${cardSurface}`}>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                <h2 className="text-[17px] font-bold">Signed-in Telegram Users</h2>
                <div className={`h-9 px-3.5 rounded-full flex items-center gap-2 ${inputSurface}`}>
                  <Search className="w-3.5 h-3.5 opacity-60" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Search user or @handle"
                    className="bg-transparent outline-none text-[12px] w-44"
                  />
                </div>
              </div>

              <div className="space-y-2.5">
                {filteredUsers.map((u) => (
                  <div
                    key={u.id}
                    className={`rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 ${
                      isDark ? 'bg-white/[0.03] border border-white/[0.05]' : 'bg-[#f6f7f9] border border-black/[0.05]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-9 h-9 rounded-full bg-[#3b82f6] text-white text-[12px] font-bold flex items-center justify-center shrink-0">
                        {(u.name || 'TU')
                          .split(' ')
                          .filter(Boolean)
                          .slice(0, 2)
                          .map((w) => w[0].toUpperCase())
                          .join('')}
                      </span>
                      <div className="min-w-0">
                        <div className="text-[13.5px] font-semibold truncate flex items-center gap-2">
                          <span>{u.name}</span>
                          {u.pro && (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 inline-flex items-center gap-1">
                              <ShieldCheck className="w-3 h-3" />
                              Pro
                            </span>
                          )}
                        </div>
                        <div className={`text-[11px] truncate ${muted}`}>
                          {u.handle} {u.phone ? `· ${u.phone}` : ''}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleToggleUserPro(u.id, !u.pro)}
                      className={`h-8 px-4 rounded-full text-[11.5px] font-semibold transition-colors cursor-pointer ${
                        u.pro
                          ? 'bg-rose-500/15 text-rose-400 hover:bg-rose-500/25'
                          : 'bg-emerald-500 text-white hover:bg-emerald-600'
                      }`}
                    >
                      {u.pro ? 'Revoke Pro' : 'Grant Pro'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Section 5: User Activity Logs (Who is doing what) */}
        {activeSection === 'activity' && (
          <div className={`rounded-[24px] p-6 space-y-4 ${cardSurface}`}>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-[18px] font-bold">User Activity Logs</h2>
                <p className={`text-[12px] mt-0.5 ${muted}`}>
                  Live audit log of logins, uploads, folder creations, payments &amp; Pro activations.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <div className={`h-9 px-3.5 rounded-full flex items-center gap-2 ${inputSurface}`}>
                  <Search className="w-3.5 h-3.5 opacity-60" />
                  <input
                    type="text"
                    value={activitySearch}
                    onChange={(e) => setActivitySearch(e.target.value)}
                    placeholder="Filter by user or action"
                    className="bg-transparent outline-none text-[12px] w-44"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => loadOverview()}
                  className={`h-9 px-3.5 rounded-full text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                    isDark ? 'bg-white/[0.07] hover:bg-white/[0.12]' : 'bg-black/[0.05] hover:bg-black/[0.09]'
                  }`}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Refresh
                </button>
              </div>
            </div>

            {filteredLogs.length === 0 ? (
              <div
                className={`rounded-2xl p-8 text-center border border-dashed ${
                  isDark ? 'border-white/10 text-[#7c7d86]' : 'border-black/10 text-[#6e727c]'
                }`}
              >
                <Activity className="w-7 h-7 mx-auto mb-2 opacity-60" />
                <div className="text-[13.5px] font-semibold">No activity recorded yet</div>
                <div className="text-[11.5px] mt-1">
                  User logins, file uploads, folder creations, and payments appear here automatically.
                </div>
              </div>
            ) : (
              <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
                {filteredLogs.map((log) => (
                  <div
                    key={log.id}
                    className={`rounded-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                      isDark ? 'bg-white/[0.03] border border-white/[0.05]' : 'bg-[#f6f7f9] border border-black/[0.05]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[10.5px] font-mono font-bold px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-400">
                          {log.action}
                        </span>
                        <span className="text-[13px] font-semibold">{log.userName}</span>
                        <span className={`text-[11px] ${muted}`}>
                          {log.userHandle} {log.userPhone ? `· ${log.userPhone}` : ''}
                        </span>
                      </div>
                      <div className={`text-[12px] mt-1 ${isDark ? 'text-white/80' : 'text-black/80'}`}>
                        {log.details}
                      </div>
                    </div>

                    <div className={`text-[11px] shrink-0 ${muted}`}>
                      {new Date(log.createdAt).toLocaleString()}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
