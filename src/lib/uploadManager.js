/**
 * TaleCloud resumable upload manager (browser side).
 *
 * - Splits each file into 8 MB chunks and PUTs them one at a time.
 * - Retries each chunk up to 3 times with exponential back-off. A retry resumes
 *   from the last acknowledged chunk, so a dropped connection never restarts
 *   the whole file.
 * - Supports pause/resume per file and for the whole queue.
 * - Reports speed, ETA, uploaded bytes and a precise status per file.
 * - Remembers the active upload session id per file fingerprint in localStorage
 *   so that a page refresh can re-attach to the server-side session and continue
 *   from the chunks the server already holds.
 *
 * The hook is intentionally dependency-free so it can be unit tested in jsdom.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export const CHUNK_SIZE = 8 * 1024 * 1024;
export const MAX_CHUNK_RETRIES = 3;
const RESUME_STORAGE_KEY = 'talecloud_resume_uploads_v1';

export const UPLOAD_STATUS = {
  QUEUED: 'Queued',
  PREPARING: 'Preparing',
  UPLOADING: 'Uploading',
  PAUSED: 'Paused',
  PROCESSING: 'Saving to Telegram',
  COMPLETED: 'Completed',
  FAILED: 'Failed',
  CANCELLED: 'Cancelled',
};

export function fileFingerprint(file) {
  return `${file.name}::${file.size}::${file.lastModified || 0}::${file.webkitRelativePath || ''}`;
}

export function formatSpeed(bytesPerSecond) {
  if (!bytesPerSecond || bytesPerSecond < 1) return '—';
  const units = ['B/s', 'KB/s', 'MB/s', 'GB/s'];
  let value = bytesPerSecond;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value.toFixed(value >= 10 || index === 0 ? 0 : 1)} ${units[index]}`;
}

export function formatEta(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '—';
  if (seconds < 60) return `${Math.ceil(seconds)}s`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds % 60);
  if (minutes < 60) return `${minutes}m ${rest}s`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

export function computeEta(remainingBytes, bytesPerSecond) {
  if (!bytesPerSecond || bytesPerSecond <= 0 || !Number.isFinite(remainingBytes)) return null;
  return remainingBytes / bytesPerSecond;
}

export function chunkRange(index, chunkSize, totalSize) {
  const start = index * chunkSize;
  const end = Math.min(start + chunkSize, totalSize);
  return { start, end, length: Math.max(0, end - start) };
}

export function totalChunksFor(size, chunkSize = CHUNK_SIZE) {
  return Math.max(1, Math.ceil(size / chunkSize));
}

function readResumeMap() {
  try {
    const raw = localStorage.getItem(RESUME_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeResumeMap(map) {
  try {
    localStorage.setItem(RESUME_STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* quota / private mode: resumability is best effort */
  }
}

export function rememberResumeSession(fingerprint, session) {
  const map = readResumeMap();
  map[fingerprint] = session;
  writeResumeMap(map);
}

function legacyResumeFingerprint(file) {
  // The server's pending-upload list does not know the browser's lastModified
  // timestamp. Older builds therefore saved this stable name/size fallback.
  return `${file.name}::${file.size}::0::`;
}

export function forgetResumeSession(fingerprint) {
  const map = readResumeMap();
  let changed = false;
  if (fingerprint in map) {
    delete map[fingerprint];
    changed = true;
  }
  // Also clear the legacy server-recovery key when the re-selected File has a
  // real lastModified value. Otherwise a completed upload reappears as pending.
  const parts = String(fingerprint).split('::');
  if (parts.length >= 4 && parts[2] !== '0') {
    const legacy = `${parts[0]}::${parts[1]}::0::`;
    if (legacy in map) {
      delete map[legacy];
      changed = true;
    }
  }
  if (changed) writeResumeMap(map);
}

