import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, Folder as FolderIcon, FolderInput, Loader2, Palette, Pencil, X } from 'lucide-react';
import { FOLDER_COLORS } from '../data/mockData';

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

export function RenameFolderDialog({ open, folder, isDark, isPro, appConfig, onClose, onSubmit }) {
  const [name, setName] = useState('');
  const [color, setColor] = useState(FOLDER_COLORS[0].hex);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !folder) return;
    setName(folder.name || '');
    setColor(folder.color || FOLDER_COLORS[0].hex);
    setError('');
    setBusy(false);
  }, [open, folder]);

  if (!open || !folder) return null;

  const freeColorLimit = appConfig?.features?.freeColorLimit ?? 3;

  const submit = async (event) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Folder name cannot be empty.');
      return;
    }
    if (trimmed.length > 60) {
      setError('Folder name must be 60 characters or fewer.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const patch = {};
      if (trimmed !== folder.name) patch.name = trimmed;
      if (color && color !== folder.color) patch.color = color;
      if (!Object.keys(patch).length) {
        onClose?.();
        return;
      }
      await onSubmit(folder, patch);
      onClose?.();
    } catch (submissionError) {
      setError(submissionError?.message || 'Folder could not be updated.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Backdrop onClose={onClose}>
      <motion.form
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.2 }}
        onSubmit={submit}
        className={`${panelClass(isDark)} max-w-md`}
        data-testid="rename-folder-dialog"
      >
        <div className="flex items-start justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-full bg-blue-500/15 text-blue-400 flex items-center justify-center">
              <Pencil className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-[15.5px] font-bold">Rename folder</h3>
              <p className={`text-[11px] ${isDark ? 'text-white/50' : 'text-black/50'}`}>
                Renaming does not move or delete any file.
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="opacity-60 hover:opacity-100 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <label className={`block text-[11px] font-medium mb-1.5 ${isDark ? 'text-white/60' : 'text-black/55'}`} htmlFor="rename-folder-name">
          Folder name
        </label>
        <input
          id="rename-folder-name"
          autoFocus
          type="text"
          value={name}
          maxLength={60}
          onChange={(event) => setName(event.target.value)}
          className={`${fieldClass(isDark)} mb-4`}
          data-testid="rename-folder-input"
        />

        <div className={`text-[11px] font-medium mb-2 ${isDark ? 'text-white/60' : 'text-black/55'}`}>Folder colour</div>
        <div className="flex flex-wrap gap-2 mb-4">
          {FOLDER_COLORS.map((option, index) => {
            const locked = index >= freeColorLimit && !isPro;
            const selected = color === option.hex;
            return (
              <button
                key={option.id}
                type="button"
                disabled={locked}
                title={locked ? `${option.name} (Pro)` : option.name}
                aria-label={`Colour ${option.name}`}
                data-testid={`rename-color-${option.id}`}
                onClick={() => setColor(option.hex)}
                className={`w-8 h-8 rounded-full flex items-center justify-center transition-transform cursor-pointer ${
                  selected ? 'scale-110 ring-2 ring-blue-400 ring-offset-2 ring-offset-transparent' : ''
                } ${locked ? 'opacity-30 cursor-not-allowed' : ''}`}
                style={{ backgroundColor: option.hex }}
              >
                {selected && <Check className="w-3.5 h-3.5 text-white" />}
              </button>
            );
          })}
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
            className={`h-9 px-5 rounded-full text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${
              isDark ? 'bg-blue-500 text-white hover:bg-blue-400' : 'bg-[#2563eb] text-white hover:bg-[#1d4ed8]'
            }`}
            data-testid="rename-folder-submit"
          >
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Save changes
          </button>
        </div>
      </motion.form>
    </Backdrop>
  );
}

