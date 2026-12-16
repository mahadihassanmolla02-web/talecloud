import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Clock, LayoutGrid, List, Share2, Trash2, CheckSquare, Square, Loader2, Download, RotateCcw } from 'lucide-react';
import { FileCard } from '../FileCards';

function LibraryCollectionView({
  title,
  subtitle,
  emptyTitle,
  emptyDesc,
  emptyIcon: EmptyIcon,
  showBrowseButton = true,
  isTrash = false,
  files,
  isDark,
  interfaceStyle,
  onNavigate,
  onPreviewFile,
  onToggleStar,
  onShareFile,
  onTrashFile,
  onRestoreFile,
  onDeleteForever,
  onBulkDownload,
  onDetails,
  onRename,
  onMove,
}) {
  const [viewMode, setViewMode] = useState('grid');
  const [selectedIds, setSelectedIds] = useState([]);
  const [deleting, setDeleting] = useState(false);

  React.useEffect(() => {
    const available = new Set(files.map((file) => file.id));
    setSelectedIds((current) => current.filter((id) => available.has(id)));
  }, [files]);

  const allSelected = files.length > 0 && selectedIds.length === files.length;
  const toggleSelected = (id) => setSelectedIds((current) => current.includes(id) ? current.filter((x) => x !== id) : [...current, id]);
  const deleteSelected = async () => {
    if (!selectedIds.length || deleting) return;
    const count = selectedIds.length;
    if (!window.confirm(`Permanently delete ${count} selected file(s)? This cannot be undone. Telegram copies and TaleCloud records will be deleted when Telegram confirms.`)) return;
    setDeleting(true);
    const results = await Promise.allSettled(selectedIds.map((id) => onDeleteForever(id)));
    const successCount = results.filter((r) => r.status === 'fulfilled' && r.value === true).length;
    setSelectedIds((current) => current.filter((id) => !results.some((r, i) => selectedIds[i] === id && r.status === 'fulfilled' && r.value === true)));
    setDeleting(false);
    if (successCount < count) window.alert(`${successCount} deleted. ${count - successCount} could not be deleted; check the error message and try again.`);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28 }}
      className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 xl:px-8 py-8"
    >
      <div className="flex items-start justify-between gap-4 mb-10">
        <div>
          <h1 className="text-[32px] font-bold tracking-[-0.03em] leading-tight">{title}</h1>
          <p className={`text-[12.5px] mt-1 ${isDark ? 'text-[#7c7d86]' : 'text-[#6e727c]'}`}>
            {files.length} {files.length === 1 ? 'file' : 'files'} · {subtitle}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setViewMode((m) => (m === 'grid' ? 'list' : 'grid'))}
          title="Toggle Grid / List"
          className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
            isDark
              ? 'bg-[#1a1a1d] hover:bg-[#232328] border border-white/[0.06]'
              : 'bg-white hover:bg-[#f2f3f5] border border-black/[0.06]'
          }`}
        >
          {viewMode === 'grid' ? <LayoutGrid className="w-4 h-4" /> : <List className="w-4 h-4" />}
        </button>
      </div>

      {isTrash && files.length > 0 && (
        <div className={`flex flex-wrap items-center justify-between gap-3 rounded-xl p-3 mb-4 ${isDark ? 'bg-[#19191d] border border-white/[0.06]' : 'bg-white border border-black/[0.06]'}`}>
          <div className="flex items-center gap-3 text-[12px]">
            <button type="button" onClick={() => setSelectedIds(allSelected ? [] : files.map((f) => f.id))} className="inline-flex items-center gap-2 font-medium">
              {allSelected ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4" />}
              {allSelected ? 'Deselect All' : 'Select All'}
            </button>
            <span className={isDark ? 'text-[#85858f]' : 'text-[#777]'}>{selectedIds.length} selected</span>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" disabled={!selectedIds.length || deleting} onClick={() => onBulkDownload?.(selectedIds)} className="h-8 px-3 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 border disabled:opacity-40">
              <Download className="w-3.5 h-3.5" /> Download
            </button>
            <button type="button" disabled={!selectedIds.length || deleting} onClick={async () => { if (!window.confirm(`Restore ${selectedIds.length} selected file(s)?`)) return; setDeleting(true); const ids=[...selectedIds]; const results=await Promise.all(ids.map((id)=>onRestoreFile(id))); setSelectedIds((current)=>current.filter((id)=>!ids.includes(id) || !results[ids.indexOf(id)])); setDeleting(false); }} className="h-8 px-3 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 bg-emerald-600 text-white disabled:opacity-40">
              <RotateCcw className="w-3.5 h-3.5" /> Restore
            </button>
            <button type="button" disabled={!selectedIds.length || deleting} onClick={deleteSelected} className="h-8 w-8 rounded-full inline-flex items-center justify-center bg-red-600 text-white disabled:opacity-40" title="Permanently delete selected">
              {deleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      )}

      {files.length === 0 ? (
        <div className="py-16 text-center">
          <div
            className={`w-12 h-12 rounded-full mx-auto mb-4 flex items-center justify-center ${
              isDark ? 'bg-[#1a1a1d] text-[#a1a1aa]' : 'bg-black/[0.05] text-[#555]'
            }`}
          >
            <EmptyIcon className="w-5 h-5" />
          </div>
          <div className="text-[14.5px] font-semibold">{emptyTitle}</div>
          <p className={`text-[12px] mt-1.5 max-w-[260px] mx-auto leading-relaxed ${isDark ? 'text-[#6c6d75]' : 'text-[#878b96]'}`}>
            {emptyDesc}
          </p>
          {showBrowseButton && (
            <button
              type="button"
              onClick={() => onNavigate('files')}
              className={`mt-5 h-9 px-4 rounded-full text-[12.5px] font-semibold inline-flex items-center justify-center transition-all active:scale-[0.98] cursor-pointer ${
                isDark
                  ? 'bg-white text-[#111113] hover:bg-white/90'
                  : 'bg-[#141416] text-white hover:bg-[#27272b]'
              }`}
            >
              Browse files
            </button>
          )}
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3">
          {files.map((file) => (
            <div key={file.id} className="relative">
              {isTrash && <label className="absolute z-10 top-2 left-2 rounded-lg bg-black/70 text-white p-1.5 cursor-pointer" title="Select file"><input type="checkbox" className="sr-only" checked={selectedIds.includes(file.id)} onChange={() => toggleSelected(file.id)} /><span className="flex">{selectedIds.includes(file.id) ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4" />}</span></label>}
              <FileCard
              key={file.id}
              file={file}
              viewMode="grid"
              isDark={isDark}
              interfaceStyle={interfaceStyle}
              isTrash={isTrash}
              onPreview={onPreviewFile}
              onToggleStar={onToggleStar}
              onShare={onShareFile}
              onTrash={onTrashFile}
              onRestore={onRestoreFile}
              onDeleteForever={onDeleteForever}
              onDetails={onDetails}
              onRename={onRename}
              onMove={onMove}
              />
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-2">
          {files.map((file) => (
            <div key={file.id} className="relative">
              {isTrash && <label className="absolute z-10 top-3 left-3 rounded-lg bg-black/70 text-white p-1.5 cursor-pointer" title="Select file"><input type="checkbox" className="sr-only" checked={selectedIds.includes(file.id)} onChange={() => toggleSelected(file.id)} /><span className="flex">{selectedIds.includes(file.id) ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4" />}</span></label>}
              <FileCard
              key={file.id}
              file={file}
              viewMode="list"
              isDark={isDark}
              interfaceStyle={interfaceStyle}
              isTrash={isTrash}
              onPreview={onPreviewFile}
              onToggleStar={onToggleStar}
              onShare={onShareFile}
              onTrash={onTrashFile}
              onRestore={onRestoreFile}
              onDeleteForever={onDeleteForever}
              onDetails={onDetails}
              onRename={onRename}
              onMove={onMove}
              />
            </div>
          ))}
        </div>
      )}
    </motion.div>
  );
}

export function RecentView(props) {
  return (
    <LibraryCollectionView
      title="Recent"
      subtitle="Everything you've added, newest first."
      emptyTitle="Nothing recent"
      emptyDesc="Files you upload appear here."
      emptyIcon={Clock}
      {...props}
    />
  );
}

export function SharedView(props) {
  // Step 9: the Shared tab now reflects real share records fetched from the
  // server, not a local "shared" flag.
  const [shares, setShares] = React.useState([]);
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    let cancelled = false;
    fetch('/api/cloud/shares')
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled) setShares(Array.isArray(data?.shares) ? data.shares : []);
      })
      .catch(() => { if (!cancelled) setShares([]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const fileById = new Map((props.files || []).map((f) => [f.id, f]));
  const live = shares.filter((s) => s.live);

  const revoke = async (token) => {
    try {
      const res = await fetch(`/api/cloud/shares/${encodeURIComponent(token)}`, { method: 'DELETE' });
      if (!res.ok) throw new Error();
      setShares((prev) => prev.map((s) => (s.token === token ? { ...s, revoked: true, live: false } : s)));
    } catch {
      /* the button simply does nothing on failure; the list stays truthful */
    }
  };

  const isDark = props.isDark;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28 }}
      className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 xl:px-8 py-8"
      data-testid="shared-view"
    >
      <div className="mb-6">
        <h1 className="text-[32px] font-bold tracking-[-0.03em] leading-tight">Shared</h1>
        <p className={`text-[12.5px] mt-1 ${isDark ? 'text-[#7c7d86]' : 'text-[#6e727c]'}`}>
          {live.length} active link{live.length === 1 ? '' : 's'} · {shares.length} total
        </p>
      </div>

      {loading ? (
        <div className={`text-[12px] py-10 text-center ${isDark ? 'text-[#7c7d86]' : 'text-[#6e727c]'}`} data-testid="shared-loading">
          <Loader2 className="w-4 h-4 animate-spin inline" /> Loading links…
        </div>
      ) : shares.length === 0 ? (
        <div className="py-16 text-center" data-testid="shared-empty">
          <div className={`w-12 h-12 rounded-full mx-auto mb-4 flex items-center justify-center ${isDark ? 'bg-[#1a1a1d] text-[#a1a1aa]' : 'bg-black/[0.05] text-[#555]'}`}>
            <Share2 className="w-5 h-5" />
          </div>
          <div className="text-[14.5px] font-semibold">Nothing shared yet</div>
          <p className={`text-[12px] mt-1.5 max-w-[280px] mx-auto leading-relaxed ${isDark ? 'text-[#6c6d75]' : 'text-[#878b96]'}`}>
            Use "Share" on any file to create a link you can revoke at any time.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {shares.map((share) => {
            const file = fileById.get(share.fileId);
            const url = `${window.location.origin}${share.url}`;
            return (
              <div key={share.token} data-testid={`shared-row-${share.token}`}
                className={`rounded-xl border px-3 py-2.5 flex flex-wrap items-center gap-3 ${isDark ? 'border-white/[0.06] bg-[#141417]' : 'border-black/[0.06] bg-white'}`}>
                <div className="min-w-0 flex-1">
                  <div className="text-[12.5px] font-medium truncate">{file?.name || share.fileName || 'Deleted file'}</div>
                  <div className={`text-[10.5px] truncate ${isDark ? 'text-[#6c6d75]' : 'text-[#878b96]'}`}>{url}</div>
                </div>
                <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                  share.live ? 'bg-emerald-500/15 text-emerald-400' : isDark ? 'bg-white/10 text-[#9a9aa2]' : 'bg-black/5 text-[#6e727c]'
                }`}>
                  {share.live ? 'Active' : share.revoked ? 'Revoked' : 'Inactive'}
                </span>
                <span className={`text-[10px] ${isDark ? 'text-[#6c6d75]' : 'text-[#878b96]'}`}>
                  {share.downloadCount}{share.maxDownloads ? `/${share.maxDownloads}` : ''} downloads
                </span>
                {share.live && (
                  <button type="button" onClick={() => revoke(share.token)} data-testid={`shared-revoke-${share.token}`}
                    className="h-7 px-2.5 rounded-full text-[10.5px] font-medium text-rose-400 hover:bg-rose-500/10 cursor-pointer">
                    Revoke
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </motion.div>
  );
}

export function TrashView(props) {
  return (
    <LibraryCollectionView
      {...props}
      files={props.trashedFiles}
      title="Trash"
      subtitle="Restore files, or delete them for good."
      emptyTitle="Trash is empty"
      emptyDesc="Files you delete wait here until you remove them for good."
      emptyIcon={Trash2}
      showBrowseButton={false}
      isTrash
    />
  );
}
