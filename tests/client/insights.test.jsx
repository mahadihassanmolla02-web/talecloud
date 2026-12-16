import React from 'react';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { InsightsView } from '../../src/components/views/InsightsView';

const json = (data, status = 200) => Promise.resolve({
  ok: status < 400, status, json: () => Promise.resolve(data),
});

afterEach(() => { vi.restoreAllMocks(); });

const DAYS = Array.from({ length: 14 }, (_, i) => ({
  date: `2026-12-${String(i + 1).padStart(2, '0')}`,
  count: i === 13 ? 3 : 0,
  bytes: i === 13 ? 3000 : 0,
}));

const DATA = {
  ok: true,
  storage: {
    totalBytes: 5000, totalHuman: '4.9 KB',
    liveBytes: 3000, liveHuman: '2.9 KB',
    vaultBytes: 1000, vaultHuman: '1000 B',
    trashBytes: 1000, trashHuman: '1000 B',
    reclaimableBytes: 1000, reclaimableHuman: '1000 B',
  },
  counts: {
    files: 4, folders: 2, vaultFiles: 1, trashedFiles: 1,
    expiringSoon: 1, shares: 3, liveShares: 2, shareDownloads: 7,
  },
  categories: [
    { category: 'documents', count: 2, bytes: 2000, share: 66.7, human: '2.0 KB' },
    { category: 'images', count: 2, bytes: 1000, share: 33.3, human: '1000 B' },
  ],
  largest: [
    { id: 'f1', name: 'big-video.mp4', human: '2.0 KB', size: 2000, category: 'videos', createdAt: Date.now() },
  ],
  activity: DAYS,
  vault: { configured: true, fileCount: 1, bytes: 1000, human: '1000 B' },
  security: {
    vaultEnabled: true,
    sharesWithoutExpiry: 1,
    sharesWithoutPassword: 2,
    downloadsDisabledLinks: 0,
  },
};

describe('Insights — rendering real numbers', () => {
  it('shows the total stored size', async () => {
    global.fetch = vi.fn(() => json(DATA));
    render(<InsightsView isDark />);
    await waitFor(() => expect(screen.getByTestId('insights-view')).toBeInTheDocument());
    expect(screen.getByText('4.9 KB')).toBeInTheDocument();
  });

  it('shows file, link and reclaimable counts', async () => {
    global.fetch = vi.fn(() => json(DATA));
    render(<InsightsView isDark />);
    await waitFor(() => screen.getByTestId('insights-view'));
    expect(screen.getByText('Reclaimable')).toBeInTheDocument();
    expect(screen.getByText('Active links')).toBeInTheDocument();
    // Two active links, and 3 total (one revoked) also appear on the page.
    expect(screen.getAllByText('2').length).toBeGreaterThan(0);
    expect(screen.getByTestId('insights-view')).toHaveTextContent('4');
  });

  it('renders category composition with percentages', async () => {
    global.fetch = vi.fn(() => json(DATA));
    render(<InsightsView isDark />);
    await waitFor(() => screen.getByTestId('insights-categories'));
    expect(screen.getByTestId('insight-cat-documents')).toHaveTextContent('66.7%');
    expect(screen.getByTestId('insight-cat-images')).toHaveTextContent('33.3%');
  });

  it('renders 14 activity bars', async () => {
    global.fetch = vi.fn(() => json(DATA));
    render(<InsightsView isDark />);
    await waitFor(() => screen.getByTestId('insights-activity'));
    expect(screen.getByTestId('insight-day-2026-12-14')).toBeInTheDocument();
    expect(screen.getAllByTestId(/^insight-day-/)).toHaveLength(14);
  });

  it('lists the largest files', async () => {
    global.fetch = vi.fn(() => json(DATA));
    render(<InsightsView isDark />);
    await waitFor(() => screen.getByTestId('insights-largest'));
    expect(screen.getByText('big-video.mp4')).toBeInTheDocument();
  });

  it('warns about links with no expiry', async () => {
    global.fetch = vi.fn(() => json(DATA));
    render(<InsightsView isDark />);
    await waitFor(() => screen.getByTestId('insights-links-no-expiry'));
    expect(screen.getByTestId('insights-links-no-expiry')).toHaveTextContent('1');
    expect(screen.getByText(/work forever/i)).toBeInTheDocument();
  });

  it('warns about bin items about to expire', async () => {
    global.fetch = vi.fn(() => json(DATA));
    render(<InsightsView isDark />);
    await waitFor(() => screen.getByTestId('insights-bin-warning'));
    expect(screen.getByTestId('insights-bin-warning')).toHaveTextContent('1');
  });

  it('links to the vault', async () => {
    global.fetch = vi.fn(() => json(DATA));
    const onNavigate = vi.fn();
    render(<InsightsView isDark onNavigate={onNavigate} />);
    await waitFor(() => screen.getByTestId('insights-vault-row'));
    fireEvent.click(screen.getByTestId('insights-vault-row'));
    expect(onNavigate).toHaveBeenCalledWith('vault');
  });
});