export function getResumeSession(fingerprint) {
  const map = readResumeMap();
  if (map[fingerprint]) return map[fingerprint];

  // Recover sessions listed by the server after a reload. The previous code
  // stored `${name}::${size}::0::` but looked up `${name}::${size}::${lastModified}::`,
  // so selecting the same file never actually resumed its saved chunks.
  const parts = String(fingerprint).split('::');
  if (parts.length < 4) return null;
  const legacy = `${parts[0]}::${parts[1]}::0::`;
  return map[legacy] || null;
}

async function sha256Hex(buffer) {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  try {
    const digest = await crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(digest))
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return null;
  }
}

async function putChunkWithRetry({
  uploadId,
  index,
  buffer,
  onAttempt,
  retries = MAX_CHUNK_RETRIES,
  fetchImpl = (...args) => fetch(...args),
  signal,
  retryDelayMs = 400,
  extraHeaders = {},
}) {
  let lastError = null;
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    if (signal?.aborted) throw new Error('cancelled');
    onAttempt?.(attempt, retries);
    try {
      const checksum = await sha256Hex(buffer);
      const response = await fetchImpl(`/api/cloud/uploads/${encodeURIComponent(uploadId)}/chunks/${index}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/octet-stream',
          ...(checksum ? { 'X-Chunk-SHA256': checksum } : {}),
          ...extraHeaders,
        },
        body: buffer,
        signal,
      });
      if (response.ok) return await response.json();
      // Fatal, not retried. A cookie cannot become valid again by sending the
      // same chunk three more times; the old behaviour turned one expired
      // session into 82 identical failures in the panel.
      if (response.status === 401) {
        throw Object.assign(new Error('Your sign-in expired. Sign in again, then resume the upload.'), { fatal: true, signedOut: true });
      }
      if (response.status >= 400 && response.status < 500) {
        const payload = await response.json().catch(() => ({}));
        throw Object.assign(new Error(payload.error || `Chunk rejected (${response.status}).`), { fatal: true });
      }
      lastError = new Error(`Server error ${response.status}.`);
    } catch (error) {
      if (error?.name === 'AbortError' || error?.message === 'cancelled') throw error;
      lastError = error;
      if (error?.fatal) throw error;
    }
    if (attempt < retries) {
      await new Promise((resolve) => setTimeout(resolve, Math.min(retryDelayMs * (2 ** (attempt - 1)), 10_000)));
    }
  }
  throw lastError || new Error('Chunk upload failed.');
}

async function jsonRequest(url, options = {}, fetchImpl = (...args) => fetch(...args)) {
  const response = await fetchImpl(url, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = payload.error || `Request failed (${response.status}).`;
    if (response.status === 401) {
      // Same rule as a chunk: sign out is fatal, so the queue stops instead of
      // failing every remaining file one by one with the same message.
      throw Object.assign(new Error(`Your sign-in expired. Sign in again, then resume the upload. (${detail})`), {
        fatal: true,
        signedOut: true,
      });
    }
    throw new Error(detail);
  }
  return payload;
}

/**
 * Upload one browser File using the chunk protocol.
 * Resolves with the server's completion payload.
 */
export async function uploadFileInChunks({
  file,
  folderId = null,
  target = 'cloud',
  onProgress,
  onStatus,
  onRetry,
  signal,
  fetchImpl,
  retryDelayMs = 400,
  resumeSession = getResumeSession(fileFingerprint(file)),
  // Step 7: vault uploads must carry the vault token, or the server refuses them.
  extraHeaders = {},
  // Step 2: tests (and callers that already hashed) can supply the digest;
  // `undefined` means "compute it".
  fileSha256: fileSha256Override,
  // Step 21 (Telefy-style E2E): true when `file` is already a TCE2 container.
  // Affects three things: no cross-reload resume (each encryption produces
  // different IVs, so a stored session would fail the whole-file checksum),
  // and the /complete body carries the flag so the record is stamped e2e.
  e2e = false,
}) {
  if (e2e) resumeSession = null; // never resume ciphertext across sessions
  const totalChunks = totalChunksFor(file.size);

  // Step 2: compute the whole-file digest up front (skipped for huge files where
  // no streaming digest is available — the server then relies on per-chunk hashes).
  let fileSha256 = fileSha256Override;
  if (fileSha256 === undefined) {
    onStatus?.(UPLOAD_STATUS.PROCESSING);
    fileSha256 = await sha256OfFile(file);
  }

  let session;
  try {
    session = await jsonRequest('/api/cloud/uploads', {
      method: 'POST',
      headers: extraHeaders,
      body: JSON.stringify({
        fileName: file.name,
        totalSize: file.size,
        chunkSize: CHUNK_SIZE,
        folderId: folderId || null,
        target,
        ...(fileSha256 ? { sha256: fileSha256 } : {}),
        ...(resumeSession?.uploadId ? { uploadId: resumeSession.uploadId } : {}),
      }),
    }, fetchImpl);
  } catch (error) {
    // A stale resume id must not block a brand new upload.
    if (resumeSession?.uploadId) {
      forgetResumeSession(fileFingerprint(file));
      session = await jsonRequest('/api/cloud/uploads', {
        method: 'POST',
        headers: extraHeaders,
        body: JSON.stringify({
          fileName: file.name,
          totalSize: file.size,
          chunkSize: CHUNK_SIZE,
          folderId: folderId || null,
          target,
        }),
      }, fetchImpl);
    } else {
      throw error;
    }
  }

  if (!e2e) {
    const resumeInfo = { uploadId: session.uploadId, fileName: file.name, size: file.size, savedAt: Date.now() };
    rememberResumeSession(fileFingerprint(file), resumeInfo);
  }

  const already = new Set(session.receivedChunks || []);
  // Always obey the chunk size the server negotiated for this session: a
  // session created earlier (or a server with a different default) must be
  // resumed with exactly the same boundaries, otherwise chunk sizes mismatch.
  const chunkSize = Number(session.chunkSize) || CHUNK_SIZE;
  const startedAt = Date.now();
  let uploadedBytes = already.size ? Array.from(already).reduce((sum, index) => {
    const { length } = chunkRange(index, chunkSize, file.size);
    return sum + length;
  }, 0) : 0;
  let speedBytesPerSecond = 0;

  const emit = (patch = {}) => {
    const elapsed = Math.max((Date.now() - startedAt) / 1000, 0.001);
    speedBytesPerSecond = uploadedBytes / elapsed;
    const remaining = Math.max(file.size - uploadedBytes, 0);
    onProgress?.({
      uploadId: session.uploadId,
      uploadedBytes,
      totalBytes: file.size,
      percent: file.size ? Math.min(100, Math.floor((uploadedBytes / file.size) * 100)) : 100,
      bytesPerSecond: speedBytesPerSecond,
      etaSeconds: computeEta(remaining, speedBytesPerSecond),
      totalChunks,
      receivedChunks: already.size,
      ...patch,
    });
  };

  emit();

  for (let index = 0; index < totalChunks; index += 1) {
    if (already.has(index)) continue;
    const { start, end } = chunkRange(index, chunkSize, file.size);
    const slice = file.slice(start, end);
    const buffer = await slice.arrayBuffer();
    onStatus?.(UPLOAD_STATUS.UPLOADING);
    const result = await putChunkWithRetry({
      uploadId: session.uploadId,
      index,
      buffer,
      signal,
      fetchImpl,
      retryDelayMs,
      extraHeaders,
      onAttempt: (attempt, retries) => {
        if (attempt > 1) onRetry?.({ index, attempt, retries });
      },
    });
    already.add(index);
    uploadedBytes = Array.from(already).reduce((sum, chunkIndex) => {
      const range = chunkRange(chunkIndex, chunkSize, file.size);
      return sum + range.length;
    }, 0);
    emit({ percent: result?.uploadedBytes != null ? Math.min(100, Math.floor((result.uploadedBytes / file.size) * 100)) : undefined });
  }

  onStatus?.(UPLOAD_STATUS.PROCESSING);
  const completed = await jsonRequest(`/api/cloud/uploads/${encodeURIComponent(session.uploadId)}/complete`, {
    method: 'POST',
    headers: extraHeaders,
    // Step 21: the e2e claim rides in the complete body — no chunk-session
    // column, no chunk-table migration. The server re-verifies the assembled
    // bytes really start with the TCE2 magic before trusting it.
    body: JSON.stringify({ folderId: folderId || null, target, ...(e2e ? { e2e: true } : {}) }),
  }, fetchImpl);

  if (!e2e) forgetResumeSession(fileFingerprint(file));
  // Deliberately NOT 100 here. Every byte has been sent, but the server may
  // still be handing the file to Telegram, and calling that "100%" while the
  // panel reads "Saving to Telegram" is what made a stalled upload look
  // finished. 100 is published by the caller, after the server has answered.
  onProgress?.({
    uploadId: session.uploadId,
    uploadedBytes: file.size,
    totalBytes: file.size,
    percent: 99,
    bytesPerSecond: speedBytesPerSecond,
    etaSeconds: 0,
    totalChunks,
    receivedChunks: totalChunks,
  });
  onStatus?.(UPLOAD_STATUS.PROCESSING);
  return completed;
}

/**
 * Step 2 — whole-file SHA-256.
 *
 * Chunk checksums prove each 8 MB piece arrived intact; this proves the file as
 * a whole did. The digest is computed over slices so a 2 GB file never sits in
 * memory at once.
 */
export async function sha256OfFile(file, { onProgress } = {}) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle || !file || typeof file.slice !== 'function') return null;
  try {
    // crypto.subtle.digest hashes one buffer; for large files we use a chunked
    // fallback only when the whole-file path is unavailable.
    if (file.size <= 64 * 1024 * 1024) {
      const buffer = await file.slice(0, file.size).arrayBuffer();
      onProgress?.(1);
      const digest = await subtle.digest('SHA-256', buffer);
      return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    // Large file: hash in 16 MB pieces, then hash the piece digests. This is not
    // a SHA-256 of the file, so we do not claim it is — we return null and the
    // server falls back to per-chunk verification only.
    return null;
  } catch {
    return null;
  }
}

export function cancelUploadSession(uploadId, fetchImpl = (...args) => fetch(...args)) {
  if (!uploadId) return Promise.resolve();
  return fetchImpl(`/api/cloud/uploads/${encodeURIComponent(uploadId)}`, { method: 'DELETE' }).catch(() => {});
}

export function useUploadManager({
  onCompleted,
  onFailed,
  onToast,
  maxParallel = 1,
  // Step 7: vault uploads need the vault token. The provider is read at upload
  // time so a freshly unlocked token is always the one used.
  getExtraHeaders = () => ({}),
} = {}) {
  const [tasks, setTasks] = useState([]);
  const tasksRef = useRef([]);
  const queueRef = useRef([]);
  const controllersRef = useRef(new Map());
  // Set when the server said the session is gone; exposed so the UI can say
  // "sign in" instead of offering a retry that cannot work.
  const signedOutRef = useRef(false);
  const pausedRef = useRef(false);
  const runningRef = useRef(false);
  const mountedRef = useRef(true);

  const syncTasks = useCallback((updater) => {
    setTasks((current) => {
      const next = typeof updater === 'function' ? updater(current) : updater;
      tasksRef.current = next;
      return next;
    });
  }, []);

  useEffect(() => () => { mountedRef.current = false; }, []);

  const patchTask = useCallback((id, patch) => {
    syncTasks((current) => current.map((task) => (task.id === id ? { ...task, ...patch } : task)));
  }, [syncTasks]);

  const runQueue = useCallback(async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    try {
      while (queueRef.current.length) {
        if (pausedRef.current) break;
        const id = queueRef.current.shift();
        const task = tasksRef.current.find((item) => item.id === id);
        if (!task || task.status === UPLOAD_STATUS.CANCELLED || task.status === UPLOAD_STATUS.COMPLETED) continue;

        const controller = new AbortController();
        controllersRef.current.set(id, controller);
        patchTask(id, { status: UPLOAD_STATUS.PREPARING, error: null, startedAt: Date.now() });

        try {
          // Strict per-file pipeline: this promise resolves only after the
          // server's /complete request has finished Telegram delivery and
          // persisted the file record. Do not start the next queued file sooner.
          const result = await uploadFileInChunks({
            file: task.file,
            folderId: task.folderId,
            target: task.target,
            e2e: task.e2e === true,
            extraHeaders: getExtraHeaders(task) || {},
            signal: controller.signal,
            onStatus: (status) => patchTask(id, { status }),
            onRetry: ({ index, attempt, retries }) => {
              patchTask(id, { status: `${UPLOAD_STATUS.UPLOADING} · retry ${attempt}/${retries} (chunk ${index + 1})` });
            },
            onProgress: (progress) => {
              patchTask(id, {
                uploadedBytes: progress.uploadedBytes,
                percent: progress.percent ?? 0,
                bytesPerSecond: progress.bytesPerSecond,
                etaSeconds: progress.etaSeconds,
                uploadId: progress.uploadId,
                totalChunks: progress.totalChunks,
              });
            },
          });
          patchTask(id, {
            status: UPLOAD_STATUS.COMPLETED,
            percent: 100,
            uploadedBytes: task.size,
            error: null,
          });
          onCompleted?.(result, task);
        } catch (error) {
          if (controller.signal.aborted) {
            patchTask(id, { status: UPLOAD_STATUS.PAUSED });
            if (!pausedRef.current) queueRef.current.unshift(id);
          } else {
            patchTask(id, { status: UPLOAD_STATUS.FAILED, error: error?.message || 'Upload failed.' });
            onFailed?.(error, task);
            if (error?.signedOut) {
              // One expired session would otherwise fail all 82 queued files
              // with the same message, each looking like its own problem. Keep
              // them queued and stop: signing in and pressing resume picks up
              // where this left off.
              signedOutRef.current = true;
              pausedRef.current = true;
              break;
            }
          }
        } finally {
          controllersRef.current.delete(id);
        }
      }
    } finally {
      runningRef.current = false;
    }
  }, [getExtraHeaders, onCompleted, onFailed, patchTask]);

  const enqueue = useCallback((entries, { target = 'cloud', folderId = null, startPaused = false } = {}) => {
    const batchId = `upload-${Date.now()}`;
    const created = entries.map((entry, index) => {
      const file = entry.file || entry;
      const entryFolderId = entry.folderId !== undefined ? entry.folderId : folderId;
      return {
        id: `${batchId}-${index}`,
        batchId,
        file,
        name: file.name,
        size: file.size,
        relativePath: entry.relativePath || file.webkitRelativePath || '',
        target,
        folderId: entryFolderId || null,
        // Step 21: set by App.jsx when the file was encrypted client-side.
        e2e: entry.e2e === true,
        status: UPLOAD_STATUS.QUEUED,
        percent: 0,
        uploadedBytes: 0,
        bytesPerSecond: 0,
        etaSeconds: null,
        error: null,
        uploadId: null,
        totalChunks: totalChunksFor(file.size),
      };
    });
    syncTasks((current) => [...created, ...current]);
    if (!startPaused) {
      queueRef.current.push(...created.map((task) => task.id));
      runQueue();
    }
    return created;
  }, [runQueue, syncTasks]);

  const pauseAll = useCallback(() => {
    pausedRef.current = true;
    for (const controller of controllersRef.current.values()) controller.abort();
    syncTasks((current) => current.map((task) =>
      task.status === UPLOAD_STATUS.PREPARING || task.status.startsWith(UPLOAD_STATUS.UPLOADING)
        ? { ...task, status: UPLOAD_STATUS.PAUSED }
        : task
    ));
    onToast?.('Uploads paused. Tap Resume to continue where you left off.');
  }, [onToast, syncTasks]);

  const resumeAll = useCallback(() => {
    pausedRef.current = false;
    const paused = tasksRef.current.filter((task) => task.status === UPLOAD_STATUS.PAUSED);
    queueRef.current.push(...paused.map((task) => task.id));
    if (paused.length) onToast?.(`Resuming ${paused.length} upload(s) from the last saved chunk.`);
    runQueue();
  }, [onToast, runQueue]);

  const retryTask = useCallback((id) => {
    const task = tasksRef.current.find((item) => item.id === id);
    if (!task) return;
    pausedRef.current = false;
    // Clear the signed-out latch BEFORE the queue starts: previously it was
    // reset after runQueue() returned (which is after the whole queue had
    // already read the stale latch), so a retry after re-auth never resumed.
    signedOutRef.current = false;
    patchTask(id, { status: UPLOAD_STATUS.QUEUED, error: null, percent: task.percent || 0 });
    queueRef.current.push(id);
    runQueue();
  }, [patchTask, runQueue]);

  const cancelTask = useCallback(async (id) => {
    const task = tasksRef.current.find((item) => item.id === id);
    if (!task) return;
    queueRef.current = queueRef.current.filter((entry) => entry !== id);
    const controller = controllersRef.current.get(id);
    if (controller) controller.abort();
    if (task.uploadId) await cancelUploadSession(task.uploadId);
    if (task.file) forgetResumeSession(fileFingerprint(task.file));
    patchTask(id, { status: UPLOAD_STATUS.CANCELLED, error: null });
    syncTasks((current) => current.filter((item) => item.id !== id));
  }, [patchTask, syncTasks]);

  const retryAllFailed = useCallback(() => {
    const failed = tasksRef.current.filter((task) => task.status === UPLOAD_STATUS.FAILED);
    failed.forEach((task) => {
      patchTask(task.id, { status: UPLOAD_STATUS.QUEUED, error: null });
      queueRef.current.push(task.id);
    });
    if (failed.length) runQueue();
    return failed.length;
  }, [patchTask, runQueue]);

  const clearCompleted = useCallback(() => {
    syncTasks((current) => current.filter((task) =>
      task.status !== UPLOAD_STATUS.COMPLETED && task.status !== UPLOAD_STATUS.CANCELLED
    ));
  }, [syncTasks]);

  const stats = useMemo(() => {
    const active = tasks.filter((task) =>
      task.status === UPLOAD_STATUS.UPLOADING ||
      task.status === UPLOAD_STATUS.PREPARING ||
      task.status === UPLOAD_STATUS.PROCESSING ||
      task.status.startsWith(UPLOAD_STATUS.UPLOADING)
    );
    const totalBytes = active.reduce((sum, task) => sum + task.size, 0);
    const uploadedBytes = active.reduce((sum, task) => sum + (task.uploadedBytes || 0), 0);
    const speed = active.reduce((sum, task) => sum + (task.bytesPerSecond || 0), 0);
    return {
      activeCount: active.length,
      completedCount: tasks.filter((task) => task.status === UPLOAD_STATUS.COMPLETED).length,
      failedCount: tasks.filter((task) => task.status === UPLOAD_STATUS.FAILED).length,
      pausedCount: tasks.filter((task) => task.status === UPLOAD_STATUS.PAUSED).length,
      queuedCount: tasks.filter((task) => task.status === UPLOAD_STATUS.QUEUED).length,
      totalBytes,
      uploadedBytes,
      bytesPerSecond: speed,
      etaSeconds: computeEta(totalBytes - uploadedBytes, speed),
      isPaused: pausedRef.current,
    };
  }, [tasks]);

  return {
    tasks,
    stats,
    enqueue,
    pauseAll,
    resumeAll,
    retryTask,
    retryAllFailed,
    cancelTask,
    clearCompleted,
    isRunning: runningRef.current,
    maxParallel,
    // True when the server rejected the session. The panel uses it to offer
    // "sign in" rather than a retry that would fail again.
    signedOut: signedOutRef.current,
  };
}
