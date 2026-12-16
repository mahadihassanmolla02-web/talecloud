import React from 'react';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ShareDialog } from '../../src/components/ShareDialog';

const FILE = { id: 'file-1', name: 'report.pdf', size: 2048, mime: 'application/pdf' };

const mockFetch = (handler) => { global.fetch = vi.fn(handler); };

const json = (data, status = 200) => Promise.resolve({
  ok: status < 400,
  status,
  json: () => Promise.resolve(data),
});

beforeEach(() => {
  window.history.pushState({}, '', '/');
});

afterEach(() => {
  vi.restoreAllMocks();
});

const renderDialog = (props = {}) => {
  const handlers = {
    onClose: vi.fn(),
    onShared: vi.fn(),
    ...props,
  };
  render(<ShareDialog open file={FILE} isDark {...handlers} />);
  return handlers;
};

describe('Share dialog — creating a real link', () => {
  it('loads existing links on open', async () => {
    mockFetch(() => json({ ok: true, shares: [] }));
    renderDialog();
    await waitFor(() => expect(screen.getByTestId('share-none')).toBeInTheDocument());
  });

  it('creates a link and reports it upward', async () => {
    let created = false;
    mockFetch((url, options) => {
      if (String(url).includes('/share') && options?.method === 'POST') {
        created = true;
        return json({
          ok: true,
          share: { token: 'tok_abc123', url: '/s/tok_abc123', live: true, downloadCount: 0, expiresAt: Date.now() + 86400000 },
        }, 201);
      }
      return json({ ok: true, shares: [] });
    });

    const { onShared } = renderDialog();
    await waitFor(() => expect(screen.getByTestId('share-create')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('share-create'));

    await waitFor(() => expect(onShared).toHaveBeenCalled());
    expect(created).toBe(true);
  });

  it('sends the chosen expiry, cap and password', async () => {
    let sentBody = null;
    mockFetch((url, options) => {
      if (options?.method === 'POST') {
        sentBody = JSON.parse(options.body);
        return json({ ok: true, share: { token: 't', live: true, downloadCount: 0 } }, 201);
      }
      return json({ ok: true, shares: [] });
    });

    renderDialog();
    await waitFor(() => screen.getByTestId('share-ttl'));

    fireEvent.change(screen.getByTestId('share-ttl'), { target: { value: '24h' } });
    fireEvent.change(screen.getByTestId('share-max-downloads'), { target: { value: '5' } });
    fireEvent.change(screen.getByTestId('share-password'), { target: { value: 'hunter2' } });
    fireEvent.click(screen.getByTestId('share-create'));

    await waitFor(() => expect(sentBody).not.toBeNull());
    expect(sentBody.expiresIn).toBe('24h');
    expect(sentBody.maxDownloads).toBe(5);
    expect(sentBody.password).toBe('hunter2');
  });

  it('surfaces a server error instead of pretending success', async () => {
    mockFetch((url, options) => {
      if (options?.method === 'POST') return json({ error: 'Restore this file before sharing it.' }, 409);
      return json({ ok: true, shares: [] });
    });

    const { onShared } = renderDialog();
    await waitFor(() => screen.getByTestId('share-create'));
    fireEvent.click(screen.getByTestId('share-create'));

    await waitFor(() => expect(screen.getByTestId('share-error')).toHaveTextContent(/restore this file/i));
    expect(onShared).not.toHaveBeenCalled();
  });

  it('strips non-digits from the download cap', async () => {
    mockFetch(() => json({ ok: true, shares: [] }));
    renderDialog();
    await waitFor(() => screen.getByTestId('share-max-downloads'));
    const input = screen.getByTestId('share-max-downloads');
    fireEvent.change(input, { target: { value: '1a2b3' } });
    expect(input.value).toBe('123');
  });
});

describe('Share dialog — existing links', () => {
  const activeShare = {
    token: 'live-token', fileId: 'file-1', fileName: 'report.pdf',
    createdAt: Date.now(), expiresAt: Date.now() + 86400000,
    maxDownloads: 10, downloadCount: 3, revoked: false, hasPassword: true, live: true,
    url: '/s/live-token',
  };
  const revokedShare = { ...activeShare, token: 'dead-token', revoked: true, live: false };
  const expiredShare = { ...activeShare, token: 'old-token', expiresAt: Date.now() - 1000, live: false };

  it('shows state, protection and download counts', async () => {
    mockFetch(() => json({ ok: true, shares: [activeShare] }));
    renderDialog();
    await waitFor(() => expect(screen.getByTestId('share-row-live-token')).toBeInTheDocument());

    const row = screen.getByTestId('share-row-live-token');
    expect(row).toHaveTextContent('Active');
    expect(row).toHaveTextContent('protected');
    expect(row).toHaveTextContent('3/10');
  });

  it('marks revoked and expired links distinctly', async () => {
    mockFetch(() => json({ ok: true, shares: [revokedShare, expiredShare] }));
    renderDialog();
    await waitFor(() => screen.getByTestId('share-row-dead-token'));
    expect(screen.getByTestId('share-row-dead-token')).toHaveTextContent('Revoked');
    expect(screen.getByTestId('share-row-old-token')).toHaveTextContent('Expired');
  });

  it('builds the full URL with the current origin', async () => {
    mockFetch(() => json({ ok: true, shares: [activeShare] }));
    renderDialog();
    await waitFor(() => screen.getByTestId('share-url-live-token'));
    const input = screen.getByTestId('share-url-live-token');
    expect(input.value).toBe(`${window.location.origin}/s/live-token`);
  });

  it('revokes a link and updates the row', async () => {
    mockFetch((url, options) => {
      if (options?.method === 'DELETE') return json({ ok: true, revoked: true });
      return json({ ok: true, shares: [activeShare] });
    });

    renderDialog();
    await waitFor(() => screen.getByTestId('share-revoke-live-token'));
    fireEvent.click(screen.getByTestId('share-revoke-live-token'));

    await waitFor(() => expect(screen.getByTestId('share-row-live-token')).toHaveTextContent('Revoked'));
  });

  it('never offers to revoke an already-revoked link', async () => {
    mockFetch(() => json({ ok: true, shares: [revokedShare] }));
    renderDialog();
    await waitFor(() => screen.getByTestId('share-row-dead-token'));
    expect(screen.queryByTestId('share-revoke-dead-token')).not.toBeInTheDocument();
  });
});

describe('Share dialog — closing', () => {
  it('closes without creating anything', async () => {
    mockFetch(() => json({ ok: true, shares: [] }));
    const { onClose } = renderDialog();
    await waitFor(() => screen.getByTestId('share-dialog'));
    fireEvent.click(screen.getByLabelText(/close share dialog/i));
    expect(onClose).toHaveBeenCalled();
  });

  it('renders nothing when closed', () => {
    mockFetch(() => json({ ok: true, shares: [] }));
    render(<ShareDialog open={false} file={FILE} isDark onClose={vi.fn()} />);
    expect(screen.queryByTestId('share-dialog')).not.toBeInTheDocument();
  });
});
