import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Download,
  FolderPlus,
  Link2,
  Lock,
  Search,
  Share2,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  FOLDER_COLORS,
  MOCK_CONVERSATIONS,
  TAGS_LIST,
  formatBytes,
} from '../data/mockData';

function ModalBackdrop({ children, onClose, maxWidth = 'max-w-[440px]' }) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 8 }}
        transition={{ duration: 0.18 }}
        onClick={(e) => e.stopPropagation()}
        className={`w-full ${maxWidth}`}
      >
        {children}
      </motion.div>
    </motion.div>
  );
}

export function CommandSearchModal({
  open,
  onClose,
  files,
  folders,
  isDark,
  onSelectFolder,
  onPreviewFile,
  onNavigate,
}) {
  const [query, setQuery] = useState('');
  if (!open) return null;

  const q = query.trim().toLowerCase();
  const matchedFolders = folders.filter((f) => f.name.toLowerCase().includes(q));
  const matchedFiles = files.filter((f) => f.name.toLowerCase().includes(q));

  return (
    <ModalBackdrop onClose={onClose}>
      <div
        className={`rounded-3xl overflow-hidden shadow-2xl border ${
          isDark
            ? 'bg-[#17171a] border-white/10 text-white'
            : 'bg-white border-black/10 text-[#111113]'
        }`}
      >
        <div
          className={`px-4 py-3.5 flex items-center gap-3 border-b ${
            isDark ? 'border-white/[0.06]' : 'border-black/[0.06]'
          }`}
        >
          <Search className="w-4 h-4 opacity-60" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search files, folders, or jump to view..."
            className="flex-1 bg-transparent outline-none text-[13.5px]"
          />
          <button type="button" onClick={onClose} className="opacity-60 hover:opacity-100 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 max-h-[340px] overflow-y-auto space-y-3">
          {matchedFolders.length > 0 && (
            <div>
              <div className="text-[10.5px] font-semibold uppercase tracking-wider opacity-50 px-2 mb-1">
                Folders
              </div>
              {matchedFolders.map((folder) => (
                <button
                  key={folder.id}
                  type="button"
                  onClick={() => {
                    onSelectFolder(folder.id);
                    onNavigate('files');
                    onClose();
                  }}
                  className="w-full px-3 py-2 rounded-xl text-left text-[13px] hover:bg-blue-500/10 flex items-center gap-2.5 cursor-pointer"
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full"
                    style={{ backgroundColor: folder.color }}
                  />
                  <span>{folder.name}</span>
                </button>
              ))}
            </div>
          )}

          {matchedFiles.length > 0 && (
            <div>
              <div className="text-[10.5px] font-semibold uppercase tracking-wider opacity-50 px-2 mb-1">
                Files
              </div>
              {matchedFiles.map((file) => (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => {
                    onPreviewFile(file);
                    onClose();
                  }}
                  className="w-full px-3 py-2 rounded-xl text-left text-[13px] hover:bg-blue-500/10 flex items-center justify-between cursor-pointer"
                >
                  <span className="truncate">{file.name}</span>
                  <span className="text-[11px] opacity-50 shrink-0 ml-2">
                    {formatBytes(file.size)}
                  </span>
                </button>
              ))}
            </div>
          )}

          {matchedFolders.length === 0 && matchedFiles.length === 0 && (
            <div className="py-8 text-center text-[12.5px] opacity-55">
              {q ? 'No matching files or folders.' : 'Type to search or upload files first.'}
            </div>
          )}
        </div>
      </div>
    </ModalBackdrop>
  );
}

