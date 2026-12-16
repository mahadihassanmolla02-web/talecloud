import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Moon, Sun, UploadCloud, X } from 'lucide-react';
import { LandingPage } from './components/LandingPage';
import { AdminPanel } from './components/AdminPanel';
import { Sidebar } from './components/Sidebar';
import { MobileNav } from './components/MobileNav';
import { HomeView } from './components/views/HomeView';
import { FilesView } from './components/views/FilesView';
import { PhotosView } from './components/views/PhotosView';
import { GalleryView } from './components/views/GalleryView';
import { PeopleView } from './components/views/PeopleView';
import { StarredView } from './components/views/StarredView';
import { VaultView } from './components/views/VaultView';
import { TrashView } from './components/views/TrashView';
import { ShareDialog } from './components/ShareDialog';
import { InsightsView } from './components/views/InsightsView';
import { TelegramChatView } from './components/views/TelegramChatView';
import { RecentView, SharedView } from './components/views/LibraryViews';
import { SettingsView } from './components/views/SettingsView';
import {
  CommandSearchModal,
  FilePreviewModal,
  LinkChatModal,
  NewFolderModal,
  ProModal,
} from './components/Modals';
import { classifyFileType } from './data/mockData';
import { TelegramLogo } from './components/TelegramLogo';
import { UploadPanel } from './components/UploadPanel';
import OfflineBanner from './components/OfflineBanner';
import {
  markSnapshot,
  clearCachedUserData,
  getOfflineState,
  formatSnapshotAge,
} from './lib/offline.js';
import { MoveFolderDialog, RecolorFolderDialog, RenameFolderDialog } from './components/FolderDialogs';
import { FileDetailsDialog, MoveFileDialog, RenameFileDialog } from './components/FileDialogs';
import {
  cancelUploadSession,
  forgetResumeSession,
  rememberResumeSession,
  useUploadManager,
} from './lib/uploadManager';
import { entriesFromFileList, materializeFolderTree, resolveTargetFolderId } from './lib/folderUpload';
// Step 21 (Telefy-style E2E): the master key is generated, wrapped and used
// entirely inside this browser — the server only ever stores opaque wraps.
import {
  createVaultCrypto,
  unwrapMasterKey,
  wrapMasterKey,
  normalizeRecoveryKey,
  encryptFileForUpload,
  decryptFileBytes,
} from './lib/vaultCrypto';

