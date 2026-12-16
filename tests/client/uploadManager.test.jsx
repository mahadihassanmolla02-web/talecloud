import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor, fireEvent } from '@testing-library/react';
import {
  CHUNK_SIZE,
  MAX_CHUNK_RETRIES,
  computeEta,
  formatEta,
  formatSpeed,
  chunkRange,
  uploadFileInChunks,
  useUploadManager,
  getResumeSession,
  rememberResumeSession,
  forgetResumeSession,
  UPLOAD_STATUS,
} from '../../src/lib/uploadManager';

// jsdom ships no crypto.subtle in some versions; make the checksum optional.
beforeEach(() => {
  if (!globalThis.crypto?.subtle) {
    Object.defineProperty(globalThis, 'crypto', {
      value: { ...(globalThis.crypto || {}), subtle: undefined, randomUUID: () => 'uuid-test' },
      configurable: true,
    });
  }
});

function makeFile(size, name = 'video.mp4') {
  return new File([new Uint8Array(size)], name, { type: 'video/mp4', lastModified: 1700000000000 });
}

/** A fake fetch that answers the chunk protocol and records every call. */
function fakeServer({ failChunkIndexes = {}, failTimes = 1, chunkSize = CHUNK_SIZE, received = [] } = {}) {
  const calls = [];
  const attempts = {};
  const state = { uploadId: 'up-test-123456', received: [...received] };
  const fetchImpl = vi.fn(async (url, options = {}) => {
    calls.push({ url, method: options.method || 'GET', headers: options.headers || {} });
    if (url === '/api/cloud/uploads' && options.method === 'POST') {
      const body = JSON.parse(options.body);
      const effectiveChunkSize = body.chunkSize || chunkSize;
      state.chunkSize = effectiveChunkSize;
      return json(201, {
        ok: true,
        uploadId: state.uploadId,
        chunkSize: effectiveChunkSize,
        totalChunks: Math.ceil(body.totalSize / effectiveChunkSize),
        receivedChunks: state.received,
      });
    }
    const chunkMatch = /^\/api\/cloud\/uploads\/([^/]+)\/chunks\/(\d+)$/.exec(url);
    if (chunkMatch) {
      const index = Number(chunkMatch[2]);
      attempts[index] = (attempts[index] || 0) + 1;
      if (failChunkIndexes[index] && attempts[index] <= failTimes) {
        return json(500, { error: 'temporary' });
      }
      state.received.push(index);
      return json(200, { ok: true, index, receivedChunks: [...state.received] });
    }
    const completeMatch = /^\/api\/cloud\/uploads\/([^/]+)\/complete$/.exec(url);
    if (completeMatch) {
      return json(200, { ok: true, files: [{ id: 'file-1', name: 'video.mp4' }], uploadedToTelegram: false });
    }
    return json(404, { error: 'not found' });
  });
  return { fetchImpl, calls, attempts, state };
}

