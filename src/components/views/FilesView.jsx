import React, { useMemo, useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  CalendarDays,
  ChevronDown,
  ChevronRight,
  CornerDownRight,
  Download,
  FolderInput,
  FolderPlus,
  Home,
  Plus,
  Search,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { FILE_TYPE_FILTERS } from '../../data/mockData';
import { FolderCard, FileCard } from '../FileCards';
import { FileToolbar } from '../FileToolbar';
import { buildFolderBreadcrumb, childFoldersOf, filesInFolder, folderPathLabel } from '../../lib/folderTree';

const DATE_FILTERS = {
  all: 'Any date',
  today: 'Today',
  week: 'Last 7 days',
  month: 'Last 30 days',
  year: 'This year',
  custom: 'Custom range…',
};

/** Inclusive start/end (ms) for a named date bucket, or null when unbounded. */
function dateRangeFor(key, customFrom, customTo) {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const day = 24 * 60 * 60 * 1000;
  switch (key) {
    case 'today':
      return { from: startOfToday, to: startOfToday + day - 1 };
    case 'week':
      return { from: startOfToday - 6 * day, to: Infinity };
    case 'month':
      return { from: startOfToday - 29 * day, to: Infinity };
    case 'year':
      return { from: new Date(now.getFullYear(), 0, 1).getTime(), to: Infinity };
    case 'custom': {
      const from = customFrom ? new Date(`${customFrom}T00:00:00`).getTime() : null;
      const to = customTo ? new Date(`${customTo}T23:59:59.999`).getTime() : null;
      return { from, to };
    }
    default:
      return null;
  }
}

const SORT_LABELS = {
  newest: 'Newest first',
  oldest: 'Oldest first',
  name: 'Name A–Z',
  size: 'Largest first',
  type: 'File type',
};

const SIZE_FILTERS = {
  all: 'Any size',
  small: 'Under 1 MB',
  medium: '1–100 MB',
  large: 'Over 100 MB',
};

function fileSearchText(file, folders) {
  const folderPath = folderPathLabel(folders, file.folderId || null);
  const tags = Array.isArray(file.tags) ? file.tags.join(' ') : (file.tag || '');
  return [file.name, file.mime, file.category, file.id, file.extension, tags, folderPath]
    .filter((value) => value !== null && value !== undefined)
    .join(' ')
    .toLocaleLowerCase();
}

function folderSearchText(folder, folders) {
  return `${folder.name} ${folderPathLabel(folders, folder.parentId)}`.toLocaleLowerCase();
}

export function FilesView({
  files,
  folders,
  activeFolderId,
  onSelectFolder,
  isDark,
  interfaceStyle,
  isSyncing,
  onUploadClick,
  onUploadFolder,
  onNewFolder,
  onSync,
  onNavigate,
  onPreviewFile,
  onToggleStar,
  onShareFile,
  onTrashFile,
  onDeleteFolder,
  onBulkDownload,
  onRenameFolder,
  onRecolorFolder,
  onMoveFolder,
  onDropFilesIntoFolder,
  onDropExistingFilesIntoFolder,
  onRenameFile,
  onFileDetails,
  onMoveFiles,
  onBulkAction,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [sizeFilter, setSizeFilter] = useState('all');
  const [starredOnly, setStarredOnly] = useState(false);
  const [dateFilter, setDateFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [dateMenuOpen, setDateMenuOpen] = useState(false);
  const [sortBy, setSortBy] = useState('newest');
  const [viewMode, setViewMode] = useState(() => {
    try {
      return localStorage.getItem('talecloud_view_mode') || 'grid';
    } catch {
      return 'grid';
    }
  });
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [selectedFileIds, setSelectedFileIds] = useState([]);
  const [bulkDeleteConfirm, setBulkDeleteConfirm] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem('talecloud_view_mode', viewMode);
    } catch {
      /* ignore quota errors */
    }
  }, [viewMode]);

  useEffect(() => {
    setSelectedFileIds([]);
    setBulkDeleteConfirm(false);
  }, [activeFolderId]);

  const breadcrumb = buildFolderBreadcrumb(folders, activeFolderId);
  const activeFolder = breadcrumb[breadcrumb.length - 1] || null;
  const isSearching = searchQuery.trim().length > 0;
  const q = searchQuery.trim().toLowerCase();

  const currentFolders = useMemo(() => childFoldersOf(folders, activeFolderId), [folders, activeFolderId]);

  const fileCountsByFolder = useMemo(() => {
    const counts = new Map();
    files.forEach((file) => {
      const key = String(file.folderId || 'root');
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    return counts;
  }, [files]);

  const childFolderCountByFolder = useMemo(() => {
    const counts = new Map();
    folders.forEach((folder) => {
      const key = String(folder.parentId || 'root');
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    return counts;
  }, [folders]);

  /**
   * Global search: searches every file in the account (all nested folders) and
   * shows the location of each hit. Without a query the list is scoped to the
   * folder currently open.
   */
  const displayFiles = useMemo(() => {
    let list = isSearching ? [...files] : filesInFolder(files, activeFolderId);
    if (typeFilter !== 'all') list = list.filter((file) => file.category === typeFilter);
    if (starredOnly) list = list.filter((file) => Boolean(file.starred));
    if (sizeFilter !== 'all') {
      list = list.filter((file) => {
        const bytes = Math.max(0, Number(file.size) || 0);
        if (sizeFilter === 'small') return bytes < 1024 * 1024;
        if (sizeFilter === 'medium') return bytes >= 1024 * 1024 && bytes <= 100 * 1024 * 1024;
        if (sizeFilter === 'large') return bytes > 100 * 1024 * 1024;
        return true;
      });
    }
    const range = dateRangeFor(dateFilter, dateFrom, dateTo);
    if (range) {
      list = list.filter((file) => {
        const ts = Number(file.createdAt) || 0;
        if (range.from != null && ts < range.from) return false;
        if (range.to != null && Number.isFinite(range.to) && ts > range.to) return false;
        return true;
      });
    }
    if (isSearching) list = list.filter((file) => fileSearchText(file, folders).includes(q));
    if (sortBy === 'newest') list = [...list].sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
    if (sortBy === 'oldest') list = [...list].sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0));
    if (sortBy === 'name') list = [...list].sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    if (sortBy === 'size') list = [...list].sort((a, b) => (Number(b.size) || 0) - (Number(a.size) || 0));
    if (sortBy === 'type') list = [...list].sort((a, b) => String(a.category).localeCompare(String(b.category)) || a.name.localeCompare(b.name));
    return list;
  }, [files, folders, activeFolderId, isSearching, q, typeFilter, sizeFilter, starredOnly, dateFilter, dateFrom, dateTo, sortBy]);

  const matchedFolders = useMemo(() => {
    if (!isSearching) return [];
    return folders.filter((folder) => folderSearchText(folder, folders).includes(q));
  }, [folders, isSearching, q]);

  const toggleSelectAll = (checked) => {
    setSelectedFileIds(checked ? displayFiles.map((file) => file.id) : []);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28 }}
      className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 xl:px-8 py-8"
    >
      {/* Breadcrumb */}
      <div className="mb-4 flex items-center gap-2 flex-wrap" data-testid="files-breadcrumb">
        <div
          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11.5px] font-medium flex-wrap ${
            isDark
              ? 'bg-[#0f1728] border border-white/[0.07] text-[#93a4c3]'
              : 'bg-white border border-black/[0.06] text-[#5e636e]'
          }`}
        >
          <button type="button" onClick={() => onNavigate('home')} className="inline-flex items-center gap-1 hover:underline cursor-pointer">
            <Home className="w-3 h-3" />
            Home
          </button>
          <ChevronRight className="w-3 h-3 opacity-50" />
          <button
            type="button"
            onClick={() => onSelectFolder(null)}
            className={`cursor-pointer ${!activeFolder ? (isDark ? 'text-white' : 'text-[#111]') : 'hover:underline'}`}
          >
            Cloud
          </button>
          {breadcrumb.map((folder, index) => (
            <React.Fragment key={folder.id}>
              <ChevronRight className="w-3 h-3 opacity-50" />
              <button
                type="button"
                onClick={() => onSelectFolder(folder.id)}
                data-testid={`breadcrumb-${folder.id}`}
                className={`cursor-pointer max-w-[160px] truncate ${
                  index === breadcrumb.length - 1 ? (isDark ? 'text-white font-semibold' : 'text-[#111] font-semibold') : 'hover:underline'
                }`}
              >
                {folder.name}
              </button>
            </React.Fragment>
          ))}
        </div>

        {activeFolder && (
          <button
            type="button"
            onClick={() => onSelectFolder(activeFolder.parentId || null)}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-medium cursor-pointer ${
              isDark ? 'bg-[#0f1728] hover:bg-[#152340] border border-white/[0.07]' : 'bg-white hover:bg-[#f2f3f5] border border-black/[0.06]'
            }`}
            data-testid="breadcrumb-up"
          >
            ← Up
          </button>
        )}
      </div>

      {/* Header + toolbar */}
      <div className="flex flex-col gap-4 mb-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-[30px] font-bold tracking-[-0.03em] leading-tight truncate flex items-center gap-2.5">
              {activeFolder && (
                <span className="w-2.5 h-2.5 rounded-full inline-block shrink-0" style={{ backgroundColor: activeFolder.color }} />
              )}
              {activeFolder ? activeFolder.name : 'Cloud'}
            </h1>
            <p className={`text-[12.5px] mt-1 ${isDark ? 'text-[#7c7d86]' : 'text-[#6e727c]'}`}>
              {isSearching
                ? `${displayFiles.length} file(s) and ${matchedFolders.length} folder(s) match “${searchQuery.trim()}”`
                : 'Everything in your Telegram, one place. Up to 2 GB per file (4 GB with Premium).'}
            </p>
          </div>

          <FileToolbar
            isDark={isDark}
            viewMode={viewMode}
            onToggleView={() => setViewMode((mode) => (mode === 'grid' ? 'list' : 'grid'))}
            onRefresh={onSync}
            isRefreshing={isSyncing}
            onNewFolder={onNewFolder}
            onUploadFolder={onUploadFolder}
            onUploadFile={onUploadClick}
          />
        </div>
      </div>

      {/* Search */}
      <div
        className={`h-10 px-4 rounded-2xl flex items-center gap-2.5 mb-6 ${
          isDark ? 'bg-[#0f1728] border border-white/[0.07]' : 'bg-white border border-black/[0.06] shadow-xs'
        }`}
      >
        <Search className={`w-4 h-4 ${isDark ? 'text-[#6c6d75]' : 'text-[#878b96]'}`} />
        <input
          type="text"
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          placeholder="Search every file and folder in your cloud"
          data-testid="files-search-input"
          className="w-full bg-transparent outline-none text-[13px] placeholder:text-[#6c6d75]"
        />
        {isSearching && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            aria-label="Clear search"
            className="opacity-60 hover:opacity-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Folder results (search) */}
      {isSearching && matchedFolders.length > 0 && (
        <section className="mb-7" data-testid="search-folder-results">
          <div className="flex items-baseline gap-2 mb-3">
            <h2 className="text-[14px] font-bold">Folders</h2>
            <span className={`text-[12px] ${isDark ? 'text-[#6c6d75]' : 'text-[#878b96]'}`}>{matchedFolders.length}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {matchedFolders.map((folder) => (
              <button
                key={folder.id}
                type="button"
                onClick={() => onSelectFolder(folder.id)}
                data-testid={`search-folder-${folder.id}`}
                className={`h-9 px-3 rounded-full text-[12px] inline-flex items-center gap-2 cursor-pointer ${
                  isDark ? 'bg-[#0f1728] hover:bg-[#152340] border border-white/[0.07]' : 'bg-white hover:bg-[#f2f3f5] border border-black/[0.06]'
                }`}
              >
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: folder.color }} />
                <span className="font-medium">{folder.name}</span>
                <span className={`text-[10.5px] ${isDark ? 'text-white/40' : 'text-black/40'}`}>
                  {folderPathLabel(folders, folder.parentId)}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Sub-folders of the open folder */}
      {!isSearching && (
        <section className="mb-8" data-testid="files-folders-section">
          <div className="flex items-baseline gap-2 mb-3">
            <h2 className="text-[14.5px] font-bold">{activeFolder ? 'Sub-folders' : 'Folders'}</h2>
            <span className={`text-[12px] ${isDark ? 'text-[#6c6d75]' : 'text-[#878b96]'}`}>{currentFolders.length}</span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3">
            {currentFolders.map((folder) => (
              <FolderCard
                key={folder.id}
                folder={folder}
                fileCount={fileCountsByFolder.get(folder.id) || 0}
                childFolderCount={childFolderCountByFolder.get(folder.id) || 0}
                isDark={isDark}
                interfaceStyle={interfaceStyle}
                onClick={() => onSelectFolder(folder.id)}
                onDelete={() => onDeleteFolder?.(folder)}
                onRename={onRenameFolder}
                onRecolor={onRecolorFolder}
                onMove={onMoveFolder}
                onDropFiles={onDropFilesIntoFolder ? (fileList, target) => onDropFilesIntoFolder(fileList, target) : undefined}
                onDropFileIds={onDropExistingFilesIntoFolder ? (ids, target) => onDropExistingFilesIntoFolder(ids, target) : undefined}
              />
            ))}

            <button
              type="button"
              onClick={onNewFolder}
              className={`rounded-2xl p-4 min-h-[118px] border border-dashed text-left flex flex-col justify-between transition-colors cursor-pointer ${
                isDark
                  ? 'border-white/[0.12] hover:border-blue-400/50 hover:bg-blue-500/[0.04]'
                  : 'border-black/[0.14] hover:border-blue-500/50 hover:bg-blue-500/[0.03]'
              }`}
            >
              <span
                className={`w-7 h-7 rounded-full flex items-center justify-center ${
                  isDark ? 'bg-white/[0.07] text-[#a1a1aa]' : 'bg-black/[0.06] text-[#555]'
                }`}
              >
                <Plus className="w-4 h-4" />
              </span>
              <div className="mt-3">
                <div className="text-[12.5px] font-semibold">New folder</div>
                <div className={`text-[10.5px] mt-0.5 ${isDark ? 'text-[#6c6d75]' : 'text-[#878b96]'}`}>
                  {activeFolder ? `Inside ${activeFolder.name}` : 'A private Telegram group'}
                </div>
              </div>
            </button>
          </div>
        </section>
      )}

      {/* Files */}
      <section>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div className="flex items-baseline gap-2">
            <h2 className="text-[14.5px] font-bold">{isSearching ? 'Matching files' : 'Files'}</h2>
            <span className={`text-[12px] ${isDark ? 'text-[#6c6d75]' : 'text-[#878b96]'}`}>{displayFiles.length}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => toggleSelectAll(!(displayFiles.length > 0 && displayFiles.every((file) => selectedFileIds.includes(file.id))))}
              className={`h-7 px-2.5 rounded-full text-[11px] font-medium inline-flex items-center gap-1.5 border cursor-pointer ${
                isDark ? 'border-white/10 bg-white/[0.04] hover:bg-white/[0.08]' : 'border-black/10 bg-white hover:bg-[#f2f3f5]'
              }`}
            >
              {displayFiles.length > 0 && displayFiles.every((file) => selectedFileIds.includes(file.id)) ? 'Clear selection' : 'Select all'}
            </button>
            <button
              type="button"
              disabled={selectedFileIds.length === 0}
              onClick={() => onBulkDownload?.(selectedFileIds)}
              className={`h-7 px-2.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 border disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer ${
                isDark ? 'border-white/10 bg-white/[0.04]' : 'border-black/10 bg-white'
              }`}
            >
              <Download className="w-3.5 h-3.5" /> Download
            </button>
            <button
              type="button"
              disabled={selectedFileIds.length === 0}
              onClick={() => {
                const selected = displayFiles.filter((file) => selectedFileIds.includes(file.id));
                onMoveFiles?.(selected);
              }}
              title="Move selected files to another folder"
              data-testid="bulk-move"
              className={`h-7 px-2.5 rounded-full inline-flex items-center gap-1.5 text-[11px] font-semibold border disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer ${
                isDark ? 'border-white/10 bg-white/[0.04] hover:bg-white/[0.08]' : 'border-black/10 bg-white hover:bg-[#f2f3f5]'
              }`}
            >
              <FolderInput className="w-3.5 h-3.5" /> Move
            </button>
            <button
              type="button"
              disabled={selectedFileIds.length === 0}
              onClick={() => setBulkDeleteConfirm(true)}
              title="Move selected files to Trash"
              data-testid="bulk-trash"
              className="h-7 px-2.5 rounded-full bg-rose-500/90 hover:bg-rose-500 text-white inline-flex items-center gap-1.5 text-[11px] font-semibold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" /> Trash
            </button>
            {selectedFileIds.length > 0 && (
              <span className={`text-[11px] ${isDark ? 'text-white/50' : 'text-black/50'}`}>{selectedFileIds.length} selected</span>
            )}
          </div>
        </div>

        {bulkDeleteConfirm && (
          <div className={`mb-4 rounded-xl border p-3 flex flex-wrap items-center justify-between gap-3 ${isDark ? 'border-white/10 bg-rose-500/[0.07]' : 'border-rose-200 bg-rose-50'}`}>
            <span className="text-[12px]">Move {selectedFileIds.length} selected file(s) to Trash? They can be restored from Trash.</span>
            <div className="flex gap-2">
              <button type="button" onClick={() => setBulkDeleteConfirm(false)} className="h-8 px-3 rounded-full border text-[12px] cursor-pointer">Cancel</button>
              <button
                type="button"
                data-testid="bulk-trash-confirm"
                onClick={async () => {
                  const ids = [...selectedFileIds];
                  if (onBulkAction) await onBulkAction('trash', ids);
                  else await Promise.all(ids.map((id) => onTrashFile(id)));
                  setSelectedFileIds([]);
                  setBulkDeleteConfirm(false);
                }}
                className="h-8 px-3 rounded-full bg-rose-500 text-white text-[12px] font-semibold cursor-pointer"
              >
                Move to Trash
              </button>
            </div>
          </div>
        )}

        {/* Filters + sort */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div className="flex flex-wrap items-center gap-2">
            {FILE_TYPE_FILTERS.map((filter) => {
              const active = typeFilter === filter.id;
              return (
                <button
                  key={filter.id}
                  type="button"
                  onClick={() => setTypeFilter(filter.id)}
                  className={`h-8 px-3.5 rounded-full text-[12px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    active
                      ? isDark
                        ? 'bg-blue-500 text-white'
                        : 'bg-[#2563eb] text-white'
                      : isDark
                        ? 'bg-[#0f1728] hover:bg-[#152340] text-[#93a4c3] border border-white/[0.07]'
                        : 'bg-white hover:bg-[#f2f3f5] text-[#5e636e] border border-black/[0.06]'
                  }`}
                >
                  {filter.dot && <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: filter.dot }} />}
                  {filter.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
          <select
            aria-label="File size filter"
            data-testid="size-filter"
            value={sizeFilter}
            onChange={(event) => setSizeFilter(event.target.value)}
            className={`h-8 px-3 rounded-full text-[12px] font-medium border outline-none ${isDark ? 'bg-[#0f1728] border-white/[0.07] text-[#d1d1d6]' : 'bg-white border-black/[0.06] text-[#111113]'}`}
          >
            {Object.entries(SIZE_FILTERS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
          <label className={`h-8 px-3 rounded-full text-[12px] font-medium inline-flex items-center gap-1.5 border cursor-pointer ${starredOnly ? 'border-amber-400/50 bg-amber-500/15 text-amber-500' : isDark ? 'border-white/[0.07] bg-[#0f1728] text-[#d1d1d6]' : 'border-black/[0.06] bg-white text-[#111113]'}`}>
            <input type="checkbox" data-testid="starred-only-filter" checked={starredOnly} onChange={(event) => setStarredOnly(event.target.checked)} />
            Starred only
          </label>
          {/* Date filter (Step 5) */}
          <div className="relative">
            <button
              type="button"
              data-testid="date-filter-button"
              onClick={() => setDateMenuOpen((open) => !open)}
              className={`h-8 px-3.5 rounded-full text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                dateFilter === 'all'
                  ? isDark
                    ? 'bg-[#0f1728] border border-white/[0.07] text-[#d1d1d6]'
                    : 'bg-white border border-black/[0.06] text-[#111113]'
                  : isDark
                    ? 'bg-blue-500/20 border border-blue-400/40 text-blue-300'
                    : 'bg-blue-50 border border-blue-200 text-[#1d4ed8]'
              }`}
            >
              <CalendarDays className="w-3.5 h-3.5 opacity-70" />
              {dateFilter === 'custom' && dateFrom && dateTo ? `${dateFrom} → ${dateTo}` : DATE_FILTERS[dateFilter]}
              <ChevronDown className="w-3.5 h-3.5 opacity-60" />
            </button>
            {dateMenuOpen && (
              <div
                className={`absolute right-0 top-10 z-30 w-56 rounded-xl py-1 shadow-xl border ${
                  isDark ? 'bg-[#0d1524] border-white/[0.08] text-white' : 'bg-white border-black/[0.08] text-[#111113]'
                }`}
              >
                {Object.entries(DATE_FILTERS).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    data-testid={`date-filter-${key}`}
                    onClick={() => {
                      setDateFilter(key);
                      if (key !== 'custom') {
                        setDateFrom('');
                        setDateTo('');
                        setDateMenuOpen(false);
                      }
                    }}
                    className={`w-full px-3.5 py-2 text-left text-[12px] hover:bg-blue-500/10 cursor-pointer ${
                      dateFilter === key ? 'font-semibold text-blue-400' : ''
                    }`}
                  >
                    {label}
                  </button>
                ))}
                {dateFilter === 'custom' && (
                  <div
                    className={`px-3.5 pb-2.5 pt-1.5 space-y-1.5 border-t mt-1 ${
                      isDark ? 'border-white/[0.07]' : 'border-black/[0.06]'
                    }`}
                  >
                    <label className="block text-[10px] uppercase tracking-wide opacity-60">From</label>
                    <input
                      type="date"
                      data-testid="date-filter-from"
                      value={dateFrom}
                      max={dateTo || undefined}
                      onChange={(event) => setDateFrom(event.target.value)}
                      className={`w-full h-8 px-2 rounded-lg text-[12px] border outline-none focus:border-blue-400 ${
                        isDark ? 'bg-[#111a2e] border-white/[0.08] text-white' : 'bg-white border-black/[0.1] text-[#111113]'
                      }`}
                    />
                    <label className="block text-[10px] uppercase tracking-wide opacity-60">To</label>
                    <input
                      type="date"
                      data-testid="date-filter-to"
                      value={dateTo}
                      min={dateFrom || undefined}
                      onChange={(event) => setDateTo(event.target.value)}
                      className={`w-full h-8 px-2 rounded-lg text-[12px] border outline-none focus:border-blue-400 ${
                        isDark ? 'bg-[#111a2e] border-white/[0.08] text-white' : 'bg-white border-black/[0.1] text-[#111113]'
                      }`}
                    />
                    <div className="flex gap-2 pt-0.5">
                      <button
                        type="button"
                        data-testid="date-filter-apply"
                        onClick={() => setDateMenuOpen(false)}
                        className="flex-1 h-7 rounded-lg bg-blue-500 hover:bg-blue-600 text-white text-[11px] font-semibold cursor-pointer"
                      >
                        Apply
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDateFrom('');
                          setDateTo('');
                          setDateFilter('all');
                          setDateMenuOpen(false);
                        }}
                        className={`h-7 px-2.5 rounded-lg text-[11px] border cursor-pointer ${
                          isDark ? 'border-white/[0.1] text-[#c7d2fe]' : 'border-black/[0.1] text-[#334155]'
                        }`}
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => setSortMenuOpen((open) => !open)}
              className={`h-8 px-3.5 rounded-full text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                isDark ? 'bg-[#0f1728] border border-white/[0.07] text-[#d1d1d6]' : 'bg-white border border-black/[0.06] text-[#111113]'
              }`}
            >
              {SORT_LABELS[sortBy]}
              <ChevronDown className="w-3.5 h-3.5 opacity-60" />
            </button>
            {sortMenuOpen && (
              <div
                className={`absolute right-0 top-10 z-30 w-44 rounded-xl py-1 shadow-xl border ${
                  isDark ? 'bg-[#0d1524] border-white/[0.08] text-white' : 'bg-white border-black/[0.08] text-[#111113]'
                }`}
              >
                {Object.entries(SORT_LABELS).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setSortBy(key);
                      setSortMenuOpen(false);
                    }}
                    className={`w-full px-3.5 py-2 text-left text-[12px] hover:bg-blue-500/10 cursor-pointer ${sortBy === key ? 'font-semibold text-blue-400' : ''}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
          </div>
        </div>

        {/* Empty / grid / list */}
        {displayFiles.length === 0 ? (
          <div className="py-12 text-center" data-testid="files-empty-state">
            <div className={`w-12 h-12 rounded-full mx-auto mb-4 flex items-center justify-center ${isDark ? 'bg-[#0f1728] text-[#a1a1aa]' : 'bg-black/[0.05] text-[#555]'}`}>
              <UploadCloud className="w-5 h-5" />
            </div>
            <div className="text-[14.5px] font-semibold">{isSearching ? 'No matching files' : 'Nothing here yet'}</div>
            <p className={`text-[12px] mt-1.5 max-w-[300px] mx-auto leading-relaxed ${isDark ? 'text-[#6c6d75]' : 'text-[#878b96]'}`}>
              {isSearching
                ? 'Try another name, or clear the search to browse folders.'
                : 'Drop files anywhere on this page, upload a whole folder, or choose files from your device.'}
            </p>
            {!isSearching && (
              <div className="mt-5 flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={onUploadClick}
                  className={`h-9 px-4 rounded-full text-[12.5px] font-semibold inline-flex items-center gap-2 cursor-pointer ${
                    isDark ? 'bg-blue-500 text-white hover:bg-blue-400' : 'bg-[#2563eb] text-white hover:bg-[#1d4ed8]'
                  }`}
                >
                  <UploadCloud className="w-3.5 h-3.5" /> Upload files
                </button>
                <button
                  type="button"
                  onClick={onUploadFolder}
                  className={`h-9 px-4 rounded-full text-[12.5px] font-medium inline-flex items-center gap-2 cursor-pointer ${
                    isDark ? 'bg-[#0f1728] border border-white/10' : 'bg-white border border-black/10'
                  }`}
                >
                  <FolderPlus className="w-3.5 h-3.5" /> Upload folder
                </button>
              </div>
            )}
          </div>
        ) : viewMode === 'grid' ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3" data-testid="files-grid">
            {displayFiles.map((file) => (
              <div key={file.id} className="relative">
                <label className="absolute left-3 top-3 z-20 rounded-md bg-black/60 p-1.5 text-white cursor-pointer" title="Select file">
                  <input
                    type="checkbox"
                    checked={selectedFileIds.includes(file.id)}
                    onChange={(event) =>
                      setSelectedFileIds((prev) => (event.target.checked ? [...prev, file.id] : prev.filter((id) => id !== file.id)))
                    }
                  />
                </label>
                <FileCard
                  file={file}
                  viewMode="grid"
                  isDark={isDark}
                  interfaceStyle={interfaceStyle}
                  onPreview={onPreviewFile}
                  onToggleStar={onToggleStar}
                  onShare={onShareFile}
                  onTrash={onTrashFile}
                  locationLabel={isSearching ? folderPathLabel(folders, file.folderId) : ''}
                  onOpenLocation={isSearching ? () => onSelectFolder(file.folderId || null) : undefined}
                  onDetails={onFileDetails}
                  onRename={onRenameFile}
                  onMove={(target) => onMoveFiles?.([target])}
                  dragFileIds={selectedFileIds.includes(file.id) ? selectedFileIds : [file.id]}
                />
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-2" data-testid="files-list">
            {displayFiles.map((file) => (
              <div key={file.id} className="relative">
                <label className="absolute left-3 top-1/2 -translate-y-1/2 z-20 rounded-md cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedFileIds.includes(file.id)}
                    onChange={(event) =>
                      setSelectedFileIds((prev) => (event.target.checked ? [...prev, file.id] : prev.filter((id) => id !== file.id)))
                    }
                  />
                </label>
                <div className="pl-8">
                  <FileCard
                    file={file}
                    viewMode="list"
                    isDark={isDark}
                    interfaceStyle={interfaceStyle}
                    onPreview={onPreviewFile}
                    onToggleStar={onToggleStar}
                    onShare={onShareFile}
                    onTrash={onTrashFile}
                    locationLabel={isSearching ? folderPathLabel(folders, file.folderId) : ''}
                    onOpenLocation={isSearching ? () => onSelectFolder(file.folderId || null) : undefined}
                    dragFileIds={selectedFileIds.includes(file.id) ? selectedFileIds : [file.id]}
                  />
                </div>
              </div>
            ))}
          </div>
        )}

        {(isSearching || typeFilter !== 'all' || sizeFilter !== 'all' || starredOnly || dateFilter !== 'all') && (
          <div className={`mb-4 flex items-center justify-between gap-2 text-[11px] ${isDark ? 'text-white/45' : 'text-black/45'}`} data-testid="search-filter-summary">
            <span>{displayFiles.length} matching file(s) · Search includes file name, type, tags and folder path</span>
            <button type="button" onClick={() => { setSearchQuery(''); setTypeFilter('all'); setSizeFilter('all'); setStarredOnly(false); setDateFilter('all'); setDateFrom(''); setDateTo(''); setSortBy('newest'); }} className="underline underline-offset-2 hover:opacity-100" data-testid="clear-all-file-filters">Clear filters</button>
          </div>
        )}

        {isSearching && displayFiles.length > 0 && (
          <p className={`mt-4 text-[11px] flex items-center gap-1.5 ${isDark ? 'text-white/40' : 'text-black/40'}`}>
            <CornerDownRight className="w-3.5 h-3.5" /> Each result shows the folder it lives in. Click the location to open that folder.
          </p>
        )}
      </section>
    </motion.div>
  );
}