export function App() {
  const [user, setUser] = useState(() => {
    try {
      const saved = localStorage.getItem('tale_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [showAdmin, setShowAdmin] = useState(false);
  const [adminToken, setAdminToken] = useState(
    () =>
      localStorage.getItem('tale_admin_token') ||
      sessionStorage.getItem('tale_admin_token') ||
      ''
  );
  const [appConfig, setAppConfig] = useState(null);

  const [activeTab, setActiveTab] = useState(() => {
    // Step 15: an installed app can be launched straight into a view from a
    // manifest shortcut (`/?tab=photos`). A URL parameter wins over the last
    // visited tab, otherwise the shortcut would open whatever tab was open last
    // and look broken.
    try {
      const requested = new URLSearchParams(window.location.search).get('tab');
      if (requested) return requested;
    } catch {
      // No URL access (tests); fall through to the saved tab.
    }
    try {
      const savedTab = localStorage.getItem('tale_active_tab');
      return savedTab || 'home';
    } catch {
      return 'home';
    }
  });
  const [activeFolderId, setActiveFolderId] = useState(null);

  const [themeMode, setThemeMode] = useState(
    () => localStorage.getItem('tale_theme_mode') || 'dark'
  ); // 'system' | 'light' | 'dark'
  const [systemPrefersDark, setSystemPrefersDark] = useState(true);
  const [interfaceStyle, setInterfaceStyle] = useState(
    () => localStorage.getItem('tale_interface_style') || 'paper'
  ); // 'paper' | 'silver-glass'

  const [files, setFiles] = useState([]);
  const [trashedFiles, setTrashedFiles] = useState([]);
  const [folders, setFolders] = useState([]);

  // Step 7 vault: the token lives in memory only — never localStorage, so a
  // reload always requires the PIN again.
  const [vaultConfig, setVaultConfig] = useState(null);
  const [vaultUnlocked, setVaultUnlocked] = useState(false);
  const [vaultFiles, setVaultFiles] = useState([]);
  const [vaultToken, setVaultToken] = useState(null);
  const [vaultExpiresAt, setVaultExpiresAt] = useState(null);
  const [vaultBusy, setVaultBusy] = useState(false);
  const [vaultError, setVaultError] = useState('');
  const [vaultThrottle, setVaultThrottle] = useState(null);

  // Step 21 E2E state — all memory-only, like the vault token:
  // - masterKeyRef: the AES-256 master key, unwrapped on unlock, never stored.
  // - vaultRecovery: in-flight recovery session { resetToken, kind, masterKey }.
  // - recoveryKeyToConfirm: the 32-char key shown EXACTLY once after setup /
  //   enable — dismissing it is the only way it leaves the screen.
  // - vaultPreviewUrls: decrypted object URLs for e2e grid thumbnails, revoked
  //   on lock.
  const masterKeyRef = useRef(null);
  const [vaultRecovery, setVaultRecovery] = useState(null);
  const [recoveryKeyToConfirm, setRecoveryKeyToConfirm] = useState(null);
  const [vaultPreviewUrls, setVaultPreviewUrls] = useState({});

  const [isPro, setIsPro] = useState(() => {
    try {
      const saved = localStorage.getItem('tale_user');
      return saved ? Boolean(JSON.parse(saved)?.isPro) : false;
    } catch {
      return false;
    }
  });
  const [isSyncing, setIsSyncing] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [commandOpen, setCommandOpen] = useState(false);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [linkChatOpen, setLinkChatOpen] = useState(false);
  const [proModalOpen, setProModalOpen] = useState(false);
  const [previewFile, setPreviewFile] = useState(null);
  const [previewSequence, setPreviewSequence] = useState([]);

  const [isDragging, setIsDragging] = useState(false);
  const [toast, setToast] = useState(null);
  const [uploadTarget, setUploadTarget] = useState('cloud');
  const [uploadPanelCollapsed, setUploadPanelCollapsed] = useState(false);
  const [uploadPanelHidden, setUploadPanelHidden] = useState(false);
  const [pendingUploads, setPendingUploads] = useState([]);
  const [resumeDismissed, setResumeDismissed] = useState(false);
  const [relinking, setRelinking] = useState(false);
  const [renameTarget, setRenameTarget] = useState(null);
  const [renameFileTarget, setRenameFileTarget] = useState(null);
  const [detailsFile, setDetailsFile] = useState(null);
  const [moveFilesTarget, setMoveFilesTarget] = useState(null);
  const [moveTarget, setMoveTarget] = useState(null);
  const [recolorTarget, setRecolorTarget] = useState(null);

  const fileInputRef = useRef(null);
  const folderInputRef = useRef(null);

  const fetchConfig = () => {
    fetch('/api/config')
      .then((r) => r.json())
      .then((d) => {
        if (d?.settings) setAppConfig(d.settings);
      })
      .catch(() => {});
  };

  // ---------------------------------------------------------------- Vault (Step 7)
  // Every vault call goes through the server. The browser never validates the
  // PIN itself and never persists the token.

  const vaultFetch = async (path, options = {}, token = vaultToken) => {
    const headers = { ...(options.body ? { 'content-type': 'application/json' } : {}), ...(options.headers || {}) };
    if (token) headers['x-vault-token'] = token;
    const response = await fetch(path, { ...options, headers });
    let payload = null;
    try { payload = await response.json(); } catch { payload = null; }
    return { status: response.status, body: payload };
  };

  const loadVaultStatus = () => {
    return fetch('/api/vault/status')
      .then((r) => r.json())
      .then((d) => {
        if (d?.exists !== undefined) {
          setVaultConfig({
            exists: Boolean(d.exists),
            kind: d.kind || 'pin',
            hint: d.hint || null,
            // Step 21: true when this vault holds client-wrapped keys.
            e2e: Boolean(d.e2e),
            createdAt: d.createdAt || null,
            lastUnlockedAt: d.lastUnlockedAt || null,
          });
        }
        if (d?.throttle) setVaultThrottle(d.throttle);
      })
      .catch(() => {
        // A network failure must not unlock anything; keep the vault locked.
        setVaultConfig({ exists: true, kind: 'pin', hint: null });
      });
  };

  // ---------------------------------------------------------------- E2E helpers (Step 21)

  const revokeVaultPreviewUrls = () => {
    Object.values(vaultPreviewUrls).forEach((url) => {
      try { URL.revokeObjectURL(url); } catch { /* already gone */ }
    });
    setVaultPreviewUrls({});
  };

  /** Drop the master key and every decrypted copy — called on lock/expiry. */
  const clearVaultSecrets = () => {
    masterKeyRef.current = null;
    setVaultRecovery(null);
    revokeVaultPreviewUrls();
  };

  /**
   * Fetch an e2e file's ciphertext with the vault token, decrypt it with the
   * in-memory master key, and cache the object URL for reuse (grid + modal +
   * download all share one decrypted copy per file per unlock session).
   */
  const decryptVaultFileUrl = async (file, tokenOverride) => {
    const cached = vaultPreviewUrls[file.id];
    if (cached) return cached;
    const mk = masterKeyRef.current;
    if (!mk) throw new Error('Vault is locked.');
    const endpoint = file.previewUrl || file.downloadUrl;
    if (!endpoint) throw new Error('Encrypted file has no fetch endpoint.');
    // tokenOverride: right after unlock the vaultToken state has not rendered
    // yet, so the caller passes the token it just received — otherwise the
    // first prefetches would 403 and never retry.
    const token = tokenOverride ?? vaultToken;
    const response = await fetch(endpoint, { headers: token ? { 'x-vault-token': token } : {} });
    if (!response.ok) {
      if (response.status === 403) throw new Error('Vault is locked — unlock to open this file.');
      throw new Error('Could not fetch the encrypted file.');
    }
    const { blob } = await decryptFileBytes(await response.blob(), mk);
    const url = URL.createObjectURL(blob);
    setVaultPreviewUrls((prev) => ({ ...prev, [file.id]: url }));
    return url;
  };

  /**
   * Decrypt e2e image thumbnails in the background after unlock, so the vault
   * grid shows real pictures instead of placeholders. Capped and sequential:
   * a vault of 1000 photos must not freeze the tab.
   */
  const prefetchVaultPreviews = async (list, token) => {
    if (!masterKeyRef.current || !Array.isArray(list)) return;
    const images = list.filter((f) => f.e2e && f.category === 'images').slice(0, 40);
    for (const image of images) {
      if (vaultPreviewUrls[image.id]) continue;
      try {
        // eslint-disable-next-line no-await-in-loop
        await decryptVaultFileUrl(image, token);
      } catch {
        break; // locked or network gone — stop quietly
      }
    }
  };

  const loadVaultFiles = async (token = vaultToken) => {
    if (!token) return [];
    const { status, body } = await vaultFetch('/api/vault/files', {}, token);
    if (status === 403) {
      // Token expired or was revoked: drop back to the locked screen.
      setVaultUnlocked(false);
      setVaultToken(null);
      setVaultExpiresAt(null);
      setVaultFiles([]);
      showToast('Vault locked — please unlock again.');
      return [];
    }
    if (status === 200 && Array.isArray(body?.files)) {
      setVaultFiles(body.files);
      if (body.expiresAt) setVaultExpiresAt(body.expiresAt);
      // Warm decrypted thumbnails for e2e images (fire-and-forget), passing
      // the token explicitly — the state variable is still stale here.
      prefetchVaultPreviews(body.files, token);
      return body.files;
    }
    return [];
  };

  const handleCreateVault = async ({ kind, secret }) => {
    setVaultBusy(true);
    setVaultError('');
    try {
      // Step 21: generate the master key + PIN/recovery wraps in the browser.
      // If WebCrypto is unavailable (plain-http dev), fall back to a legacy
      // vault instead of refusing to create one at all.
      let keyMaterial;
      let cryptoBundle = null;
      try {
        cryptoBundle = await createVaultCrypto(secret);
        keyMaterial = {
          pinWrap: cryptoBundle.pinWrap,
          recoveryWrap: cryptoBundle.recoveryWrap,
          recoveryKey: cryptoBundle.recoveryKey,
        };
      } catch {
        cryptoBundle = null;
        keyMaterial = undefined;
      }

      const { status, body } = await vaultFetch('/api/vault/setup', {
        method: 'POST',
        body: JSON.stringify(keyMaterial ? { kind, secret, keyMaterial } : { kind, secret }),
      });
      if (status === 201 && body?.token) {
        masterKeyRef.current = cryptoBundle ? cryptoBundle.masterKey : null;
        setVaultConfig({ exists: true, kind: body.kind || kind, hint: body.hint || null, e2e: Boolean(body.e2e) });
        setVaultToken(body.token);
        setVaultExpiresAt(body.expiresAt || Date.now() + 30 * 60 * 1000);
        setVaultUnlocked(true);
        setVaultError('');
        if (cryptoBundle) {
          // Shown exactly once — the only moment the raw key is on screen.
          setRecoveryKeyToConfirm(cryptoBundle.recoveryKey);
          showToast('Private Vault created — end-to-end encrypted.');
        } else {
          showToast('Private Vault created. (Encryption unavailable in this browser — legacy mode.)');
        }
        await loadVaultFiles(body.token);
      } else {
        setVaultError(body?.error || 'Could not create the vault.');
      }
    } catch {
      setVaultError('Network error — vault was not created.');
    } finally {
      setVaultBusy(false);
    }
  };

  const handleUnlockVault = async (secret) => {
    setVaultBusy(true);
    setVaultError('');
    try {
      const { status, body } = await vaultFetch('/api/vault/unlock', {
        method: 'POST',
        body: JSON.stringify({ secret }),
      });
      if (status === 200 && body?.token) {
        // Step 21: E2E vaults return the PIN wrap; the typed secret (still in
        // hand) derives the KEK and unwraps the master key locally. Fail closed:
        // an unwrap failure means the stored wraps don't match this secret, so
        // e2e files would be unopenable — refusing to unlock is honest.
        if (body?.crypto?.pinWrap) {
          const mk = await unwrapMasterKey(body.crypto.pinWrap, secret);
          if (!mk) {
            setVaultError('Vault key material is corrupted — unlock refused so no encrypted file is shown unreadable.');
            return;
          }
          masterKeyRef.current = mk;
        } else {
          masterKeyRef.current = null; // legacy vault: plaintext files only
        }
        setVaultToken(body.token);
        setVaultExpiresAt(body.expiresAt || Date.now() + 30 * 60 * 1000);
        setVaultUnlocked(true);
        setVaultThrottle({ locked: false, remaining: 5, retryAfterMs: 0 });
        setVaultError('');
        showToast('Private Vault unlocked.');
        await loadVaultFiles(body.token);
      } else if (status === 429) {
        setVaultThrottle({ locked: true, remaining: 0, retryAfterMs: body?.retryAfterMs || 300000 });
        setVaultError(body?.error || 'Too many attempts.');
      } else {
        if (typeof body?.remaining === 'number') {
          setVaultThrottle({ locked: Boolean(body?.code === 'VAULT_LOCKED_OUT'), remaining: body.remaining, retryAfterMs: body?.retryAfterMs || 0 });
        }
        setVaultError(body?.error || 'Incorrect PIN or password.');
      }
    } catch {
      setVaultError('Network error — vault stays locked.');
    } finally {
      setVaultBusy(false);
    }
  };

  const handleLockVault = () => {
    // Best effort server log; the real lock is dropping the in-memory token.
    vaultFetch('/api/vault/lock', { method: 'POST' }).catch(() => {});
    setVaultUnlocked(false);
    setVaultToken(null);
    setVaultExpiresAt(null);
    setVaultFiles([]);
    setVaultError('');
    clearVaultSecrets(); // Step 21: forget the master key + decrypted copies
    showToast('Private Vault locked.');
  };

  // ---------------------------------------------------------------- E2E: enable + recovery (Step 21)

  /**
   * Turn on E2E for a vault created before this update. The PIN is re-entered
   * (it is never retained after unlock) and verified server-side exactly like
   * an unlock; the wraps are generated here and never leave the browser in
   * plaintext. The recovery key is shown once afterwards.
   */
  const handleEnableE2E = async (secret) => {
    setVaultBusy(true);
    setVaultError('');
    try {
      const bundle = await createVaultCrypto(secret);
      const { status, body } = await vaultFetch('/api/vault/enable-e2e', {
        method: 'POST',
        body: JSON.stringify({
          secret,
          keyMaterial: {
            pinWrap: bundle.pinWrap,
            recoveryWrap: bundle.recoveryWrap,
            recoveryKey: bundle.recoveryKey,
          },
        }),
      });
      if (status === 200 && body?.exists) {
        masterKeyRef.current = bundle.masterKey;
        setVaultConfig((prev) => ({ ...(prev || {}), exists: true, e2e: true, kind: body.kind || prev?.kind || 'pin' }));
        setRecoveryKeyToConfirm(bundle.recoveryKey);
        setVaultError('');
        showToast('End-to-end encryption enabled.');
        await loadVaultFiles();
      } else if (status === 429) {
        setVaultThrottle({ locked: true, remaining: 0, retryAfterMs: body?.retryAfterMs || 300000 });
        setVaultError(body?.error || 'Too many attempts.');
      } else {
        if (typeof body?.remaining === 'number') {
          setVaultThrottle({ locked: Boolean(body?.code === 'VAULT_LOCKED_OUT'), remaining: body.remaining, retryAfterMs: body?.retryAfterMs || 0 });
        }
        setVaultError(body?.error || 'Could not enable encryption.');
      }
    } catch {
      setVaultError('Network error — encryption was not enabled.');
    } finally {
      setVaultBusy(false);
    }
  };

  /** Recovery step 1: verify the 32-char key, stash the reset session. */
  const handleRecoverStart = async (recoveryKey) => {
    setVaultBusy(true);
    setVaultError('');
    try {
      const { status, body } = await vaultFetch('/api/vault/recover', {
        method: 'POST',
        body: JSON.stringify({ recoveryKey }),
      });
      if (status === 200 && body?.resetToken && body?.crypto?.recoveryWrap) {
        // Wrap under the normalised key (as at setup) — the typed input may
        // carry dashes, spaces or lowercase.
        const mk = await unwrapMasterKey(body.crypto.recoveryWrap, normalizeRecoveryKey(recoveryKey) || recoveryKey);
        if (!mk) {
          setVaultError('Recovery key verified but the vault key could not be decrypted.');
          return;
        }
        setVaultRecovery({ resetToken: body.resetToken, kind: body.kind || 'pin', masterKey: mk });
        setVaultError('');
      } else if (status === 429) {
        setVaultThrottle({ locked: true, remaining: 0, retryAfterMs: body?.retryAfterMs || 300000 });
        setVaultError(body?.error || 'Too many attempts.');
      } else {
        if (typeof body?.remaining === 'number') {
          setVaultThrottle({ locked: Boolean(body?.code === 'VAULT_LOCKED_OUT'), remaining: body.remaining, retryAfterMs: body?.retryAfterMs || 0 });
        }
        setVaultError(body?.error || 'Incorrect recovery key.');
      }
    } catch {
      setVaultError('Network error — try again.');
    } finally {
      setVaultBusy(false);
    }
  };

  /** Recovery step 2: re-wrap the master key under the new PIN and swap it. */
  const handleRecoverComplete = async ({ secret, confirm }) => {
    if (!vaultRecovery) return;
    if (secret !== confirm) {
      setVaultError('The two PINs do not match.');
      return;
    }
    setVaultBusy(true);
    setVaultError('');
    try {
      const mk = vaultRecovery.masterKey;
      const pinWrap = await wrapMasterKey(mk, secret);
      const { status, body } = await vaultFetch('/api/vault/reset-secret', {
        method: 'POST',
        body: JSON.stringify({
          resetToken: vaultRecovery.resetToken,
          secret,
          kind: vaultRecovery.kind,
          crypto: { pinWrap },
        }),
      });
      if (status === 200 && body?.token) {
        masterKeyRef.current = mk;
        setVaultRecovery(null);
        setVaultToken(body.token);
        setVaultExpiresAt(body.expiresAt || Date.now() + 30 * 60 * 1000);
        setVaultUnlocked(true);
        setVaultThrottle({ locked: false, remaining: 5, retryAfterMs: 0 });
        setVaultConfig((prev) => ({ ...(prev || {}), exists: true, e2e: true, kind: body.kind || vaultRecovery.kind }));
        setVaultError('');
        showToast('New PIN set — vault unlocked.');
        await loadVaultFiles(body.token);
      } else if (status === 429) {
        setVaultThrottle({ locked: true, remaining: 0, retryAfterMs: body?.retryAfterMs || 300000 });
        setVaultError(body?.error || 'Too many attempts.');
      } else {
        setVaultError(body?.error || 'Could not reset the PIN — verify the recovery key again.');
        if (status === 403) setVaultRecovery(null); // expired: restart flow
      }
    } catch {
      setVaultError('Network error — PIN was not changed.');
    } finally {
      setVaultBusy(false);
    }
  };

  // Auto-lock when the server-side token expires.
  useEffect(() => {
    if (!vaultUnlocked || !vaultExpiresAt) return undefined;
    const remaining = Number(vaultExpiresAt) - Date.now();
    if (remaining <= 0) {
      handleLockVault();
      return undefined;
    }
    const id = setTimeout(() => {
      setVaultUnlocked(false);
      setVaultToken(null);
      setVaultExpiresAt(null);
      setVaultFiles([]);
      clearVaultSecrets(); // Step 21: expiry forgets the master key too
      showToast('Vault locked — unlock session expired.');
    }, remaining);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vaultUnlocked, vaultExpiresAt]);

  const loadCloudData = (targetUser = user) => {
    const uid = targetUser?.id || targetUser?.phone || targetUser?.handle;
    if (!uid) return Promise.resolve();
    return fetch(`/api/cloud/data?userId=${encodeURIComponent(uid)}`)
      .then((r) => {
        // Step 15: when the service worker answers from its cache it stamps the
        // response. Recording that timestamp is what lets the UI say "saved copy
        // from 2 hours ago" instead of silently showing stale files.
        //
        // Read defensively: a missing or partial headers object must never break
        // the file list. That would turn a cosmetic feature into "my files
        // disappeared".
        try {
          const cachedAt = r?.headers?.get?.('x-talecloud-cached-at') || null;
          markSnapshot({ cachedAt, fromCache: Boolean(cachedAt) });
        } catch (error) {
          // No headers available: treat it as a normal live response.
        }
        return r.json();
      })
      .then((d) => {
        if (Array.isArray(d?.folders)) setFolders(d.folders);
        if (Array.isArray(d?.files)) setFiles(d.files);
        if (Array.isArray(d?.trashedFiles)) setTrashedFiles(d.trashedFiles);
        // Vault files are deliberately absent from this payload; they require a
        // separate server-verified call (loadVaultFiles).
        if (Array.isArray(d?.pendingUploads)) setPendingUploads(d.pendingUploads);
      })
      .catch(() => {});
  };

  useEffect(() => {
    fetchConfig();
    if (user) {
      refreshUserPro(user);
      loadCloudData(user);
      loadVaultStatus();
    }
  }, []);

  useEffect(() => {
    try {
      if (user) {
        localStorage.setItem('tale_user', JSON.stringify(user));
        localStorage.setItem('tale_active_tab', activeTab);
      }
      localStorage.setItem('tale_theme_mode', themeMode);
      localStorage.setItem('tale_interface_style', interfaceStyle);
    } catch {
      // ignore storage quota errors
    }
  }, [user, activeTab, themeMode, interfaceStyle]);

  // Refresh user's Pro & Admin status when returning from Admin Panel, signing in, or reloading
  const refreshUserPro = (targetUser = user) => {
    if (!targetUser) return;
    const params = new URLSearchParams();
    if (targetUser.id) params.set('id', targetUser.id);
    if (targetUser.handle) params.set('handle', targetUser.handle);
    if (targetUser.phone) params.set('phone', targetUser.phone);
    fetch(`/api/pro/status?${params.toString()}`)
      .then((r) => r.json())
      .then((d) => {
        if (typeof d?.isPro === 'boolean') {
          setIsPro(d.isPro);
          setUser((prev) =>
            prev ? { ...prev, isPro: d.isPro, isAdmin: Boolean(d.isAdmin) } : prev
          );
          if (!d.isAdmin && activeTab === 'admin') {
            setActiveTab('home');
          }
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    setSystemPrefersDark(mq.matches);
    const listener = (e) => setSystemPrefersDark(e.matches);
    mq.addEventListener('change', listener);
    return () => mq.removeEventListener('change', listener);
  }, []);

  const isDark = themeMode === 'dark' || (themeMode === 'system' && systemPrefersDark);

  useEffect(() => {
    const handler = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (user && !showAdmin) setCommandOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [user, showAdmin]);

  const showToast = (message) => {
    setToast(message);
    setTimeout(() => {
      setToast((curr) => (curr === message ? null : curr));
    }, 2800);
  };

  const openAdminPanel = () => {
    if (!user?.isAdmin) return;
    setShowAdmin(true);
  };

  const closeAdminPanel = () => {
    setShowAdmin(false);
    fetchConfig();
    refreshUserPro();
  };

  const trackActivity = (action, details = '', meta = {}) => {
    if (!user) return;
    fetch('/api/activity', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: user.id,
        userName: user.name,
        userHandle: user.handle,
        userPhone: user.phone,
        action,
        details,
        meta,
      }),
    }).catch(() => {});
  };

  const handleSignOut = (msg = 'Signed out of Telegram session.') => {
    trackActivity('SIGN_OUT', 'User signed out');
    setUser(null);
    setShowAdmin(false);
    setAdminToken('');
    fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    // Step 15: a different account must never open to the previous account's
    // cached file list.
    clearCachedUserData();
    setIsPro(false);
    setFolders([]);
    setFiles([]);
    setTrashedFiles([]);
    setVaultFiles([]);
    setActiveTab('home');
    try {
      localStorage.removeItem('tale_user');
      localStorage.removeItem('tale_active_tab');
      localStorage.removeItem('tale_admin_token');
      sessionStorage.removeItem('tale_admin_token');
    } catch {
      // ignore
    }
    showToast(msg);
  };

  // ---------- Upload manager (chunked, resumable, retry, pause/resume) ----------
  const {
    tasks: uploadTasks,
    stats: uploadStats,
    enqueue: enqueueUploads,
    pauseAll: pauseAllUploads,
    resumeAll: resumeAllUploads,
    retryTask: retryUploadTask,
    retryAllFailed: retryAllFailedUploads,
    cancelTask: cancelUploadTask,
    clearCompleted: clearCompletedUploads,
  } = useUploadManager({
    // Vault uploads carry the unlock token; cloud uploads carry nothing extra.
    getExtraHeaders: (task) => (task?.target === 'vault' && vaultToken ? { 'x-vault-token': vaultToken } : {}),
    onCompleted: (result, task) => {
      const created = Array.isArray(result?.files) ? result.files : [];
      if (result?.createdFolder) {
        setFolders((prev) => (prev.some((folder) => folder.id === result.createdFolder.id) ? prev : [...prev, result.createdFolder]));
      }
      if (!created.length) return;
      if (task.target === 'vault') {
        setVaultFiles((prev) => [...created, ...prev]);
        trackActivity('VAULT_UPLOAD', `Uploaded ${task.name} to Private Vault`, { count: 1 });
      } else {
        setFiles((prev) => [...created.filter((file) => !prev.some((existing) => existing.id === file.id)), ...prev]);
        trackActivity('FILE_UPLOADED', `Uploaded ${task.name}`, { count: 1, toTelegram: Boolean(result.uploadedToTelegram) });
      }
    },
    onFailed: (error, task) => {
      showToast(`${task.name}: ${error?.message || 'Upload failed.'}`);
    },
  });

  const handleUploadFiles = async (fileList, target = uploadTarget, options = {}) => {
    const incoming = Array.from(fileList || []);
    if (!incoming.length) return;
    // Step 15: an upload cannot be queued offline — the bytes live on the
    // server, and silently retrying later is how you get duplicates. Refuse
    // early with a reason instead of failing halfway through.
    if (!getOfflineState().canWrite) {
      showToast('You are offline — uploads resume when the connection returns.');
      return;
    }
    if (incoming.length > 500) {
      showToast('আপনি একসঙ্গে সর্বোচ্চ ৫০০টি ফাইল আপলোড করতে পারবেন। বাকি ফাইলগুলো পরবর্তীতে আপলোড করুন।');
      return;
    }
    const maxBytes = 2 * 1024 * 1024 * 1024;
    const tooLarge = incoming.filter((file) => file.size > maxBytes);
    const accepted = incoming.filter((file) => file.size <= maxBytes);
    if (tooLarge.length) {
      showToast(`${tooLarge.length} file(s) exceed Telegram's 2 GB per-file limit and were skipped.`);
    }
    if (!accepted.length) return;

    // Step 21 (Telefy-style E2E): vault uploads are encrypted HERE, before the
    // bytes are handed to the upload manager — the server only ever receives
    // a TCE2 container. Cloud uploads are untouched, and a legacy vault (no
    // master key) keeps its old plaintext behaviour.
    let prepared = accepted.map((file) => ({ file }));
    const masterKey = target === 'vault' ? masterKeyRef.current : null;
    if (target === 'vault' && masterKey) {
      showToast(`Encrypting ${accepted.length} file(s) before upload…`);
      try {
        const encrypted = [];
        for (const file of accepted) {
          // eslint-disable-next-line no-await-in-loop
          encrypted.push({ file: await encryptFileForUpload(file, masterKey), e2e: true });
        }
        prepared = encrypted;
      } catch (error) {
        showToast(`Encryption failed — nothing was uploaded. ${error?.message || ''}`);
        return;
      }
    }

    enqueueUploads(prepared, {
      target,
      folderId: target === 'cloud' ? (options.folderId !== undefined ? options.folderId : activeFolderId) : null,
    });
    setUploadPanelCollapsed(false);
    setUploadPanelHidden(false);
  };

  /** Upload a whole directory tree (toolbar "Upload folder"). */
  const handleUploadFolder = async (fileList, { rootParentId = activeFolderId } = {}) => {
    const entries = entriesFromFileList(fileList).filter((entry) => entry.file.size <= 2 * 1024 * 1024 * 1024);
    if (!entries.length) {
      showToast('No files were found in that folder.');
      return;
    }
    const topLevelNames = new Set(
      entries.map((entry) => entry.relativePath.split('/')[0]).filter(Boolean)
    );
    if (topLevelNames.size !== 1) {
      showToast('Please select a single folder to upload.');
      return;
    }
    const rootName = [...topLevelNames][0];

    // Reuse an existing folder with the same name instead of duplicating it.
    const existingRoot = folders.find(
      (folder) =>
        String(folder.parentId || '') === String(rootParentId || '') &&
        folder.name.trim().toLowerCase() === rootName.trim().toLowerCase()
    );

    let foldersByPath;
    if (existingRoot) {
      foldersByPath = new Map([[rootName, existingRoot.id]]);
    } else {
      try {
        const rootFolder = await createFolderRequest({ name: rootName, color: '#3b82f6', parentId: rootParentId });
        setFolders((prev) => [...prev, rootFolder]);
        foldersByPath = new Map([[rootName, rootFolder.id]]);
      } catch (error) {
        showToast(error?.message || `Could not create "${rootName}".`);
        return;
      }
    }

    const tree = await materializeFolderTree({
      relativePaths: entries.map((entry) => entry.relativePath),
      existingFolders: folders,
      rootParentId,
      createFolder: async (name, parentId) => {
        const folder = await createFolderRequest({ name, color: '#3b82f6', parentId });
        setFolders((prev) => [...prev, folder]);
        return folder;
      },
    });
    tree.foldersByPath.forEach((folderId, pathValue) => {
      if (!foldersByPath.has(pathValue)) foldersByPath.set(pathValue, folderId);
    });

    const prepared = entries.map((entry) => ({
      file: entry.file,
      relativePath: entry.relativePath,
      folderId: resolveTargetFolderId(entry.relativePath, foldersByPath, rootParentId),
    }));
    enqueueUploads(prepared, { target: 'cloud', folderId: rootParentId });
    setUploadPanelCollapsed(false);
    setUploadPanelHidden(false);
    const createdCount = tree.created.length + (existingRoot ? 0 : 1);
    showToast(`Uploading "${rootName}" — ${prepared.length} file(s)${createdCount ? `, ${createdCount} new folder(s)` : ''}.`);
  };

  useEffect(() => {
    const hasActiveUpload = uploadTasks.some((task) =>
      ['Preparing', 'Uploading', 'Saving to Telegram'].includes(task.status) || task.status.startsWith('Uploading')
    );
    if (!hasActiveUpload) return undefined;
    const warnBeforeLeave = (event) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warnBeforeLeave);
    return () => window.removeEventListener('beforeunload', warnBeforeLeave);
  }, [uploadTasks]);

  const triggerUpload = (target = 'cloud') => {
    setUploadTarget(target);
    setTimeout(() => {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
        fileInputRef.current.click();
      }
    }, 0);
  };

  const triggerFolderUpload = () => {
    setTimeout(() => {
      if (folderInputRef.current) {
        folderInputRef.current.value = '';
        folderInputRef.current.click();
      }
    }, 0);
  };

  // Grid/list preference shared by Home and Files so the toolbar behaves the same.
  const [viewMode, setViewMode] = useState(() => {
    try {
      return localStorage.getItem('talecloud_view_mode') || 'grid';
    } catch {
      return 'grid';
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('talecloud_view_mode', viewMode);
    } catch {
      /* ignore quota errors */
    }
  }, [viewMode]);

  /** Dropping files onto a folder card uploads them into that folder. */
  const handleDropFilesIntoFolder = (fileList, folder) => {
    if (!folder?.id) return;
    handleUploadFiles(fileList, 'cloud', { folderId: folder.id });
    showToast(`Uploading into "${folder.name}".`);
  };

  const handleDropExistingFilesIntoFolder = async (ids, folder) => {
    if (!folder?.id || !Array.isArray(ids) || !ids.length) return;
    await handleBulkAction('move', ids, { folderId: folder.id });
  };

  /**
   * Refresh recovery: after a reload the server still holds unfinished chunk
   * sessions. Re-attach them to the upload queue so the user can continue from
   * the last saved chunk instead of re-sending the whole file.
   */
  const relinkPendingUploads = async () => {
    if (!pendingUploads.length || relinking) return;
    setRelinking(true);
    let linked = 0;
    for (const pending of pendingUploads) {
      try {
        if (pending.file) {
          enqueueUploads(
            [{ file: pending.file, folderId: pending.folderId }],
            { target: pending.target || 'cloud', folderId: pending.folderId }
          );
          linked += 1;
          continue;
        }
        rememberResumeSession(
          `${pending.name}::${pending.size}::0::`,
          { uploadId: pending.uploadId, fileName: pending.name, size: pending.size, savedAt: Date.now() }
        );
        if (pending.folderId || (pending.target && pending.target !== 'cloud')) {
          showToast(`"${pending.name}" keeps its original destination when re-selected.`);
        }
        linked += 1;
      } catch (error) {
        console.error('[TaleCloud] Could not relink upload:', error);
      }
    }
    setRelinking(false);
    setPendingUploads([]);
    showToast(
      linked
        ? `Re-attached ${linked} unfinished upload(s). Re-select the file to continue from where it stopped.`
        : 'No unfinished uploads could be re-attached.'
    );
  };

  const discardPendingUploads = async () => {
    for (const pending of pendingUploads) {
      try {
        await cancelUploadSession(pending.uploadId);
        forgetResumeSession(`${pending.name}::${pending.size}::0::`);
      } catch {
        /* best effort */
      }
    }
    setPendingUploads([]);
    setResumeDismissed(true);
    showToast('Discarded unfinished upload data.');
  };

  // ---------- Step 5: file rename / details / move / bulk actions ----------

  const handleRenameFile = async (file, nextName) => {
    const response = await fetch(`/api/cloud/files/${encodeURIComponent(file.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: nextName }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data?.file) throw new Error(data?.error || 'File could not be renamed.');
    setFiles((prev) => prev.map((item) => (item.id === data.file.id ? { ...item, ...data.file } : item)));
    setTrashedFiles((prev) => prev.map((item) => (item.id === data.file.id ? { ...item, ...data.file } : item)));
    setPreviewFile((curr) => (curr && curr.id === data.file.id ? { ...curr, ...data.file } : curr));
    setDetailsFile((curr) => (curr && curr.id === data.file.id ? { ...curr, ...data.file } : curr));
    showToast(`Renamed to "${data.file.name}".`);
    return data.file;
  };

  const openRenameFile = (file) => setRenameFileTarget(file);
  const openFileDetails = (file) => setDetailsFile(file);
  const openMoveFiles = (fileOrFiles) => {
    const list = Array.isArray(fileOrFiles) ? fileOrFiles : fileOrFiles ? [fileOrFiles] : [];
    if (!list.length) return;
    setMoveFilesTarget(list);
  };

  /** Bulk trash / restore / move / delete through the batch endpoint. */
  const handleBulkAction = async (action, ids, options = {}) => {
    if (!Array.isArray(ids) || !ids.length) return { succeeded: 0, failed: 0, results: [] };
    try {
      const response = await fetch('/api/cloud/files/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ids, ...(options.folderId !== undefined ? { folderId: options.folderId } : {}) }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data?.error || 'Bulk action failed.');

      if (action === 'trash') {
        const moved = ids.filter((id) => data.results.find((item) => item.id === id)?.ok);
        setFiles((prev) => {
          const moving = prev.filter((file) => moved.includes(file.id));
          const stampedAt = Date.now();
          setTrashedFiles((current) => [
            ...moving.map((file) => ({ ...file, trashed: true, trashedAt: stampedAt })),
            ...current,
          ]);
          return prev.filter((file) => !moved.includes(file.id));
        });
      }
      if (action === 'restore') {
        const restored = ids.filter((id) => data.results.find((item) => item.id === id)?.ok);
        setTrashedFiles((prev) => {
          const back = prev.filter((file) => restored.includes(file.id));
          setFiles((current) => [...back.map((file) => ({ ...file, trashed: false, trashedAt: null })), ...current]);
          return prev.filter((file) => !restored.includes(file.id));
        });
      }
      if (action === 'move') {
        const moved = data.results.filter((item) => item.ok && item.file);
        setFiles((prev) => prev.map((file) => {
          const match = moved.find((item) => item.id === file.id);
          return match ? { ...file, ...match.file } : file;
        }));
      }
      if (action === 'delete') {
        const removed = ids.filter((id) => data.results.find((item) => item.id === id)?.ok);
        setTrashedFiles((prev) => prev.filter((file) => !removed.includes(file.id)));
      }

      const verb = { trash: 'moved to Trash', restore: 'restored', move: 'moved', delete: 'deleted' }[action];
      if (data.failed) {
        showToast(`${data.succeeded} file(s) ${verb}; ${data.failed} failed. ${data.results.find((item) => !item.ok)?.error || ''}`.trim());
      } else {
        showToast(`${data.succeeded} file(s) ${verb}.`);
      }
      if (action === 'move' || action === 'delete') await loadCloudData(user);
      return data;
    } catch (error) {
      showToast(error?.message || 'Bulk action failed.');
      return { succeeded: 0, failed: ids.length, results: [] };
    }
  };

  const selectTab = (tab) => {
    if (tab === 'trash') {
      // Refresh on entry so "days left" always reflects the server's clock.
      loadTrash();
    }
    if (activeTab === 'admin' && tab !== 'admin') {
      fetchConfig();
      refreshUserPro();
    }
    setActiveTab(tab);
    // Switching to Files must keep the folder the user just opened from Home.
    // Leaving Files (or going Home) returns to the cloud root.
    if (tab !== 'files') setActiveFolderId(null);
  };

  const handleSync = async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    try {
      const response = await fetch('/api/cloud/sync', { method: 'POST' });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Telegram sync failed.');
      await loadCloudData(user);
      showToast(result.failedFolders?.length ? `Sync finished: ${result.added || 0} new, ${result.recovered || 0} recovered; ${result.failedFolders.length} folder(s) had errors.` : `Sync complete: ${result.added || 0} new file(s) found, ${result.recovered || 0} missing local copy/copies restored.`);
    } catch (error) {
      showToast(error?.message || 'Telegram sync failed.');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleBulkDownload = async (ids) => {
    if (!Array.isArray(ids) || !ids.length) return;
    try {
      const response = await fetch('/api/cloud/files/bulk-download', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || 'Could not prepare ZIP download.');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url; anchor.download = `talecloud-files-${Date.now()}.zip`;
      document.body.appendChild(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url);
      showToast(`${ids.length} file(s) downloaded as ZIP.`);
    } catch (error) { showToast(error?.message || 'Bulk download failed.'); }
  };

  /**
   * Low-level folder creation used by the New Folder dialog and the
   * "Upload folder" flow. Throws so the caller can show the real reason.
   */
  const createFolderRequest = async ({ name, color = '#3b82f6', parentId = null, linked = false }) => {
    const uid = user?.id || user?.phone || user?.handle || 'guest';
    const response = await fetch('/api/cloud/folders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: uid, name, color, linked, parentId }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data?.folder) {
      throw new Error(data?.details || data?.error || 'Folder could not be saved.');
    }
    if (data.telegramCreated) showToast(`Created private Telegram group folder "${name}".`);
    trackActivity('FOLDER_CREATED', `Created folder "${name}"`, {
      name,
      color,
      parentId,
      telegramCreated: Boolean(data.telegramCreated),
    });
    return data.folder;
  };

  const handleCreateFolder = async ({ name, color }) => {
    const freeLimit = appConfig?.features?.freeFolderLimit ?? 20;
    if (!isPro && folders.length >= freeLimit) {
      showToast(`Free plan is limited to ${freeLimit} folders. Upgrade to Pro for unlimited.`);
      setProModalOpen(true);
      return;
    }
    try {
      // New folders are created inside the folder the user is currently browsing.
      const folder = await createFolderRequest({
        name,
        color,
        parentId: activeTab === 'files' ? activeFolderId : null,
      });
      setFolders((prev) => [...prev, folder]);
      showToast(`Created folder "${name}".`);
    } catch (error) {
      console.error('[TaleCloud] Folder creation request failed:', error);
      showToast(error?.message || 'Folder could not be saved. Please check your connection and try again.');
    }
  };

  const patchFolder = async (folder, patch) => {
    const response = await fetch(`/api/cloud/folders/${encodeURIComponent(folder.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data?.folder) {
      throw new Error(data?.error || 'Folder could not be updated.');
    }
    setFolders((prev) => prev.map((item) => (item.id === data.folder.id ? { ...item, ...data.folder } : item)));
    return data.folder;
  };

  const handleRenameFolder = async (folder, patch) => {
    const updated = await patchFolder(folder, patch);
    if (patch.name) showToast(`Folder renamed to "${updated.name}".`);
    return updated;
  };

  const handleMoveFolder = async (folder, parentId) => {
    const targetFolder = parentId ? folders.find((item) => item.id === parentId) : null;
    const updated = await patchFolder(folder, { parentId: parentId || null });
    showToast(targetFolder ? `Moved "${updated.name}" into "${targetFolder.name}".` : `Moved "${updated.name}" to Cloud.`);
    return updated;
  };

  const handleLinkChat = async (chat) => {
    if (folders.some((f) => f.id === chat.id)) {
      showToast(`"${chat.name}" is already linked.`);
      return;
    }
    trackActivity('CHAT_LINKED', `Linked chat "${chat.name}"`, { chatId: chat.id });
    const uid = user?.id || user?.phone || user?.handle || 'guest';
    const fallbackFolder = {
      id: chat.id,
      name: chat.name,
      color: chat.color,
      linked: true,
      subtitle: `${chat.count} files · ${chat.type}`,
    };
    setFolders((prev) => [...prev, fallbackFolder]);
    fetch('/api/cloud/folders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: chat.id,
        userId: uid,
        name: chat.name,
        color: chat.color,
        linked: true,
      }),
    }).catch(() => {});
    showToast(`Linked "${chat.name}" as a read-only folder.`);
  };

  /**
   * Show a file in the preview modal. E2E vault images/videos are fetched and
   * decrypted first — the modal must never receive raw ciphertext as a URL.
   * Other e2e categories (docs, archives) open with metadata only; their
   * bytes are obtained through the download button, which decrypts too.
   */
  const openPreviewWithE2E = async (file, sequence) => {
    let display = file;
    if (file?.e2e && (file.category === 'images' || file.category === 'videos')) {
      try {
        const url = await decryptVaultFileUrl(file);
        display = { ...file, previewUrl: url };
      } catch (error) {
        showToast(error?.message || 'Could not decrypt this file.');
        return;
      }
    }
    if (sequence) setPreviewSequence(sequence);
    setPreviewFile(display);
  };

  const handleOpenFilePreview = (file) => {
    const sequence = [...files, ...trashedFiles]
      .filter((item, index, all) =>
        (item.category === 'images' || item.category === 'videos') &&
        all.findIndex((candidate) => candidate.id === item.id) === index
      )
      .sort((left, right) => Number(right.createdAt || 0) - Number(left.createdAt || 0));
    if (!sequence.some((item) => item.id === file.id)) sequence.unshift(file);
    openPreviewWithE2E(file, sequence);
  };

  const handlePreviewStep = (direction) => {
    if (!previewFile) return;
    const index = previewSequence.findIndex((item) => item.id === previewFile.id);
    const next = index + direction;
    if (index >= 0 && next >= 0 && next < previewSequence.length) {
      openPreviewWithE2E(previewSequence[next], null);
    }
  };

  /**
   * Download handler wired into FileCard + FilePreviewModal. For e2e files it
   * decrypts to a blob URL and saves; for everything else it is a no-op so the
   * plain `<a download>` keeps working unchanged.
   */
  const handleDownloadFile = async (file) => {
    if (!file?.e2e) return;
    try {
      const url = await decryptVaultFileUrl(file);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = file.name || 'encrypted-file';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } catch (error) {
      showToast(error?.message || 'Could not decrypt this file for download.');
    }
  };

  const handleDeleteFolder = async (folder) => {
    if (!folder?.id) return;
    const count = files.filter((file) => file.folderId === folder.id).length;
    const confirmed = window.confirm(
      `Delete folder "${folder.name}"? ${count} file(s) inside will be moved to the main Cloud view. Telegram files will not be deleted.`
    );
    if (!confirmed) return;
    try {
      const response = await fetch(`/api/cloud/folders/${encodeURIComponent(folder.id)}`, { method: 'DELETE' });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Folder could not be deleted.');
      setFolders((current) => current.filter((item) => item.id !== folder.id));
      setFiles((current) => current.map((file) =>
        file.folderId === folder.id ? { ...file, folderId: null, tgChatId: file.tgChatId || folder.tgChatId || null } : file
      ));
      setActiveFolderId((current) => current === folder.id ? null : current);
      showToast(`Folder "${folder.name}" deleted. Its files were kept in Cloud.`);
    } catch (error) {
      showToast(error?.message || 'Folder could not be deleted.');
    }
  };

  const handleToggleStar = (id) => {
    const currFile = files.find((f) => f.id === id);
    const nextStarred = currFile ? !currFile.starred : true;
    setFiles((prev) =>
      prev.map((f) => (f.id === id ? { ...f, starred: nextStarred } : f))
    );
    setPreviewFile((curr) =>
      curr && curr.id === id ? { ...curr, starred: nextStarred } : curr
    );
    fetch(`/api/cloud/files/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ starred: nextStarred }),
    }).catch(() => {});
  };

  // Step 9: sharing used to copy a URL that no route answered. It now opens a
  // dialog that creates a real, revocable link (expiry, download cap, password).
  const [shareTargetId, setShareTargetId] = useState(null);
  const [shareDialogOpen, setShareDialogOpen] = useState(false);

  const handleShareFile = (id) => {
    setShareTargetId(id);
    setShareDialogOpen(true);
  };

  const handleShared = () => {
    const target = files.find((f) => f.id === shareTargetId);
    if (target) {
      setFiles((prev) => prev.map((f) => (f.id === target.id ? { ...f, shared: true } : f)));
    }
    showToast('Share link created and copied.');
  };

  const handleChangeTag = (id, tag) => {
    setFiles((prev) => prev.map((f) => (f.id === id ? { ...f, tag } : f)));
    setPreviewFile((curr) => (curr && curr.id === id ? { ...curr, tag } : curr));
    fetch(`/api/cloud/files/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tag }),
    }).catch(() => {});
  };

  const handleTrashFile = async (id) => {
    const found = files.find((f) => f.id === id);
    if (found) {
      try {
        const response = await fetch(`/api/cloud/files/${encodeURIComponent(id)}`, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || 'Could not move file to Trash.');
        setFiles((prev) => prev.filter((f) => f.id !== id));
        setTrashedFiles((prev) => [{ ...found, trashed: true, trashedAt: Date.now() }, ...prev]);
        showToast(`Moved "${found.name}" to Trash.`);
        return true;
      } catch (error) { showToast(error?.message || 'Could not move file to Trash.'); return false; }
    } else {
      const foundVault = vaultFiles.find((f) => f.id === id);
      if (foundVault) {
        try {
          const response = await fetch(`/api/cloud/files/${encodeURIComponent(id)}`, {
            method: 'DELETE',
            credentials: 'same-origin',
            headers: vaultToken ? { 'x-vault-token': vaultToken } : {},
          });
          const result = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(result?.error || `Delete failed (HTTP ${response.status}).`);
          setVaultFiles((prev) => prev.filter((f) => f.id !== id));
          showToast(`Removed "${foundVault.name}" from Private Vault.`);
        } catch (error) {
          showToast(error?.message || 'Could not delete this file. Please check your connection and try again.');
          return false;
        }
      }
    }
  };

  const handleRestoreFile = async (id) => {
    const found = trashedFiles.find((f) => f.id === id);
    if (!found) return false;
    try {
      const response = await fetch(`/api/cloud/files/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trashed: false }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Could not restore file.');
      setTrashedFiles((prev) => prev.filter((f) => f.id !== id));
      setFiles((prev) => [{ ...found, trashed: false, trashedAt: null }, ...prev]);
      showToast(`Restored "${found.name}".`);
      return true;
    } catch (error) {
      showToast(error?.message || 'Could not restore file.');
      return false;
    }
  };

  const handleDeleteForever = async (id) => {
    try {
      const response = await fetch(`/api/cloud/files/${encodeURIComponent(id)}`, { method: 'DELETE', credentials: 'same-origin' });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Permanent delete failed.');
      setTrashedFiles((prev) => prev.filter((f) => f.id !== id));
      showToast('File deleted permanently.');
      return true;
    } catch (error) {
      showToast(error?.message || 'Could not delete file.');
      return false;
    }
  };

  // ---------------------------------------------------------------- Recycle Bin (Step 8)

  const [trashRetentionDays, setTrashRetentionDays] = useState(30);

  /** Pull the bin from the server so days-left and expiry are authoritative. */
  const loadTrash = async () => {
    try {
      const response = await fetch('/api/cloud/trash');
      if (!response.ok) return;
      const data = await response.json();
      if (Array.isArray(data?.items)) setTrashedFiles(data.items);
      if (data?.retentionDays) setTrashRetentionDays(Number(data.retentionDays));
    } catch {
      // Keep whatever we already show rather than blanking the bin.
    }
  };

  const handleEmptyTrash = async () => {
    try {
      const response = await fetch('/api/cloud/trash/empty', { method: 'POST' });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Could not empty the bin.');
      await loadTrash();
      if (result.failed) {
        const firstFailure = (result.results || []).find((item) => !item.ok);
        const detail = firstFailure?.error ? ` First error: ${firstFailure.error}` : '';
        showToast(`Removed ${result.succeeded} item(s). ${result.failed} were kept.${detail}`);
      } else {
        showToast(`Recycle bin emptied (${result.succeeded} item${result.succeeded === 1 ? '' : 's'}).`);
      }
      return result;
    } catch (error) {
      showToast(error?.message || 'Could not empty the bin.');
      return { succeeded: 0, failed: 0 };
    }
  };

  const handlePurgeSelected = async (ids) => {
    if (!ids?.length) return { succeeded: 0, failed: 0 };
    try {
      const response = await fetch('/api/cloud/trash/purge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Could not delete these items.');
      // Drop only the rows the server actually removed.
      const removedIds = new Set((result.results || []).filter((r) => r.ok).map((r) => r.id));
      setTrashedFiles((prev) => prev.filter((f) => !removedIds.has(f.id)));
      if (result.failed) {
        const firstFailure = (result.results || []).find((item) => !item.ok);
        const detail = firstFailure?.error ? ` First error: ${firstFailure.error}` : '';
        showToast(`Deleted ${result.succeeded}. ${result.failed} were kept.${detail}`);
      } else {
        showToast(`Deleted ${result.succeeded} item${result.succeeded === 1 ? '' : 's'} permanently.`);
      }
      return result;
    } catch (error) {
      showToast(error?.message || 'Could not delete these items.');
      return { succeeded: 0, failed: ids.length };
    }
  };

  const handleChangeInterface = (style) => {
    const proOnly = appConfig?.features?.silverGlassProOnly ?? true;
    if (style === 'silver-glass' && proOnly && !isPro) {
      setInterfaceStyle(style);
      showToast('Silver Glass preview enabled (Pro unlocks permanent use).');
      return;
    }
    setInterfaceStyle(style);
  };

  // Render Admin Panel ONLY if logged in as admin phone (01876598567)
  if (showAdmin && user?.isAdmin) {
    return (
      <>
        <AdminPanel
          isDark={isDark}
          initialToken={adminToken}
          adminPhone={user?.phone || ''}
          onBack={closeAdminPanel}
          onConfigUpdated={(nextSettings) => setAppConfig(nextSettings)}
          onShowToast={showToast}
        />
        <AnimatePresence>
          {toast && (
            <motion.div
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.96 }}
              className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-full text-[12.5px] font-medium shadow-xl border bg-[#1f1f24] border-white/10 text-white"
            >
              {toast}
            </motion.div>
          )}
        </AnimatePresence>
      </>
    );
  }

  // Show Landing Page if not signed in
  if (!user) {
    return (
      <>
        <LandingPage
          appConfig={appConfig}
          onSignIn={(userData) => {
            setUser(userData);
            try {
              localStorage.setItem('tale_user', JSON.stringify(userData));
              localStorage.setItem('tale_active_tab', 'home');
              localStorage.removeItem('tale_tg_session');
            } catch {
              // ignore
            }
            if (userData?.adminToken) {
              setAdminToken(userData.adminToken);
              localStorage.setItem('tale_admin_token', userData.adminToken);
              sessionStorage.setItem('tale_admin_token', userData.adminToken);
            } else {
              setAdminToken('');
              localStorage.removeItem('tale_admin_token');
              sessionStorage.removeItem('tale_admin_token');
            }
            if (typeof userData?.isPro === 'boolean') {
              setIsPro(userData.isPro);
            } else {
              refreshUserPro(userData);
            }
            loadCloudData(userData);
            setActiveTab('home');
          }}
          onOpenProModal={() => setProModalOpen(true)}
        />
        <ProModal
          open={proModalOpen}
          onClose={() => setProModalOpen(false)}
          isDark={false}
          isPro={isPro}
          user={user}
          appConfig={appConfig}
          onActivatePro={(msg) => {
            setIsPro(true);
            showToast(msg || 'Tale Pro Lifetime activated!');
          }}
          onShowToast={showToast}
        />
        <AnimatePresence>
          {toast && (
            <motion.div
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.96 }}
              className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-full text-[12.5px] font-medium shadow-xl border bg-[#141416] border-black/10 text-white"
            >
              {toast}
            </motion.div>
          )}
        </AnimatePresence>
      </>
    );
  }

  const appBg = isDark
    ? interfaceStyle === 'silver-glass'
      ? 'bg-gradient-to-br from-[#0e1015] via-[#12141b] to-[#0a0b0e] text-white'
      : 'bg-[#0e0e10] text-white'
    : interfaceStyle === 'silver-glass'
      ? 'bg-gradient-to-br from-[#e7ecf4] via-[#f2f5fa] to-[#dce3ee] text-[#111113]'
      : 'bg-[#f8f9fb] text-[#111113]';

  return (
    <div className={`min-h-screen transition-colors duration-300 ${appBg}`}>
      {/* Step 15: the connection strip sits above the whole shell, so it is
          visible in every view including the vault and admin panel. */}
      <OfflineBanner />
      <div
        className="min-h-screen flex"
        onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        if (e.dataTransfer?.files?.length) {
          handleUploadFiles(
            e.dataTransfer.files,
            activeTab === 'vault' && vaultUnlocked ? 'vault' : 'cloud'
          );
        }
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        data-testid="file-input"
        onChange={(e) => handleUploadFiles(e.target.files, uploadTarget)}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        webkitdirectory=""
        directory=""
        className="hidden"
        data-testid="folder-input"
        onChange={(e) => handleUploadFolder(e.target.files, { rootParentId: activeTab === 'files' ? activeFolderId : null })}
      />

      <Sidebar
        activeTab={activeTab}
        onSelectTab={selectTab}
        user={user}
        isDark={isDark}
        isPro={isPro}
        onOpenPro={() => setProModalOpen(true)}
        onSignOut={() => handleSignOut('Signed out of Telegram session.')}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <div className="lg:hidden h-14 px-5 flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              setActiveTab('home');
              setActiveFolderId(null);
            }}
            className="flex items-center gap-2.5 cursor-pointer"
          >
            <TelegramLogo variant="blue" size={26} />
            <span className="text-[14.5px] font-bold tracking-tight">Tale Cloud</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              onClick={() => setThemeMode(isDark ? 'light' : 'dark')}
              className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                isDark
                  ? 'bg-[#1a1a1d] hover:bg-[#232327] text-[#d4d4d8] border border-white/[0.06]'
                  : 'bg-black/[0.05] hover:bg-black/[0.09] text-[#1f232b]'
              }`}
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              title={user?.name || 'Settings'}
              onClick={() => setActiveTab('settings')}
              className={`w-9 h-9 rounded-full flex items-center justify-center text-[11.5px] font-bold transition-colors cursor-pointer ${
                isDark
                  ? 'bg-[#1d2745] text-[#8cb4ff] hover:bg-[#243157]'
                  : 'bg-[#3b82f6]/15 text-[#2563eb] hover:bg-[#3b82f6]/25'
              }`}
            >
              {(user?.name || 'Mahadi Hassan Molla')
                .split(' ')
                .filter(Boolean)
                .slice(0, 2)
                .map((w) => w[0].toUpperCase())
                .join('') || 'MH'}
            </button>
          </div>
        </div>

        <main className="flex-1 pb-28 lg:pb-16">
          {activeTab === 'home' && (
            <HomeView
              user={user}
              files={files}
              folders={folders}
              isDark={isDark}
              interfaceStyle={interfaceStyle}
              isSyncing={isSyncing}
              onUploadClick={() => triggerUpload('cloud')}
              onUploadFolder={triggerFolderUpload}
              onNewFolder={() => setNewFolderOpen(true)}
              onSync={handleSync}
              onLinkChat={() => setLinkChatOpen(true)}
              viewMode={viewMode}
              onToggleView={() => setViewMode((mode) => (mode === 'grid' ? 'list' : 'grid'))}
              onRenameFolder={setRenameTarget}
              onRecolorFolder={setRecolorTarget}
              onMoveFolder={setMoveTarget}
              onDropFilesIntoFolder={handleDropFilesIntoFolder}
              onRenameFile={openRenameFile}
              onFileDetails={openFileDetails}
              onMoveFiles={openMoveFiles}
              onOpenCommandSearch={() => setCommandOpen(true)}
              onNavigate={setActiveTab}
              onSelectFolder={setActiveFolderId}
              onPreviewFile={handleOpenFilePreview}
              onToggleStar={handleToggleStar}
              onShareFile={handleShareFile}
              onTrashFile={handleTrashFile}
              onDeleteFolder={handleDeleteFolder}
            />
          )}

          {activeTab === 'files' && (
            <FilesView
              files={files}
              folders={folders}
              activeFolderId={activeFolderId}
              onSelectFolder={setActiveFolderId}
              isDark={isDark}
              interfaceStyle={interfaceStyle}
              isSyncing={isSyncing}
              onUploadClick={() => triggerUpload('cloud')}
              onUploadFolder={triggerFolderUpload}
              onNewFolder={() => setNewFolderOpen(true)}
              onSync={handleSync}
              onNavigate={setActiveTab}
              onPreviewFile={handleOpenFilePreview}
              onToggleStar={handleToggleStar}
              onShareFile={handleShareFile}
              onTrashFile={handleTrashFile}
              onDeleteFolder={handleDeleteFolder}
              onBulkDownload={handleBulkDownload}
              onRenameFolder={setRenameTarget}
              onRecolorFolder={setRecolorTarget}
              onMoveFolder={setMoveTarget}
              onDropFilesIntoFolder={handleDropFilesIntoFolder}
              onDropExistingFilesIntoFolder={handleDropExistingFilesIntoFolder}
            />
          )}

          {activeTab === 'photos' && (
            <GalleryView
              files={files}
              folders={folders}
              isDark={isDark}
              onUploadClick={() => triggerUpload('cloud')}
              onNavigate={setActiveTab}
              onPreviewFile={handleOpenFilePreview}
            />
          )}

          {activeTab === 'videos' && (
            <GalleryView
              files={files}
              folders={folders}
              isDark={isDark}
              onUploadClick={() => triggerUpload('cloud')}
              onNavigate={setActiveTab}
              onPreviewFile={handleOpenFilePreview}
            />
          )}

          {activeTab === 'people' && (
            <PeopleView
              files={files}
              isDark={isDark}
              interfaceStyle={interfaceStyle}
              onNavigate={setActiveTab}
            />
          )}

          {activeTab === 'starred' && (
            <StarredView
              files={files}
              isDark={isDark}
              interfaceStyle={interfaceStyle}
              onNavigate={setActiveTab}
              onPreviewFile={handleOpenFilePreview}
              onToggleStar={handleToggleStar}
              onShareFile={handleShareFile}
              onTrashFile={handleTrashFile}
            />
          )}

          {activeTab === 'vault' && (
            <VaultView
              vaultConfig={vaultConfig}
              vaultUnlocked={vaultUnlocked}
              vaultFiles={vaultFiles}
              vaultExpiresAt={vaultExpiresAt}
              vaultBusy={vaultBusy}
              vaultError={vaultError}
              vaultThrottle={vaultThrottle}
              isDark={isDark}
              interfaceStyle={interfaceStyle}
              onCreateVault={handleCreateVault}
              onUnlockVault={handleUnlockVault}
              onLockVault={handleLockVault}
              onUploadVaultClick={() => triggerUpload('vault')}
              onPreviewFile={handleOpenFilePreview}
              onToggleStar={handleToggleStar}
              onShareFile={handleShareFile}
              onTrashFile={handleTrashFile}
              onRenameFile={openRenameFile}
              onFileDetails={openFileDetails}
              onMoveFiles={openMoveFiles}
              onDownloadFile={handleDownloadFile}
              onEnableE2E={handleEnableE2E}
              onRecoverStart={handleRecoverStart}
              onRecoverComplete={handleRecoverComplete}
              recoverySession={Boolean(vaultRecovery)}
              recoveryKeyToConfirm={recoveryKeyToConfirm}
              onRecoveryKeyDismiss={() => setRecoveryKeyToConfirm(null)}
              vaultPreviewUrls={vaultPreviewUrls}
            />
          )}

          {activeTab === 'recent' && (
            <RecentView
              files={files}
              isDark={isDark}
              interfaceStyle={interfaceStyle}
              onNavigate={setActiveTab}
              onPreviewFile={handleOpenFilePreview}
              onToggleStar={handleToggleStar}
              onShareFile={handleShareFile}
              onTrashFile={handleTrashFile}
              onDetails={openFileDetails}
              onRename={openRenameFile}
              onMove={openMoveFiles}
            />
          )}

          {activeTab === 'shared' && (
            <SharedView
              files={files}
              isDark={isDark}
              interfaceStyle={interfaceStyle}
              onNavigate={setActiveTab}
              onPreviewFile={handleOpenFilePreview}
              onToggleStar={handleToggleStar}
              onShareFile={handleShareFile}
              onTrashFile={handleTrashFile}
            />
          )}

          {activeTab === 'trash' && (
            <TrashView
              trashedFiles={trashedFiles}
              folders={folders}
              isDark={isDark}
              interfaceStyle={interfaceStyle}
              retentionDays={trashRetentionDays}
              onNavigate={setActiveTab}
              onPreviewFile={handleOpenFilePreview}
              onRestoreFile={handleRestoreFile}
              onDeleteForever={handleDeleteForever}
              onEmptyTrash={handleEmptyTrash}
              onPurgeSelected={handlePurgeSelected}
              onBulkDownload={handleBulkDownload}
              onRefresh={loadTrash}
            />
          )}

          <ShareDialog
            open={shareDialogOpen}
            file={files.find((f) => f.id === shareTargetId) || trashedFiles.find((f) => f.id === shareTargetId)}
            isDark={isDark}
            onClose={() => setShareDialogOpen(false)}
            onShared={handleShared}
          />

          {activeTab === 'insights' && (
            <InsightsView isDark={isDark} onNavigate={setActiveTab} />
          )}

          {activeTab === 'chat' && (
            <TelegramChatView isDark={isDark} />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              user={user}
              files={files}
              folders={folders}
              trashedFiles={trashedFiles}
              themeMode={themeMode}
              onChangeTheme={setThemeMode}
              interfaceStyle={interfaceStyle}
              onChangeInterface={handleChangeInterface}
              isDark={isDark}
              isPro={isPro}
              appConfig={appConfig}
              isSyncing={isSyncing}
              onSync={handleSync}
              onLinkChat={() => setLinkChatOpen(true)}
              onSignOut={() => handleSignOut('Signed out.')}
              onOpenPro={() => setProModalOpen(true)}
              onNavigate={setActiveTab}
              onShowToast={showToast}
            />
          )}

          {activeTab === 'admin' && user?.isAdmin && (
            <AdminPanel
              embedded
              isDark={isDark}
              initialToken={adminToken}
              adminPhone={user?.phone || ''}
              onBack={() => setActiveTab('home')}
              onConfigUpdated={(nextSettings) => {
                setAppConfig(nextSettings);
                refreshUserPro();
              }}
              onShowToast={showToast}
            />
          )}
        </main>
      </div>

      {!resumeDismissed && pendingUploads.length > 0 && uploadTasks.length === 0 && (
        <div
          className={`fixed bottom-24 lg:bottom-6 right-5 z-[55] w-[min(370px,calc(100vw-2.5rem))] rounded-2xl border p-4 shadow-2xl backdrop-blur-xl ${
            isDark ? 'bg-[#0b1220]/97 border-blue-400/25 text-white' : 'bg-white border-blue-500/25 text-[#0f172a]'
          }`}
          data-testid="resume-uploads-banner"
        >
          <div className="flex items-start gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-blue-500/15 text-blue-400 flex items-center justify-center shrink-0">
              <UploadCloud className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="text-[12.5px] font-semibold">Unfinished uploads</div>
              <p className={`text-[11px] mt-1 leading-relaxed ${isDark ? 'text-white/60' : 'text-black/60'}`}>
                {pendingUploads.length} upload{pendingUploads.length === 1 ? '' : 's'} stopped part-way ({pendingUploads.slice(0, 2).map((item) => item.name).join(', ')}{pendingUploads.length > 2 ? '…' : ''}).
                The received 8 MB chunks are kept on the server for 48 hours.
              </p>
              <div className="flex items-center gap-2 mt-2.5">
                <button
                  type="button"
                  onClick={relinkPendingUploads}
                  disabled={relinking}
                  data-testid="resume-uploads-button"
                  className="h-7 px-3 rounded-full bg-blue-500 hover:bg-blue-400 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-60"
                >
                  {relinking ? 'Re-attaching…' : 'Continue uploads'}
                </button>
                <button
                  type="button"
                  onClick={discardPendingUploads}
                  data-testid="discard-uploads-button"
                  className={`h-7 px-3 rounded-full text-[11px] font-medium cursor-pointer ${
                    isDark ? 'bg-white/10 hover:bg-white/15' : 'bg-black/[0.06] hover:bg-black/10'
                  }`}
                >
                  Discard
                </button>
                <button
                  type="button"
                  onClick={() => setResumeDismissed(true)}
                  aria-label="Dismiss unfinished uploads banner"
                  className={`h-7 w-7 rounded-full flex items-center justify-center cursor-pointer ${
                    isDark ? 'hover:bg-white/10 text-white/60' : 'hover:bg-black/5 text-black/50'
                  }`}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <MobileNav
        activeTab={activeTab}
        onSelectTab={selectTab}
        user={user}
        isDark={isDark}
        isPro={isPro}
        onOpenPro={() => setProModalOpen(true)}
        onSignOut={() => handleSignOut('Signed out of Telegram session.')}
      />

      <AnimatePresence>
        {isDragging && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-blue-500/15 backdrop-blur-sm border-2 border-dashed border-blue-400 m-4 rounded-3xl flex flex-col items-center justify-center pointer-events-none"
          >
            <div className="w-16 h-16 rounded-full bg-blue-500 text-white flex items-center justify-center mb-3 shadow-lg">
              <UploadCloud className="w-8 h-8" />
            </div>
            <div className="text-[18px] font-bold">Drop files to upload to Telegram</div>
            <div className="text-[13px] opacity-75 mt-1">Up to 2 GB per file</div>
          </motion.div>
        )}
      </AnimatePresence>

      <CommandSearchModal
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        files={files}
        folders={folders}
        isDark={isDark}
        onSelectFolder={setActiveFolderId}
        onPreviewFile={handleOpenFilePreview}
        onNavigate={setActiveTab}
      />

      {!uploadPanelHidden && (
        <UploadPanel
          tasks={uploadTasks}
          stats={uploadStats}
          isDark={isDark}
          collapsed={uploadPanelCollapsed}
          onToggleCollapse={() => setUploadPanelCollapsed((value) => !value)}
          onPauseAll={pauseAllUploads}
          onResumeAll={resumeAllUploads}
          onRetryTask={retryUploadTask}
          onRetryAllFailed={retryAllFailedUploads}
          onCancelTask={cancelUploadTask}
          onClearCompleted={() => {
            clearCompletedUploads();
            setUploadPanelHidden(false);
          }}
          onClose={() => setUploadPanelHidden(true)}
        />
      )}

      <NewFolderModal
        open={newFolderOpen}
        onClose={() => setNewFolderOpen(false)}
        onCreate={handleCreateFolder}
        isDark={isDark}
        isPro={isPro}
        appConfig={appConfig}
      />

      <LinkChatModal
        open={linkChatOpen}
        onClose={() => setLinkChatOpen(false)}
        onLink={handleLinkChat}
        isDark={isDark}
        isPro={isPro}
        appConfig={appConfig}
      />

      <ProModal
        open={proModalOpen}
        onClose={() => setProModalOpen(false)}
        isDark={isDark}
        isPro={isPro}
        user={user}
        appConfig={appConfig}
        onActivatePro={(msg) => {
          setIsPro(true);
          showToast(msg || 'Tale Pro Lifetime activated!');
        }}
        onShowToast={showToast}
      />

      <FilePreviewModal
        file={previewFile}
        onClose={() => setPreviewFile(null)}
        isDark={isDark}
        onPrevious={() => handlePreviewStep(-1)}
        onNext={() => handlePreviewStep(1)}
        hasPrevious={previewSequence.findIndex((item) => item.id === previewFile?.id) > 0}
        hasNext={previewSequence.findIndex((item) => item.id === previewFile?.id) < previewSequence.length - 1}
        onToggleStar={handleToggleStar}
        onShare={handleShareFile}
        onChangeTag={handleChangeTag}
        onTrash={handleTrashFile}
        onDownload={handleDownloadFile}
      />

      <RenameFileDialog
        open={Boolean(renameFileTarget)}
        file={renameFileTarget}
        isDark={isDark}
        onClose={() => setRenameFileTarget(null)}
        onSubmit={handleRenameFile}
      />

      <MoveFileDialog
        open={Boolean(moveFilesTarget)}
        files={moveFilesTarget || []}
        folders={folders}
        isDark={isDark}
        onClose={() => setMoveFilesTarget(null)}
        onSubmit={(folderId) => handleBulkAction('move', (moveFilesTarget || []).map((file) => file.id), { folderId })}
      />

      <FileDetailsDialog
        open={Boolean(detailsFile)}
        file={detailsFile}
        folders={folders}
        isDark={isDark}
        onClose={() => setDetailsFile(null)}
        onRename={(file) => { setDetailsFile(null); setRenameFileTarget(file); }}
        onMove={(file) => { setDetailsFile(null); openMoveFiles(file); }}
        onDownload={() => showToast('Download started.')}
        onTrash={handleTrashFile}
        onToggleStar={handleToggleStar}
      />

      <RenameFolderDialog
        open={Boolean(renameTarget)}
        folder={renameTarget}
        isDark={isDark}
        isPro={isPro}
        appConfig={appConfig}
        onClose={() => setRenameTarget(null)}
        onSubmit={handleRenameFolder}
      />

      <RecolorFolderDialog
        open={Boolean(recolorTarget)}
        folder={recolorTarget}
        isDark={isDark}
        isPro={isPro}
        appConfig={appConfig}
        onClose={() => setRecolorTarget(null)}
        onSubmit={(folder, patch) => patchFolder(folder, patch)}
      />

      <MoveFolderDialog
        open={Boolean(moveTarget)}
        folder={moveTarget}
        folders={folders}
        isDark={isDark}
        onClose={() => setMoveTarget(null)}
        onSubmit={handleMoveFolder}
      />

      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            className={`fixed bottom-5 left-5 z-50 px-4 py-2.5 rounded-full text-[12.5px] font-medium shadow-xl border ${
              isDark
                ? 'bg-[#1f1f24] border-white/10 text-white'
                : 'bg-[#141416] border-black/10 text-white'
            }`}
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
      </div>
    </div>
  );
}

export default App;
