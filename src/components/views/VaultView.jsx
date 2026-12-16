import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  Info,
  KeyRound,
  Lock,
  ShieldCheck,
  Smartphone,
  Timer,
  Unlock,
  Upload,
} from 'lucide-react';
import { FileCard } from '../FileCards';

/**
 * Step 7 — Private Vault.
 *
 * SECURITY: the PIN/password is sent to the server over POST /api/vault/unlock
 * and verified there against a scrypt hash. This component never holds the
 * secret and never compares it. A successful unlock returns a short-lived token
 * which the app stores in memory only (never localStorage) and attaches to
 * vault requests. Vault file metadata is not part of /api/cloud/data, so a
 * locked vault shows nothing.
 */
export function VaultView({
  vaultConfig,
  vaultUnlocked,
  vaultFiles,
  vaultExpiresAt,
  vaultBusy,
  vaultError,
  vaultThrottle,
  isDark,
  interfaceStyle,
  onCreateVault,
  onUnlockVault,
  onLockVault,
  onUploadVaultClick,
  onPreviewFile,
  onToggleStar,
  onShareFile,
  onTrashFile,
  onRenameFile,
  onFileDetails,
  onMoveFiles,
  // Step 21 (Telefy-style E2E): all optional so older call sites keep working.
  onDownloadFile,
  onEnableE2E,
  onRecoverStart,
  onRecoverComplete,
  recoverySession = false,
  recoveryKeyToConfirm = null,
  onRecoveryKeyDismiss,
  vaultPreviewUrls,
}) {
  const [authType, setAuthType] = useState('pin');
  const [secret, setSecret] = useState('');
  const [confirmSecret, setConfirmSecret] = useState('');
  const [unlockInput, setUnlockInput] = useState('');
  const [localError, setLocalError] = useState('');
  const [countdown, setCountdown] = useState('');
  const unlockRef = useRef(null);

  // Step 21 UI state: 'unlock' | 'recover' on the locked screen, plus the
  // one-time recovery-key acknowledgement and the enable-E2E PIN prompt.
  const [mode, setMode] = useState('unlock');
  const [recoveryKeyInput, setRecoveryKeyInput] = useState('');
  const [recoverySecret, setRecoverySecret] = useState('');
  const [recoveryConfirm, setRecoveryConfirm] = useState('');
  const [showEnableE2E, setShowEnableE2E] = useState(false);
  const [enableSecret, setEnableSecret] = useState('');
  const [recoveryKeyAcked, setRecoveryKeyAcked] = useState(false);
  const [copied, setCopied] = useState(false);

  // When E2E flips on (enable succeeded) or the vault locks, settle the UI.
  useEffect(() => {
    if (vaultConfig?.e2e) {
      setShowEnableE2E(false);
      setEnableSecret('');
    }
  }, [vaultConfig?.e2e]);

  useEffect(() => {
    if (vaultUnlocked) {
      setMode('unlock');
      setRecoveryKeyInput('');
      setRecoverySecret('');
      setRecoveryConfirm('');
    }
  }, [vaultUnlocked]);

  const copyRecoveryKey = async () => {
    try {
      await navigator.clipboard.writeText(recoveryKeyToConfirm);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked — the key is still selectable on screen */
    }
  };

  const handleRecoverKeySubmit = (e) => {
    e.preventDefault();
    if (!recoveryKeyInput.trim()) {
      setLocalError('Enter your 32-character recovery key.');
      return;
    }
    setLocalError('');
    onRecoverStart?.(recoveryKeyInput.trim());
  };

  const handleRecoverPinSubmit = (e) => {
    e.preventDefault();
    if (vaultConfig?.kind === 'pin' && !/^\d{6,}$/.test(recoverySecret)) {
      setLocalError('New PIN must be at least 6 digits.');
      return;
    }
    if (vaultConfig?.kind === 'password' && recoverySecret.length < 6) {
      setLocalError('New password must be at least 6 characters.');
      return;
    }
    if (recoverySecret !== recoveryConfirm) {
      setLocalError('The two entries do not match.');
      return;
    }
    setLocalError('');
    onRecoverComplete?.({ secret: recoverySecret, confirm: recoveryConfirm });
  };

  const handleEnableSubmit = (e) => {
    e.preventDefault();
    if (!enableSecret) {
      setLocalError('Enter your current PIN or password.');
      return;
    }
    setLocalError('');
    onEnableE2E?.(enableSecret);
    setEnableSecret('');
  };

  const cardSurface =
    interfaceStyle === 'silver-glass'
      ? isDark
        ? 'silver-glass-card'
        : 'silver-glass-card-light'
      : isDark
        ? 'bg-[#17171a] border border-white/[0.06]'
        : 'bg-white border border-black/[0.06] shadow-sm';

  const infoBoxSurface = isDark
    ? 'bg-[#202024] border border-white/[0.05]'
    : 'bg-[#f4f5f7] border border-black/[0.04]';

  const inputSurface = isDark
    ? 'bg-[#252529] border border-white/[0.06] text-white placeholder:text-[#6c6d75]'
    : 'bg-[#f2f3f6] border border-black/[0.05] text-[#111113] placeholder:text-[#878b96]';

  const error = localError || vaultError || '';

  // Focus the unlock field so a keyboard user can type the PIN immediately.
  useEffect(() => {
    if (vaultConfig?.exists && !vaultUnlocked) unlockRef.current?.focus();
  }, [vaultConfig?.exists, vaultUnlocked]);

  // Show how long the unlock lasts, so the session expiring is never a surprise.
  useEffect(() => {
    if (!vaultUnlocked || !vaultExpiresAt) {
      setCountdown('');
      return undefined;
    }
    const tick = () => {
      const left = Math.max(0, Number(vaultExpiresAt) - Date.now());
      if (left <= 0) {
        setCountdown('expired');
        return;
      }
      const minutes = Math.floor(left / 60000);
      const seconds = Math.floor((left % 60000) / 1000);
      setCountdown(`${minutes}:${String(seconds).padStart(2, '0')}`);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [vaultUnlocked, vaultExpiresAt]);

  const handleSetup = (e) => {
    e.preventDefault();
    if (authType === 'pin' && !/^\d{6,}$/.test(secret)) {
      setLocalError('PIN must be at least 6 digits.');
      return;
    }
    if (authType === 'password' && secret.length < 6) {
      setLocalError('Password must be at least 6 characters.');
      return;
    }
    if (secret !== confirmSecret) {
      setLocalError('Entries do not match.');
      return;
    }
    setLocalError('');
    onCreateVault({ kind: authType, secret });
    setSecret('');
    setConfirmSecret('');
  };

  const handleUnlock = (e) => {
    e.preventDefault();
    if (!unlockInput) {
      setLocalError('Enter your PIN or password.');
      return;
    }
    setLocalError('');
    onUnlockVault(unlockInput);
    setUnlockInput('');
  };

  const lockedOut = vaultThrottle?.locked;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28 }}
      className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 xl:px-8 py-8"
      data-testid="vault-view"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
        <div>
          <div className={`inline-flex items-center gap-1.5 text-[11px] font-medium mb-1.5 ${isDark ? 'text-[#868790]' : 'text-[#6e727c]'}`}>
            <ShieldCheck className="w-3 h-3" />
            Server-verified access
          </div>
          <h1 className="text-[32px] font-bold tracking-[-0.03em] leading-tight">
            Private Vault
          </h1>
          <p className={`text-[12.5px] mt-1 ${isDark ? 'text-[#7c7d86]' : 'text-[#6e727c]'}`}>
            A second PIN/password check protects vault access inside your TaleCloud account.
          </p>
          <p className={`text-[11px] mt-1 ${isDark ? 'text-[#777984]' : 'text-[#777b84]'}`}>
            {vaultConfig?.e2e
              ? 'End-to-end encrypted: files are encrypted with AES-256 in this browser before upload — the server only stores ciphertext.'
              : 'Vault access is separately protected. End-to-end encryption can be enabled after unlocking.'}
          </p>
        </div>

        {vaultConfig?.exists && vaultUnlocked && (
          <div className="flex items-center gap-2">
            {countdown && countdown !== 'expired' && (
              <span
                data-testid="vault-countdown"
                className={`h-9 px-3 rounded-full text-[11.5px] font-medium inline-flex items-center gap-1.5 ${
                  isDark ? 'bg-white/[0.06] text-[#c7d2fe]' : 'bg-black/[0.04] text-[#334155]'
                }`}
                title="Unlock expires automatically"
              >
                <Timer className="w-3.5 h-3.5" />
                {countdown}
              </span>
            )}
            <button
              type="button"
              onClick={onLockVault}
              data-testid="vault-lock-button"
              className={`h-9 px-3.5 rounded-full text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                isDark
                  ? 'bg-[#1a1a1d] hover:bg-[#232328] border border-white/[0.06]'
                  : 'bg-white hover:bg-[#f2f3f5] border border-black/[0.06]'
              }`}
            >
              <Lock className="w-3.5 h-3.5" />
              Lock vault
            </button>
            <button
              type="button"
              onClick={onUploadVaultClick}
              className={`h-9 px-4 rounded-full text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                isDark ? 'bg-white text-[#111113] hover:bg-white/90' : 'bg-[#141416] text-white hover:bg-[#27272b]'
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              Upload
            </button>
          </div>
        )}
      </div>

      {/* Step 21: the 32-char recovery key is shown EXACTLY once, before
          anything else — setup and enable both route through this screen. */}
      {recoveryKeyToConfirm ? (
        <div className="max-w-[560px] mx-auto rounded-[24px] p-6 grid gap-4" data-testid="vault-recovery-key-screen">
          <div className="flex items-start gap-3">
            <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${isDark ? 'bg-amber-500/15 text-amber-400' : 'bg-amber-50 text-amber-600'}`}>
              <KeyRound className="w-4.5 h-4.5" />
            </div>
            <div>
              <h2 className="text-[15px] font-semibold mb-0.5">Save your recovery key</h2>
              <p className={`text-[11.5px] leading-relaxed ${isDark ? 'text-[#8e8f97]' : 'text-[#5e636e]'}`}>
                This key is shown <strong>only now</strong>. If you ever forget your PIN, it is the only way
                back into your vault — TaleCloud cannot reset it for you.
              </p>
            </div>
          </div>

          <div
            data-testid="vault-recovery-key"
            className={`rounded-xl px-4 py-3.5 text-center font-mono text-[15px] tracking-[0.12em] break-all select-all ${
              isDark ? 'bg-[#252529] border border-white/[0.08] text-white' : 'bg-[#f2f3f6] border border-black/[0.06] text-[#111113]'
            }`}
          >
            {recoveryKeyToConfirm}
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={copyRecoveryKey}
              data-testid="vault-recovery-key-copy"
              className={`h-9 px-4 rounded-full text-[12px] font-semibold cursor-pointer ${
                isDark ? 'bg-white/[0.07] hover:bg-white/[0.12] text-white' : 'bg-black/[0.05] hover:bg-black/[0.09] text-[#111113]'
              }`}
            >
              {copied ? 'Copied!' : 'Copy key'}
            </button>
          </div>

          <label className={`flex items-start gap-2.5 text-[11.5px] leading-relaxed cursor-pointer ${isDark ? 'text-[#8e8f97]' : 'text-[#5e636e]'}`}>
            <input
              type="checkbox"
              checked={recoveryKeyAcked}
              onChange={(e) => setRecoveryKeyAcked(e.target.checked)}
              data-testid="vault-recovery-key-ack"
              className="mt-0.5 shrink-0 cursor-pointer"
            />
            I have saved this recovery key somewhere safe (password manager, printed copy, etc.).
          </label>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={!recoveryKeyAcked}
              onClick={() => {
                setRecoveryKeyAcked(false);
                onRecoveryKeyDismiss?.();
              }}
              data-testid="vault-recovery-key-confirm"
              className={`h-10 px-5 rounded-full text-[12.5px] font-semibold cursor-pointer disabled:opacity-50 ${
                isDark ? 'bg-white text-[#111113] hover:bg-white/90' : 'bg-[#141416] text-white hover:bg-[#27272b]'
              }`}
            >
              Done — I have saved it
            </button>
          </div>
        </div>
      ) : (
      <>
      {/* State 1: no vault yet — create one */}
      {!vaultConfig?.exists && (
        <div className="max-w-[520px] mx-auto grid gap-5">
          <div className={`rounded-[24px] p-6 ${cardSurface}`}>
            <div className="flex items-start gap-3 mb-5">
              <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${isDark ? 'bg-blue-500/15 text-blue-400' : 'bg-blue-50 text-blue-600'}`}>
                <KeyRound className="w-4.5 h-4.5" />
              </div>
              <div>
                <h2 className="text-[15px] font-semibold mb-0.5">Create your vault</h2>
                <p className={`text-[11.5px] leading-relaxed ${isDark ? 'text-[#8e8f97]' : 'text-[#5e636e]'}`}>
                  Your PIN is checked on the server and stored only as a salted hash — never in plain text.
                </p>
              </div>
            </div>

            <div className={`rounded-xl p-3.5 flex items-start gap-3 mb-3 ${infoBoxSurface}`}>
              <Smartphone className={`w-4 h-4 shrink-0 mt-0.5 ${isDark ? 'text-[#9a9aa2]' : 'text-[#555]'}`} />
              <p className={`text-[11.5px] leading-[1.45] ${isDark ? 'text-[#8e8f97]' : 'text-[#5e636e]'}`}>
                <strong className={isDark ? 'text-white' : 'text-[#111]'}>One PIN everywhere.</strong>{' '}
                Use a private code you do not share with anyone. This code is separate from your account password.
              </p>
            </div>

            <div className={`rounded-xl p-3.5 flex items-start gap-3 ${infoBoxSurface}`}>
              <Info className={`w-4 h-4 shrink-0 mt-0.5 ${isDark ? 'text-[#9a9aa2]' : 'text-[#555]'}`} />
              <p className={`text-[11.5px] leading-[1.45] ${isDark ? 'text-[#8e8f97]' : 'text-[#5e636e]'}`}>
                <strong className={isDark ? 'text-white' : 'text-[#111]'}>Encrypted + recoverable.</strong>{' '}
                Files are encrypted in this browser before upload. You will get a 32-character recovery key,
                shown once — it is the only way back in if you forget your PIN.
              </p>
            </div>
          </div>

          <form onSubmit={handleSetup} className={`rounded-[24px] p-6 ${cardSurface}`}>
            <div className="flex items-center gap-2 mb-4">
              {[
                { id: 'pin', label: 'PIN (6+ digits)' },
                { id: 'password', label: 'Password' },
              ].map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => {
                    setAuthType(option.id);
                    setLocalError('');
                  }}
                  data-testid={`vault-type-${option.id}`}
                  className={`h-8 px-4 rounded-full text-[12px] font-semibold transition-colors cursor-pointer ${
                    authType === option.id
                      ? isDark ? 'bg-white text-[#111113]' : 'bg-[#141416] text-white'
                      : isDark ? 'text-[#9a9aa2] hover:text-white' : 'text-[#6e727c] hover:text-[#111]'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>

            <div className="space-y-3 mb-4">
              <div>
                <label className={`block text-[11px] font-medium mb-1.5 ${isDark ? 'text-[#9a9aa2]' : 'text-[#5e636e]'}`}>
                  {authType === 'pin' ? 'New PIN' : 'New password'}
                </label>
                <input
                  type="password"
                  inputMode={authType === 'pin' ? 'numeric' : 'text'}
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                  data-testid="vault-new-secret"
                  maxLength={256}
                  autoComplete="new-password"
                  className={`w-full h-11 px-4 rounded-2xl outline-none text-[13.5px] ${inputSurface}`}
                />
              </div>
              <div>
                <label className={`block text-[11px] font-medium mb-1.5 ${isDark ? 'text-[#9a9aa2]' : 'text-[#5e636e]'}`}>
                  Repeat it
                </label>
                <input
                  type="password"
                  inputMode={authType === 'pin' ? 'numeric' : 'text'}
                  value={confirmSecret}
                  onChange={(e) => setConfirmSecret(e.target.value)}
                  data-testid="vault-confirm-secret"
                  maxLength={256}
                  autoComplete="new-password"
                  className={`w-full h-11 px-4 rounded-2xl outline-none text-[13.5px] ${inputSurface}`}
                />
              </div>
            </div>

            {error && (
              <p role="alert" data-testid="vault-error" className="text-[11.5px] text-rose-400 mb-3">
                {error}
              </p>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={vaultBusy}
                data-testid="vault-create-button"
                className={`h-10 px-5 rounded-full text-[12.5px] font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60 ${
                  isDark ? 'bg-white text-[#111113] hover:bg-white/90' : 'bg-[#141416] text-white hover:bg-[#27272b]'
                }`}
              >
                <Lock className="w-3.5 h-3.5" />
                {vaultBusy ? 'Creating…' : 'Create vault'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* State 2: vault exists but is locked */}
      {vaultConfig?.exists && !vaultUnlocked && (
        <div className={`max-w-[420px] mx-auto rounded-[24px] p-6 text-center ${cardSurface}`} data-testid="vault-locked-screen">
          <div
            className={`w-12 h-12 rounded-full mx-auto mb-4 flex items-center justify-center ${
              isDark ? 'bg-white/[0.07]' : 'bg-black/[0.05]'
            }`}
          >
            <Lock className="w-5 h-5" />
          </div>
          <h2 className="text-[16px] font-semibold mb-1">
            {mode === 'recover' ? 'Recover your vault' : 'Vault is locked'}
          </h2>
          <p className={`text-[12px] mb-5 ${isDark ? 'text-[#7c7d86]' : 'text-[#6e727c]'}`}>
            {mode === 'unlock' && (
              <>Enter your {vaultConfig.kind === 'pin' ? 'PIN' : 'password'}. It is verified on the
              server, not in this browser.</>
            )}
            {mode === 'recover' && !recoverySession && (
              <>Enter the 32-character recovery key you saved when the vault was created.</>
            )}
            {mode === 'recover' && recoverySession && (
              <>Recovery key verified. Choose a new {vaultConfig.kind === 'pin' ? 'PIN' : 'password'}.</>
            )}
          </p>

          {lockedOut && (
            <div
              data-testid="vault-lockout"
              className={`mb-4 rounded-xl p-3 flex items-start gap-2.5 text-left ${
                isDark ? 'bg-rose-500/10 border border-rose-500/25' : 'bg-rose-50 border border-rose-200'
              }`}
            >
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <p className="text-[11.5px] leading-relaxed text-rose-400">
                Too many failed attempts. Try again in{' '}
                <strong>{Math.ceil((vaultThrottle?.retryAfterMs || 0) / 60000)} minute(s)</strong>.
              </p>
            </div>
          )}

          {mode === 'unlock' && (
            <>
              <form onSubmit={handleUnlock} className="space-y-3">
                <input
                  ref={unlockRef}
                  type="password"
                  value={unlockInput}
                  onChange={(e) => setUnlockInput(e.target.value)}
                  placeholder={vaultConfig.kind === 'pin' ? 'Enter PIN' : 'Enter password'}
                  data-testid="vault-unlock-input"
                  disabled={lockedOut}
                  className={`w-full h-11 px-4 rounded-2xl outline-none text-center text-[14px] ${inputSurface} disabled:opacity-50`}
                />
                {error && (
                  <p role="alert" data-testid="vault-error" className="text-[11.5px] text-rose-400">
                    {error}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={vaultBusy || lockedOut}
                  data-testid="vault-unlock-button"
                  className={`w-full h-10 rounded-full text-[12.5px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 ${
                    isDark ? 'bg-white text-[#111113]' : 'bg-[#141416] text-white'
                  }`}
                >
                  <Unlock className="w-3.5 h-3.5" />
                  {vaultBusy ? 'Checking…' : 'Unlock vault'}
                </button>
              </form>

              {/* Step 21: recovery is only offered when a recovery key exists
                  (E2E vaults). Legacy vaults have nothing to recover with. */}
              {vaultConfig?.e2e && (
                <button
                  type="button"
                  onClick={() => { setMode('recover'); setLocalError(''); }}
                  data-testid="vault-forgot-button"
                  className={`mt-3 text-[11.5px] underline underline-offset-2 cursor-pointer ${
                    isDark ? 'text-[#8b8cff] hover:text-white' : 'text-blue-600 hover:text-blue-800'
                  }`}
                >
                  Forgot your {vaultConfig.kind === 'pin' ? 'PIN' : 'password'}? Use your recovery key
                </button>
              )}
            </>
          )}

          {mode === 'recover' && !recoverySession && (
            <form onSubmit={handleRecoverKeySubmit} className="space-y-3">
              <input
                type="text"
                value={recoveryKeyInput}
                onChange={(e) => setRecoveryKeyInput(e.target.value)}
                placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
                data-testid="vault-recovery-input"
                disabled={lockedOut}
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                className={`w-full h-11 px-4 rounded-2xl outline-none text-center text-[13px] font-mono tracking-wider ${inputSurface} disabled:opacity-50`}
              />
              {error && (
                <p role="alert" data-testid="vault-error" className="text-[11.5px] text-rose-400">
                  {error}
                </p>
              )}
              <button
                type="submit"
                disabled={vaultBusy || lockedOut}
                data-testid="vault-recovery-verify-button"
                className={`w-full h-10 rounded-full text-[12.5px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 ${
                  isDark ? 'bg-white text-[#111113]' : 'bg-[#141416] text-white'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" />
                {vaultBusy ? 'Verifying…' : 'Verify recovery key'}
              </button>
              <button
                type="button"
                onClick={() => { setMode('unlock'); setLocalError(''); }}
                data-testid="vault-recovery-back"
                className={`w-full h-9 rounded-full text-[12px] font-medium cursor-pointer ${
                  isDark ? 'text-[#9a9aa2] hover:text-white' : 'text-[#6e727c] hover:text-[#111]'
                }`}
              >
                Back to unlock
              </button>
            </form>
          )}

          {mode === 'recover' && recoverySession && (
            <form onSubmit={handleRecoverPinSubmit} className="space-y-3">
              <input
                type="password"
                inputMode={vaultConfig.kind === 'pin' ? 'numeric' : 'text'}
                value={recoverySecret}
                onChange={(e) => setRecoverySecret(e.target.value)}
                placeholder={vaultConfig.kind === 'pin' ? 'New PIN (6+ digits)' : 'New password'}
                data-testid="vault-recovery-new-secret"
                maxLength={256}
                autoComplete="new-password"
                className={`w-full h-11 px-4 rounded-2xl outline-none text-center text-[14px] ${inputSurface}`}
              />
              <input
                type="password"
                inputMode={vaultConfig.kind === 'pin' ? 'numeric' : 'text'}
                value={recoveryConfirm}
                onChange={(e) => setRecoveryConfirm(e.target.value)}
                placeholder="Repeat the new secret"
                data-testid="vault-recovery-confirm-secret"
                maxLength={256}
                autoComplete="new-password"
                className={`w-full h-11 px-4 rounded-2xl outline-none text-center text-[14px] ${inputSurface}`}
              />
              {error && (
                <p role="alert" data-testid="vault-error" className="text-[11.5px] text-rose-400">
                  {error}
                </p>
              )}
              <button
                type="submit"
                disabled={vaultBusy}
                data-testid="vault-recovery-save-button"
                className={`w-full h-10 rounded-full text-[12.5px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 ${
                  isDark ? 'bg-white text-[#111113]' : 'bg-[#141416] text-white'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                {vaultBusy ? 'Saving…' : 'Set new PIN & unlock'}
              </button>
            </form>
          )}

          {vaultConfig.hint && (
            <p className={`mt-4 text-[11px] ${isDark ? 'text-[#6c6d75]' : 'text-[#878b96]'}`}>
              Hint: {vaultConfig.hint}
            </p>
          )}
        </div>
      )}

      {/* State 3: unlocked */}
      {vaultConfig?.exists && vaultUnlocked && (
        <div data-testid="vault-unlocked">
          {/* Step 21: encryption status — a badge when on, a one-PIN prompt
              when this vault was created before the E2E update. */}
          {vaultConfig?.e2e ? (
            <div
              className={`mb-4 rounded-xl px-3.5 py-2.5 flex items-center gap-2.5 ${infoBoxSurface}`}
              data-testid="vault-e2e-badge"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <p className={`text-[11.5px] ${isDark ? 'text-[#8e8f97]' : 'text-[#5e636e]'}`}>
                <strong className={isDark ? 'text-emerald-300' : 'text-emerald-600'}>End-to-end encrypted.</strong>{' '}
                Files are encrypted with AES-256 in this browser before upload — even the server only
                sees ciphertext. Decryption happens here, after unlock.
              </p>
            </div>
          ) : showEnableE2E ? (
            <form
              onSubmit={handleEnableSubmit}
              className={`mb-4 rounded-xl p-4 grid gap-3 ${infoBoxSurface}`}
              data-testid="vault-enable-e2e-form"
            >
              <p className={`text-[11.5px] leading-relaxed ${isDark ? 'text-[#8e8f97]' : 'text-[#5e636e]'}`}>
                <strong className={isDark ? 'text-white' : 'text-[#111]'}>Turn on end-to-end encryption.</strong>{' '}
                New uploads will be encrypted in this browser before they leave it. Existing files stay as
                they are. Enter your current {vaultConfig.kind === 'pin' ? 'PIN' : 'password'} to confirm —
                you will then receive a one-time recovery key.
              </p>
              <input
                type="password"
                inputMode={vaultConfig.kind === 'pin' ? 'numeric' : 'text'}
                value={enableSecret}
                onChange={(e) => setEnableSecret(e.target.value)}
                placeholder={`Current ${vaultConfig.kind === 'pin' ? 'PIN' : 'password'}`}
                data-testid="vault-enable-secret-input"
                maxLength={256}
                autoComplete="current-password"
                className={`w-full h-11 px-4 rounded-2xl outline-none text-center text-[14px] ${inputSurface}`}
              />
              {error && (
                <p role="alert" data-testid="vault-error" className="text-[11.5px] text-rose-400">
                  {error}
                </p>
              )}
              <div className="flex gap-2 justify-end">
                <button
                  type="button"
                  onClick={() => { setShowEnableE2E(false); setEnableSecret(''); setLocalError(''); }}
                  data-testid="vault-enable-cancel"
                  className={`h-9 px-4 rounded-full text-[12px] font-medium cursor-pointer ${
                    isDark ? 'text-[#9a9aa2] hover:text-white' : 'text-[#6e727c] hover:text-[#111]'
                  }`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={vaultBusy}
                  data-testid="vault-enable-button"
                  className={`h-9 px-4 rounded-full text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${
                    isDark ? 'bg-white text-[#111113] hover:bg-white/90' : 'bg-[#141416] text-white hover:bg-[#27272b]'
                  }`}
                >
                  <Lock className="w-3.5 h-3.5" />
                  {vaultBusy ? 'Enabling…' : 'Enable encryption'}
                </button>
              </div>
            </form>
          ) : (
            <div
              className={`mb-4 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 ${infoBoxSurface}`}
              data-testid="vault-e2e-offer"
            >
              <p className={`text-[11.5px] ${isDark ? 'text-[#8e8f97]' : 'text-[#5e636e]'}`}>
                This vault is <strong>not encrypted end-to-end yet</strong> — files are readable by the server.
              </p>
              <button
                type="button"
                onClick={() => { setShowEnableE2E(true); setLocalError(''); }}
                data-testid="vault-enable-e2e"
                className={`h-8 px-3.5 rounded-full text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                  isDark ? 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25' : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Enable encryption
              </button>
            </div>
          )}

          {vaultFiles.length === 0 ? (
            <div className="py-16 text-center">
              <div
                className={`w-12 h-12 rounded-full mx-auto mb-4 flex items-center justify-center ${
                  isDark ? 'bg-[#1a1a1d] text-emerald-400' : 'bg-black/[0.05] text-emerald-600'
                }`}
              >
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div className="text-[14.5px] font-semibold">Private Vault is unlocked</div>
              <p className={`text-[12px] mt-1.5 max-w-[280px] mx-auto leading-relaxed ${isDark ? 'text-[#6c6d75]' : 'text-[#878b96]'}`}>
                Files added here are stored separately from your cloud and only appear while the
                vault is unlocked.
              </p>
              <button
                type="button"
                onClick={onUploadVaultClick}
                className={`mt-5 h-9 px-4 rounded-full text-[12.5px] font-semibold inline-flex items-center gap-2 cursor-pointer ${
                  isDark ? 'bg-white text-[#111113]' : 'bg-[#141416] text-white'
                }`}
              >
                <Upload className="w-3.5 h-3.5" />
                Add file to vault
              </button>
            </div>
          ) : (
            <>
              <div className={`mb-4 rounded-xl px-3.5 py-2.5 flex items-center gap-2.5 ${infoBoxSurface}`}>
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <p className={`text-[11.5px] ${isDark ? 'text-[#8e8f97]' : 'text-[#5e636e]'}`}>
                  {vaultFiles.length} file{vaultFiles.length === 1 ? '' : 's'} in your vault · access
                  verified by the server
                </p>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3">
                {vaultFiles.map((file) => (
                  <FileCard
                    key={file.id}
                    // Step 21: e2e grid tiles use the decrypted object URL when
                    // ready (null → the card falls back to its category icon
                    // until prefetch finishes).
                    file={file.e2e ? { ...file, previewUrl: vaultPreviewUrls?.[file.id] || null } : file}
                    isDark={isDark}
                    interfaceStyle={interfaceStyle}
                    onPreview={onPreviewFile}
                    onToggleStar={onToggleStar}
                    onShare={onShareFile}
                    onTrash={onTrashFile}
                    onDetails={onFileDetails}
                    onRename={onRenameFile}
                    onMove={(target) => onMoveFiles?.([target])}
                    onDownload={onDownloadFile}
                  />
                ))}
              </div>
            </>
          )}
        </div>
      )}
      </>
      )}
    </motion.div>
  );
}
