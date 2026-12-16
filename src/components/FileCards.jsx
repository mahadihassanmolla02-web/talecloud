import React from 'react';
import { motion } from 'framer-motion';
import {
  FileText,
  Folder as FolderIcon,
  FolderInput,
  Image as ImageIcon,
  MoreHorizontal,
  Music,
  Pencil,
  Play,
  Info,
  RotateCcw,
  Share2,
  Star,
  Trash2,
  File,
  Link2,
  Download,
} from 'lucide-react';
import { formatBytes } from '../data/mockData';

export function FolderCard({
  folder,
  fileCount = 0,
  childFolderCount = 0,
  isDark,
  interfaceStyle,
  onClick,
  onDelete,
  onRename,
  onRecolor,
  onMove,
  onDropFiles,
  onDropFileIds,
}) {
  const glass = interfaceStyle === 'silver-glass';
  const cardClass = glass
    ? isDark
      ? 'silver-glass-card text-white'
      : 'silver-glass-card-light text-[#111113]'
    : isDark
      ? 'bg-[#17171a] hover:bg-[#1e1e22] border border-white/[0.06] text-white'
      : 'bg-white hover:bg-[#f9fafc] border border-black/[0.06] text-[#111113] shadow-xs';

  const [menuOpen, setMenuOpen] = React.useState(false);
  const [dragOver, setDragOver] = React.useState(false);
  const menuRef = React.useRef(null);

  React.useEffect(() => {
    if (!menuOpen) return undefined;
    const onDocClick = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) setMenuOpen(false);
    };
    const onKey = (event) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const hasMenu = Boolean(onDelete || onRename || onRecolor || onMove);
  const parts = [];
  if (childFolderCount) parts.push(`${childFolderCount} ${childFolderCount === 1 ? 'folder' : 'folders'}`);
  if (fileCount) parts.push(`${fileCount} ${fileCount === 1 ? 'file' : 'files'}`);
  const subtitle = folder.subtitle || (parts.length ? parts.join(' · ') : 'Empty folder');

  return (
    <motion.div
      whileHover={{ y: -2 }}
      data-testid={`folder-card-${folder.id}`}
      data-folder-name={folder.name}
      onDragOver={(event) => {
        if (!onDropFiles && !onDropFileIds) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(event) => {
        if (!onDropFiles && !onDropFileIds) return;
        event.preventDefault();
        event.stopPropagation();
        setDragOver(false);
        if (event.dataTransfer?.files?.length) {
          onDropFiles?.(event.dataTransfer.files, folder);
          return;
        }
        const raw = event.dataTransfer?.getData?.('application/x-talecloud-file-ids');
        if (raw) {
          try {
            const ids = JSON.parse(raw);
            if (Array.isArray(ids) && ids.every((id) => typeof id === 'string')) onDropFileIds?.(ids, folder);
          } catch { /* Ignore malformed drag payloads. */ }
        }
      }}
      className={`relative text-left rounded-2xl p-4 transition-colors min-h-[118px] ${cardClass} ${
        dragOver ? 'ring-2 ring-blue-400/80 ring-offset-2 ring-offset-transparent' : ''
      }`}
    >
      <button
        type="button"
        onClick={onClick}
        className="absolute inset-0 w-full h-full rounded-2xl cursor-pointer"
        aria-label={`Open folder ${folder.name}`}
      />
      <div className="relative z-[1] pointer-events-none flex items-start justify-between gap-2">
        <div
          className="w-9 h-9 rounded-xl flex items-center justify-center"
          style={{ backgroundColor: `${folder.color}20`, color: folder.color }}
        >
          {folder.linked ? <Link2 className="w-4 h-4" /> : <FolderIcon className="w-4 h-4" />}
        </div>
        <div className="flex items-center gap-1 pointer-events-auto">
          {folder.linked && (
            <span
              className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${
                isDark ? 'bg-white/10 text-white/70' : 'bg-black/5 text-black/60'
              }`}
            >
              Read-only
            </span>
          )}
          {hasMenu && (
            <span className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  setMenuOpen((open) => !open);
                }}
                title="Folder options"
                aria-label={`Options for folder ${folder.name}`}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                data-testid={`folder-menu-${folder.id}`}
                className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  isDark
                    ? 'text-white/60 hover:text-white hover:bg-white/10'
                    : 'text-black/45 hover:text-black hover:bg-black/5'
                }`}
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>
              {menuOpen && (
                <div
                  role="menu"
                  data-testid={`folder-menu-panel-${folder.id}`}
                  className={`absolute right-0 top-8 z-30 w-44 rounded-xl py-1 shadow-xl border ${
                    isDark
                      ? 'bg-[#1c1c20] border-white/[0.08] text-white'
                      : 'bg-white border-black/[0.08] text-[#111113]'
                  }`}
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={(event) => { event.preventDefault(); event.stopPropagation(); setMenuOpen(false); onRename?.(folder); }}
                    className="w-full px-3 py-2 text-left text-[12px] flex items-center gap-2 hover:bg-blue-500/10 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" /> Rename
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={(event) => { event.preventDefault(); event.stopPropagation(); setMenuOpen(false); onRecolor?.(folder); }}
                    className="w-full px-3 py-2 text-left text-[12px] flex items-center gap-2 hover:bg-blue-500/10 cursor-pointer"
                  >
                    <span className="w-3.5 h-3.5 rounded-full border border-current/30" style={{ backgroundColor: folder.color }} /> Folder colour
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={(event) => { event.preventDefault(); event.stopPropagation(); setMenuOpen(false); onMove?.(folder); }}
                    className="w-full px-3 py-2 text-left text-[12px] flex items-center gap-2 hover:bg-blue-500/10 cursor-pointer"
                  >
                    <FolderInput className="w-3.5 h-3.5" /> Move
                  </button>
                  <div className={`my-1 h-px ${isDark ? 'bg-white/10' : 'bg-black/10'}`} />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={(event) => { event.preventDefault(); event.stopPropagation(); setMenuOpen(false); onDelete?.(folder); }}
                    className="w-full px-3 py-2 text-left text-[12px] flex items-center gap-2 text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete
                  </button>
                </div>
              )}
            </span>
          )}
        </div>
      </div>

      <div className="relative z-[1] pointer-events-none mt-3">
        <div className="text-[13px] font-semibold truncate">{folder.name}</div>
        <div className={`text-[11px] mt-0.5 ${isDark ? 'text-[#7f8088]' : 'text-[#6e727c]'}`}>
          {subtitle}
        </div>
      </div>
    </motion.div>
  );
}

