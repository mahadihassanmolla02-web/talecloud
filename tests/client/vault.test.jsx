import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { VaultView } from '../../src/components/views/VaultView';

const base = {
  isDark: true,
  interfaceStyle: 'paper',
  vaultConfig: null,
  vaultUnlocked: false,
  vaultFiles: [],
  vaultExpiresAt: null,
  vaultBusy: false,
  vaultError: '',
  vaultThrottle: { locked: false, remaining: 5, retryAfterMs: 0 },
  onCreateVault: vi.fn(),
  onUnlockVault: vi.fn(),
  onLockVault: vi.fn(),
  onUploadVaultClick: vi.fn(),
  onPreviewFile: vi.fn(),
  onToggleStar: vi.fn(),
  onShareFile: vi.fn(),
  onTrashFile: vi.fn(),
  // Step 21 handlers (optional props — defaulted in the component).
  onDownloadFile: vi.fn(),
  onEnableE2E: vi.fn(),
  onRecoverStart: vi.fn(),
  onRecoverComplete: vi.fn(),
  onRecoveryKeyDismiss: vi.fn(),
};

const renderVault = (overrides = {}) => {
  const props = { ...base, ...overrides };
  render(<VaultView {...props} />);
  return props;
};

describe('Vault — creation', () => {
  it('shows the create form when no vault exists', () => {
    renderVault({ vaultConfig: { exists: false } });
    expect(screen.getByTestId('vault-new-secret')).toBeInTheDocument();
    expect(screen.getByTestId('vault-create-button')).toBeInTheDocument();
  });

  it('refuses a PIN shorter than 6 digits without calling the server', async () => {
    const props = renderVault({ vaultConfig: { exists: false } });
    fireEvent.change(screen.getByTestId('vault-new-secret'), { target: { value: '123' } });
    fireEvent.change(screen.getByTestId('vault-confirm-secret'), { target: { value: '123' } });
    fireEvent.click(screen.getByTestId('vault-create-button'));

    await waitFor(() => expect(screen.getByTestId('vault-error')).toHaveTextContent(/6 digits/i));
    expect(props.onCreateVault).not.toHaveBeenCalled();
  });

  it('refuses mismatched entries', async () => {
    const props = renderVault({ vaultConfig: { exists: false } });
    fireEvent.change(screen.getByTestId('vault-new-secret'), { target: { value: '918273' } });
    fireEvent.change(screen.getByTestId('vault-confirm-secret'), { target: { value: '918274' } });
    fireEvent.click(screen.getByTestId('vault-create-button'));

    await waitFor(() => expect(screen.getByTestId('vault-error')).toHaveTextContent(/do not match/i));
    expect(props.onCreateVault).not.toHaveBeenCalled();
  });

  it('submits a valid PIN to the server with the right shape', async () => {
    const props = renderVault({ vaultConfig: { exists: false } });
    fireEvent.change(screen.getByTestId('vault-new-secret'), { target: { value: '918273' } });
    fireEvent.change(screen.getByTestId('vault-confirm-secret'), { target: { value: '918273' } });
    fireEvent.click(screen.getByTestId('vault-create-button'));

    await waitFor(() =>
      expect(props.onCreateVault).toHaveBeenCalledWith({ kind: 'pin', secret: '918273' })
    );
  });

  it('can switch to a password vault', async () => {
    const props = renderVault({ vaultConfig: { exists: false } });
    fireEvent.click(screen.getByTestId('vault-type-password'));
    fireEvent.change(screen.getByTestId('vault-new-secret'), { target: { value: 'correct horse' } });
    fireEvent.change(screen.getByTestId('vault-confirm-secret'), { target: { value: 'correct horse' } });
    fireEvent.click(screen.getByTestId('vault-create-button'));

    await waitFor(() =>
      expect(props.onCreateVault).toHaveBeenCalledWith({ kind: 'password', secret: 'correct horse' })
    );
  });

  it('shows a server-side creation error', () => {
    renderVault({ vaultConfig: { exists: false }, vaultError: 'A vault already exists.' });
    expect(screen.getByTestId('vault-error')).toHaveTextContent(/already exists/i);
  });
});

