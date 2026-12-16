import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ChevronDown,
  ChevronRight,
  Clock,
  HelpCircle,
  Link2,
  Lock,
  LogOut,
  Monitor,
  Moon,
  Play,
  RefreshCw,
  Share2,
  Shield,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
} from 'lucide-react';
import { ACCOUNT_RESPONSIBILITY_POINTS, TAGS_LIST } from '../../data/mockData';

export function SettingsView({
  user,
  files,
  folders,
  trashedFiles,
  themeMode,
  onChangeTheme,
  interfaceStyle,
  onChangeInterface,
  isDark,
  isPro,
  appConfig,
  isSyncing,
  onSync,
  onLinkChat,
  onSignOut,
  onOpenPro,
  onOpenAdmin,
  onNavigate,
  onShowToast,
}) {
  const [responsibilityOpen, setResponsibilityOpen] = useState(false);
  const [telegramProfile, setTelegramProfile] = useState(null);
  useEffect(() => { let active = true; fetch('/api/telegram/profile').then((r) => r.ok ? r.json() : null).then((d) => { if (active && d) setTelegramProfile(d); }).catch(() => {}); return () => { active = false; }; }, []);

  const cardSurface =
    interfaceStyle === 'silver-glass'
      ? isDark
        ? 'silver-glass-card'
        : 'silver-glass-card-light'
      : isDark
        ? 'bg-[#17171a] border border-white/[0.06]'
        : 'bg-white border border-black/[0.06] shadow-xs';

  const rowHover = isDark ? 'hover:bg-white/[0.04]' : 'hover:bg-black/[0.03]';
  const mutedText = isDark ? 'text-[#7c7d86]' : 'text-[#6e727c]';

  const sharedCount = files.filter((f) => f.shared).length;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28 }}
      className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 xl:px-8 py-8"
    >
      {/* Header */}
      <div className="mb-7">
        <h1 className="text-[32px] font-bold tracking-[-0.03em] leading-tight">Settings</h1>
        <p className={`text-[12.5px] mt-1 ${mutedText}`}>
          Your account, appearance and Tale Pro.
        </p>
      </div>

      {/* Two Column Bento Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left Column */}
        <div className="lg:col-span-6 space-y-4">
          {/* Profile & Session Card */}
          <div className={`rounded-[20px] overflow-hidden ${cardSurface}`}>
            <div className="p-5 flex items-center gap-3.5 border-b border-white/[0.05]">
              <div className="w-11 h-11 rounded-full bg-[#3b82f6] text-white font-bold text-[14px] flex items-center justify-center shrink-0 overflow-hidden">
                {telegramProfile?.photoDataUrl ? <img src={telegramProfile.photoDataUrl} alt="Telegram profile" className="w-full h-full object-cover" /> : (user?.name || 'Telegram User').split(' ').filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('')}
              </div>
              <div className="min-w-0">
                <div className="text-[14.5px] font-bold truncate">
                  {telegramProfile?.name || user?.name || 'Telegram User'}
                </div>
                <div className={`text-[11.5px] flex items-center gap-1.5 mt-0.5 ${mutedText}`}>
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block" />
                  <span>{telegramProfile?.username || user?.handle || 'Telegram account'}</span>
                </div>
              </div>
            </div>

            <div className="divide-y divide-white/[0.05]">
              <button
                type="button"
                onClick={onSync}
                className={`w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${rowHover}`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <RefreshCw className={`w-4 h-4 shrink-0 ${mutedText} ${isSyncing ? 'animate-spin' : ''}`} />
                  <div>
                    <div className="text-[12.5px] font-medium">Sync now</div>
                    <div className={`text-[11px] ${mutedText}`}>
                      {files.length} files · {folders.length} folders loaded
                    </div>
                  </div>
                </div>
                <ChevronRight className={`w-4 h-4 shrink-0 ${mutedText}`} />
              </button>

              <button
                type="button"
                onClick={onLinkChat}
                className={`w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${rowHover}`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Link2 className={`w-4 h-4 shrink-0 ${mutedText}`} />
                  <div>
                    <div className="text-[12.5px] font-medium">Link a conversation</div>
                    <div className={`text-[11px] ${mutedText}`}>
                      Show a chat&apos;s files as a read-only folder
                    </div>
                  </div>
                </div>
                <ChevronRight className={`w-4 h-4 shrink-0 ${mutedText}`} />
              </button>

              <button
                type="button"
                onClick={onSignOut}
                className={`w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${rowHover}`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <LogOut className="w-4 h-4 shrink-0 text-rose-400" />
                  <div>
                    <div className="text-[12.5px] font-medium text-rose-400">Sign out</div>
                    <div className={`text-[11px] ${mutedText}`}>
                      Revokes this browser&apos;s Telegram session
                    </div>
                  </div>
                </div>
              </button>
            </div>
          </div>

          {/* Appearance Card */}
          <div className={`rounded-[20px] p-5 ${cardSurface}`}>
            <div className="text-[13.5px] font-semibold">Appearance</div>
            <div className={`text-[11.5px] mt-0.5 mb-4 ${mutedText}`}>
              Follows your device by default.
            </div>

            {/* System / Light / Dark */}
            <div
              className={`grid grid-cols-3 gap-1.5 p-1 rounded-2xl mb-5 ${
                isDark ? 'bg-[#111113]' : 'bg-[#f1f2f5]'
              }`}
            >
              {[
                { id: 'system', label: 'System', icon: Monitor },
                { id: 'light', label: 'Light', icon: Sun },
                { id: 'dark', label: 'Dark', icon: Moon },
              ].map((opt) => {
                const active = themeMode === opt.id;
                const Icon = opt.icon;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeTheme(opt.id)}
                    className={`py-2.5 rounded-xl flex flex-col items-center justify-center gap-1 text-[11.5px] font-medium transition-all cursor-pointer ${
                      active
                        ? isDark
                          ? 'bg-white text-[#111113] shadow-sm'
                          : 'bg-[#141416] text-white shadow-sm'
                        : mutedText
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Interface: Paper vs Silver Glass */}
            <div className={`text-[11px] font-medium mb-2.5 ${mutedText}`}>Interface</div>
            <div className="grid grid-cols-2 gap-3">
              {/* Paper Preview Card */}
              <button
                type="button"
                onClick={() => onChangeInterface('paper')}
                className={`rounded-2xl p-2.5 text-left transition-all cursor-pointer border ${
                  interfaceStyle === 'paper'
                    ? isDark
                      ? 'border-white bg-white/[0.04]'
                      : 'border-[#141416] bg-black/[0.02]'
                    : isDark
                      ? 'border-white/[0.08] hover:border-white/20'
                      : 'border-black/[0.08] hover:border-black/20'
                }`}
              >
                <div className="h-14 rounded-xl bg-[#f3f3ef] p-2.5 relative overflow-hidden mb-2.5 border border-black/5">
                  <div className="w-6 h-1.5 rounded-full bg-[#111113]" />
                  <div className="w-3.5 h-3.5 rounded-full bg-[#4f7df3] absolute top-2 right-2" />
                </div>
                <div className="text-[12px] font-semibold">Paper</div>
                <div className={`text-[10.5px] ${mutedText}`}>Default</div>
              </button>

              {/* Silver Glass Preview Card */}
              <button
                type="button"
                onClick={() => onChangeInterface('silver-glass')}
                className={`rounded-2xl p-2.5 text-left transition-all cursor-pointer border ${
                  interfaceStyle === 'silver-glass'
                    ? isDark
                      ? 'border-white bg-white/[0.06]'
                      : 'border-[#141416] bg-black/[0.02]'
                    : isDark
                      ? 'border-white/[0.08] hover:border-white/20'
                      : 'border-black/[0.08] hover:border-black/20'
                }`}
              >
                <div
                  className="h-14 rounded-xl p-2 relative overflow-hidden mb-2.5 flex items-center gap-1.5 border border-white/20"
                  style={{
                    background:
                      'linear-gradient(135deg, #d7dde8 0%, #eef2f7 45%, #232730 100%)',
                  }}
                >
                  <div className="w-1/2 h-full rounded-lg bg-white/75 backdrop-blur p-1.5">
                    <div className="w-5 h-1 rounded-full bg-[#111]" />
                  </div>
                  <div className="w-1/2 h-full rounded-lg bg-[#1a1c22]/85 backdrop-blur border border-white/15" />
                </div>
                <div className="text-[12px] font-semibold inline-flex items-center gap-1">
                  <span>Silver Glass</span>
                  {!isPro && (appConfig?.features?.silverGlassProOnly ?? true) && (
                    <Lock className="w-3 h-3 opacity-70" />
                  )}
                </div>
                <div className={`text-[10.5px] ${mutedText}`}>
                  {isPro || !(appConfig?.features?.silverGlassProOnly ?? true)
                    ? 'Unlocked · Available'
                    : 'Preview used · Pro only'}
                </div>
              </button>
            </div>
          </div>

          {/* Android App Card */}
          <div className={`rounded-[20px] p-5 ${cardSurface}`}>
            <div className="flex items-center gap-2 text-[13.5px] font-semibold">
              <Play className="w-3.5 h-3.5 text-blue-400 fill-blue-400" />
              <span>Android app</span>
            </div>
            <p className={`text-[11.5px] mt-1 mb-3.5 ${mutedText}`}>
              Get Tale Cloud on your Android phone from Google Play.
            </p>
            <button
              type="button"
              onClick={() => onShowToast('Google Play link: tale.cloud/android')}
              className="inline-flex items-center gap-1.5 text-[12px] font-semibold hover:text-blue-400 transition-colors cursor-pointer"
            >
              <Play className="w-3 h-3 fill-current" />
              Open in Google Play
            </button>
          </div>

          {/* iPhone & iPad Card */}
          <div className={`rounded-[20px] p-5 ${cardSurface}`}>
            <div className="flex items-center gap-2 text-[13.5px] font-semibold">
              <Smartphone className="w-3.5 h-3.5" />
              <span>iPhone &amp; iPad app</span>
            </div>
            <p className={`text-[11.5px] leading-relaxed mt-1.5 mb-3.5 ${mutedText}`}>
              Join the free public beta with Apple&apos;s TestFlight app. No email needed: install
              TestFlight from the App Store, open the link below, then tap Accept and Install.
            </p>
            <button
              type="button"
              onClick={() => onShowToast('TestFlight public beta: tale.cloud/ios')}
              className="inline-flex items-center gap-1.5 text-[12px] font-semibold hover:text-blue-400 transition-colors cursor-pointer"
            >
              Join on TestFlight
            </button>
          </div>

          {/* All Downloads Row */}
          <button
            type="button"
            onClick={() => onShowToast('Downloads available for Android, iOS, Windows & Web')}
            className={`w-full rounded-[20px] px-5 py-4 flex items-center justify-between text-left transition-colors cursor-pointer ${cardSurface}`}
          >
            <div className="flex items-center gap-3">
              <Monitor className={`w-4 h-4 ${mutedText}`} />
              <div>
                <div className="text-[12.5px] font-semibold">All downloads &amp; install guide</div>
                <div className={`text-[11px] ${mutedText}`}>
                  Android, iPhone, iPad, Windows and web
                </div>
              </div>
            </div>
            <ChevronRight className={`w-4 h-4 ${mutedText}`} />
          </button>
        </div>

        {/* Right Column */}
        <div className="lg:col-span-6 space-y-4">
          {/* Your Telegram account, your responsibility */}
          <div className={`rounded-[20px] overflow-hidden ${cardSurface}`}>
            <button
              type="button"
              onClick={() => setResponsibilityOpen((o) => !o)}
              className={`w-full px-5 py-4 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${rowHover}`}
            >
              <div className="flex items-center gap-3">
                <span className="w-8 h-8 rounded-full bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0">
                  <Shield className="w-4 h-4" />
                </span>
                <div>
                  <div className="text-[12.5px] font-semibold">
                    Your Telegram account, your responsibility
                  </div>
                  <div className={`text-[11px] ${mutedText}`}>4 things to know · 1 min read</div>
                </div>
              </div>
              <ChevronDown
                className={`w-4 h-4 transition-transform duration-200 ${mutedText} ${
                  responsibilityOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            <AnimatePresence initial={false}>
              {responsibilityOpen && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  className="overflow-hidden"
                >
                  <ul className={`px-5 pb-4 pt-1 space-y-2 text-[11.5px] leading-relaxed ${mutedText}`}>
                    {ACCOUNT_RESPONSIBILITY_POINTS.map((pt, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="text-amber-400 font-bold">{i + 1}.</span>
                        <span>{pt}</span>
                      </li>
                    ))}
                  </ul>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Tale Pro Paper Card */}
          <div
            className={`relative overflow-hidden rounded-[22px] p-6 ${
              interfaceStyle === 'silver-glass' && isDark
                ? 'silver-glass-card text-white'
                : 'bg-[#f4f4f1] text-[#111113]'
            }`}
          >
            {/* Blue Quarter Circle Accent */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-16 -right-12 w-44 h-44 rounded-full bg-[#4f7df3]"
            />

            <div className="relative z-10">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold mb-2 opacity-80">
                <Sparkles className="w-3.5 h-3.5" />
                Tale Pro
              </div>

              <h2 className="text-[22px] font-bold tracking-[-0.02em] leading-tight mb-2">
                {isPro ? 'Pro is unlocked' : 'Get more with Pro'}
              </h2>
              <p
                className={`text-[12px] leading-relaxed max-w-[330px] mb-5 ${
                  interfaceStyle === 'silver-glass' && isDark ? 'text-white/70' : 'text-[#5e636e]'
                }`}
              >
                More folders, every folder colour, linked groups and channels, and no ads — on web
                and Android.
              </p>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={onOpenPro}
                  className={`h-9 px-4 rounded-full text-[12px] font-semibold transition-colors cursor-pointer ${
                    interfaceStyle === 'silver-glass' && isDark
                      ? 'bg-white text-[#111113]'
                      : 'bg-[#141416] hover:bg-[#27272b] text-white'
                  }`}
                >
                  {isPro ? 'Manage Pro' : 'Redeem a code'}
                </button>
                <button
                  type="button"
                  onClick={() => onShowToast('Checked Telegram purchase receipt — up to date.')}
                  className={`h-9 px-4 rounded-full text-[12px] font-medium transition-colors cursor-pointer ${
                    interfaceStyle === 'silver-glass' && isDark
                      ? 'bg-white/15 hover:bg-white/25 text-white'
                      : 'bg-[#e6e6e3] hover:bg-[#dadad5] text-[#111113]'
                  }`}
                >
                  Restore
                </button>
              </div>
            </div>
          </div>

          {/* Library Card */}
          <div className={`rounded-[20px] overflow-hidden ${cardSurface}`}>
            <div className="px-5 pt-4 pb-2 text-[13px] font-semibold">Library</div>
            <div className="divide-y divide-white/[0.05]">
              <button
                type="button"
                onClick={() => onNavigate('recent')}
                className={`w-full px-5 py-3 flex items-center justify-between text-left transition-colors cursor-pointer ${rowHover}`}
              >
                <span className="flex items-center gap-3 text-[12.5px] font-medium">
                  <Clock className={`w-4 h-4 ${mutedText}`} />
                  Recent
                </span>
                <ChevronRight className={`w-4 h-4 ${mutedText}`} />
              </button>

              <button
                type="button"
                onClick={() => onNavigate('shared')}
                className={`w-full px-5 py-3 flex items-center justify-between text-left transition-colors cursor-pointer ${rowHover}`}
              >
                <span className="flex items-center gap-3">
                  <Share2 className={`w-4 h-4 ${mutedText}`} />
                  <span>
                    <span className="block text-[12.5px] font-medium">Shared</span>
                    <span className={`block text-[10.5px] ${mutedText}`}>{sharedCount} files</span>
                  </span>
                </span>
                <ChevronRight className={`w-4 h-4 ${mutedText}`} />
              </button>

              <button
                type="button"
                onClick={() => onNavigate('trash')}
                className={`w-full px-5 py-3 flex items-center justify-between text-left transition-colors cursor-pointer ${rowHover}`}
              >
                <span className="flex items-center gap-3">
                  <Trash2 className={`w-4 h-4 ${mutedText}`} />
                  <span>
                    <span className="block text-[12.5px] font-medium">Trash</span>
                    <span className={`block text-[10.5px] ${mutedText}`}>
                      {trashedFiles.length} files
                    </span>
                  </span>
                </span>
                <ChevronRight className={`w-4 h-4 ${mutedText}`} />
              </button>

              <button
                type="button"
                onClick={() =>
                  onShowToast('Tip: Drag any file anywhere onto the window to upload it!')
                }
                className={`w-full px-5 py-3 flex items-center justify-between text-left transition-colors cursor-pointer ${rowHover}`}
              >
                <span className="flex items-center gap-3 text-[12.5px] font-medium">
                  <HelpCircle className={`w-4 h-4 ${mutedText}`} />
                  Help &amp; getting started
                </span>
                <ChevronRight className={`w-4 h-4 ${mutedText}`} />
              </button>
            </div>
          </div>

          {/* Tags Card */}
          <div className={`rounded-[20px] p-5 ${cardSurface}`}>
            <div className="text-[13px] font-semibold">Tags</div>
            <p className={`text-[11px] mt-0.5 mb-3.5 ${mutedText}`}>
              Change a file&apos;s tag from its details.
            </p>
            <div className="flex flex-wrap gap-2">
              {TAGS_LIST.map((tag) => {
                const count = files.filter((f) => f.tag === tag.id).length;
                return (
                  <button
                    key={tag.id}
                    type="button"
                    onClick={() => onNavigate('files')}
                    className={`h-7 px-3 rounded-full text-[11.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                      isDark
                        ? 'bg-[#222226] hover:bg-[#2a2a30] text-[#d1d1d6]'
                        : 'bg-[#f1f2f5] hover:bg-[#e7e9ee] text-[#111113]'
                    }`}
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full"
                      style={{ backgroundColor: tag.dot }}
                    />
                    <span>{tag.label}</span>
                    <span className={mutedText}>{count}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  );
}
