import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Download,
  FileText,
  Folder as FolderIcon,
  FolderInput,
  Loader2,
  Pencil,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { formatBytes } from '../data/mockData';

function Backdrop({ children, onClose }) {
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) onClose?.();
        }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}

const panelClass = (isDark) =>
  `w-full rounded-3xl border shadow-2xl p-6 ${
    isDark ? 'bg-[#0d1524] border-white/10 text-white shadow-black/60' : 'bg-white border-black/10 text-[#0f172a]'
  }`;

const fieldClass = (isDark) =>
  `w-full h-11 px-4 rounded-2xl outline-none text-[13.5px] ${
    isDark
      ? 'bg-[#141d31] text-white placeholder:text-[#64748b] border border-white/[0.07] focus:border-blue-400/60'
      : 'bg-[#f4f6fb] text-[#0f172a] placeholder:text-[#8a93a5] border border-black/[0.06] focus:border-blue-500/60'
  }`;

export function RenameFileDialog({ open, file, isDark, onClose, onSubmit }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !file) return;
    setName(file.name || '');
    setError('');
    setBusy(false);
  }, [open, file]);

  if (!open || !file) return null;

  const submit = async (event) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('File name cannot be empty.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onSubmit(file, trimmed);
      onClose?.();
    } catch (submissionError) {
      setError(submissionError?.message || 'File could not be renamed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Backdrop onClose={onClose}>
      <motion.form
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        onSubmit={submit}
        className={`${panelClass(isDark)} max-w-md`}
        data-testid="rename-file-dialog"
      >
        <div className="flex items-start justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-full bg-blue-500/15 text-blue-400 flex items-center justify-center">
              <Pencil className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-[15.5px] font-bold">Rename file</h3>
              <p className={`text-[11px] ${isDark ? 'text-white/50' : 'text-black/50'}`}>
                The Telegram copy is untouched; only the display name changes.
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="opacity-60 hover:opacity-100 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <input
          autoFocus
          value={name}
          maxLength={200}
          onChange={(event) => setName(event.target.value)}
          className={`${fieldClass(isDark)} mb-3`}
          data-testid="rename-file-input"
          aria-label="File name"
        />

        {error && (
          <div className="mb-3 rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-[11.5px] text-rose-400" role="alert">
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-9 px-4 rounded-full text-[12.5px] font-medium opacity-75 hover:opacity-100 cursor-pointer">
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy || name.trim() === file.name}
            data-testid="rename-file-submit"
            className={`h-9 px-5 rounded-full text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
              isDark ? 'bg-blue-500 text-white hover:bg-blue-400' : 'bg-[#2563eb] text-white hover:bg-[#1d4ed8]'
            }`}
          >
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Save name
          </button>
        </div>
      </motion.form>
    </Backdrop>
  );
}

export function MoveFileDialog({ open, files, folders, isDark, onClose, onSubmit, title }) {
  const [targetId, setTargetId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setTargetId('');
    setError('');
    setBusy(false);
  }, [open]);

  const depthOf = useMemo(() => (item) => {
    let depth = 0;
    let current = item;
    const seen = new Set();
    while (current?.parentId && !seen.has(current.parentId)) {
      seen.add(current.parentId);
      current = folders.find((candidate) => candidate.id === current.parentId);
      depth += 1;
    }
    return depth;
  }, [folders]);

  const sorted = useMemo(
    () => [...folders].sort((a, b) => depthOf(a) - depthOf(b) || a.name.localeCompare(b.name)),
    [folders, depthOf]
  );

  if (!open) return null;
  const count = files?.length || 0;

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await onSubmit(targetId || null);
      onClose?.();
    } catch (submissionError) {
      setError(submissionError?.message || 'Files could not be moved.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Backdrop onClose={onClose}>
      <motion.form
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        onSubmit={submit}
        className={`${panelClass(isDark)} max-w-md`}
        data-testid="move-file-dialog"
      >
        <div className="flex items-start justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-full bg-blue-500/15 text-blue-400 flex items-center justify-center">
              <FolderInput className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-[15.5px] font-bold">{title || `Move ${count} file${count === 1 ? '' : 's'}`}</h3>
              <p className={`text-[11px] ${isDark ? 'text-white/50' : 'text-black/50'}`}>
                Only folders from your own cloud are listed.
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="opacity-60 hover:opacity-100 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div
          className="max-h-64 overflow-y-auto rounded-2xl border mb-4"
          style={{ borderColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)' }}
        >
          <button
            type="button"
            onClick={() => setTargetId('')}
            data-testid="move-file-target-root"
            className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left text-[12.5px] cursor-pointer ${
              targetId === '' ? 'bg-blue-500/15 font-semibold' : 'hover:bg-blue-500/10'
            }`}
          >
            <FolderIcon className="w-4 h-4 opacity-60" /> Cloud (top level)
          </button>
          {sorted.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTargetId(item.id)}
              data-testid={`move-file-target-${item.id}`}
              className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left text-[12.5px] cursor-pointer ${
                targetId === item.id ? 'bg-blue-500/15 font-semibold' : 'hover:bg-blue-500/10'
              }`}
            >
              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
              <span className="truncate" style={{ paddingLeft: `${depthOf(item) * 10}px` }}>{item.name}</span>
            </button>
          ))}
        </div>

        {error && (
          <div className="mb-3 rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-[11.5px] text-rose-400" role="alert">
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-9 px-4 rounded-full text-[12.5px] font-medium opacity-75 hover:opacity-100 cursor-pointer">
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            data-testid="move-file-submit"
            className={`h-9 px-5 rounded-full text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${
              isDark ? 'bg-blue-500 text-white hover:bg-blue-400' : 'bg-[#2563eb] text-white hover:bg-[#1d4ed8]'
            }`}
          >
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Move {count > 1 ? `${count} files` : 'file'}
          </button>
        </div>
      </motion.form>
    </Backdrop>
  );
}

