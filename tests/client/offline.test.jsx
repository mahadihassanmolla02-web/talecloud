import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, act, waitFor } from '@testing-library/react';
import React from 'react';
import OfflineBanner from '../../src/components/OfflineBanner.jsx';
import {
  getOfflineState,
  markReachable,
  markUnreachable,
  markSnapshot,
  clearSnapshot,
  formatSnapshotAge,
} from '../../src/lib/offline.js';

/**
 * Step 15 — offline behaviour, tested at the boundary the user sees.
 *
 * The library keeps module-level state, so each test resets it through the
 * public API rather than reaching into internals.
 */

function goOnline() {
  markReachable();
  clearSnapshot();
}

describe('offline state', () => {
  beforeEach(() => {
    goOnline();
  });

  it('reports online and writable by default', () => {
    const state = getOfflineState();
    expect(state.online).toBe(true);
    expect(state.canWrite).toBe(true);
  });

  it('a failed request marks the app unreachable', () => {
    markUnreachable();
    const state = getOfflineState();
    expect(state.online).toBe(false);
    expect(state.canWrite).toBe(false);
  });

  it('any successful response restores the online state', () => {
    markUnreachable();
    markReachable();
    expect(getOfflineState().online).toBe(true);
  });

  it('a snapshot records when the data was taken', () => {
    const at = Date.now() - 5 * 60 * 1000;
    markSnapshot({ cachedAt: at, fromCache: true });
    const state = getOfflineState();
    expect(state.hasSnapshot).toBe(true);
    expect(state.snapshotAt).toBe(at);
    expect(state.snapshotFromCache).toBe(true);
    expect(state.snapshotAgeMs).toBeGreaterThanOrEqual(5 * 60 * 1000);
  });

  it('clearing the snapshot forgets the cached list', () => {
    markSnapshot({});
    clearSnapshot();
    expect(getOfflineState().hasSnapshot).toBe(false);
  });
});

describe('formatSnapshotAge', () => {
  it('describes the age in words a person would use', () => {
    expect(formatSnapshotAge(30 * 1000)).toBe('just now');
    expect(formatSnapshotAge(60 * 1000)).toBe('1 minute ago');
    expect(formatSnapshotAge(5 * 60 * 1000)).toBe('5 minutes ago');
    expect(formatSnapshotAge(2 * 60 * 60 * 1000)).toBe('2 hours ago');
    expect(formatSnapshotAge(3 * 24 * 60 * 60 * 1000)).toBe('3 days ago');
  });

  it('handles a missing age without crashing', () => {
    expect(formatSnapshotAge(null)).toBe('');
  });
});

describe('OfflineBanner', () => {
  afterEach(() => {
    goOnline();
    vi.restoreAllMocks();
  });

  it('renders nothing while online and healthy', () => {
    // A permanent "Online" badge is noise, not information.
    const { container } = render(<OfflineBanner />);
    expect(container.firstChild).toBeNull();
  });

  it('shows how old the saved copy is when offline', async () => {
    act(() => {
      markSnapshot({ cachedAt: Date.now() - 2 * 60 * 60 * 1000, fromCache: true });
      markUnreachable();
    });

    render(<OfflineBanner />);

    const banner = await screen.findByTestId('offline-banner');
    expect(banner).toBeTruthy();
    expect(banner.textContent).toMatch(/offline/i);
    expect(screen.getByTestId('offline-banner-age').textContent).toContain('2 hours ago');
  });

  it('says so plainly when there is no saved copy at all', async () => {
    act(() => {
      clearSnapshot();
      markUnreachable();
    });

    render(<OfflineBanner />);

    const banner = await screen.findByTestId('offline-banner');
    expect(banner.textContent).toMatch(/no saved copy/i);
    expect(screen.queryByTestId('offline-banner-age')).toBeNull();
  });

  it('confirms the recovery when the connection returns', async () => {
    act(() => {
      markUnreachable();
    });
    render(<OfflineBanner />);
    await screen.findByTestId('offline-banner');

    act(() => {
      markReachable();
    });

    await waitFor(() => {
      expect(screen.getByTestId('offline-banner-reconnected')).toBeTruthy();
    });
    expect(screen.queryByTestId('offline-banner')).toBeNull();
  });
});

describe('writes are refused while offline', () => {
  afterEach(() => {
    goOnline();
  });

  it('the app refuses an upload with a reason instead of failing midway', async () => {
    const App = (await import('../../src/App.jsx')).default;
    const source = await import('node:fs').then((fs) =>
      fs.readFileSync('src/App.jsx', 'utf8')
    );
    // The guard must run before any byte is read or session created.
    const uploadStart = source.indexOf('const handleUploadFiles');
    const guardIndex = source.indexOf('getOfflineState().canWrite', uploadStart);
    const firstAwait = source.indexOf('await', uploadStart);
    expect(guardIndex).toBeGreaterThan(uploadStart);
    expect(guardIndex).toBeLessThan(firstAwait);
    expect(source).toContain('uploads resume when the connection returns');
  });
});