function json(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

describe('upload helpers', () => {
  it('computes chunk ranges including a short final chunk', () => {
    expect(chunkRange(0, 8, 20)).toEqual({ start: 0, end: 8, length: 8 });
    expect(chunkRange(2, 8, 20)).toEqual({ start: 16, end: 20, length: 4 });
  });

  it('formats speed and ETA for the UI', () => {
    expect(formatSpeed(0)).toBe('—');
    expect(formatSpeed(1024)).toBe('1.0 KB/s');
    expect(formatSpeed(5 * 1024 * 1024)).toBe('5.0 MB/s');
    expect(formatEta(12)).toBe('12s');
    expect(formatEta(75)).toBe('1m 15s');
    expect(formatEta(3700)).toBe('1h 1m');
    expect(computeEta(1000, 100)).toBe(10);
    expect(computeEta(1000, 0)).toBeNull();
  });
});

describe('uploadFileInChunks', () => {
  it('splits a file into 8 MB chunks and completes with the server payload', async () => {
    const { fetchImpl, calls } = fakeServer();
    // 2 full 8 MB chunks + a short final chunk
    const file = makeFile(CHUNK_SIZE * 2 + 500);
    const progress = [];

    const result = await uploadFileInChunks({
      file,
      fetchImpl,
      onProgress: (p) => progress.push(p),
    });

    const chunkCalls = calls.filter((call) => call.url.includes('/chunks/'));
    expect(chunkCalls.length).toBe(3);
    expect(result.files[0].id).toBe('file-1');
    // Not 100: every byte is sent, but the server has not finished handing the
    // file to Telegram. Reporting 100 here made a stalled upload look complete.
    expect(progress.at(-1).percent).toBe(99);
    // resumability info cleared after success
    expect(getResumeSession(`${file.name}::${file.size}::${file.lastModified}::`)).toBeNull();
  });

  it('retries a failed chunk up to 3 times and then succeeds', async () => {
    const { fetchImpl, attempts } = fakeServer({ failChunkIndexes: { 1: true }, failTimes: 2 });
    const retries = [];
    await uploadFileInChunks({
      file: makeFile(CHUNK_SIZE * 2),
      fetchImpl,
      onRetry: (info) => retries.push(info),
      retryDelayMs: 0,
    });
    expect(attempts[1]).toBe(3); // 2 failures + 1 success
    expect(retries.length).toBe(2);
    expect(MAX_CHUNK_RETRIES).toBe(3);
  });

  it('finds a server-recovered session when lastModified was not available', () => {
    const file = makeFile(1024, 'recovered.bin');
    rememberResumeSession(
      `${file.name}::${file.size}::0::`,
      { uploadId: 'up-recovered-123', fileName: file.name, size: file.size }
    );
    expect(getResumeSession(`${file.name}::${file.size}::${file.lastModified}::`))
      .toMatchObject({ uploadId: 'up-recovered-123' });
    forgetResumeSession(`${file.name}::${file.size}::${file.lastModified}::`);
    expect(getResumeSession(`${file.name}::${file.size}::0::`)).toBeNull();
  });

  it('resumes from the chunks the server already holds', async () => {
    const { fetchImpl, calls } = fakeServer({ received: [0, 1] });
    const file = makeFile(CHUNK_SIZE * 3);
    rememberResumeSession(
      `${file.name}::${file.size}::${file.lastModified}::`,
      { uploadId: 'up-test-123456' }
    );
    await uploadFileInChunks({ file, fetchImpl });
    const sentIndexes = calls
      .filter((call) => call.url.includes('/chunks/'))
      .map((call) => Number(call.url.split('/').pop()));
    expect(sentIndexes).toEqual([2]); // 0 and 1 already on the server
  });

  it('fails fast when the server rejects a chunk as invalid', async () => {
    const fetchImpl = vi.fn(async (url) => {
      if (url === '/api/cloud/uploads') {
        return json(201, { ok: true, uploadId: 'up-1', chunkSize: CHUNK_SIZE, receivedChunks: [] });
      }
      return json(400, { error: 'Chunk 0 failed the SHA-256 checksum.' });
    });
    await expect(
      uploadFileInChunks({ file: makeFile(CHUNK_SIZE), fetchImpl })
    ).rejects.toThrow(/checksum/i);
  });
});

function ManagerHarness({ options, onReady }) {
  const manager = useUploadManager(options);
  onReady(manager);
  return (
    <div>
      <div data-testid="statuses">
        {manager.tasks.map((task) => `${task.name}:${task.status}:${task.percent}`).join('|')}
      </div>
      <div data-testid="speed">{manager.stats.bytesPerSecond}</div>
      <div data-testid="paused">{String(manager.stats.pausedCount)}</div>
    </div>
  );
}

describe('useUploadManager', () => {
  it('uses the latest vault token callback after the component rerenders', async () => {
    const { fetchImpl, calls } = fakeServer();
    const realFetch = globalThis.fetch;
    globalThis.fetch = fetchImpl;
    try {
      let manager;
      const firstOptions = {
        getExtraHeaders: () => ({ 'x-vault-token': 'old-token' }),
      };
      const { rerender } = render(
        <ManagerHarness options={firstOptions} onReady={(m) => { manager = m; }} />
      );
      rerender(
        <ManagerHarness
          options={{ getExtraHeaders: () => ({ 'x-vault-token': 'fresh-token' }) }}
          onReady={(m) => { manager = m; }}
        />
      );
      await act(async () => {
        manager.enqueue([{ file: makeFile(128, 'vault-token.txt') }], { target: 'vault' });
      });
      await waitFor(() => expect(manager.tasks[0].status).toBe(UPLOAD_STATUS.COMPLETED));
      const chunkCall = calls.find((call) => call.url.includes('/chunks/'));
      expect(chunkCall.headers['x-vault-token']).toBe('fresh-token');
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('does not start the next file until the first file finishes server delivery', async () => {
    let releaseFirstDelivery;
    const firstDeliveryGate = new Promise((resolve) => { releaseFirstDelivery = resolve; });
    const events = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url, options = {}) => {
      if (url === '/api/cloud/uploads' && options.method === 'POST') {
        const body = JSON.parse(options.body);
        events.push(`server-upload-start:${body.fileName}`);
        const uploadId = body.fileName === 'first.mp4' ? 'up-first' : 'up-second';
        return json(201, { ok: true, uploadId, chunkSize: CHUNK_SIZE, receivedChunks: [] });
      }
      if (url.includes('/chunks/')) return json(200, { ok: true });
      if (url.endsWith('/complete')) {
        const isFirst = url.includes('up-first');
        if (isFirst) {
          events.push('telegram-delivery-start:first.mp4');
          await firstDeliveryGate;
          events.push('telegram-delivery-finished:first.mp4');
        } else {
          events.push('telegram-delivery-finished:second.mp4');
        }
        return json(200, { ok: true, files: [{ id: isFirst ? 'file-1' : 'file-2' }] });
      }
      return json(404, { error: 'not found' });
    });

    try {
      let manager;
      render(<ManagerHarness options={{}} onReady={(m) => { manager = m; }} />);
      await act(async () => {
        manager.enqueue([{ file: makeFile(32, 'first.mp4') }, { file: makeFile(32, 'second.mp4') }]);
      });
      await waitFor(() => expect(events).toContain('telegram-delivery-start:first.mp4'));
      expect(events).not.toContain('server-upload-start:second.mp4');

      releaseFirstDelivery();
      await waitFor(() => expect(events).toContain('telegram-delivery-finished:second.mp4'));
      expect(events.indexOf('telegram-delivery-finished:first.mp4'))
        .toBeLessThan(events.indexOf('server-upload-start:second.mp4'));
      await waitFor(() => expect(manager.tasks.every((task) => task.status === UPLOAD_STATUS.COMPLETED)).toBe(true));
    } finally {
      releaseFirstDelivery?.();
      globalThis.fetch = realFetch;
    }
  });

  it('pauses and resumes from the last saved chunk', async () => {
    let resolveGate;
    const gate = new Promise((resolve) => { resolveGate = resolve; });
    const { fetchImpl } = fakeServer();
    const gatedFetch = vi.fn(async (url, options) => {
      if (url.includes('/chunks/0')) await gate; // hold the first chunk
      return fetchImpl(url, options);
    });
    const realFetch = globalThis.fetch;
    globalThis.fetch = gatedFetch;
    try {
      let manager;
      render(<ManagerHarness options={{}} onReady={(m) => { manager = m; }} />);
      const file = makeFile(CHUNK_SIZE * 2, 'gate.bin');
      await act(async () => {
        manager.enqueue([{ file }]);
      });
      await waitFor(() => expect(manager.tasks[0].status).toMatch(/Uploading|Preparing/));
      act(() => manager.pauseAll());
      await waitFor(() => expect(manager.tasks[0].status).toBe(UPLOAD_STATUS.PAUSED));
      resolveGate();
      await act(async () => { manager.resumeAll(); });
      await waitFor(() => expect(manager.tasks[0].status).toBe(UPLOAD_STATUS.COMPLETED), { timeout: 4000 });
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

describe('a dead session must stop the queue, not fail every file', () => {
  it('marks a 401 as fatal so the chunk is not retried', async () => {
    // Three identical retries against an expired cookie cannot succeed.
    const fetchImpl = async (url) => {
      const href = String(url);
      if (href.endsWith('/api/cloud/uploads') && !href.includes('/chunks/')) {
        return { ok: true, status: 201, json: async () => ({ ok: true, uploadId: 'u1', chunkSize: CHUNK_SIZE, totalChunks: 1, receivedChunks: [] }) };
      }
      return { ok: false, status: 401, json: async () => ({ error: 'Your cloud session is unavailable. Please sign in again.' }) };
    };
    await expect(uploadFileInChunks({ file: makeFile(100), fetchImpl, retryDelayMs: 0 }))
      .rejects.toMatchObject({ signedOut: true });
  });

  it('treats a 401 from the session request as signed out', async () => {
    const fetchImpl = async () => ({ ok: false, status: 401, json: async () => ({ error: 'Please sign in.' }) });
    await expect(uploadFileInChunks({ file: makeFile(100), fetchImpl, retryDelayMs: 0 }))
      .rejects.toMatchObject({ signedOut: true, fatal: true });
  });
});

describe('e2e passthrough (Step 21)', () => {
  it('carries e2e in the complete body and never resumes ciphertext', async () => {
    const { fetchImpl } = fakeServer();
    const file = makeFile(1024, 'secret.txt');
    const fp = `${file.name}::${file.size}::${file.lastModified}::`;

    await uploadFileInChunks({ file, fetchImpl, e2e: true, target: 'vault' });

    const completeCall = fetchImpl.mock.calls.find(([url]) => String(url).endsWith('/complete'));
    expect(completeCall).toBeTruthy();
    expect(JSON.parse(completeCall[1].body)).toEqual({ folderId: null, target: 'vault', e2e: true });

    // No resume entry was ever written: re-encrypting after a reload produces
    // different IVs, so a stored session could never finish cleanly.
    expect(getResumeSession(fp)).toBeNull();
  });

  it('omits the e2e field for ordinary uploads', async () => {
    const { fetchImpl } = fakeServer();
    const file = makeFile(1024, 'plain.txt');

    await uploadFileInChunks({ file, fetchImpl });

    const completeCall = fetchImpl.mock.calls.find(([url]) => String(url).endsWith('/complete'));
    expect(JSON.parse(completeCall[1].body)).toEqual({ folderId: null, target: 'cloud' });
    // Cleared on success exactly as before this update.
    expect(getResumeSession(`${file.name}::${file.size}::${file.lastModified}::`)).toBeNull();
  });

  it('enqueue stores the e2e flag on the task and the queue forwards it', async () => {
    const { fetchImpl } = fakeServer();
    const realFetch = globalThis.fetch;
    // The queue calls uploadFileInChunks without fetchImpl, so the fake must
    // sit on the global — same pattern as the ordering test above.
    globalThis.fetch = fetchImpl;
    try {
      let manager;
      function Harness() {
        manager = useUploadManager({ getExtraHeaders: () => ({}) });
        return null;
      }
      render(<Harness />);

      act(() => {
        manager.enqueue([{ file: makeFile(512, 'vault-item.bin'), e2e: true }], { target: 'vault' });
      });

      await waitFor(() => expect(manager.tasks.length).toBe(1));
      expect(manager.tasks[0].e2e).toBe(true);

      await waitFor(() => expect(manager.tasks[0].status).toBe(UPLOAD_STATUS.COMPLETED), { timeout: 5000 });
      const completeCall = fetchImpl.mock.calls.find(([url]) => String(url).endsWith('/complete'));
      expect(JSON.parse(completeCall[1].body).e2e).toBe(true);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});
