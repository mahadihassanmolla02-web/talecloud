import React from 'react';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { InsightsView } from '../../src/components/views/InsightsView';

const json = (data, status = 200) => Promise.resolve({
  ok: status < 400, status, json: () => Promise.resolve(data),
});

afterEach(() => { vi.restoreAllMocks(); });

const BASE = {
  ok: true,
  storage: { totalBytes: 100, totalHuman: '100 B', liveBytes: 100, liveHuman: '100 B', vaultBytes: 0, vaultHuman: '0 B', trashBytes: 0, trashHuman: '0 B', reclaimableBytes: 0, reclaimableHuman: '0 B' },
  counts: { files: 1, folders: 0, vaultFiles: 0, trashedFiles: 0, expiringSoon: 0, shares: 0, liveShares: 0, shareDownloads: 0 },
  categories: [],
  largest: [],
  activity: Array.from({ length: 14 }, (_, i) => ({ date: `2026-12-${String(i + 1).padStart(2, '0')}`, count: 0, bytes: 0 })),
  vault: { configured: false, fileCount: 0, bytes: 0, human: '0 B' },
  security: { vaultEnabled: false, sharesWithoutExpiry: 0, sharesWithoutPassword: 0, downloadsDisabledLinks: 0 },
};

const HEALTHY = {
  ok: true, checkedAt: Date.now(), healthy: 2, problems: [],
  counts: { verified: 2 },
  files: [
    { id: 'a', name: 'a.txt', state: 'verified' },
    { id: 'b', name: 'b.txt', state: 'verified' },
  ],
};

const BROKEN = {
  ok: true, checkedAt: Date.now(), healthy: 1,
  counts: { verified: 1, 'missing-local': 1 },
  problems: [
    { id: 'c', name: 'lost.txt', state: 'missing-local', detail: 'The local copy is gone.' },
  ],
  files: [{ id: 'c', name: 'lost.txt', state: 'missing-local' }],
};

const setup = (integrity, repairOk = true) => {
  global.fetch = vi.fn((url, options) => {
    const target = String(url);
    if (target.includes('/integrity')) return json(integrity);
    if (target.includes('/repair') && options?.method === 'POST') {
      return json(repairOk ? { ok: true, repaired: true } : { error: 'No copy is available.' }, repairOk ? 200 : 409);
    }
    return json(BASE);
  });
};

describe('Integrity panel', () => {
  it('explains the feature before a check is run', async () => {
    setup(HEALTHY);
    render(<InsightsView isDark />);
    await waitFor(() => screen.getByTestId('insights-integrity'));
    expect(screen.getByTestId('integrity-idle')).toHaveTextContent(/verify that every stored file/i);
    expect(screen.queryByTestId('integrity-result')).not.toBeInTheDocument();
  });

  it('does not run a check on page load', async () => {
    const spy = vi.fn((url) => (String(url).includes('/integrity') ? json(HEALTHY) : json(BASE)));
    global.fetch = spy;
    render(<InsightsView isDark />);
    await waitFor(() => screen.getByTestId('insights-integrity'));
    expect(spy.mock.calls.filter(([u]) => String(u).includes('/integrity'))).toHaveLength(0);
  });

  it('reports a clean result', async () => {
    setup(HEALTHY);
    render(<InsightsView isDark />);
    await waitFor(() => screen.getByTestId('integrity-check'));
    fireEvent.click(screen.getByTestId('integrity-check'));

    await waitFor(() => expect(screen.getByTestId('integrity-result')).toBeInTheDocument());
    expect(screen.getByTestId('integrity-all-good')).toHaveTextContent(/matches its recorded size/i);
  });

  it('lists real problems with a repair action', async () => {
    setup(BROKEN);
    render(<InsightsView isDark />);
    await waitFor(() => screen.getByTestId('integrity-check'));
    fireEvent.click(screen.getByTestId('integrity-check'));

    await waitFor(() => expect(screen.getByTestId('integrity-problems')).toBeInTheDocument());
    expect(screen.getByTestId('integrity-problems')).toHaveTextContent('lost.txt');
    expect(screen.getByTestId('integrity-problems')).toHaveTextContent(/local copy is gone/i);
    expect(screen.getByTestId('integrity-repair-c')).toBeInTheDocument();
  });

  it('offers repair and re-checks afterwards', async () => {
    const spy = vi.fn((url, options) => {
      const target = String(url);
      if (target.includes('/repair')) return json({ ok: true });
      if (target.includes('/integrity')) return json(BROKEN);
      return json(BASE);
    });
    global.fetch = spy;
    render(<InsightsView isDark />);
    await waitFor(() => screen.getByTestId('integrity-check'));
    fireEvent.click(screen.getByTestId('integrity-check'));
    await waitFor(() => screen.getByTestId('integrity-repair-c'));

    const before = spy.mock.calls.filter(([u]) => String(u).includes('/integrity')).length;
    fireEvent.click(screen.getByTestId('integrity-repair-c'));

    await waitFor(() => expect(
      spy.mock.calls.filter(([u]) => String(u).includes('/integrity')).length
    ).toBeGreaterThan(before));
  });

  it('never claims health when the check fails', async () => {
    global.fetch = vi.fn((url) => {
      if (String(url).includes('/integrity')) return json({ error: 'boom' }, 500);
      return json(BASE);
    });
    render(<InsightsView isDark />);
    await waitFor(() => screen.getByTestId('integrity-check'));
    fireEvent.click(screen.getByTestId('integrity-check'));
    await waitFor(() => expect(screen.getByTestId('integrity-check')).toHaveTextContent(/run a check/i));
    expect(screen.queryByTestId('integrity-all-good')).not.toBeInTheDocument();
  });
});