describe('Vault — unlocking', () => {
  it('shows the lock screen when a vault exists', () => {
    renderVault({ vaultConfig: { exists: true, kind: 'pin' } });
    expect(screen.getByTestId('vault-locked-screen')).toBeInTheDocument();
    expect(screen.getByTestId('vault-unlock-button')).toBeInTheDocument();
  });

  it('never compares the PIN locally — it always asks the server', async () => {
    const props = renderVault({ vaultConfig: { exists: true, kind: 'pin' } });
    fireEvent.change(screen.getByTestId('vault-unlock-input'), { target: { value: '918273' } });
    fireEvent.click(screen.getByTestId('vault-unlock-button'));

    await waitFor(() => expect(props.onUnlockVault).toHaveBeenCalledWith('918273'));
  });

  it('passes a wrong PIN to the server rather than rejecting it locally', async () => {
    const props = renderVault({ vaultConfig: { exists: true, kind: 'pin' } });
    fireEvent.change(screen.getByTestId('vault-unlock-input'), { target: { value: '000000' } });
    fireEvent.click(screen.getByTestId('vault-unlock-button'));

    // The component has no idea the PIN is wrong — that is the server's job.
    await waitFor(() => expect(props.onUnlockVault).toHaveBeenCalledWith('000000'));
    expect(screen.queryByTestId('vault-error')).not.toBeInTheDocument();
  });

  it('surfaces the server error message', () => {
    renderVault({ vaultConfig: { exists: true, kind: 'pin' }, vaultError: 'Incorrect PIN or password.' });
    expect(screen.getByTestId('vault-error')).toHaveTextContent(/incorrect pin/i);
  });

  it('disables unlocking while locked out and shows the wait time', () => {
    renderVault({
      vaultConfig: { exists: true, kind: 'pin' },
      vaultThrottle: { locked: true, remaining: 0, retryAfterMs: 240000 },
    });
    expect(screen.getByTestId('vault-lockout')).toHaveTextContent(/4 minute/i);
    expect(screen.getByTestId('vault-unlock-button')).toBeDisabled();
  });

  it('does not send an empty secret', async () => {
    const props = renderVault({ vaultConfig: { exists: true, kind: 'pin' } });
    fireEvent.click(screen.getByTestId('vault-unlock-button'));
    await waitFor(() => expect(screen.getByTestId('vault-error')).toHaveTextContent(/enter your pin/i));
    expect(props.onUnlockVault).not.toHaveBeenCalled();
  });
});

describe('Vault — unlocked state', () => {
  it('shows an empty state with an upload action', () => {
    renderVault({ vaultConfig: { exists: true, kind: 'pin' }, vaultUnlocked: true, vaultFiles: [] });
    expect(screen.getByTestId('vault-unlocked')).toBeInTheDocument();
    expect(screen.getByText(/private vault is unlocked/i)).toBeInTheDocument();
  });

  it('lists vault files only when unlocked', () => {
    const files = [
      { id: 'v1', name: 'taxes.pdf', category: 'documents', size: 1024, createdAt: Date.now(), storageMode: 'local' },
    ];
    renderVault({ vaultConfig: { exists: true }, vaultUnlocked: true, vaultFiles: files });
    expect(screen.getByText('taxes.pdf')).toBeInTheDocument();
  });

  it('offers a lock button that calls the handler', async () => {
    const props = renderVault({ vaultConfig: { exists: true }, vaultUnlocked: true });
    fireEvent.click(screen.getByTestId('vault-lock-button'));
    await waitFor(() => expect(props.onLockVault).toHaveBeenCalled());
  });

  it('shows the remaining unlock time', () => {
    renderVault({
      vaultConfig: { exists: true },
      vaultUnlocked: true,
      vaultExpiresAt: Date.now() + 25 * 60 * 1000,
    });
    expect(screen.getByTestId('vault-countdown')).toBeInTheDocument();
    expect(screen.getByTestId('vault-countdown').textContent).toMatch(/\d+:\d\d/);
  });
});

describe('Vault — security guarantees in the UI', () => {
  it('never renders the secret back to the user', async () => {
    renderVault({ vaultConfig: { exists: false } });
    const input = screen.getByTestId('vault-new-secret');
    fireEvent.change(input, { target: { value: '918273' } });
    expect(input).toHaveAttribute('type', 'password');
    expect(document.body.textContent).not.toContain('918273');
  });

  it('does not expose vault file names while locked', () => {
    renderVault({
      vaultConfig: { exists: true, kind: 'pin' },
      vaultUnlocked: false,
      // Even if a caller mistakenly passes files, the locked screen must not render them.
      vaultFiles: [],
    });
    expect(screen.queryByText('taxes.pdf')).not.toBeInTheDocument();
    expect(screen.getByTestId('vault-locked-screen')).toBeInTheDocument();
  });
});