export function FileCard({
  file,
  viewMode = 'grid',
  isDark,
  interfaceStyle,
  isTrash = false,
  onPreview,
  onToggleStar,
  onShare,
  onTrash,
  onRestore,
  onDeleteForever,
  locationLabel = '',
  onOpenLocation,
  onDetails,
  onRename,
  onMove,
  onDownload,
  dragFileIds,
}) {
  // Step 21 (Telefy-style E2E): ciphertext must never reach a plain <a
  // download> — the click is redirected to onDownload, which fetches,
  // decrypts and saves. Share is hidden too: encrypted vault files cannot be
  // shared (the server refuses), so the button would only ever fail.
  const isE2E = Boolean(file?.e2e);
  const handleDownloadClick = (event) => {
    if (!isE2E) return; // legacy/plaintext files keep the native anchor
    event.preventDefault();
    event.stopPropagation();
    onDownload?.(file);
  };

  const glass = interfaceStyle === 'silver-glass';
  const cardClass = glass
    ? isDark
      ? 'silver-glass-card text-white'
      : 'silver-glass-card-light text-[#111113]'
    : isDark
      ? 'bg-[#17171a] hover:bg-[#1d1d21] border border-white/[0.06] text-white'
      : 'bg-white hover:bg-[#f9fafc] border border-black/[0.06] text-[#111113] shadow-xs';

  const [menuOpen, setMenuOpen] = React.useState(false);
  const menuRef = React.useRef(null);

  React.useEffect(() => {
    if (!menuOpen) return undefined;
    const onDocClick = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) setMenuOpen(false);
    };
    const onKey = (event) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const hasMenu = Boolean(onDetails || onRename || onMove || onTrash || (!isTrash && (onToggleStar || onShare)));

  const ThreeDotMenu = () => (
    <span className="relative" ref={menuRef}>
      <button
        type="button"
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setMenuOpen((open) => !open);
        }}
        title="More actions"
        aria-label={`More actions for ${file.name}`}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        data-testid={`file-menu-${file.id}`}
        className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
          isDark ? 'text-[#7f8088] hover:text-white hover:bg-white/10' : 'text-[#6e727c] hover:text-[#111] hover:bg-black/5'
        }`}
      >
        <MoreHorizontal className="w-3.5 h-3.5" />
      </button>
      {menuOpen && (
        <div
          role="menu"
          data-testid={`file-menu-panel-${file.id}`}
          className={`absolute right-0 top-8 z-40 w-44 rounded-xl py-1 shadow-xl border ${
            isDark ? 'bg-[#1c1c20] border-white/[0.08] text-white' : 'bg-white border-black/[0.08] text-[#111113]'
          }`}
        >
          <button type="button" role="menuitem" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setMenuOpen(false); onDetails?.(file); }} className="w-full px-3 py-2 text-left text-[12px] flex items-center gap-2 hover:bg-blue-500/10 cursor-pointer">
            <Info className="w-3.5 h-3.5" /> Details
          </button>
          <button type="button" role="menuitem" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setMenuOpen(false); onRename?.(file); }} className="w-full px-3 py-2 text-left text-[12px] flex items-center gap-2 hover:bg-blue-500/10 cursor-pointer">
            <Pencil className="w-3.5 h-3.5" /> Rename
          </button>
          <button type="button" role="menuitem" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setMenuOpen(false); onMove?.(file); }} className="w-full px-3 py-2 text-left text-[12px] flex items-center gap-2 hover:bg-blue-500/10 cursor-pointer">
            <FolderInput className="w-3.5 h-3.5" /> Move
          </button>
          {file.downloadUrl && (
            <a
              role="menuitem"
              href={file.downloadUrl}
              download={file.name}
              onClick={(e) => { e.stopPropagation(); handleDownloadClick(e); }}
              className="w-full px-3 py-2 text-left text-[12px] flex items-center gap-2 hover:bg-blue-500/10 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Download
            </a>
          )}
          <div className={`my-1 h-px ${isDark ? 'bg-white/10' : 'bg-black/10'}`} />
          <button type="button" role="menuitem" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setMenuOpen(false); onTrash?.(file.id); }} className="w-full px-3 py-2 text-left text-[12px] flex items-center gap-2 text-rose-400 hover:bg-rose-500/10 cursor-pointer">
            <Trash2 className="w-3.5 h-3.5" /> Trash
          </button>
        </div>
      )}
    </span>
  );

  const getIcon = () => {
    if (file.category === 'images') return <ImageIcon className="w-5 h-5 text-amber-400" />;
    if (file.category === 'videos') return <Play className="w-5 h-5 text-pink-400" />;
    if (file.category === 'audio') return <Music className="w-5 h-5 text-violet-400" />;
    if (file.category === 'documents') return <FileText className="w-5 h-5 text-blue-400" />;
    return <File className="w-5 h-5 text-yellow-400" />;
  };

  if (viewMode === 'list') {
    return (
      <div
        data-file-name={file.name}
        data-testid={`file-card-${file.id}`}
        draggable={Boolean(dragFileIds?.length) && !isTrash}
        onDragStart={(event) => {
          if (!dragFileIds?.length || isTrash) return;
          event.dataTransfer?.setData('application/x-talecloud-file-ids', JSON.stringify(dragFileIds));
          if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
        }}
        className={`relative ${menuOpen ? 'z-50' : ''} rounded-xl px-4 py-2.5 flex items-center justify-between gap-4 transition-colors ${cardClass} ${dragFileIds?.length && !isTrash ? 'cursor-grab active:cursor-grabbing' : ''}`}
      >
        <button
          type="button"
          onClick={() => onPreview && onPreview(file)}
          className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
        >
          <div
            className={`w-9 h-9 rounded-lg overflow-hidden flex items-center justify-center shrink-0 ${
              isDark ? 'bg-white/[0.05]' : 'bg-black/[0.04]'
            }`}
          >
            {file.previewUrl && file.category === 'images' ? (
              <img src={file.previewUrl} alt={file.name} className="w-full h-full object-cover" />
            ) : (
              getIcon()
            )}
          </div>
          <div className="min-w-0">
            <div className="text-[13px] font-medium truncate">{file.name}</div>
            <div className={`text-[11px] flex items-center gap-2 flex-wrap ${isDark ? 'text-[#7f8088]' : 'text-[#6e727c]'}`}>
              <span>{formatBytes(file.size)}</span>
              {file.tag && <span>· {file.tag}</span>}
              <span>· {new Date(file.createdAt).toLocaleDateString()}</span>
              {locationLabel && (
                <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md ${isDark ? 'bg-blue-500/10 text-blue-300' : 'bg-blue-50 text-blue-700'}`}>
                  <FolderIcon className="w-3 h-3" /> {locationLabel}
                </span>
              )}
            </div>
          </div>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          {!isTrash ? (
            <>
              <button
                type="button"
                onClick={() => onToggleStar(file.id)}
                title="Star"
                className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                  file.starred
                    ? 'text-amber-400'
                    : isDark
                      ? 'text-[#7f8088] hover:text-white'
                      : 'text-[#6e727c] hover:text-[#111]'
                }`}
              >
                <Star className="w-4 h-4" fill={file.starred ? 'currentColor' : 'none'} />
              </button>
              {!isE2E && (
                <button
                  type="button"
                  onClick={() => onShare(file.id)}
                  title="Share"
                  className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                    isDark ? 'text-[#7f8088] hover:text-white' : 'text-[#6e727c] hover:text-[#111]'
                  }`}
                >
                  <Share2 className="w-4 h-4" />
                </button>
              )}
              {file.downloadUrl && (
                <a
                  href={file.downloadUrl}
                  download={file.name}
                  title="Download"
                  onClick={handleDownloadClick}
                  className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                    isDark ? 'text-[#7f8088] hover:text-white' : 'text-[#6e727c] hover:text-[#111]'
                  }`}
                >
                  <Download className="w-4 h-4" />
                </a>
              )}
              {hasMenu && <ThreeDotMenu />}
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onRestore(file.id)}
                className="px-2.5 py-1 rounded-lg text-[11.5px] font-medium bg-white/10 hover:bg-white/20 flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restore
              </button>
              <button
                type="button"
                onClick={() => {
                  if (window.confirm(`Permanently delete "${file.name}"? This cannot be undone.`)) onDeleteForever(file.id);
                }}
                className="px-2.5 py-1 rounded-lg text-[11.5px] font-medium text-rose-400 hover:bg-rose-500/10 cursor-pointer"
              >
                Delete
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <motion.div
      layout
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      data-file-name={file.name}
      data-testid={`file-card-${file.id}`}
      draggable={Boolean(dragFileIds?.length) && !isTrash}
      onDragStart={(event) => {
        if (!dragFileIds?.length || isTrash) return;
        event.dataTransfer?.setData('application/x-talecloud-file-ids', JSON.stringify(dragFileIds));
        if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
      }}
      className={`relative ${menuOpen ? 'z-50' : ''} rounded-2xl overflow-visible group transition-colors flex flex-col ${cardClass} ${dragFileIds?.length && !isTrash ? 'cursor-grab active:cursor-grabbing' : ''}`}
    >
      <button
        type="button"
        onClick={() => onPreview && onPreview(file)}
        className={`relative h-32 w-full flex items-center justify-center overflow-hidden cursor-pointer ${
          isDark ? 'bg-white/[0.03]' : 'bg-black/[0.03]'
        }`}
      >
        {file.previewUrl && file.category === 'images' ? (
          <img
            src={file.previewUrl}
            alt={file.name}
            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
          />
        ) : file.previewUrl && file.category === 'videos' ? (
          <div className="relative w-full h-full">
            <video
              src={file.previewUrl}
              muted
              playsInline
              preload="metadata"
              className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
            />
            <div className="absolute inset-0 flex items-center justify-center bg-black/25">
              <span className="w-9 h-9 rounded-full bg-black/60 text-white flex items-center justify-center backdrop-blur-xs">
                <Play className="w-4 h-4 fill-white ml-0.5" />
              </span>
            </div>
          </div>
        ) : (
          <div className="w-12 h-12 rounded-2xl bg-black/15 flex items-center justify-center">
            {getIcon()}
          </div>
        )}

        {file.tag && (
          <span className="absolute top-2.5 left-2.5 text-[10px] font-medium px-2 py-0.5 rounded-full bg-black/60 text-white backdrop-blur-sm">
            {file.tag}
          </span>
        )}
      </button>

      <div className="p-3.5 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[12.5px] font-semibold truncate">{file.name}</div>
          <div className={`text-[11px] mt-0.5 flex items-center gap-1.5 flex-wrap ${isDark ? 'text-[#7f8088]' : 'text-[#6e727c]'}`}>
            <span>{formatBytes(file.size)}</span>
            {locationLabel && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onOpenLocation?.();
                }}
                title={`Open ${locationLabel}`}
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md cursor-pointer truncate max-w-[140px] ${
                  isDark ? 'bg-blue-500/10 text-blue-300 hover:bg-blue-500/20' : 'bg-blue-50 text-blue-700 hover:bg-blue-100'
                }`}
              >
                <FolderIcon className="w-3 h-3 shrink-0" />
                <span className="truncate">{locationLabel}</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          {!isTrash ? (
            <>
              <button
                type="button"
                onClick={() => onToggleStar(file.id)}
                title="Star"
                className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                  file.starred
                    ? 'text-amber-400'
                    : isDark
                      ? 'text-[#7f8088] hover:text-white'
                      : 'text-[#6e727c] hover:text-[#111]'
                }`}
              >
                <Star className="w-3.5 h-3.5" fill={file.starred ? 'currentColor' : 'none'} />
              </button>
              {!isE2E && (
                <button
                  type="button"
                  onClick={() => onShare(file.id)}
                  title="Copy share details"
                  className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                    isDark ? 'text-[#7f8088] hover:text-white' : 'text-[#6e727c] hover:text-[#111]'
                  }`}
                >
                  <Share2 className="w-3.5 h-3.5" />
                </button>
              )}
              {file.downloadUrl && (
                <a
                  href={file.downloadUrl}
                  download={file.name}
                  title="Download"
                  onClick={handleDownloadClick}
                  className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                    isDark ? 'text-[#7f8088] hover:text-white' : 'text-[#6e727c] hover:text-[#111]'
                  }`}
                >
                  <Download className="w-3.5 h-3.5" />
                </a>
              )}
              {hasMenu && <ThreeDotMenu />}
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onRestore(file.id)}
                title="Restore"
                className="px-2 py-1 rounded-lg text-[10px] font-semibold text-emerald-400 hover:bg-emerald-500/10 inline-flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Restore
              </button>
              <button
                type="button"
                onClick={() => {
                  if (window.confirm(`Permanently delete "${file.name}"? This cannot be undone.`)) onDeleteForever(file.id);
                }}
                title="Delete permanently"
                className="px-2 py-1 rounded-lg text-[10px] font-semibold text-rose-400 hover:bg-rose-500/10 inline-flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                Delete
              </button>
            </>
          )}
        </div>
      </div>
    </motion.div>
  );
}
