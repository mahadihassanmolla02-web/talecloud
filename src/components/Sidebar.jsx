import React from 'react';
import { motion } from 'framer-motion';
import {
  MessageSquare,
  Clock,
  Folder,
  Home,
  Image as ImageIcon,
  Lock,
  LogOut,
  Settings,
  Share2,
  Shield,
  Sparkles,
  Star,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react';
import { TelegramLogo } from './TelegramLogo';

const PRIMARY_NAV = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'files', label: 'Files', icon: Folder },
  { id: 'photos', label: 'Photos', icon: ImageIcon },
  { id: 'videos', label: 'Videos', icon: Video },
  { id: 'people', label: 'People', icon: Users },
  { id: 'starred', label: 'Starred', icon: Star },
  { id: 'vault', label: 'Private Vault', icon: Lock },
];

const LIBRARY_NAV = [
  { id: 'recent', label: 'Recent', icon: Clock },
  { id: 'shared', label: 'Shared', icon: Share2 },
  { id: 'trash', label: 'Trash', icon: Trash2 },
  { id: 'chat', label: 'Telegram Chat', icon: MessageSquare },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  user,
  isDark,
  isPro,
  onOpenPro,
  onSignOut,
  mobileOpen,
  onCloseMobile,
}) {
  const sidebarBg = isDark
    ? 'bg-gradient-to-b from-[#17171a] to-[#131316] border border-white/[0.08] text-[#e5e5e7] shadow-[0_22px_54px_rgba(0,0,0,0.58),inset_0_1px_0_rgba(255,255,255,0.05)]'
    : 'bg-gradient-to-b from-[#f8f9fb] to-[#f1f3f6] border border-black/[0.07] text-[#111113] shadow-[0_14px_36px_rgba(15,23,42,0.07)]';

  const cardBg = isDark
    ? 'bg-[#1d1d22]/90 hover:bg-[#24242a] border border-white/[0.06] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]'
    : 'bg-white hover:bg-[#fafbfc] border border-black/[0.06] shadow-xs';

  const renderNavItem = (item) => {
    const isActive = activeTab === item.id;
    const Icon = item.icon;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => {
          onSelectTab(item.id);
          if (onCloseMobile) onCloseMobile();
        }}
        className={`relative w-full flex items-center gap-3 px-4 py-2.5 rounded-full text-[13px] font-medium transition-colors cursor-pointer ${
          isActive
            ? isDark
              ? 'text-[#111113]'
              : 'text-white'
            : isDark
              ? 'text-[#9a9aa2] hover:text-white hover:bg-white/[0.04]'
              : 'text-[#5b5e67] hover:text-[#111113] hover:bg-black/[0.04]'
        }`}
      >
        {isActive && (
          <motion.span
            layoutId="sidebar-active-pill"
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            className={`absolute inset-0 rounded-full ${
              isDark ? 'bg-white shadow-sm' : 'bg-[#141416] shadow-sm'
            }`}
          />
        )}
        <Icon className="w-4 h-4 relative z-10 shrink-0" />
        <span className="relative z-10 truncate">{item.label}</span>
      </button>
    );
  };

  const displayName = user?.name || 'Mahadi Hassan Molla';
  const initials =
    displayName
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0].toUpperCase())
      .join('') || 'MH';

  const content = (
    <div
      className={`w-[236px] h-full rounded-[24px] flex flex-col justify-between px-3.5 py-4 overflow-y-auto select-none ${sidebarBg}`}
    >
      <div>
        {/* Brand Header */}
        <div className="flex items-center justify-between px-1.5 mb-5">
          <button
            type="button"
            onClick={() => onSelectTab('home')}
            className="flex items-center gap-2.5 text-left cursor-pointer"
          >
            <TelegramLogo variant="blue" size={32} />
            <div>
              <div className="text-[14px] font-bold leading-tight tracking-tight">Tale Cloud</div>
              <div
                className={`text-[10.5px] leading-tight mt-0.5 ${
                  isDark ? 'text-[#7b7c84]' : 'text-[#6e727c]'
                }`}
              >
                Your Telegram, organised
              </div>
            </div>
          </button>
          {mobileOpen && (
            <button
              type="button"
              onClick={onCloseMobile}
              className="lg:hidden p-1.5 rounded-lg opacity-70 hover:opacity-100"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Primary Nav */}
        <nav className="space-y-0.5">{PRIMARY_NAV.map(renderNavItem)}</nav>

        {/* Library Label */}
        <div
          className={`px-4 mt-5 mb-1.5 text-[10.5px] font-medium ${
            isDark ? 'text-[#5d5e66]' : 'text-[#878b96]'
          }`}
        >
          Library
        </div>

        {/* Library Nav */}
        <nav className="space-y-0.5">
          {LIBRARY_NAV.map(renderNavItem)}
          {user?.isAdmin &&
            renderNavItem({ id: 'admin', label: 'Admin Panel', icon: Shield })}
        </nav>
      </div>

      {/* Bottom Area */}
      <div className="space-y-2.5 pt-4">
        <button
          type="button"
          onClick={onOpenPro}
          className={`w-full rounded-[18px] p-2.5 flex items-center gap-2.5 text-left transition-colors cursor-pointer ${cardBg}`}
        >
          <span
            className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
              isDark ? 'bg-white text-[#111113]' : 'bg-[#141416] text-white'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
          </span>
          <div className="min-w-0">
            <div className="text-[12px] font-semibold truncate">
              {isPro ? 'Tale Pro Active' : 'Upgrade to Pro'}
            </div>
            <div
              className={`text-[10px] truncate ${
                isDark ? 'text-[#787982]' : 'text-[#747882]'
              }`}
            >
              {isPro ? 'All colours & unlimited folders' : 'More folders, colours, no ads'}
            </div>
          </div>
        </button>

        <div className={`w-full rounded-[18px] p-2.5 flex items-center justify-between gap-2 ${cardBg}`}>
          <button
            type="button"
            onClick={() => onSelectTab('settings')}
            className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
          >
            <span
              className={`w-8 h-8 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 ${
                isDark
                  ? 'bg-[#1e2d56] text-[#9ebdff]'
                  : 'bg-[#3b82f6]/15 text-[#2563eb]'
              }`}
            >
              {initials}
            </span>
            <div className="min-w-0">
              <div className="text-[12px] font-semibold truncate">{displayName}</div>
              <div
                className={`text-[10px] flex items-center gap-1 truncate ${
                  isDark ? 'text-[#787982]' : 'text-[#747882]'
                }`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block shrink-0" />
                <span className="truncate">{user?.handle || '@mahadi9911'}</span>
              </div>
            </div>
          </button>

          <button
            type="button"
            title="Sign out"
            onClick={onSignOut}
            className={`w-8 h-8 rounded-[10px] border flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
              isDark
                ? 'border-white/[0.08] text-[#9a9aa2] hover:text-white hover:bg-white/[0.06]'
                : 'border-black/[0.08] text-[#6e727c] hover:text-[#111113] hover:bg-black/[0.05]'
            }`}
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Floating Rounded Sidebar */}
      <aside className="hidden lg:block h-screen sticky top-0 shrink-0 p-3">{content}</aside>

      {/* Mobile Drawer (unused when MobileNav handles drawer, kept for compatibility) */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex p-3">
          <div className="fixed inset-0 bg-black/60 backdrop-blur-xs" onClick={onCloseMobile} />
          <div className="relative z-10 h-full">{content}</div>
        </div>
      )}
    </>
  );
}