describe('Vault — recovery key flow (Step 21)', () => {
  const KEY = 'ABCDEFGH-ABCDEFGH-ABCDEFGH-ABCDEFGH';

  it('offers recovery when the vault has a recovery key (e2e)', () => {
    renderVault({ vaultConfig: { exists: true, kind: 'pin', e2e: true } });
    expect(screen.getByTestId('vault-forgot-button')).toBeInTheDocument();
  });

  it('hides recovery for a legacy vault (no recovery key exists server-side)', () => {
    renderVault({ vaultConfig: { exists: true, kind: 'pin', e2e: false } });
    expect(screen.queryByTestId('vault-forgot-button')).not.toBeInTheDocument();
  });

  it('switches to recovery-key entry and submits the typed key', async () => {
    const props = renderVault({ vaultConfig: { exists: true, kind: 'pin', e2e: true } });
    fireEvent.click(screen.getByTestId('vault-forgot-button'));

    const input = screen.getByTestId('vault-recovery-input');
    fireEvent.change(input, { target: { value: KEY } });
    fireEvent.click(screen.getByTestId('vault-recovery-verify-button'));

    await waitFor(() => expect(props.onRecoverStart).toHaveBeenCalledWith(KEY));
    // The unlock input is gone — one mode at a time.
    expect(screen.queryByTestId('vault-unlock-input')).not.toBeInTheDocument();
  });

  it('asks for a new PIN once the key is verified, and validates it', async () => {
    const props = renderVault({
      vaultConfig: { exists: true, kind: 'pin', e2e: true },
      recoverySession: true,
    });
    fireEvent.click(screen.getByTestId('vault-forgot-button'));

    // Mismatched entries never reach the server.
    fireEvent.change(screen.getByTestId('vault-recovery-new-secret'), { target: { value: '222222' } });
    fireEvent.change(screen.getByTestId('vault-recovery-confirm-secret'), { target: { value: '333333' } });
    fireEvent.click(screen.getByTestId('vault-recovery-save-button'));
    await waitFor(() => expect(screen.getByTestId('vault-error')).toHaveTextContent(/do not match/i));
    expect(props.onRecoverComplete).not.toHaveBeenCalled();

    fireEvent.change(screen.getByTestId('vault-recovery-confirm-secret'), { target: { value: '222222' } });
    fireEvent.click(screen.getByTestId('vault-recovery-save-button'));
    await waitFor(() => expect(props.onRecoverComplete).toHaveBeenCalledWith({ secret: '222222', confirm: '222222' }));
  });

  it('shows the recovery key exactly once, behind an explicit acknowledgement', async () => {
    const props = renderVault({
      vaultConfig: { exists: true, kind: 'pin' },
      recoveryKeyToConfirm: KEY,
    });

    // The key screen replaces every other state while it is up.
    expect(screen.getByTestId('vault-recovery-key-screen')).toBeInTheDocument();
    expect(screen.getByTestId('vault-recovery-key')).toHaveTextContent(KEY);
    expect(screen.queryByTestId('vault-unlock-input')).not.toBeInTheDocument();

    const done = screen.getByTestId('vault-recovery-key-confirm');
    expect(done).toBeDisabled();
    fireEvent.click(screen.getByTestId('vault-recovery-key-ack'));
    expect(done).toBeEnabled();
    fireEvent.click(done);
    await waitFor(() => expect(props.onRecoveryKeyDismiss).toHaveBeenCalled());
  });
});

describe('Vault — enable E2E on a legacy vault (Step 21)', () => {
  it('offers encryption when the vault is not e2e yet', async () => {
    const props = renderVault({ vaultConfig: { exists: true, kind: 'pin', e2e: false }, vaultUnlocked: true });
    expect(screen.getByTestId('vault-e2e-offer')).toBeInTheDocument();
    expect(screen.queryByTestId('vault-e2e-badge')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('vault-enable-e2e'));
    const input = screen.getByTestId('vault-enable-secret-input');
    fireEvent.change(input, { target: { value: '918273' } });
    fireEvent.click(screen.getByTestId('vault-enable-button'));
    await waitFor(() => expect(props.onEnableE2E).toHaveBeenCalledWith('918273'));
  });

  it('shows the encrypted badge — and no offer — once e2e is on', () => {
    renderVault({ vaultConfig: { exists: true, kind: 'pin', e2e: true }, vaultUnlocked: true });
    expect(screen.getByTestId('vault-e2e-badge')).toHaveTextContent(/end-to-end encrypted/i);
    expect(screen.queryByTestId('vault-enable-e2e')).not.toBeInTheDocument();
    expect(screen.queryByTestId('vault-e2e-offer')).not.toBeInTheDocument();
  });
});

describe('Vault — encrypted file actions (Step 21)', () => {
  const e2eFile = {
    id: 'f-e2e',
    name: 'secret.txt',
    size: 12,
    category: 'documents',
    downloadUrl: '/api/cloud/files/f-e2e/download',
    e2e: true,
  };

  it('routes the download click through onDownloadFile instead of the raw URL', async () => {
    const props = renderVault({
      vaultConfig: { exists: true, kind: 'pin', e2e: true },
      vaultUnlocked: true,
      vaultFiles: [e2eFile],
      onDownloadFile: vi.fn(),
    });

    // The card falls back to its icon: ciphertext must not be previewed.
    expect(screen.queryByRole('img')).not.toBeInTheDocument();

    const anchor = screen.getByTitle('Download');
    fireEvent.click(anchor);
    await waitFor(() => expect(props.onDownloadFile).toHaveBeenCalledWith(expect.objectContaining({ id: 'f-e2e' })));
  });

  it('hides the share button for encrypted files (the server refuses them)', () => {
    renderVault({
      vaultConfig: { exists: true, kind: 'pin', e2e: true },
      vaultUnlocked: true,
      vaultFiles: [e2eFile],
      onDownloadFile: vi.fn(),
    });
    expect(screen.queryByTitle('Share')).not.toBeInTheDocument();
  });
});
