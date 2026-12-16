import React from 'react';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { AdminPanel } from '../../src/components/AdminPanel';

const json = (data, status = 200) => Promise.resolve({
  ok: status < 400, status, json: () => Promise.resolve(data),
});

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

const SETTINGS = {
  features: { freeFolderLimit: 5, vaultEnabled: true, galleryEnabled: true },
  pricing: { monthly: 99, yearly: 999 },
  paymentMethods: {},
};

const SECURITY = {
  ok: true,
  admin: {
    tokenTtlMs: 8 * 3600000,
    activeSessions: 3,
    maxFailures: 5,
    lockoutMs: 15 * 60000,
    lockedIps: 1,
    passcodeConfigured: true,
    phoneConfigured: true,
  },
  storage: { mode: 'local', configured: false },
  warnings: ['Running on the local JSON store, not Supabase.'],
};

/** Render the panel already authenticated, on the Security tab. */
const renderSecurity = () => {
  localStorage.setItem('tale_admin_token', 'test-token');
  render(<AdminPanel isDark onExit={vi.fn()} />);
};

describe('Admin security panel', () => {
  it('shows token lifetime and active sessions', async () => {
    global.fetch = vi.fn((url) => {
      if (String(url).includes('/security')) return json(SECURITY);
      return json({ ok: true, stats: {}, logs: [], users: [], payments: [], promoCodes: [], settings: SETTINGS });
    });
    renderSecurity();
    await waitFor(() => screen.getByText('Security'));
    fireEvent.click(screen.getByText('Security'));

    await waitFor(() => expect(screen.getByTestId('admin-security')).toBeInTheDocument());
    expect(screen.getByTestId('admin-security')).toHaveTextContent('8 h');
    expect(screen.getByTestId('admin-security')).toHaveTextContent('3');
  });

  it('lists configuration warnings', async () => {
    global.fetch = vi.fn((url) => {
      if (String(url).includes('/security')) return json(SECURITY);
      return json({ ok: true, stats: {}, logs: [], users: [], payments: [], promoCodes: [], settings: SETTINGS });
    });
    renderSecurity();
    await waitFor(() => screen.getByText('Security'));
    fireEvent.click(screen.getByText('Security'));
    await waitFor(() => expect(screen.getByTestId('admin-security-warnings')).toBeInTheDocument());
    expect(screen.getByTestId('admin-security-warnings')).toHaveTextContent(/local JSON store/i);
  });

  it('says so when there is nothing wrong', async () => {
    global.fetch = vi.fn((url) => {
      if (String(url).includes('/security')) return json({ ...SECURITY, warnings: [] });
      return json({ ok: true, stats: {}, logs: [], users: [], payments: [], promoCodes: [], settings: SETTINGS });
    });
    renderSecurity();
    await waitFor(() => screen.getByText('Security'));
    fireEvent.click(screen.getByText('Security'));
    await waitFor(() => expect(screen.getByTestId('admin-security-clean')).toBeInTheDocument());
  });

  it('signs out and clears the stored token', async () => {
    global.fetch = vi.fn((url, options) => {
      if (String(url).includes('/logout')) return json({ ok: true, revoked: true });
      if (String(url).includes('/security')) return json(SECURITY);
      return json({ ok: true, stats: {}, logs: [], users: [], payments: [], promoCodes: [], settings: SETTINGS });
    });
    renderSecurity();
    await waitFor(() => screen.getByText('Security'));
    fireEvent.click(screen.getByText('Security'));
    await waitFor(() => screen.getByTestId('admin-logout'));

    fireEvent.click(screen.getByTestId('admin-logout'));
    await waitFor(() => expect(localStorage.getItem('tale_admin_token')).toBeFalsy());
  });

  it('loads security only when the tab is opened', async () => {
    const fetchSpy = vi.fn((url) => {
      if (String(url).includes('/security')) return json(SECURITY);
      return json({ ok: true, stats: {}, logs: [], users: [], payments: [], promoCodes: [], settings: SETTINGS });
    });
    global.fetch = fetchSpy;
    renderSecurity();
    await waitFor(() => screen.getByText('Security'));

    const before = fetchSpy.mock.calls.filter(([url]) => String(url).includes('/security')).length;
    expect(before).toBe(0);

    fireEvent.click(screen.getByText('Security'));
    await waitFor(() => expect(
      fetchSpy.mock.calls.filter(([url]) => String(url).includes('/security')).length
    ).toBeGreaterThan(0));
  });
});