export function FileDetailsDialog({ open, file, folders, isDark, onClose, onRename, onMove, onDownload, onTrash, onToggleStar }) {
  if (!open || !file) return null;

  const folderTrail = (() => {
    const trail = [];
    let current = folders.find((folder) => folder.id === file.folderId);
    const seen = new Set();
    while (current && !seen.has(current.id)) {
      seen.add(current.id);
      trail.unshift(current.name);
      current = folders.find((folder) => folder.id === current.parentId);
    }
    return trail.length ? ['Cloud', ...trail].join(' / ') : 'Cloud';
  })();

  const rows = [
    ['Name', file.name],
    ['Folder', folderTrail],
    ['Size', formatBytes(file.size)],
    ['Type', file.mime || 'unknown'],
    ['Category', file.category || 'other'],
    ['Uploaded', file.createdAt ? new Date(file.createdAt).toLocaleString() : '—'],
    ['Storage', file.storageMode === 'telegram' ? 'Telegram' : 'Server copy (local)'],
    ['Tag', file.tag || '—'],
    ['Starred', file.starred ? 'Yes' : 'No'],
    ['Telegram message', file.tgMessageId ? String(file.tgMessageId) : '—'],
  ];

  return (
    <Backdrop onClose={onClose}>
      <motion.div
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        className={`${panelClass(isDark)} max-w-lg`}
        data-testid="file-details-dialog"
      >
        <div className="flex items-start justify-between mb-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-full bg-blue-500/15 text-blue-400 flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h3 className="text-[15.5px] font-bold truncate">{file.name}</h3>
              <p className={`text-[11px] ${isDark ? 'text-white/50' : 'text-black/50'}`}>File details</p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="opacity-60 hover:opacity-100 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <dl className="rounded-2xl border divide-y overflow-hidden mb-4"
            style={{ borderColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)' }}>
          {rows.map(([label, value]) => (
            <div key={label} className="flex items-start justify-between gap-4 px-3.5 py-2">
              <dt className={`text-[11.5px] shrink-0 ${isDark ? 'text-white/50' : 'text-black/50'}`}>{label}</dt>
              <dd className="text-[12px] text-right break-all">{value}</dd>
            </div>
          ))}
        </dl>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => onRename?.(file)} className="h-8 px-3 rounded-full bg-blue-500 text-white text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer">
            <Pencil className="w-3.5 h-3.5" /> Rename
          </button>
          <button type="button" onClick={() => onMove?.(file)} className={`h-8 px-3 rounded-full text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer ${isDark ? 'bg-white/10 hover:bg-white/15' : 'bg-black/5 hover:bg-black/10'}`}>
            <FolderInput className="w-3.5 h-3.5" /> Move
          </button>
          {file.downloadUrl && (
            <a href={file.downloadUrl} download={file.name} onClick={() => onDownload?.(file)} className={`h-8 px-3 rounded-full text-[12px] font-medium inline-flex items-center gap-1.5 ${isDark ? 'bg-white/10 hover:bg-white/15' : 'bg-black/5 hover:bg-black/10'}`}>
              <Download className="w-3.5 h-3.5" /> Download
            </a>
          )}
          <button type="button" onClick={() => onToggleStar?.(file.id)} className={`h-8 px-3 rounded-full text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer ${isDark ? 'bg-white/10 hover:bg-white/15' : 'bg-black/5 hover:bg-black/10'}`}>
            <Star className={`w-3.5 h-3.5 ${file.starred ? 'text-amber-400' : ''}`} fill={file.starred ? 'currentColor' : 'none'} />
            {file.starred ? 'Unstar' : 'Star'}
          </button>
          <button type="button" onClick={() => { onTrash?.(file.id); onClose?.(); }} className="h-8 px-3 rounded-full text-rose-400 text-[12px] font-medium inline-flex items-center gap-1.5 hover:bg-rose-500/10 cursor-pointer ml-auto">
            <Trash2 className="w-3.5 h-3.5" /> Trash
          </button>
        </div>
      </motion.div>
    </Backdrop>
  );
}