export function MoveFolderDialog({ open, folder, folders, isDark, onClose, onSubmit }) {
  const [targetId, setTargetId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !folder) return;
    setTargetId(folder.parentId || '');
    setError('');
    setBusy(false);
  }, [open, folder]);

  const forbidden = useMemo(() => {
    const set = new Set();
    if (!folder) return set;
    set.add(folder.id);
    // BFS over descendants: a folder can never move into its own subtree.
    const byParent = new Map();
    folders.forEach((item) => {
      const key = item.parentId || 'root';
      if (!byParent.has(key)) byParent.set(key, []);
      byParent.get(key).push(item);
    });
    const queue = [folder.id];
    while (queue.length) {
      const current = queue.shift();
      (byParent.get(current) || []).forEach((child) => {
        if (!set.has(child.id)) {
          set.add(child.id);
          queue.push(child.id);
        }
      });
    }
    return set;
  }, [folder, folders]);

  if (!open || !folder) return null;

  const depthOf = (item) => {
    let depth = 0;
    let current = item;
    const seen = new Set();
    while (current?.parentId && !seen.has(current.parentId)) {
      seen.add(current.parentId);
      current = folders.find((candidate) => candidate.id === current.parentId);
      depth += 1;
    }
    return depth;
  };

  const candidates = folders
    .filter((item) => !forbidden.has(item.id))
    .sort((a, b) => depthOf(a) - depthOf(b) || a.name.localeCompare(b.name));

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await onSubmit(folder, targetId || null);
      onClose?.();
    } catch (submissionError) {
      setError(submissionError?.message || 'Folder could not be moved.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Backdrop onClose={onClose}>
      <motion.form
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.2 }}
        onSubmit={submit}
        className={`${panelClass(isDark)} max-w-md`}
        data-testid="move-folder-dialog"
      >
        <div className="flex items-start justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-full bg-blue-500/15 text-blue-400 flex items-center justify-center">
              <FolderInput className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-[15.5px] font-bold">Move “{folder.name}”</h3>
              <p className={`text-[11px] ${isDark ? 'text-white/50' : 'text-black/50'}`}>
                Sub-folders of the destination are never shown.
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="opacity-60 hover:opacity-100 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-64 overflow-y-auto rounded-2xl border mb-4 divide-y divide-current/5"
             style={{ borderColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)' }}>
          <button
            type="button"
            onClick={() => setTargetId('')}
            className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left text-[12.5px] cursor-pointer ${
              targetId === '' ? 'bg-blue-500/15 font-semibold' : 'hover:bg-blue-500/8'
            }`}
            data-testid="move-target-root"
          >
            <FolderIcon className="w-4 h-4 opacity-60" /> Cloud (top level)
          </button>
          {candidates.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTargetId(item.id)}
              className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 text-left text-[12.5px] cursor-pointer ${
                targetId === item.id ? 'bg-blue-500/15 font-semibold' : 'hover:bg-blue-500/8'
              }`}
              data-testid={`move-target-${item.id}`}
            >
              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
              <span className="truncate" style={{ paddingLeft: `${depthOf(item) * 10}px` }}>{item.name}</span>
            </button>
          ))}
          {!candidates.length && (
            <div className={`px-3.5 py-6 text-center text-[12px] ${isDark ? 'text-white/45' : 'text-black/45'}`}>
              No other folder can receive this one.
            </div>
          )}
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
            disabled={busy || (targetId || null) === (folder.parentId || null)}
            className={`h-9 px-5 rounded-full text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
              isDark ? 'bg-blue-500 text-white hover:bg-blue-400' : 'bg-[#2563eb] text-white hover:bg-[#1d4ed8]'
            }`}
            data-testid="move-folder-submit"
          >
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Move folder
          </button>
        </div>
      </motion.form>
    </Backdrop>
  );
}

export function RecolorFolderDialog({ open, folder, isDark, isPro, appConfig, onClose, onSubmit }) {
  const [color, setColor] = useState(FOLDER_COLORS[0].hex);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !folder) return;
    setColor(folder.color || FOLDER_COLORS[0].hex);
    setError('');
    setBusy(false);
  }, [open, folder]);

  if (!open || !folder) return null;
  const freeColorLimit = appConfig?.features?.freeColorLimit ?? 3;

  const pick = async (hex) => {
    setColor(hex);
    setBusy(true);
    setError('');
    try {
      await onSubmit(folder, { color: hex });
      onClose?.();
    } catch (submissionError) {
      setError(submissionError?.message || 'Colour could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Backdrop onClose={onClose}>
      <motion.div
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        className={`${panelClass(isDark)} max-w-sm`}
        data-testid="recolor-folder-dialog"
      >
        <div className="flex items-start justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-full bg-blue-500/15 text-blue-400 flex items-center justify-center">
              <Palette className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-[15.5px] font-bold">Folder colour</h3>
              <p className={`text-[11px] ${isDark ? 'text-white/50' : 'text-black/50'}`}>{folder.name}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="opacity-60 hover:opacity-100 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="grid grid-cols-5 gap-3">
          {FOLDER_COLORS.map((option, index) => {
            const locked = index >= freeColorLimit && !isPro;
            const selected = color === option.hex;
            return (
              <button
                key={option.id}
                type="button"
                disabled={locked || busy}
                title={locked ? `${option.name} (Pro)` : option.name}
                aria-label={`Colour ${option.name}`}
                onClick={() => pick(option.hex)}
                className={`aspect-square rounded-full flex items-center justify-center cursor-pointer ${
                  selected ? 'ring-2 ring-blue-400 ring-offset-2 ring-offset-transparent' : ''
                } ${locked ? 'opacity-30 cursor-not-allowed' : ''}`}
                style={{ backgroundColor: option.hex }}
              >
                {selected && <Check className="w-4 h-4 text-white" />}
              </button>
            );
          })}
        </div>
        {error && (
          <div className="mt-4 rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-[11.5px] text-rose-400" role="alert">
            {error}
          </div>
        )}
      </motion.div>
    </Backdrop>
  );
}
