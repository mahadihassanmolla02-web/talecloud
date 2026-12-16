import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  CheckSquare,
  ChevronDown,
  Clock,
  Download,
  Folder,
  LayoutGrid,
  List,
  Loader2,
  RotateCcw,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { FileCard } from '../FileCards';

/**
 * Step 8 — Recycle Bin.
 *
 * Everything deleted lands here first. Nothing is removed from Telegram until
 * the user explicitly deletes it for good (or the retention sweep does, once the
 * window has passed). The bin always shows how many days are left.
 */

const formatDate = (ts) => {
  if (!ts) return 'Unknown';
  return new Date(Number(ts)).toLocaleDateString('en-US', {
    day: 'numeric', month: 'short', year: 'numeric',
  });
};

function ConfirmDialog({ open, title, body, confirmLabel, danger, busy, onCancel, onConfirm, isDark }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" role="dialog" aria-modal="true" data-testid="trash-confirm-dialog">
      <div className={`w-full max-w-[420px] rounded-2xl p-5 ${isDark ? 'bg-[#17171a] border border-white/[0.08] text-white' : 'bg-white border border-black/[0.08] text-[#111113]'}`}>
        <div className="flex items-start gap-3 mb-3">
          <div className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${danger ? 'bg-rose-500/15 text-rose-400' : 'bg-blue-500/15 text-blue-400'}`}>
            <AlertTriangle className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-[14px] font-semibold">{title}</h3>
            <p className={`text-[12px] mt-1 leading-relaxed ${isDark ? 'text-[#9a9aa2]' : 'text-[#5e636e]'}`}>{body}</p>
          </div>
        </div>
        <div className="flex justify-end gap-2 mt-5">
          <button type="button" onClick={onCancel} disabled={busy} data-testid="trash-confirm-cancel"
            className={`h-9 px-4 rounded-full text-[12px] font-medium cursor-pointer border ${isDark ? 'border-white/10 hover:bg-white/5' : 'border-black/10 hover:bg-black/[0.03]'}`}>
            Cancel
          </button>
          <button type="button" onClick={onConfirm} disabled={busy} data-testid="trash-confirm-ok"
            className={`h-9 px-4 rounded-full text-[12px] font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${danger ? 'bg-rose-500 hover:bg-rose-600' : 'bg-blue-500 hover:bg-blue-600'}`}>
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function TrashView({
  trashedFiles = [],
  folders = [],
  isDark,
  interfaceStyle,
  retentionDays = 30,
  onNavigate,
  onPreviewFile,
  onRestoreFile,
  onDeleteForever,
  onEmptyTrash,
  onPurgeSelected,
  onBulkDownload,
  onRefresh,
}) {
  const [viewMode, setViewMode] = useState('grid');
  const [selectedIds, setSelectedIds] = useState([]);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(null); // {kind:'empty'|'purge'|'single', ids?}

  const folderNameById = useMemo(
    () => new Map((folders || []).map((f) => [f.id, f.name])),
    [folders]
  );

  const items = useMemo(
    () => [...trashedFiles].sort((a, b) => Number(b.trashedAt || 0) - Number(a.trashedAt || 0)),
    [trashedFiles]
  );

  const allSelected = items.length > 0 && selectedIds.length === items.length;
  const toggleSelected = (id) =>
    setSelectedIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  React.useEffect(() => {
    const available = new Set(items.map((f) => f.id));
    setSelectedIds((cur) => cur.filter((id) => available.has(id)));
  }, [items]);

  const daysLeft = (file) => {
    const stamped = Number(file.trashedAt) || 0;
    if (!stamped) return retentionDays;
    const left = stamped + retentionDays * 86400000 - Date.now();
    return Math.max(0, Math.ceil(left / 86400000));
  };

  const expiredCount = items.filter((f) => daysLeft(f) <= 0).length;
  const soonCount = items.filter((f) => daysLeft(f) > 0 && daysLeft(f) <= 3).length;

  const runRestore = async (ids) => {
    setBusy(true);
    const results = await Promise.all(ids.map((id) => onRestoreFile(id)));
    const okCount = results.filter(Boolean).length;
    setSelectedIds((cur) => cur.filter((id) => {
      const idx = ids.indexOf(id);
      return idx < 0 || !results[idx];
    }));
    setBusy(false);
    return okCount;
  };

  const runPurge = async (ids) => {
    setBusy(true);
    let ok = 0;
    if (onPurgeSelected) {
      const res = await onPurgeSelected(ids);
      ok = res?.succeeded ?? 0;
    } else {
      const results = await Promise.all(ids.map((id) => onDeleteForever(id)));
      ok = results.filter(Boolean).length;
    }
    setSelectedIds([]);
    setBusy(false);
    return ok;
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28 }}
      className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 xl:px-8 py-8"
      data-testid="trash-view"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 mb-7">
        <div>
          <h1 className="text-[32px] font-bold tracking-[-0.03em] leading-tight">Recycle Bin</h1>
          <p className={`text-[12.5px] mt-1 ${isDark ? 'text-[#7c7d86]' : 'text-[#6e727c]'}`}>
            {items.length} {items.length === 1 ? 'item' : 'items'} · deleted files stay here for{' '}
            <strong className={isDark ? 'text-white' : 'text-[#111113]'}>{retentionDays} days</strong> before
            they are removed for good
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setViewMode((m) => (m === 'grid' ? 'list' : 'grid'))}
            title="Toggle Grid / List" data-testid="trash-view-toggle"
            className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer ${isDark ? 'bg-[#1a1a1d] hover:bg-[#232328] border border-white/[0.06]' : 'bg-white hover:bg-[#f2f3f5] border border-black/[0.06]'}`}>
            {viewMode === 'grid' ? <LayoutGrid className="w-4 h-4" /> : <List className="w-4 h-4" />}
          </button>
          {items.length > 0 && (
            <button type="button" data-testid="trash-empty-button"
              onClick={() => setConfirm({ kind: 'empty' })}
              className="h-9 px-4 rounded-full text-[12px] font-semibold text-white bg-rose-500 hover:bg-rose-600 inline-flex items-center gap-1.5 cursor-pointer">
              <Trash2 className="w-3.5 h-3.5" /> Empty bin
            </button>
          )}
        </div>
      </div>

      {/* Retention notice */}
      {items.length > 0 && (
        <div
          data-testid="trash-retention-banner"
          className={`mb-5 rounded-xl px-4 py-3 flex items-start gap-3 ${
            expiredCount > 0
              ? isDark ? 'bg-rose-500/10 border border-rose-500/25' : 'bg-rose-50 border border-rose-200'
              : isDark ? 'bg-[#141a2b] border border-white/[0.06]' : 'bg-[#f4f7ff] border border-blue-100'
          }`}
        >
          <Clock className={`w-4 h-4 shrink-0 mt-0.5 ${expiredCount > 0 ? 'text-rose-400' : isDark ? 'text-blue-300' : 'text-blue-600'}`} />
          <p className={`text-[11.5px] leading-relaxed ${expiredCount > 0 ? 'text-rose-400' : isDark ? 'text-[#9aa7c2]' : 'text-[#4b5670]'}`}>
            {expiredCount > 0
              ? `${expiredCount} item${expiredCount === 1 ? ' has' : 's have'} passed the ${retentionDays}-day window and will be removed automatically.`
              : soonCount > 0
                ? `${soonCount} item${soonCount === 1 ? '' : 's'} will be permanently removed within 3 days.`
                : `Nothing is removed until you delete it or the ${retentionDays}-day window passes.`}
          </p>
        </div>
      )}

      {/* Bulk bar */}
      {items.length > 0 && (
        <div className={`flex flex-wrap items-center justify-between gap-3 rounded-xl p-3 mb-4 ${isDark ? 'bg-[#19191d] border border-white/[0.06]' : 'bg-white border border-black/[0.06]'}`}>
          <div className="flex items-center gap-3 text-[12px]">
            <button type="button" data-testid="trash-select-all"
              onClick={() => setSelectedIds(allSelected ? [] : items.map((f) => f.id))}
              className="inline-flex items-center gap-2 font-medium cursor-pointer">
              {allSelected ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4" />}
              {allSelected ? 'Deselect all' : 'Select all'}
            </button>
            <span className={isDark ? 'text-[#85858f]' : 'text-[#777]'} data-testid="trash-selected-count">
              {selectedIds.length} selected
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button type="button" disabled={!selectedIds.length || busy} data-testid="trash-download"
              onClick={() => onBulkDownload?.(selectedIds)}
              className={`h-8 px-3 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 border disabled:opacity-40 cursor-pointer ${isDark ? 'border-white/10 hover:bg-white/5' : 'border-black/10 hover:bg-black/[0.03]'}`}>
              <Download className="w-3.5 h-3.5" /> Download
            </button>
            <button type="button" disabled={!selectedIds.length || busy} data-testid="trash-restore"
              onClick={() => runRestore([...selectedIds])}
              className="h-8 px-3 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 bg-emerald-600 text-white disabled:opacity-40 cursor-pointer">
              <RotateCcw className="w-3.5 h-3.5" /> Restore
            </button>
            <button type="button" disabled={!selectedIds.length || busy} data-testid="trash-delete-forever"
              onClick={() => setConfirm({ kind: 'purge', ids: [...selectedIds] })}
              className="h-8 px-3 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 bg-rose-500 text-white disabled:opacity-40 cursor-pointer">
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
              Delete forever
            </button>
          </div>
        </div>
      )}

      {/* Empty state */}
      {items.length === 0 ? (
        <div className="py-16 text-center" data-testid="trash-empty-state">
          <div className={`w-12 h-12 rounded-full mx-auto mb-4 flex items-center justify-center ${isDark ? 'bg-[#1a1a1d] text-[#a1a1aa]' : 'bg-black/[0.05] text-[#555]'}`}>
            <Trash2 className="w-5 h-5" />
          </div>
          <div className="text-[14.5px] font-semibold">Recycle bin is empty</div>
          <p className={`text-[12px] mt-1.5 max-w-[280px] mx-auto leading-relaxed ${isDark ? 'text-[#6c6d75]' : 'text-[#878b96]'}`}>
            Files you delete land here first, so a mistake is never final.
          </p>
          <button type="button" onClick={() => onNavigate?.('files')}
            className={`mt-5 h-9 px-4 rounded-full text-[12.5px] font-semibold cursor-pointer ${isDark ? 'bg-white text-[#111113] hover:bg-white/90' : 'bg-[#141416] text-white hover:bg-[#27272b]'}`}>
            Back to files
          </button>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3">
          {items.map((file) => {
            const left = daysLeft(file);
            return (
              <div key={file.id} className="relative" data-testid={`trash-item-${file.id}`}>
                <button type="button" onClick={() => toggleSelected(file.id)}
                  aria-label={selectedIds.includes(file.id) ? `Deselect ${file.name}` : `Select ${file.name}`}
                  data-testid={`trash-select-${file.id}`}
                  className={`absolute left-2 top-2 z-10 w-5 h-5 rounded-md flex items-center justify-center cursor-pointer border ${
                    selectedIds.includes(file.id)
                      ? 'bg-blue-500 border-blue-500 text-white'
                      : 'bg-black/45 border-white/50 text-transparent hover:text-white/60'
                  }`}>
                  <CheckSquare className="w-3 h-3" />
                </button>
                <FileCard
                  file={{ ...file, trashed: true }}
                  isDark={isDark}
                  interfaceStyle={interfaceStyle}
                  onPreview={onPreviewFile}
                  onRestore={onRestoreFile}
                  onDeleteForever={onDeleteForever}
                />
                <div className="mt-1.5 flex items-center justify-between gap-1 px-0.5">
                  <span
                    data-testid={`trash-days-${file.id}`}
                    className={`text-[10px] font-medium ${left <= 3 ? 'text-rose-400' : isDark ? 'text-[#6c6d75]' : 'text-[#878b96]'}`}>
                    {left <= 0 ? 'Expired' : `${left}d left`}
                  </span>
                  {file.folderId && (
                    <span className={`text-[10px] inline-flex items-center gap-0.5 truncate ${isDark ? 'text-[#5d6a85]' : 'text-[#9aa1ad]'}`}>
                      <Folder className="w-2.5 h-2.5" />
                      {folderNameById.get(file.folderId) || 'Folder'}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className={`rounded-xl overflow-hidden border ${isDark ? 'border-white/[0.06]' : 'border-black/[0.06]'}`}>
          {items.map((file) => {
            const left = daysLeft(file);
            return (
              <div key={file.id} data-testid={`trash-row-${file.id}`}
                className={`flex items-center gap-3 px-3 py-2.5 border-b last:border-b-0 ${isDark ? 'border-white/[0.05] hover:bg-white/[0.02]' : 'border-black/[0.05] hover:bg-black/[0.02]'}`}>
                <button type="button" onClick={() => toggleSelected(file.id)}
                  aria-label={selectedIds.includes(file.id) ? `Deselect ${file.name}` : `Select ${file.name}`}
                  className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 cursor-pointer border ${
                    selectedIds.includes(file.id) ? 'bg-blue-500 border-blue-500 text-white' : isDark ? 'border-white/25 text-transparent' : 'border-black/20 text-transparent'
                  }`}>
                  <CheckSquare className="w-3 h-3" />
                </button>
                <div className="min-w-0 flex-1">
                  <div className="text-[12.5px] font-medium truncate">{file.name}</div>
                  <div className={`text-[10.5px] ${isDark ? 'text-[#6c6d75]' : 'text-[#878b96]'}`}>
                    Deleted {formatDate(file.trashedAt)}
                    {file.folderId ? ` · ${folderNameById.get(file.folderId) || 'Folder'}` : ''}
                  </div>
                </div>
                <span className={`text-[10.5px] font-medium shrink-0 ${left <= 3 ? 'text-rose-400' : isDark ? 'text-[#6c6d75]' : 'text-[#878b96]'}`}>
                  {left <= 0 ? 'Expired' : `${left}d left`}
                </span>
                <button type="button" onClick={() => onRestoreFile(file.id)} aria-label={`Restore ${file.name}`}
                  className={`h-7 px-2.5 rounded-full text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer ${isDark ? 'bg-white/10 hover:bg-white/15' : 'bg-black/5 hover:bg-black/10'}`}>
                  <RotateCcw className="w-3 h-3" /> Restore
                </button>
                <button type="button" onClick={() => setConfirm({ kind: 'purge', ids: [file.id] })}
                  aria-label={`Delete ${file.name} forever`}
                  className="w-7 h-7 rounded-full inline-flex items-center justify-center text-rose-400 hover:bg-rose-500/10 cursor-pointer">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirm)}
        isDark={isDark}
        busy={busy}
        danger
        title={confirm?.kind === 'empty' ? 'Empty the recycle bin?' : 'Delete permanently?'}
        body={
          confirm?.kind === 'empty'
            ? `All ${items.length} item(s) will be removed permanently, including their Telegram copies where present. This cannot be undone.`
            : `${confirm?.ids?.length || 0} item(s) will be removed permanently, including their Telegram copies where present. This cannot be undone.`
        }
        confirmLabel={confirm?.kind === 'empty' ? `Empty bin` : 'Delete forever'}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          const action = confirm;
          setConfirm(null);
          if (action?.kind === 'empty') {
            setBusy(true);
            await onEmptyTrash?.();
            setSelectedIds([]);
            setBusy(false);
          } else if (action?.ids?.length) {
            await runPurge(action.ids);
          }
        }}
      />
    </motion.div>
  );
}