export function NewFolderModal({ open, onClose, onCreate, isDark, isPro, appConfig }) {
  const [name, setName] = useState('');
  const [color, setColor] = useState(FOLDER_COLORS[0].hex);

  if (!open) return null;

  const freeColorLimit = appConfig?.features?.freeColorLimit ?? 3;

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    onCreate({ name: name.trim(), color });
    setName('');
    onClose();
  };

  return (
    <ModalBackdrop onClose={onClose}>
      <form
        onSubmit={handleSubmit}
        className={`rounded-3xl p-6 shadow-2xl border ${
          isDark
            ? 'bg-[#17171a] border-white/10 text-white'
            : 'bg-white border-black/10 text-[#111113]'
        }`}
      >
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-full bg-blue-500/15 text-blue-400 flex items-center justify-center">
              <FolderPlus className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-[15.5px] font-bold">New folder</h3>
              <p className="text-[11px] opacity-60">Creates a private Telegram group</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="opacity-60 hover:opacity-100 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <input
          autoFocus
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Folder name (e.g. Design Assets)"
          className={`w-full h-11 px-4 rounded-2xl outline-none text-[13.5px] mb-4 ${
            isDark
              ? 'bg-[#232328] text-white placeholder:text-[#6c6d75]'
              : 'bg-[#f2f3f6] text-[#111113] placeholder:text-[#878b96]'
          }`}
        />

        <div className="mb-5">
          <div className="text-[11px] font-medium opacity-60 mb-2">Folder colour</div>
          <div className="flex flex-wrap gap-2">
            {FOLDER_COLORS.map((c, idx) => {
              const locked = idx >= freeColorLimit && !isPro;
              const selected = color === c.hex;
              return (
                <button
                  key={c.id}
                  type="button"
                  disabled={locked}
                  title={locked ? `${c.name} (Pro)` : c.name}
                  onClick={() => setColor(c.hex)}
                  className={`w-7 h-7 rounded-full flex items-center justify-center transition-transform cursor-pointer ${
                    selected ? 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-[#17171a]' : ''
                  } ${locked ? 'opacity-35 cursor-not-allowed' : ''}`}
                  style={{ backgroundColor: c.hex }}
                >
                  {locked && <Lock className="w-3 h-3 text-white" />}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 rounded-full text-[12.5px] font-medium opacity-75 hover:opacity-100 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            className={`h-9 px-5 rounded-full text-[12.5px] font-semibold cursor-pointer ${
              isDark ? 'bg-white text-[#111113]' : 'bg-[#141416] text-white'
            }`}
          >
            Create folder
          </button>
        </div>
      </form>
    </ModalBackdrop>
  );
}

export function LinkChatModal({ open, onClose, onLink, isDark, isPro, appConfig }) {
  if (!open) return null;
  const channelsProOnly = appConfig?.features?.linkedChannelsProOnly ?? true;

  return (
    <ModalBackdrop onClose={onClose}>
      <div
        className={`rounded-3xl p-6 shadow-2xl border ${
          isDark
            ? 'bg-[#17171a] border-white/10 text-white'
            : 'bg-white border-black/10 text-[#111113]'
        }`}
      >
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-full bg-blue-500/15 text-blue-400 flex items-center justify-center">
              <Link2 className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-[15.5px] font-bold">Link a conversation</h3>
              <p className="text-[11px] opacity-60">Browse chat files as a read-only folder</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="opacity-60 hover:opacity-100 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-2">
          {MOCK_CONVERSATIONS.map((chat) => {
            const locked = chat.pro && channelsProOnly && !isPro;
            return (
              <button
                key={chat.id}
                type="button"
                disabled={locked}
                onClick={() => {
                  onLink(chat);
                  onClose();
                }}
                className={`w-full p-3.5 rounded-2xl flex items-center justify-between text-left transition-colors ${
                  locked
                    ? 'opacity-50 cursor-not-allowed'
                    : isDark
                      ? 'bg-[#202024] hover:bg-[#28282e] cursor-pointer'
                      : 'bg-[#f4f5f7] hover:bg-[#ebedf2] cursor-pointer'
                }`}
              >
                <div>
                  <div className="text-[13px] font-semibold">{chat.name}</div>
                  <div className="text-[11px] opacity-60">
                    {chat.type} · {chat.count} files
                  </div>
                </div>
                {locked ? (
                  <Lock className="w-4 h-4 opacity-70" />
                ) : (
                  <span className="text-[11.5px] font-semibold text-blue-400">Link</span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </ModalBackdrop>
  );
}

export function ProModal({
  open,
  onClose,
  isDark,
  isPro,
  user,
  appConfig,
  onActivatePro,
  onShowToast,
}) {
  const [code, setCode] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('bkash');
  const [senderNumber, setSenderNumber] = useState('');
  const [transactionId, setTransactionId] = useState('');
  const [paymentError, setPaymentError] = useState('');
  const [paymentLoading, setPaymentLoading] = useState(false);
  const [latestRequest, setLatestRequest] = useState(null);
  const [copiedMerchant, setCopiedMerchant] = useState(false);

  const [redeemError, setRedeemError] = useState('');
  const [redeemLoading, setRedeemLoading] = useState(false);

  useEffect(() => {
    if (!open || isPro) return;
    const params = new URLSearchParams();
    if (user?.id) params.set('id', user.id);
    if (user?.handle) params.set('handle', user.handle);
    if (user?.phone) params.set('phone', user.phone);
    fetch(`/api/pro/status?${params.toString()}`)
      .then((r) => r.json())
      .then((data) => {
        if (data?.latestPaymentRequest) {
          setLatestRequest(data.latestPaymentRequest);
        }
        if (data?.isPro && !isPro) {
          onActivatePro('Tale Pro has been verified and activated!');
        }
      })
      .catch(() => {});
  }, [open, isPro, user?.id, user?.handle, user?.phone]);

  if (!open) return null;

  const currency = appConfig?.currencySymbol || '৳';
  const originalPrice = appConfig?.originalPrice ?? 990;
  const salePrice = appConfig?.salePrice ?? 396;
  const enabledGateways = ['bkash', 'nagad', 'paypal'].filter(
    (m) => appConfig?.paymentMethods?.[m] ?? true
  );
  const merchantNumber =
    paymentMethod === 'bkash'
      ? appConfig?.bkashNumber || '01700-000000'
      : appConfig?.nagadNumber || '01700-000000';

  const handleCopyNumber = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(merchantNumber).catch(() => {});
    }
    setCopiedMerchant(true);
    setTimeout(() => setCopiedMerchant(false), 1600);
  };

  const handlePaymentSubmit = async (e) => {
    e.preventDefault();
    setPaymentError('');

    if (senderNumber.trim().replace(/\D/g, '').length < 6) {
      setPaymentError('Please enter the phone number you paid from.');
      return;
    }
    if (transactionId.trim().length < 4) {
      setPaymentError('Please enter your Payment Transaction ID (TrxID).');
      return;
    }

    setPaymentLoading(true);
    try {
      const res = await fetch('/api/pro/payment-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          method: paymentMethod === 'bkash' ? 'bKash' : paymentMethod === 'nagad' ? 'Nagad' : 'PayPal',
          senderNumber: senderNumber.trim(),
          transactionId: transactionId.trim().toUpperCase(),
          userId: user?.id,
          userName: user?.name || 'Guest User',
          userHandle: user?.handle || '@user',
          userPhone: user?.phone || senderNumber.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPaymentError(data?.error || 'Could not submit payment.');
        setPaymentLoading(false);
        return;
      }
      setLatestRequest(data.paymentRequest);
      setSenderNumber('');
      setTransactionId('');
      if (onShowToast) onShowToast(data.message);
    } catch {
      setPaymentError('Could not connect to server.');
    } finally {
      setPaymentLoading(false);
    }
  };

  const handleRedeem = async () => {
    setRedeemError('');
    if (!code.trim()) {
      setRedeemError('Please enter a promo code.');
      return;
    }
    setRedeemLoading(true);
    try {
      const res = await fetch('/api/pro/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: code.trim(),
          userId: user?.id,
          handle: user?.handle,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setRedeemError(data?.error || 'Invalid code.');
        setRedeemLoading(false);
        return;
      }
      onActivatePro(data.message);
      setCode('');
      onClose();
    } catch {
      setRedeemError('Server connection error.');
    } finally {
      setRedeemLoading(false);
    }
  };

  const inputSurface = isDark
    ? 'bg-[#232329] border border-white/[0.08] text-white placeholder:text-white/35 focus:border-blue-500/60'
    : 'bg-[#f4f5f7] border border-black/[0.08] text-[#111113] placeholder:text-black/35 focus:border-blue-500/60';

  return (
    <ModalBackdrop onClose={onClose}>
      <div
        className={`rounded-[28px] p-6 shadow-2xl border max-h-[90vh] overflow-y-auto ${
          isDark
            ? 'bg-gradient-to-b from-[#1a1a1f] to-[#141418] border-white/10 text-white'
            : 'bg-white border-black/10 text-[#111113]'
        }`}
      >
        <div className="flex items-center justify-between mb-3.5">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/12 border border-blue-500/20 text-[11.5px] font-semibold text-blue-400">
            <Sparkles className="w-3.5 h-3.5" />
            Tale Pro Lifetime
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center opacity-60 hover:opacity-100 hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <h3 className="text-[22px] font-bold tracking-tight mb-1">
          {isPro ? 'You already have Tale Pro!' : 'Unlock everything forever'}
        </h3>
        <p className="text-[12.5px] opacity-65 mb-4 leading-relaxed">
          Unlimited folders, all 10 folder colours, Silver Glass theme, linked groups &amp;
          channels, and zero ads.
        </p>

        {!isPro && (
          <>
            {/* Price & Payment Gateway Selector */}
            <div
              className={`rounded-2xl p-4 mb-3 flex items-center justify-between gap-2 border ${
                isDark ? 'bg-[#202026] border-white/[0.06]' : 'bg-[#f4f5f7] border-black/[0.05]'
              }`}
            >
              <div>
                <div className="text-[11px] font-medium uppercase tracking-wider opacity-55">
                  Lifetime deal
                </div>
                <div className="flex items-baseline gap-2 mt-0.5">
                  <span className="line-through text-[13px] opacity-45">
                    {currency}
                    {originalPrice}
                  </span>
                  <span className="text-[24px] font-bold tracking-tight">
                    {currency}
                    {salePrice}
                  </span>
                  <span className="text-[12px] opacity-65">once</span>
                </div>
              </div>
              <div className="flex flex-wrap justify-end gap-1.5">
                {enabledGateways.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPaymentMethod(m)}
                    className={`px-3 py-1.5 rounded-full text-[11.5px] font-semibold capitalize transition-all cursor-pointer ${
                      paymentMethod === m
                        ? 'bg-blue-500 text-white shadow-sm'
                        : isDark
                          ? 'bg-white/[0.08] text-white/75 hover:bg-white/[0.14]'
                          : 'bg-black/[0.06] text-black/75 hover:bg-black/[0.1]'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            {/* Payment Instructions Box */}
            {(paymentMethod === 'bkash' || paymentMethod === 'nagad') && (
              <div
                className={`rounded-2xl px-4 py-3 mb-3.5 flex items-center justify-between gap-3 border ${
                  isDark
                    ? 'bg-blue-500/10 border-blue-500/20 text-blue-200'
                    : 'bg-blue-50 border-blue-200 text-blue-900'
                }`}
              >
                <div className="text-[12px] leading-snug">
                  Send{' '}
                  <strong className="font-bold">
                    {currency}
                    {salePrice}
                  </strong>{' '}
                  via <strong className="uppercase">{paymentMethod}</strong> (Send Money) to{' '}
                  <strong className="font-mono tracking-wide">{merchantNumber}</strong>
                </div>
                <button
                  type="button"
                  onClick={handleCopyNumber}
                  className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                    isDark
                      ? 'bg-blue-500/25 hover:bg-blue-500/35 text-blue-100'
                      : 'bg-blue-600/15 hover:bg-blue-600/25 text-blue-900'
                  }`}
                >
                  {copiedMerchant ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  {copiedMerchant ? 'Copied' : 'Copy'}
                </button>
              </div>
            )}

            {/* Latest Request Status Banner OR Submission Form */}
            {latestRequest && latestRequest.status === 'pending' ? (
              <div
                className={`rounded-2xl p-4 mb-4 border ${
                  isDark
                    ? 'bg-amber-500/10 border-amber-500/25 text-amber-200'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}
              >
                <div className="flex items-center gap-2 text-[13px] font-semibold mb-1.5">
                  <Clock className="w-4 h-4 text-amber-400" />
                  Payment Pending Verification
                </div>
                <p className="text-[11.5px] opacity-85 mb-2.5 leading-relaxed">
                  Admin is verifying your payment. Tale Pro will activate automatically once
                  approved.
                </p>
                <div
                  className={`rounded-xl px-3 py-2 text-[11.5px] space-y-1 ${
                    isDark ? 'bg-black/25' : 'bg-white/75'
                  }`}
                >
                  <div className="flex justify-between">
                    <span className="opacity-65">Method:</span>
                    <span className="font-semibold">{latestRequest.method}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="opacity-65">Sender Number:</span>
                    <span className="font-mono font-semibold">{latestRequest.senderNumber}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="opacity-65">Transaction ID:</span>
                    <span className="font-mono font-bold">{latestRequest.transactionId}</span>
                  </div>
                </div>
              </div>
            ) : (
              <form onSubmit={handlePaymentSubmit} className="space-y-2.5 mb-4">
                {latestRequest?.status === 'rejected' && (
                  <div className="rounded-xl px-3.5 py-2.5 text-[11.5px] bg-rose-500/12 border border-rose-500/25 text-rose-300">
                    Previous TrxID <strong>{latestRequest.transactionId}</strong> could not be
                    verified. Please double-check and submit again.
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium opacity-70 mb-1">
                      Sender {paymentMethod === 'nagad' ? 'Nagad' : paymentMethod === 'paypal' ? 'Account' : 'bKash'} Number
                    </label>
                    <input
                      type="text"
                      value={senderNumber}
                      onChange={(e) => setSenderNumber(e.target.value)}
                      placeholder="e.g. 017XXXXXXXX"
                      className={`w-full h-10 px-3.5 rounded-xl text-[12.5px] outline-none transition-colors ${inputSurface}`}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium opacity-70 mb-1">
                      Transaction ID (TrxID)
                    </label>
                    <input
                      type="text"
                      value={transactionId}
                      onChange={(e) => setTransactionId(e.target.value.toUpperCase())}
                      placeholder="e.g. BKA89X2K1L"
                      className={`w-full h-10 px-3.5 rounded-xl text-[12.5px] font-mono uppercase outline-none transition-colors ${inputSurface}`}
                    />
                  </div>
                </div>

                {paymentError && (
                  <p className="text-[11.5px] text-rose-400">{paymentError}</p>
                )}

                <button
                  type="submit"
                  disabled={paymentLoading}
                  className={`w-full h-10 rounded-full text-[13px] font-semibold transition-all cursor-pointer disabled:opacity-60 ${
                    isDark
                      ? 'bg-white text-[#111113] hover:bg-white/90 shadow-lg'
                      : 'bg-[#141416] text-white hover:bg-black shadow-md'
                  }`}
                >
                  {paymentLoading
                    ? 'Submitting...'
                    : `Submit ${paymentMethod.toUpperCase()} Payment (${currency}${salePrice})`}
                </button>
              </form>
            )}

            {/* Divider & Promo Code */}
            <div className="flex items-center gap-2 pt-3 border-t border-white/[0.08]">
              <input
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="Or enter promo code (e.g. TALEPRO)"
                className={`flex-1 h-9 px-3.5 rounded-full text-[12px] outline-none ${inputSurface}`}
              />
              <button
                type="button"
                disabled={redeemLoading}
                onClick={handleRedeem}
                className="h-9 px-4 rounded-full text-[12px] font-semibold bg-blue-500 hover:bg-blue-600 text-white cursor-pointer disabled:opacity-60"
              >
                {redeemLoading ? '...' : 'Redeem'}
              </button>
            </div>
            {redeemError && <p className="text-[11.5px] text-rose-400 mt-2">{redeemError}</p>}
          </>
        )}

        {isPro && (
          <div className="p-4 rounded-2xl bg-emerald-500/12 border border-emerald-500/20 text-emerald-400 flex items-center gap-2.5 text-[13px] font-medium">
            <Check className="w-4 h-4 shrink-0" />
            Pro features &amp; Silver Glass interface are unlocked!
          </div>
        )}
      </div>
    </ModalBackdrop>
  );
}

export function FilePreviewModal({
  file,
  onClose,
  isDark,
  onToggleStar,
  onShare,
  onChangeTag,
  onTrash,
  onDownload,
  onPrevious,
  onNext,
  hasPrevious = false,
  hasNext = false,
}) {
  const [previewError, setPreviewError] = useState(false);
  // Step 21 (Telefy-style E2E): ciphertext must not reach a plain <a
  // download> — the click is redirected so App can fetch, decrypt and save.
  const isE2E = Boolean(file?.e2e);
  const handleDownloadClick = (event) => {
    if (!isE2E) return;
    event.preventDefault();
    onDownload?.(file);
  };

  useEffect(() => {
    setPreviewError(false);
  }, [file?.id]);

  useEffect(() => {
    if (!file) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'ArrowLeft' && hasPrevious) {
        event.preventDefault();
        onPrevious?.();
      } else if (event.key === 'ArrowRight' && hasNext) {
        event.preventDefault();
        onNext?.();
      } else if (event.key === 'Escape') {
        onClose?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [file?.id, hasPrevious, hasNext, onPrevious, onNext, onClose]);

  if (!file) return null;

  return (
    <ModalBackdrop onClose={onClose} maxWidth="max-w-6xl">
      <div
        className={`rounded-3xl overflow-hidden shadow-2xl border max-h-[94vh] flex flex-col ${
          isDark
            ? 'bg-[#17171a] border-white/10 text-white'
            : 'bg-white border-black/10 text-[#111113]'
        }`}
      >
        <div className="px-5 py-4 flex items-center justify-between border-b border-white/[0.06] shrink-0">
          <div className="min-w-0">
            <div className="text-[14px] font-semibold truncate">{file.name}</div>
            <div className="text-[11px] opacity-60">
              {formatBytes(file.size)} · {new Date(file.createdAt).toLocaleString()}
              {file.storageMode === 'telegram' ? ' · Stored on Telegram' : ''}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] opacity-55">← / → to navigate</span>
            <button type="button" onClick={onClose} aria-label="Close preview" className="w-8 h-8 rounded-full flex items-center justify-center opacity-60 hover:opacity-100 hover:bg-white/10 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {(file.category === 'images' || file.category === 'videos') && (
          <div className="relative bg-black/90 min-h-[260px] max-h-[78vh] w-full flex items-center justify-center overflow-hidden shrink-0">
            {file.category === 'images' && file.previewUrl && !previewError ? (
              <img
                src={file.previewUrl}
                alt={file.name}
                onError={() => setPreviewError(true)}
                className="block w-auto h-auto max-w-full max-h-[78vh] object-contain"
              />
            ) : file.category === 'videos' && file.previewUrl ? (
              <video src={file.previewUrl} controls className="block w-auto h-auto max-w-full max-h-[78vh] object-contain" />
            ) : (
              <div className="text-center text-white/70 text-sm px-6">
                {previewError ? 'Preview could not be loaded. Check the file copy or Telegram connection.' : 'Preview is not available for this file.'}
              </div>
            )}

            <button
              type="button"
              disabled={!hasPrevious}
              onClick={onPrevious}
              aria-label="Previous image"
              title="Previous image"
              className="absolute left-3 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/80 disabled:opacity-20 disabled:cursor-not-allowed cursor-pointer"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
            <button
              type="button"
              disabled={!hasNext}
              onClick={onNext}
              aria-label="Next image"
              title="Next image"
              className="absolute right-3 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/80 disabled:opacity-20 disabled:cursor-not-allowed cursor-pointer"
            >
              <ChevronRight className="w-6 h-6" />
            </button>
          </div>
        )}

        <div className="p-5 space-y-4 overflow-y-auto">
          <div>
            <div className="text-[11px] font-medium opacity-60 mb-2">Tag</div>
            <div className="flex flex-wrap gap-2">
              {TAGS_LIST.map((tag) => {
                const active = file.tag === tag.id;
                return (
                  <button
                    key={tag.id}
                    type="button"
                    onClick={() => onChangeTag(file.id, active ? null : tag.id)}
                    className={`h-7 px-3 rounded-full text-[11.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer border ${
                      active
                        ? 'border-blue-500 bg-blue-500/15 text-blue-400'
                        : isDark
                          ? 'border-white/10 bg-white/5'
                          : 'border-black/10 bg-black/5'
                    }`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: tag.dot }} />
                    {tag.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <div className="flex flex-wrap items-center gap-2">
              {file.downloadUrl && (
                <a
                  href={file.downloadUrl}
                  download={file.name}
                  onClick={handleDownloadClick}
                  className={`h-9 px-3.5 rounded-full text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                    isDark ? 'bg-white text-[#111113] hover:bg-white/90' : 'bg-[#141416] text-white hover:bg-black'
                  }`}
                >
                  <Download className="w-3.5 h-3.5" />
                  Download
                </a>
              )}
              <button
                type="button"
                onClick={() => onToggleStar(file.id)}
                className={`h-9 px-3.5 rounded-full text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                  isDark ? 'bg-white/10 hover:bg-white/15' : 'bg-black/5 hover:bg-black/10'
                }`}
              >
                <Star className={`w-3.5 h-3.5 ${file.starred ? 'text-amber-400' : ''}`} fill={file.starred ? 'currentColor' : 'none'} />
                {file.starred ? 'Starred' : 'Star'}
              </button>
              {!isE2E && (
                <button
                  type="button"
                  onClick={() => onShare(file.id)}
                  className={`h-9 px-3.5 rounded-full text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                    isDark ? 'bg-white/10 hover:bg-white/15' : 'bg-black/5 hover:bg-black/10'
                  }`}
                >
                  <Share2 className="w-3.5 h-3.5" />
                  Share
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                onTrash(file.id);
                onClose();
              }}
              className="h-9 px-3.5 rounded-full text-[12px] font-medium text-rose-400 hover:bg-rose-500/10 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Trash
            </button>
          </div>
        </div>
      </div>
    </ModalBackdrop>
  );
}
