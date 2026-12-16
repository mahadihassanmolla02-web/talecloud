import React from 'react';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { SharedFilePage } from '../../src/pages/SharedFilePage';

const json = (data, status = 200) => Promise.resolve({
  ok: status < 400, status, json: () => Promise.resolve(data),
});

afterEach(() => { vi.restoreAllMocks(); });

const META = {
  ok: true,
  fileName: 'holiday-photo.jpg',
  size: 3 * 1024 * 1024,
  mime: 'image/jpeg',
  allowDownload: true,
  requiresPassword: false,
  downloadsLeft: null,
  expiresAt: null,
};

describe('Shared file page — public access', () => {
  it('shows the file name and size for a public link', async () => {
    global.fetch = vi.fn(() => json(META));
    render(<SharedFilePage token="tok123" />);
    await waitFor(() => expect(screen.getByTestId('shared-ready')).toBeInTheDocument());
    expect(screen.getByTestId('shared-file-name')).toHaveTextContent('holiday-photo.jpg');
    expect(screen.getByTestId('shared-ready')).toHaveTextContent('3.0 MB');
  });

  it('offers a direct download link', async () => {
    global.fetch = vi.fn(() => json(META));
    render(<SharedFilePage token="tok123" />);
    await waitFor(() => screen.getByTestId('shared-download'));
    expect(screen.getByTestId('shared-download')).toHaveAttribute('href', '/api/public/shares/tok123/download');
  });

  it('shows how many downloads remain when limited', async () => {
    global.fetch = vi.fn(() => json({ ...META, downloadsLeft: 2 }));
    render(<SharedFilePage token="tok123" />);
    await waitFor(() => screen.getByTestId('shared-downloads-left'));
    expect(screen.getByTestId('shared-downloads-left')).toHaveTextContent('2 download(s) left');
  });

  it('shows a view-only notice when downloads are off', async () => {
    global.fetch = vi.fn(() => json({ ...META, allowDownload: false }));
    render(<SharedFilePage token="tok123" />);
    await waitFor(() => screen.getByTestId('shared-view-only'));
    expect(screen.queryByTestId('shared-download')).not.toBeInTheDocument();
  });

  it('tells the visitor when a link is dead', async () => {
    global.fetch = vi.fn(() => json({ error: 'This link is no longer available.' }, 404));
    render(<SharedFilePage token="dead" />);
    await waitFor(() => expect(screen.getByTestId('shared-error')).toBeInTheDocument());
    expect(screen.getByTestId('shared-error')).toHaveTextContent(/no longer available/i);
  });

  it('survives a network failure without crashing', async () => {
    global.fetch = vi.fn(() => Promise.reject(new Error('offline')));
    render(<SharedFilePage token="tok" />);
    await waitFor(() => expect(screen.getByTestId('shared-error')).toBeInTheDocument());
    expect(screen.getByTestId('shared-error')).toHaveTextContent(/could not reach/i);
  });
});

describe('Shared file page — password protection', () => {
  const LOCKED = { ...META, requiresPassword: true, fileName: 'private.pdf' };

  it('asks for a password instead of revealing the file', async () => {
    global.fetch = vi.fn(() => json(LOCKED));
    render(<SharedFilePage token="tok" />);
    await waitFor(() => expect(screen.getByTestId('shared-lock-form')).toBeInTheDocument());
    expect(screen.getByTestId('shared-password')).toBeInTheDocument();
    expect(screen.queryByTestId('shared-download')).not.toBeInTheDocument();
  });

  it('unlocks with the right password and enables download', async () => {
    global.fetch = vi.fn((url, options) => {
      if (String(url).includes('/unlock') && options?.method === 'POST') {
        return json({ ok: true, token: 'access-abc' });
      }
      return json(LOCKED);
    });

    render(<SharedFilePage token="tok" />);
    await waitFor(() => screen.getByTestId('shared-password'));
    fireEvent.change(screen.getByTestId('shared-password'), { target: { value: 'let-me-in' } });
    fireEvent.submit(screen.getByTestId('shared-lock-form'));

    await waitFor(() => expect(screen.getByTestId('shared-ready')).toBeInTheDocument());
    expect(screen.getByTestId('shared-download').getAttribute('href')).toContain('access-abc');
  });

  it('shows an error for a wrong password and stays locked', async () => {
    global.fetch = vi.fn((url, options) => {
      if (String(url).includes('/unlock')) return json({ error: 'Wrong password.' }, 401);
      return json(LOCKED);
    });

    render(<SharedFilePage token="tok" />);
    await waitFor(() => screen.getByTestId('shared-password'));
    fireEvent.change(screen.getByTestId('shared-password'), { target: { value: 'nope' } });
    fireEvent.submit(screen.getByTestId('shared-lock-form'));

    await waitFor(() => expect(screen.getByTestId('shared-lock-error')).toHaveTextContent(/wrong password/i));
    expect(screen.queryByTestId('shared-ready')).not.toBeInTheDocument();
  });
});
