import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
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
  SlidersHorizontal,
  Sparkles,
  Star,
  Trash2,
  Users,
} from 'lucide-react';
import { TelegramLogo } from './TelegramLogo';

const PRIMARY_NAV = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'files', label: 'Files', icon: Folder },
  { id: 'photos', label: 'Photos', icon: ImageIcon },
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

const MORE_TABS = new Set([
  'people',
  'vault',
  'recent',
  'shared',
  'trash',
  'settings',
  'admin',
]);

export function MobileNav({
  activeTab,
  onSelectTab,
  user,
  isDark,
  isPro,
  onOpenPro,
  onSignOut,
}) {
  const [moreOpen, setMoreOpen] = useState(false);

  const isMoreActive = moreOpen || MORE_TABS.has(activeTab);

  useEffect(() => {
    if (!moreOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setMoreOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [moreOpen]);

  const handleNav = (tab) => {
    setMoreOpen(false);
    onSelectTab(tab);
  };

  const displayName = user?.name || 'Mahadi Hassan Molla';
  const initials =
    displayName
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0].toUpperCase())
      .join('') || 'MH';

  const dockBg = isDark
    ? 'bg-[#161619]/92 border-white/[0.1] shadow-[0_18px_46px_rgba(0,0,0,0.78),inset_0_1px_0_rgba(255,255,255,0.07)]'
    : 'bg-white/95 border-black/[0.08] shadow-[0_14px_36px_rgba(0,0,0,0.14)]';

  const drawerBg = isDark
    ? 'bg-gradient-to-b from-[#17171a] to-[#131316] border border-white/[0.08] text-[#e5e5e7] shadow-[0_26px_70px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.05)]'
    : 'bg-gradient-to-b from-[#f8f9fb] to-[#f1f3f6] border border-black/[0.07] text-[#111113] shadow-[0_20px_50px_rgba(0,0,0,0.18)]';

  const drawerCardBg = isDark
    ? 'bg-[#1d1d22]/90 hover:bg-[#24242a] border border-white/[0.06] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]'
    : 'bg-white hover:bg-[#fafbfc] border border-black/[0.06] shadow-xs';

  const activePillBg = isDark ? 'bg-white text-[#111113]' : 'bg-[#141416] text-white';
  const inactiveText = isDark
    ? 'text-[#8e8f98] hover:text-white'
    : 'text-[#6a6d77] hover:text-[#111113]';

  const renderDockButton = ({ id, label, icon: Icon, isActive, onClick }) => (
    <motion.button
      key={id}
      type="button"
      whileTap={{ scale: 0.94 }}
      onClick={onClick}
      className={`relative flex flex-col items-center justify-center gap-0.5 min-w-[70px] px-4 py-2 rounded-full transition-colors cursor-pointer ${
        isActive ? (isDark ? 'text-[#111113]' : 'text-white') : inactiveText
      }`}
    >
      {isActive && (
        <motion.span
          layoutId="mobile-bottom-pill"
          transition={{ type: 'spring', stiffness: 440, damping: 34 }}
          className={`absolute inset-0 rounded-full ${activePillBg}`}
        />
      )}
      <Icon className="w-[17px] h-[17px] relative z-10" strokeWidth={isActive ? 2.1 : 1.8} />
      <span className="text-[10.5px] font-medium leading-none relative z-10 mt-0.5">
        {label}
      </span>
    </motion.button>
  );

  const renderDrawerItem = (item) => {
    const isActive = activeTab === item.id;
    const Icon = item.icon;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => handleNav(item.id)}
        className={`relative w-full flex items-center gap-3 px-4 py-2 rounded-full text-[13px] font-medium transition-colors cursor-pointer ${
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
            layoutId="mobile-drawer-active-pill"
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

  return (
    <>
      {/* Dimmed Backdrop */}
      <AnimatePresence>
        {moreOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setMoreOpen(false)}
            className="fixed inset-0 z-40 bg-black/60 backdrop-blur-[2px] lg:hidden"
          />
        )}
      </AnimatePresence>

      {/* Left-Side Floating Sidebar Drawer matching image-4.png */}
      <AnimatePresence>
        {moreOpen && (
          <motion.aside
            initial={{ x: -275, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: -275, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 380, damping: 33 }}
            className={`fixed top-3 bottom-3 left-3 z-50 w-[240px] rounded-[24px] px-3.5 py-4 flex flex-col justify-between overflow-y-auto select-none lg:hidden ${drawerBg}`}
          >
            <div>
              {/* Brand Header */}
              <button
                type="button"
                onClick={() => handleNav('home')}
                className="flex items-center gap-2.5 px-1.5 mb-4 text-left cursor-pointer"
              >
                <TelegramLogo variant="blue" size={32} />
                <div>
                  <div className="text-[14px] font-bold leading-tight tracking-tight">
                    Tale Cloud
                  </div>
                  <div
                    className={`text-[10.5px] leading-tight mt-0.5 ${
                      isDark ? 'text-[#7b7c84]' : 'text-[#6e727c]'
                    }`}
                  >
                    Your Telegram, organised
                  </div>
                </div>
              </button>

              {/* Primary Nav */}
              <nav className="space-y-0.5">{PRIMARY_NAV.map(renderDrawerItem)}</nav>

              {/* Library Label */}
              <div
                className={`px-4 mt-4 mb-1.5 text-[10.5px] font-medium ${
                  isDark ? 'text-[#5d5e66]' : 'text-[#878b96]'
                }`}
              >
                Library
              </div>

              {/* Library Nav */}
              <nav className="space-y-0.5">
                {LIBRARY_NAV.map(renderDrawerItem)}
                {user?.isAdmin &&
                  renderDrawerItem({ id: 'admin', label: 'Admin Panel', icon: Shield })}
              </nav>
            </div>

            {/* Bottom Area */}
            <div className="space-y-2 pt-3">
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onOpenPro();
                }}
                className={`w-full rounded-[18px] p-2.5 flex items-center gap-2.5 text-left transition-colors cursor-pointer ${drawerCardBg}`}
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

              <div
                className={`w-full rounded-[18px] p-2.5 flex items-center justify-between gap-2 ${drawerCardBg}`}
              >
                <button
                  type="button"
                  onClick={() => handleNav('settings')}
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
                  onClick={() => {
                    setMoreOpen(false);
                    onSignOut();
                  }}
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
          </motion.aside>
        )}
      </AnimatePresence>

      {/* 5-item Floating Bottom Pill Dock matching Screenshot_15.png */}
      <nav
        aria-label="Mobile navigation"
        className={`fixed bottom-4 left-1/2 -translate-x-1/2 z-30 lg:hidden flex items-center gap-1 px-2 py-1.5 rounded-full border backdrop-blur-xl ${dockBg}`}
      >
        {renderDockButton({
          id: 'home',
          label: 'Home',
          icon: Home,
          isActive: !moreOpen && activeTab === 'home',
          onClick: () => handleNav('home'),
        })}

        {renderDockButton({
          id: 'starred',
          label: 'Starred',
          icon: Star,
          isActive: !moreOpen && activeTab === 'starred',
          onClick: () => handleNav('starred'),
        })}

        {/* Center Blue Telegram Plane -> Files */}
        <motion.button
          type="button"
          whileTap={{ scale: 0.9 }}
          title="Files"
          onClick={() => handleNav('files')}
          className={`relative flex items-center justify-center w-[56px] h-[44px] rounded-full transition-colors cursor-pointer ${
            !moreOpen && activeTab === 'files'
              ? isDark
                ? 'bg-white/15'
                : 'bg-blue-500/12'
              : isDark
                ? 'hover:bg-white/[0.05]'
                : 'hover:bg-black/[0.04]'
          }`}
        >
          <svg
            width="21"
            height="21"
            viewBox="0 0 24 24"
            fill="none"
            className="text-[#388bff]"
          >
            <path
              d="M21.2 4.4L2.9 11.5c-.8.3-.8 1.4.1 1.7l4.6 1.5 1.8 5.6c.2.7 1.1.9 1.6.4l2.7-2.6 4.7 3.5c.6.4 1.5.1 1.7-.7l3-15.2c.2-.9-.7-1.6-1.9-1.3zM8.8 14.1l9.5-6c.2-.1.4.1.2.3l-7.8 7.1-.3 3.2-1.6-4.6z"
              fill="currentColor"
            />
          </svg>
        </motion.button>

        {renderDockButton({
          id: 'photos',
          label: 'Photos',
          icon: ImageIcon,
          isActive: !moreOpen && activeTab === 'photos',
          onClick: () => handleNav('photos'),
        })}

        {renderDockButton({
          id: 'more',
          label: 'More',
          icon: SlidersHorizontal,
          isActive: isMoreActive,
          onClick: () => setMoreOpen((v) => !v),
        })}
      </nav>
    </>
  );
}