describe('Insights — honest about nothing', () => {
  it('shows zeroes for an empty account instead of hiding the page', async () => {
    global.fetch = vi.fn(() => json({
      ...DATA,
      storage: { ...DATA.storage, totalHuman: '0 B', liveBytes: 0, trashBytes: 0, reclaimableHuman: '0 B' },
      counts: { files: 0, folders: 0, vaultFiles: 0, trashedFiles: 0, expiringSoon: 0, shares: 0, liveShares: 0, shareDownloads: 0 },
      categories: [],
      largest: [],
      activity: DAYS.map((d) => ({ ...d, count: 0, bytes: 0 })),
    }));
    render(<InsightsView isDark />);
    await waitFor(() => screen.getByTestId('insights-view'));
    expect(screen.getByText('No files yet.')).toBeInTheDocument();
    expect(screen.getByText('Nothing stored yet.')).toBeInTheDocument();
  });

  it('shows an error with a retry rather than fake data', async () => {
    global.fetch = vi.fn(() => json({ error: 'Could not load insights.' }, 500));
    render(<InsightsView isDark />);
    await waitFor(() => expect(screen.getByTestId('insights-error')).toBeInTheDocument());
    expect(screen.queryByTestId('insights-view')).not.toBeInTheDocument();
  });

  it('retries after a failure', async () => {
    let calls = 0;
    global.fetch = vi.fn(() => {
      calls += 1;
      if (calls === 1) return json({ error: 'boom' }, 500);
      return json(DATA);
    });
    render(<InsightsView isDark />);
    await waitFor(() => screen.getByTestId('insights-error'));
    fireEvent.click(screen.getByText(/retry/i));
    await waitFor(() => expect(screen.getByTestId('insights-view')).toBeInTheDocument());
  });

  it('shows a loading state before data arrives', () => {
    global.fetch = vi.fn(() => new Promise(() => {}));
    render(<InsightsView isDark />);
    expect(screen.getByTestId('insights-loading')).toBeInTheDocument();
  });
});

// --------------------------------------------------------- Step 18: backfill

const STATUS_ON = {
  ok: true,
  providers: {
    supabase: { available: true, healthy: true, bucket: 'talecloud-files', error: null },
    telegram: { available: true },
    local: { available: true },
  },
};

const STATUS_OFF = {
  ok: true,
  providers: {
    supabase: { available: false, healthy: false, error: null },
    telegram: { available: true },
    local: { available: true },
  },
};

/** Route each URL to its own answer, the way the server would. */
function routeFetch({ status, batch, batchStatus = 200 } = {}) {
  global.fetch = vi.fn((url) => {
    const href = String(url);
    if (href.includes('/api/storage/status')) return json(status ?? STATUS_ON);
    if (href.includes('/api/cloud/files/mirror-batch')) {
      return json(batch ?? { ok: true, mirrored: 0, remaining: 0, bytesMirrored: 0, reasons: {} }, batchStatus);
    }
    return json(DATA);
  });
}

