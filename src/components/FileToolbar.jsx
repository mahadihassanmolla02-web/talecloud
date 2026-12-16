import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  FolderPlus,
  FolderUp,
  Grid2x2,
  List,
  MoreHorizontal,
  RefreshCw,
  Upload,
} from 'lucide-react';

/**
 * Step 6 toolbar.
 *
 * Six identical circular icon-only buttons, no text labels underneath:
 *   1. Grid/List view toggle  (grid-2x2 ⇄ list, same footprint)
 *   2. Refresh / sync         (refresh-cw)
 *   3. More                   (more-horizontal)
 *   4. New folder             (folder-plus)
 *   5. Upload folder          (folder-up)
 *   6. Upload file            (upload)
 *
 * Desktop shows a hover/focus tooltip; mobile stays icon-only (tooltips only
 * render on devices able to hover). Dark navy + blue glow styling.
 */

export const TOOLBAR_BUTTON_CLASS =
  'group relative w-10 h-10 rounded-full flex items-center justify-center transition-all duration-200 ' +
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400/70 focus-visible:ring-offset-2 ' +
  'focus-visible:ring-offset-transparent active:scale-95';

export function ToolbarButton({
  label,
  tooltip,
  onClick,
  isDark,
  variant = 'default',
  spinning = false,
  disabled = false,
  children,
  testId,
}) {
  const isPrimary = variant === 'primary';
  const base = isPrimary
    ? isDark
      ? 'bg-[#1d4ed8] text-white border border-[#3b82f6]/60 shadow-[0_0_16px_rgba(59,130,246,0.45)] hover:bg-[#2563eb] hover:shadow-[0_0_22px_rgba(59,130,246,0.65)]'
      : 'bg-[#2563eb] text-white border border-[#1d4ed8]/40 shadow-[0_6px_18px_rgba(37,99,235,0.28)] hover:bg-[#1d4ed8]'
    : isDark
      ? 'bg-[#111a2e] text-[#c7d2fe] border border-white/[0.08] hover:border-blue-400/45 hover:text-white hover:bg-[#152340] hover:shadow-[0_0_16px_rgba(59,130,246,0.28)]'
      : 'bg-white text-[#334155] border border-black/[0.08] hover:border-blue-400/50 hover:text-[#0f172a] hover:bg-[#f4f7ff] hover:shadow-[0_4px_14px_rgba(37,99,235,0.14)]';

  return (
    <span className="relative inline-flex">
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-label={label}
        data-testid={testId}
        className={`${TOOLBAR_BUTTON_CLASS} ${base} ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
      >
        <span className={spinning ? 'animate-spin inline-flex' : 'inline-flex'}>{children}</span>
      </button>
      {tooltip !== false && (
        <span
          role="tooltip"
          className={`pointer-events-none absolute left-1/2 top-[calc(100%+8px)] z-40 -translate-x-1/2 whitespace-nowrap rounded-lg px-2.5 py-1 text-[11px] font-medium opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100 hidden sm:block ${
            isDark
              ? 'bg-[#0b1220] text-[#dbeafe] border border-white/10 shadow-[0_8px_24px_rgba(0,0,0,0.5)]'
              : 'bg-[#0f172a] text-white border border-black/10 shadow-lg'
          }`}
        >
          {label}
        </span>
      )}
    </span>
  );
}

export function FileToolbar({
  isDark,
  viewMode,
  onToggleView,
  onRefresh,
  isRefreshing,
  onMore,
  onNewFolder,
  onUploadFolder,
  onUploadFile,
}) {
  const [moreOpen, setMoreOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!moreOpen) return undefined;
    const onDocClick = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) setMoreOpen(false);
    };
    const onKey = (event) => {
      if (event.key === 'Escape') setMoreOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [moreOpen]);

  return (
    <div
      className="flex items-center gap-2"
      data-testid="file-toolbar"
      role="toolbar"
      aria-label="File actions"
    >
      <ToolbarButton
        label={viewMode === 'grid' ? 'Switch to list view' : 'Switch to grid view'}
        onClick={onToggleView}
        isDark={isDark}
        testId="toolbar-view-toggle"
      >
        {viewMode === 'grid' ? <Grid2x2 className="w-[18px] h-[18px]" /> : <List className="w-[18px] h-[18px]" />}
      </ToolbarButton>

      <ToolbarButton
        label="Refresh"
        onClick={onRefresh}
        isDark={isDark}
        spinning={isRefreshing}
        testId="toolbar-refresh"
      >
        <RefreshCw className="w-[18px] h-[18px]" />
      </ToolbarButton>

      <span className="relative" ref={menuRef}>
        <ToolbarButton
          label="More"
          onClick={() => {
            setMoreOpen((open) => !open);
            onMore?.();
          }}
          isDark={isDark}
          testId="toolbar-more"
        >
          <MoreHorizontal className="w-[18px] h-[18px]" />
        </ToolbarButton>
        <AnimatePresence>
          {moreOpen && (
            <motion.div
              initial={{ opacity: 0, y: -6, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.97 }}
              transition={{ duration: 0.15 }}
              className={`absolute right-0 top-[calc(100%+10px)] z-50 w-56 rounded-2xl p-1.5 shadow-2xl border ${
                isDark
                  ? 'bg-[#0d1524] border-white/10 text-white shadow-black/60'
                  : 'bg-white border-black/10 text-[#0f172a]'
              }`}
              data-testid="toolbar-more-menu"
            >
              <div className={`px-2.5 pt-1 pb-1.5 text-[10.5px] font-semibold uppercase tracking-wider ${isDark ? 'text-white/40' : 'text-black/40'}`}>
                Quick actions
              </div>
              <button
                type="button"
                onClick={() => { setMoreOpen(false); onNewFolder?.(); }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-[12.5px] hover:bg-blue-500/12 cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5 text-blue-400" /> New folder
              </button>
              <button
                type="button"
                onClick={() => { setMoreOpen(false); onUploadFolder?.(); }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-[12.5px] hover:bg-blue-500/12 cursor-pointer"
              >
                <FolderUp className="w-3.5 h-3.5 text-blue-400" /> Upload folder
              </button>
              <button
                type="button"
                onClick={() => { setMoreOpen(false); onUploadFile?.(); }}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-[12.5px] hover:bg-blue-500/12 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-blue-400" /> Upload file
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </span>

      <ToolbarButton label="New folder" onClick={onNewFolder} isDark={isDark} testId="toolbar-new-folder">
        <FolderPlus className="w-[18px] h-[18px]" />
      </ToolbarButton>

      <ToolbarButton label="Upload folder" onClick={onUploadFolder} isDark={isDark} testId="toolbar-upload-folder">
        <FolderUp className="w-[18px] h-[18px]" />
      </ToolbarButton>

      <ToolbarButton
        label="Upload file"
        onClick={onUploadFile}
        isDark={isDark}
        variant="primary"
        testId="toolbar-upload-file"
      >
        <Upload className="w-[18px] h-[18px]" />
      </ToolbarButton>
    </div>
  );
}

export default FileToolbar;
