import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  CloudUpload,
  File as FileIcon,
  Pause,
  Play,
  RotateCw,
  X,
} from 'lucide-react';
import { UPLOAD_STATUS, formatEta, formatSpeed } from '../lib/uploadManager';
import { formatBytes } from '../data/mockData';

const ACTIVE_STATUSES = new Set([
  UPLOAD_STATUS.PREPARING,
  UPLOAD_STATUS.UPLOADING,
  UPLOAD_STATUS.PROCESSING,
]);

function statusTone(status, isDark) {
  if (status === UPLOAD_STATUS.COMPLETED) return 'text-emerald-400';
  if (status === UPLOAD_STATUS.FAILED) return 'text-rose-400';
  if (status === UPLOAD_STATUS.PAUSED) return 'text-amber-400';
  if (status === UPLOAD_STATUS.CANCELLED) return isDark ? 'text-white/40' : 'text-black/40';
  return 'text-blue-400';
}

export function UploadPanel({
  tasks,
  stats,
  isDark,
  collapsed,
  onToggleCollapse,
  onPauseAll,
  onResumeAll,
  onRetryTask,
  onRetryAllFailed,
  onCancelTask,
  onClearCompleted,
  onClose,
}) {
  if (!tasks.length) return null;

  const hasFailures = stats.failedCount > 0;
  const isActive = stats.activeCount > 0;
  const isPaused = stats.pausedCount > 0 && !isActive;

  return (
    <AnimatePresence>
      <motion.aside
        initial={{ opacity: 0, y: 24, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 24, scale: 0.97 }}
        className={`fixed bottom-5 right-5 z-[60] w-[min(410px,calc(100vw-2.5rem))] overflow-hidden rounded-2xl border shadow-2xl backdrop-blur-2xl ${
          isDark
            ? 'bg-[#0b1220]/97 border-white/10 text-white shadow-black/50'
            : 'bg-white/97 border-black/10 text-[#0f172a] shadow-black/15'
        }`}
        data-testid="upload-panel"
      >
        <div className={`flex items-center justify-between px-4 py-3 border-b ${isDark ? 'border-white/[0.08]' : 'border-black/[0.07]'}`}>
          <div className="flex items-center gap-2.5 min-w-0">
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${
              hasFailures ? 'bg-rose-500/15 text-rose-400' : 'bg-blue-500/15 text-blue-400'
            }`}>
              {hasFailures ? <AlertTriangle className="w-4 h-4" /> : <CloudUpload className="w-4 h-4" />}
            </div>
            <div className="min-w-0">
              <div className="text-[13px] font-semibold">Uploads</div>
              <div className={`text-[10.5px] truncate ${isDark ? 'text-white/45' : 'text-black/45'}`} data-testid="upload-summary">
                {stats.completedCount}/{tasks.length} done
                {stats.failedCount ? ` · ${stats.failedCount} failed` : ''}
                {stats.pausedCount ? ` · ${stats.pausedCount} paused` : ''}
                {stats.queuedCount ? ` · ${stats.queuedCount} queued` : ''}
                {isActive ? ` · ${formatSpeed(stats.bytesPerSecond)} · ETA ${formatEta(stats.etaSeconds)}` : ''}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onToggleCollapse}
              title={collapsed ? 'Expand panel' : 'Collapse panel'}
              aria-label={collapsed ? 'Expand upload panel' : 'Collapse upload panel'}
              className={`w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer ${isDark ? 'hover:bg-white/10' : 'hover:bg-black/5'}`}
            >
              {collapsed ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Hide (uploads continue)"
              aria-label="Hide upload panel"
              className={`w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer ${isDark ? 'hover:bg-white/10' : 'hover:bg-black/5'}`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {!collapsed && (
          <>
            <div className="px-3 pt-2.5 flex flex-wrap items-center gap-1.5">
              {isActive ? (
                <button
                  type="button"
                  onClick={onPauseAll}
                  data-testid="upload-pause-all"
                  className={`h-7 px-2.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                    isDark ? 'bg-white/10 hover:bg-white/15' : 'bg-black/[0.06] hover:bg-black/10'
                  }`}
                >
                  <Pause className="w-3 h-3" /> Pause all
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onResumeAll}
                  disabled={!stats.pausedCount && !stats.queuedCount}
                  data-testid="upload-resume-all"
                  className="h-7 px-2.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer bg-blue-500 text-white disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Play className="w-3 h-3" /> Resume all
                </button>
              )}
              {hasFailures && (
                <button
                  type="button"
                  onClick={onRetryAllFailed}
                  data-testid="upload-retry-all"
                  className={`h-7 px-2.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                    isDark ? 'bg-white/10 hover:bg-white/15' : 'bg-black/[0.06] hover:bg-black/10'
                  }`}
                >
                  <RotateCw className="w-3 h-3" /> Retry failed ({stats.failedCount})
                </button>
              )}
              {stats.completedCount > 0 && (
                <button
                  type="button"
                  onClick={onClearCompleted}
                  className={`h-7 px-2.5 rounded-full text-[11px] font-medium cursor-pointer ${
                    isDark ? 'text-white/55 hover:text-white' : 'text-black/55 hover:text-black'
                  }`}
                >
                  Clear finished
                </button>
              )}
            </div>

            <div className="max-h-[320px] overflow-y-auto p-3 space-y-3" data-testid="upload-task-list">
              {tasks.map((task) => {
                const isRetrying = task.status.includes('retry');
                return (
                  <div key={task.id} className="space-y-1.5" data-testid={`upload-task-${task.name}`}>
                    <div className="flex items-center gap-2">
                      <div className={`w-8 h-8 shrink-0 rounded-lg flex items-center justify-center ${isDark ? 'bg-white/[0.07]' : 'bg-black/[0.05]'}`}>
                        <FileIcon className="w-4 h-4 opacity-70" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[11.5px] font-semibold" title={task.relativePath || task.name}>{task.name}</div>
                        <div className={`text-[10px] truncate ${task.status === UPLOAD_STATUS.FAILED ? 'text-rose-400' : isDark ? 'text-white/45' : 'text-black/45'}`}>
                          {task.status === UPLOAD_STATUS.FAILED
                            ? task.error
                            : `${formatBytes(task.uploadedBytes || 0)} / ${formatBytes(task.size)} · ${task.status}${
                                ACTIVE_STATUSES.has(task.status) || isRetrying
                                  ? ` · ${formatSpeed(task.bytesPerSecond)} · ETA ${formatEta(task.etaSeconds)}`
                                  : ''
                              }`}
                        </div>
                      </div>
                      <div className={`text-[11px] font-semibold tabular-nums shrink-0 ${statusTone(task.status, isDark)}`}>
                        {task.status === UPLOAD_STATUS.COMPLETED ? '✓' : task.status === UPLOAD_STATUS.FAILED ? '!' : `${task.percent || 0}%`}
                      </div>
                      {task.status === UPLOAD_STATUS.FAILED && (
                        <button
                          type="button"
                          onClick={() => onRetryTask(task.id)}
                          title="Retry this file"
                          aria-label={`Retry ${task.name}`}
                          className={`w-6 h-6 rounded-md flex items-center justify-center shrink-0 cursor-pointer ${isDark ? 'hover:bg-white/10 text-blue-400' : 'hover:bg-black/5 text-blue-600'}`}
                        >
                          <RotateCw className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {(task.status === UPLOAD_STATUS.QUEUED || task.status === UPLOAD_STATUS.PAUSED || task.status === UPLOAD_STATUS.FAILED) && (
                        <button
                          type="button"
                          onClick={() => onCancelTask(task.id)}
                          title="Remove from queue"
                          aria-label={`Remove ${task.name}`}
                          className={`w-6 h-6 rounded-md flex items-center justify-center shrink-0 cursor-pointer ${isDark ? 'hover:bg-white/10 text-white/60' : 'hover:bg-black/5 text-black/50'}`}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <div className={`h-1.5 rounded-full overflow-hidden ${isDark ? 'bg-white/10' : 'bg-black/10'}`}>
                      <motion.div
                        initial={false}
                        animate={{ width: `${task.status === UPLOAD_STATUS.COMPLETED ? 100 : task.percent || 0}%` }}
                        transition={{ duration: 0.2 }}
                        className={`h-full rounded-full ${
                          task.status === UPLOAD_STATUS.FAILED
                            ? 'bg-rose-500'
                            : task.status === UPLOAD_STATUS.PAUSED
                              ? 'bg-amber-400'
                              : task.status === UPLOAD_STATUS.COMPLETED
                                ? 'bg-emerald-500'
                                : 'bg-gradient-to-r from-blue-500 to-cyan-400'
                        }`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <p className={`px-3 pb-3 text-[9.5px] leading-relaxed ${isDark ? 'text-white/35' : 'text-black/40'}`}>
              Files are sent in 8 MB chunks with automatic retry. Pause and resume — or refresh the page — and the upload continues from the last saved chunk.
            </p>
          </>
        )}
      </motion.aside>
    </AnimatePresence>
  );
}

export default UploadPanel;