describe('Insights — second copy', () => {
  it('offers the backfill only when Storage is configured', async () => {
    routeFetch({ status: STATUS_OFF });
    render(<InsightsView />);
    await waitFor(() => expect(screen.getByTestId('mirror-unconfigured')).toBeTruthy());
    expect(screen.queryByTestId('mirror-run')).toBeNull();

    routeFetch({ status: STATUS_ON });
    render(<InsightsView />);
    await waitFor(() => expect(screen.getByTestId('mirror-run')).toBeTruthy());
  });

  it('reports what the server actually mirrored', async () => {
    routeFetch({
      batch: { ok: true, mirrored: 3, attempted: 5, remaining: 853, bytesMirrored: 3145728, reasons: { NO_SOURCE: 2 } },
    });
    render(<InsightsView />);
    await waitFor(() => expect(screen.getByTestId('mirror-run')).toBeTruthy());
    fireEvent.click(screen.getByTestId('mirror-run'));

    await waitFor(() => expect(screen.getByTestId('mirror-result')).toBeTruthy());
    expect(screen.getByText('3 mirrored')).toBeTruthy();
    expect(screen.getByText('853 still single-copy')).toBeTruthy();
    // 3 MB, and the reason a file was skipped is named rather than counted.
    expect(screen.getByText('3.0 MB sent')).toBeTruthy();
    expect(screen.getByText(/2 × no copy on the server or Telegram/)).toBeTruthy();
  });

  it('shows the refusal instead of a success it cannot claim', async () => {
    routeFetch({ batch: { error: 'Supabase Storage is not configured on this server.', code: 'STORAGE_NOT_CONFIGURED' }, batchStatus: 503 });
    render(<InsightsView />);
    await waitFor(() => expect(screen.getByTestId('mirror-run')).toBeTruthy());
    fireEvent.click(screen.getByTestId('mirror-run'));

    await waitFor(() => expect(screen.getByTestId('mirror-error')).toBeTruthy());
    expect(screen.getByTestId('mirror-error').textContent).toMatch(/not configured/i);
    expect(screen.queryByTestId('mirror-result')).toBeNull();
  });
});

describe('Insights — the panel never claims to be working when it is not', () => {
  it('says the status check failed instead of hanging on "Checking…"', async () => {
    global.fetch = vi.fn((url) => {
      const href = String(url);
      if (href.includes('/api/storage/status')) return json({ error: 'boom' }, 500);
      return json(DATA);
    });
    render(<InsightsView />);
    await waitFor(() => expect(screen.getByTestId('mirror-status-failed')).toBeTruthy());
    expect(screen.queryByTestId('mirror-checking')).toBeNull();
    // No button, because it is unknown whether a mirror is possible.
    expect(screen.queryByTestId('mirror-run')).toBeNull();
  });

  it('retries and shows the button once the status answers', async () => {
    let call = 0;
    global.fetch = vi.fn((url) => {
      const href = String(url);
      if (href.includes('/api/storage/status')) {
        call += 1;
        return call === 1 ? json({ error: 'boom' }, 500) : json(STATUS_ON);
      }
      return json(DATA);
    });
    render(<InsightsView />);
    await waitFor(() => expect(screen.getByTestId('mirror-status-failed')).toBeTruthy());
    fireEvent.click(screen.getByText('Retry'));
    await waitFor(() => expect(screen.getByTestId('mirror-run')).toBeTruthy());
  });

  it('renders when the insights payload is missing optional sections', async () => {
    // A server from an older revision may not send `security`. The page should
    // still show its numbers rather than crash the whole view.
    const partial = { ...DATA, security: undefined };
    global.fetch = vi.fn((url) => {
      const href = String(url);
      if (href.includes('/api/storage/status')) return json(STATUS_ON);
      return json(partial);
    });
    render(<InsightsView />);
    await waitFor(() => expect(screen.getByTestId('insights-view')).toBeTruthy());
    expect(screen.getByTestId('insights-view').textContent).toMatch(/Total stored/);
  });
});
