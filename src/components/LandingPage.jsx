import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowDown,
  ArrowRight,
  ChevronDown,
  Cloud,
  Download,
  Folder,
  Lock,
  ShieldCheck,
  Sparkles,
  Smartphone,
  Monitor,
  Globe,
  Tablet,
  Check,
  ArrowLeft,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { TelegramLogo } from './TelegramLogo';
import {
  COUNTRY_CODES,
  LANDING_FAQS,
  LANDING_FEATURES,
  LANDING_STEPS,
  ROTATING_HEADLINES,
} from '../data/mockData';

function formatFullPhone(dial, rawInput) {
  const digits = rawInput.replace(/[^\d+]/g, '');
  if (!digits) return '';
  if (digits.startsWith('+')) return digits;
  const cleanDial = dial.replace(/[^\d+]/g, '');
  const dialDigits = cleanDial.replace('+', '');
  if (dialDigits && digits.startsWith(dialDigits) && digits.length >= dialDigits.length + 9) {
    return `+${digits}`;
  }
  // For Bangladesh (+880), strip leading 0 if typed like 01712...
  if (cleanDial === '+880' && digits.startsWith('0')) {
    return `${cleanDial}${digits.slice(1)}`;
  }
  return `${cleanDial}${digits}`;
}

export function LandingPage({ onSignIn, onOpenProModal, appConfig }) {
  const [wordIndex, setWordIndex] = useState(0);
  const [selectedCountry, setSelectedCountry] = useState(COUNTRY_CODES[0]);
  const [countryDropdownOpen, setCountryDropdownOpen] = useState(false);
  const [phone, setPhone] = useState('');
  const [authStep, setAuthStep] = useState(1); // 1: phone, 2: otp code, 3: 2FA password, 4: connected
  const [otpCode, setOtpCode] = useState('');
  const [twoFaPassword, setTwoFaPassword] = useState('');
  const [passwordHint, setPasswordHint] = useState('');
  const [authSessionId, setAuthSessionId] = useState(null);
  const [fullPhoneDisplay, setFullPhoneDisplay] = useState('');
  const [isDemoFlow, setIsDemoFlow] = useState(false);

  const [loading, setLoading] = useState(false);
  const [telegramCooldown, setTelegramCooldown] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const [needsApiConfigNotice, setNeedsApiConfigNotice] = useState(false);
  const [serverConfigured, setServerConfigured] = useState(null);
  const [demoLoginEnabled, setDemoLoginEnabled] = useState(false);
  const [openFaq, setOpenFaq] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setWordIndex((prev) => (prev + 1) % ROTATING_HEADLINES.length);
    }, 2600);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    fetch('/api/auth/status')
      .then((r) => r.json())
      .then((data) => {
        setServerConfigured(Boolean(data?.configured));
        setDemoLoginEnabled(Boolean(data?.demoLoginEnabled));
      })
      .catch(() => setServerConfigured(false));
  }, []);

  useEffect(() => {
    if (telegramCooldown <= 0) return undefined;
    const timer = setInterval(() => {
      setTelegramCooldown((remaining) => Math.max(0, remaining - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [telegramCooldown > 0]);

  const handleSendCode = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setNeedsApiConfigNotice(false);

    // When Live OTP is turned off during development, go straight into smooth demo OTP login
    if (!serverConfigured) {
      if (demoLoginEnabled) startDemoOtpFlow();
      else setErrorMsg('Live Telegram login is not configured on the server yet. Please contact the administrator.');
      return;
    }

    const raw = phone.trim();
    if (!raw) {
      setErrorMsg('Please enter your Telegram phone number.');
      return;
    }

    const formatted = formatFullPhone(selectedCountry.dial, raw);
    setFullPhoneDisplay(formatted);
    setLoading(true);

    try {
      const res = await fetch('/api/tdlib/auth/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phoneNumber: formatted }),
      });
      const data = await res.json();

      if (!res.ok) {
        if (data?.code === 'TELEGRAM_FLOOD_WAIT' && Number(data?.retryAfter) > 0) {
          setTelegramCooldown(Number(data.retryAfter));
          setErrorMsg(data?.error || 'Telegram temporarily limited login requests. Please wait before trying again.');
        } else if (data?.code === 'NOT_CONFIGURED' || data?.code === 'LIVE_OTP_DISABLED') {
          if (demoLoginEnabled) startDemoOtpFlow();
          else setErrorMsg(data?.error || 'Live Telegram login is not configured on the server yet.');
        } else {
          setErrorMsg(data?.error || 'Could not send login code.');
        }
        setLoading(false);
        return;
      }

      setIsDemoFlow(false);
      setAuthSessionId('tdlib-cookie-session');
      setAuthStep(2);
    } catch {
      setErrorMsg('Could not connect to the login server. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const startDemoOtpFlow = () => {
    setNeedsApiConfigNotice(false);
    setErrorMsg('');
    setIsDemoFlow(true);
    if (!phone.trim()) setPhone('01712 345678');
    setFullPhoneDisplay(formatFullPhone(selectedCountry.dial, phone.trim() || '01712 345678'));
    setAuthStep(2);
  };

  const handleVerifyCode = async (e) => {
    e.preventDefault();
    setErrorMsg('');

    if (isDemoFlow) {
      const code = otpCode.trim() || '48291';
      setOtpCode(code);
      setLoading(true);
      try {
        const res = await fetch('/api/auth/demo-login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phoneNumber: fullPhoneDisplay }),
        });
        const data = await res.json();
        if (!res.ok || !data?.user) throw new Error(data?.error || 'Demo login is unavailable.');
        setAuthStep(4);
        setTimeout(() => {
          onSignIn({ ...data.user, adminToken: data.adminToken || null });
        }, 550);
      } catch (err) {
        setErrorMsg(err?.message || 'Demo login failed. Please try again.');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!otpCode.trim()) {
      setErrorMsg('Please enter the 5-digit login code sent to your Telegram.');
      return;
    }

    setLoading(true);
    try {
      const cleanOtp = otpCode.replace(/\s+/g, '').trim();
      const res = await fetch('/api/tdlib/auth/code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: cleanOtp }),
      });
      const data = await res.json();

      if (!res.ok) {
        setErrorMsg(data?.error || 'Verification failed.');
        setLoading(false);
        return;
      }

      if (data.requiresPassword) {
        setPasswordHint(data.hint || '');
        setAuthStep(3);
        setLoading(false);
        return;
      }

      const signedUser = data?.user
        ? {
            ...data.user,
            adminToken: data.adminToken || null,
          }
        : {
            id: `tg-${Date.now()}`,
            name: 'Telegram User',
            handle: fullPhoneDisplay,
            phone: fullPhoneDisplay,
            mode: 'telegram',
            adminToken: data?.adminToken || null,
            isAdmin: fullPhoneDisplay.replace(/\D/g, '').endsWith('1876598566'),
          };

      setAuthStep(4);
      setTimeout(() => {
        window.scrollTo(0, 0);
        onSignIn(signedUser);
      }, 450);
    } catch {
      setErrorMsg('Connection error while verifying code.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyPassword = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    if (!twoFaPassword) {
      setErrorMsg('Please enter your Telegram Two-Step Verification password.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/tdlib/auth/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: twoFaPassword }),
      });
      const data = await res.json();

      if (!res.ok) {
        setErrorMsg(data?.error || 'Incorrect password.');
        setLoading(false);
        return;
      }

      const signedUser = data?.user
        ? {
            ...data.user,
            adminToken: data.adminToken || null,
          }
        : {
            id: `tg-${Date.now()}`,
            name: 'Telegram User',
            handle: fullPhoneDisplay,
            phone: fullPhoneDisplay,
            mode: 'telegram',
            adminToken: data?.adminToken || null,
            isAdmin: fullPhoneDisplay.replace(/\D/g, '').endsWith('1876598566'),
          };

      setAuthStep(4);
      setTimeout(() => {
        window.scrollTo(0, 0);
        onSignIn(signedUser);
      }, 450);
    } catch {
      setErrorMsg('Connection error while verifying password.');
    } finally {
      setLoading(false);
    }
  };

  const handleContinueGuest = () => {
    onSignIn({
      name: 'Mahadi Hassan Molla',
      handle: '@mahadi9911',
      phone: 'Browser local mode',
      mode: 'local',
    });
  };

  const scrollToSection = (id) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div
      className="min-h-screen text-[#111113] relative overflow-x-hidden"
      style={{
        background:
          'radial-gradient(circle at 75% 18%, #ffffff 0%, #eef2f7 38%, #dde3ec 100%)',
      }}
    >
      {/* Atmospheric subtle ring/blob on bottom left like Screenshot_4 */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed -bottom-36 -left-36 w-[520px] h-[520px] rounded-full border-[52px] border-white/45 blur-[18px] opacity-80"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed top-24 right-12 w-[420px] h-[420px] rounded-full bg-blue-100/40 blur-[90px]"
      />

      {/* Top Navigation */}
      <header className="relative z-30 max-w-[1180px] mx-auto px-6 sm:px-10 h-20 flex items-center justify-between">
        <a href="#top" className="flex items-center gap-2.5 group">
          <TelegramLogo variant="black" size={26} />
          <span className="font-semibold text-[15px] tracking-tight text-[#111113]">
            Tale Cloud
          </span>
        </a>

        <nav className="hidden md:flex items-center gap-7 text-[13.5px] font-medium text-[#555861]">
          <button
            onClick={() => scrollToSection('features')}
            className="hover:text-[#111113] transition-colors cursor-pointer"
          >
            Features
          </button>
          <button
            onClick={() => scrollToSection('how-it-works')}
            className="hover:text-[#111113] transition-colors cursor-pointer"
          >
            How it works
          </button>
          <button
            onClick={() => scrollToSection('apps')}
            className="hover:text-[#111113] transition-colors cursor-pointer"
          >
            Apps
          </button>
          <button
            onClick={() => scrollToSection('faq')}
            className="hover:text-[#111113] transition-colors cursor-pointer"
          >
            FAQ
          </button>
        </nav>

        <div className="flex items-center gap-4">
          <button
            onClick={() => scrollToSection('apps')}
            className="hidden sm:inline-flex items-center gap-1.5 text-[13px] font-medium text-[#3b3e46] hover:text-[#111113] transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Download
          </button>
          <button
            onClick={() => {
              const input = document.getElementById('telegram-phone-input');
              if (input) input.focus();
            }}
            className="inline-flex items-center gap-1.5 bg-[#141416] hover:bg-[#26262a] text-white text-[13px] font-medium px-4 py-2 rounded-full shadow-sm transition-all active:scale-[0.98] cursor-pointer"
          >
            Sign in
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      {/* Hero Section */}
      <main id="top" className="relative z-20 max-w-[1120px] mx-auto px-6 sm:px-10 pt-10 pb-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-8 items-center">
          {/* Left Hero Copy */}
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
            className="lg:col-span-6 lg:pr-6"
          >
            <button
              onClick={() => scrollToSection('apps')}
              className="inline-flex items-center gap-2 bg-white/85 backdrop-blur border border-black/5 rounded-full pl-1 pr-3.5 py-1 shadow-[0_2px_10px_rgba(0,0,0,0.04)] mb-7 hover:bg-white transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-1 bg-[#141416] text-white text-[11px] font-semibold px-2.5 py-0.5 rounded-full">
                <Sparkles className="w-2.5 h-2.5" />
                New
              </span>
              <span className="text-[12px] font-medium text-[#3b3e46]">
                Windows app on the Microsoft Store
              </span>
            </button>

            <h1 className="text-[44px] sm:text-[56px] font-bold tracking-[-0.035em] leading-[1.06] text-[#111113] mb-6">
              <span className="block">Your Telegram,</span>
              <span className="flex flex-wrap items-baseline gap-x-3">
                <span>now a</span>
                <span className="relative inline-flex h-[1.15em] overflow-hidden align-bottom min-w-[230px] sm:min-w-[300px]">
                  <AnimatePresence mode="wait">
                    <motion.span
                      key={ROTATING_HEADLINES[wordIndex]}
                      initial={{ y: 26, opacity: 0 }}
                      animate={{ y: 0, opacity: 1 }}
                      exit={{ y: -26, opacity: 0 }}
                      transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
                      className="text-[#727782] font-bold inline-block"
                    >
                      {ROTATING_HEADLINES[wordIndex]}
                    </motion.span>
                  </AnimatePresence>
                </span>
              </span>
            </h1>

            <p className="text-[16px] leading-[1.6] text-[#5e636e] max-w-[460px] mb-8">
              Folders, a photo gallery, search and backup on top of the Telegram account you
              already have. Your files stay in your account. We only organise them.
            </p>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5 text-[12.5px] font-medium text-[#3b3e46] mb-7">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#5e636e]" />
                Your account, your files
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Folder className="w-3.5 h-3.5 text-[#5e636e]" />
                Real folders, every device
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Cloud className="w-3.5 h-3.5 text-[#5e636e]" />
                Up to 2 GB per file
              </span>
            </div>

            <button
              onClick={() => scrollToSection('features')}
              className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#6f7480] hover:text-[#111113] transition-colors cursor-pointer"
            >
              <ArrowDown className="w-3.5 h-3.5" />
              See what it does
            </button>
          </motion.div>

          {/* Right Auth Card */}
          <motion.div
            initial={{ opacity: 0, y: 22 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
            className="lg:col-span-6 flex justify-center lg:justify-end"
          >
            <div className="w-full max-w-[435px] bg-white rounded-[28px] p-7 sm:p-8 shadow-[0_24px_60px_rgba(15,23,42,0.08)] border border-black/[0.04]">
              {/* 4-Step Progress Bar */}
              <div className="grid grid-cols-4 gap-2 mb-6">
                {[1, 2, 3, 4].map((step) => (
                  <div
                    key={step}
                    className={`h-[3px] rounded-full transition-colors duration-300 ${
                      step <= authStep ? 'bg-[#141416]' : 'bg-[#e6e8ec]'
                    }`}
                  />
                ))}
              </div>

              <AnimatePresence mode="wait">
                {authStep === 1 && (
                  <motion.form
                    key="step-1"
                    initial={{ opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 10 }}
                    transition={{ duration: 0.2 }}
                    onSubmit={handleSendCode}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <h2 className="text-[22px] font-bold tracking-[-0.02em] text-[#111113]">
                        Sign in with Telegram
                      </h2>
                      {serverConfigured === true && (
                        <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700">
                          Live OTP
                        </span>
                      )}
                    </div>
                    <p className="text-[13px] leading-[1.5] text-[#6a6f7a] mb-5">
                      Enter the phone number of your Telegram account. We&apos;ll send a login
                      code to confirm it&apos;s you.
                    </p>

                    <label className="block text-[11.5px] font-medium text-[#5e636e] mb-2">
                      Phone number
                    </label>

                    <div className="flex items-center gap-2 mb-2 relative">
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => setCountryDropdownOpen((o) => !o)}
                          className="h-11 px-3.5 rounded-full bg-[#f4f5f7] hover:bg-[#eceef2] border border-black/[0.04] flex items-center gap-1.5 text-[12.5px] font-medium text-[#111113] transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <span className="text-[10.5px] font-bold text-[#6a6f7a]">
                            {selectedCountry.code}
                          </span>
                          <span>{selectedCountry.dial}</span>
                          <ChevronDown className="w-3.5 h-3.5 text-[#6a6f7a]" />
                        </button>

                        {countryDropdownOpen && (
                          <div className="absolute left-0 top-12 z-40 w-52 bg-white rounded-2xl shadow-xl border border-black/8 py-1.5">
                            {COUNTRY_CODES.map((c) => (
                              <button
                                key={c.code}
                                type="button"
                                onClick={() => {
                                  setSelectedCountry(c);
                                  setCountryDropdownOpen(false);
                                }}
                                className="w-full px-3.5 py-2 text-left text-[12.5px] hover:bg-[#f4f5f7] flex items-center justify-between cursor-pointer"
                              >
                                <span className="font-medium text-[#111113]">{c.label}</span>
                                <span className="text-[#6a6f7a]">{c.dial}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      <input
                        id="telegram-phone-input"
                        type="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder={selectedCountry.placeholder}
                        className="flex-1 h-11 px-4 rounded-full bg-[#f4f5f7] border border-transparent focus:border-black/15 focus:bg-white outline-none text-[13.5px] text-[#111113] placeholder:text-[#9ca1ad] transition-all"
                      />
                    </div>

                    {errorMsg && (
                      <div className="flex items-start gap-1.5 text-[11.5px] text-rose-600 mb-2">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{errorMsg}</span>
                      </div>
                    )}

                    {needsApiConfigNotice && (
                      <div className="rounded-xl bg-amber-50 border border-amber-200/80 p-3 mb-3 text-[11.5px] text-amber-900 space-y-1.5">
                        <div className="font-semibold">
                          Live Telegram OTP needs API credentials in <code>.env</code>
                        </div>
                        <p className="text-amber-800 leading-relaxed">
                          Add <code>TELEGRAM_API_ID</code> and <code>TELEGRAM_API_HASH</code> from{' '}
                          <span className="font-semibold">my.telegram.org</span> to send real OTPs
                          to Telegram, or test the OTP step in Demo Mode now:
                        </p>
                        <button
                          type="button"
                          onClick={startDemoOtpFlow}
                          className="font-semibold text-[#111113] underline underline-offset-2 cursor-pointer"
                        >
                          Try OTP step in Demo Mode →
                        </button>
                      </div>
                    )}

                    <p className="text-[11px] text-[#8b909b] mb-4">
                      Type your number the normal way — no need to add {selectedCountry.dial}.
                    </p>

                    <button
                      type="submit"
                      disabled={loading || telegramCooldown > 0}
                      className="w-full h-11 rounded-full bg-[#141416] hover:bg-[#27272b] disabled:opacity-60 text-white text-[13.5px] font-medium flex items-center justify-center gap-2 transition-all active:scale-[0.99] cursor-pointer mb-4 shadow-sm"
                    >
                      {loading ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Sending code...
                        </>
                      ) : telegramCooldown > 0 ? (
                        <>Wait {Math.floor(telegramCooldown / 3600) > 0 ? `${Math.floor(telegramCooldown / 3600)}h ` : ''}{Math.floor((telegramCooldown % 3600) / 60)}m {telegramCooldown % 60}s</>
                      ) : (
                        <>
                          Send code
                          <ArrowRight className="w-4 h-4" />
                        </>
                      )}
                    </button>
                  </motion.form>
                )}

                {authStep === 2 && (
                  <motion.form
                    key="step-2"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    transition={{ duration: 0.2 }}
                    onSubmit={handleVerifyCode}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setAuthStep(1);
                        setErrorMsg('');
                      }}
                      className="inline-flex items-center gap-1 text-[12px] font-medium text-[#6a6f7a] hover:text-[#111113] mb-3 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      Change number
                    </button>

                    <h2 className="text-[22px] font-bold tracking-[-0.02em] text-[#111113] mb-1.5">
                      Enter login code
                    </h2>
                    <p className="text-[13px] leading-[1.5] text-[#6a6f7a] mb-4">
                      {isDemoFlow ? (
                        <>
                          Demo OTP step for{' '}
                          <span className="font-medium text-[#111113]">{fullPhoneDisplay}</span>.
                        </>
                      ) : (
                        <>
                          Telegram sent a 5-digit login code inside your Telegram app for{' '}
                          <span className="font-medium text-[#111113]">{fullPhoneDisplay}</span>.
                        </>
                      )}
                    </p>

                    <div className="mb-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value)}
                        placeholder={isDemoFlow ? '48291' : '5-digit code'}
                        autoFocus
                        className="w-full h-12 px-4 rounded-2xl bg-[#f4f5f7] border border-transparent focus:border-black/15 focus:bg-white outline-none text-center tracking-[0.35em] font-semibold text-[18px] text-[#111113] placeholder:text-[#b4b9c3] placeholder:tracking-normal placeholder:text-[14px] transition-all"
                      />
                    </div>

                    {errorMsg && (
                      <div className="flex items-start gap-1.5 text-[11.5px] text-rose-600 mb-2">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{errorMsg}</span>
                      </div>
                    )}

                    {isDemoFlow ? (
                      <div className="flex justify-between items-center mb-4">
                        <span className="text-[11px] text-[#8b909b]">
                          Demo mode: enter any code
                        </span>
                        <button
                          type="button"
                          onClick={() => setOtpCode('48291')}
                          className="text-[11.5px] font-medium text-blue-600 hover:underline cursor-pointer"
                        >
                          Fill 48291
                        </button>
                      </div>
                    ) : (
                      <p className="text-[11px] text-[#8b909b] mb-4">
                        Check the official &ldquo;Telegram&rdquo; chat in your Telegram app.
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full h-11 rounded-full bg-[#141416] hover:bg-[#27272b] disabled:opacity-60 text-white text-[13.5px] font-medium flex items-center justify-center gap-2 transition-all active:scale-[0.99] cursor-pointer mb-4 shadow-sm"
                    >
                      {loading ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Verifying...
                        </>
                      ) : (
                        <>
                          Verify &amp; open cloud
                          <ArrowRight className="w-4 h-4" />
                        </>
                      )}
                    </button>
                  </motion.form>
                )}

                {authStep === 3 && (
                  <motion.form
                    key="step-3-2fa"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    transition={{ duration: 0.2 }}
                    onSubmit={handleVerifyPassword}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setAuthStep(2);
                        setErrorMsg('');
                      }}
                      className="inline-flex items-center gap-1 text-[12px] font-medium text-[#6a6f7a] hover:text-[#111113] mb-3 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      Back
                    </button>

                    <h2 className="text-[22px] font-bold tracking-[-0.02em] text-[#111113] mb-1.5">
                      Two-Step Verification
                    </h2>
                    <p className="text-[13px] leading-[1.5] text-[#6a6f7a] mb-4">
                      Your Telegram account is protected by an extra cloud password.
                      {passwordHint ? ` Hint: ${passwordHint}` : ''}
                    </p>

                    <input
                      type="password"
                      value={twoFaPassword}
                      onChange={(e) => setTwoFaPassword(e.target.value)}
                      placeholder="Enter your Telegram password"
                      autoFocus
                      className="w-full h-11 px-4 rounded-2xl bg-[#f4f5f7] border border-transparent focus:border-black/15 focus:bg-white outline-none text-[13.5px] text-[#111113] placeholder:text-[#9ca1ad] mb-3 transition-all"
                    />

                    {errorMsg && (
                      <div className="flex items-start gap-1.5 text-[11.5px] text-rose-600 mb-3">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{errorMsg}</span>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full h-11 rounded-full bg-[#141416] hover:bg-[#27272b] disabled:opacity-60 text-white text-[13.5px] font-medium flex items-center justify-center gap-2 transition-all active:scale-[0.99] cursor-pointer mb-4 shadow-sm"
                    >
                      {loading ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Signing in...
                        </>
                      ) : (
                        <>
                          Unlock Telegram Cloud
                          <ArrowRight className="w-4 h-4" />
                        </>
                      )}
                    </button>
                  </motion.form>
                )}

                {authStep === 4 && (
                  <motion.div
                    key="step-4"
                    initial={{ opacity: 0, scale: 0.96 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="py-8 text-center"
                  >
                    <div className="w-12 h-12 rounded-full bg-emerald-500/10 text-emerald-600 flex items-center justify-center mx-auto mb-3">
                      <Check className="w-6 h-6" />
                    </div>
                    <h3 className="text-[18px] font-bold text-[#111113] mb-1">
                      Connected to Telegram
                    </h3>
                    <p className="text-[13px] text-[#6a6f7a]">Opening your Tale Cloud...</p>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Tale Pro Lifetime Box */}
              {(appConfig?.showLandingProCard ?? true) && (
                <div className="rounded-2xl border border-blue-400/50 bg-blue-50/45 p-3.5 mb-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-[#141416] text-white flex items-center justify-center shrink-0 mt-0.5">
                      <Sparkles className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[12px] font-semibold text-[#111113]">
                        Tale Pro Lifetime
                      </div>
                      <div className="text-[12px] flex items-center gap-1.5 mt-0.5">
                        <span className="line-through text-[#8b909b]">
                          {appConfig?.currencySymbol || '৳'}
                          {appConfig?.originalPrice ?? 990}
                        </span>
                        <span className="font-bold text-[#111113]">
                          {appConfig?.currencySymbol || '৳'}
                          {appConfig?.salePrice ?? 396}
                        </span>
                        <span className="text-[#5e636e]">once</span>
                      </div>
                      <p className="text-[10px] leading-tight text-[#6a6f7a] mt-0.5">
                        {appConfig?.paymentNote ||
                          'bKash / Nagad in Bangladesh · PayPal worldwide · no sign-in needed'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenProModal}
                    className="shrink-0 bg-[#141416] hover:bg-[#27272b] text-white text-[11.5px] font-medium px-3.5 py-2 rounded-full transition-colors cursor-pointer"
                  >
                    Buy now
                  </button>
                </div>
              )}

              {/* Privacy Notice */}
              <div className="rounded-2xl bg-[#f4f5f7] p-3.5 flex items-start gap-2.5 mb-4">
                <Lock className="w-3.5 h-3.5 text-[#5e636e] shrink-0 mt-0.5" />
                <div>
                  <div className="text-[11.5px] font-semibold text-[#111113]">
                    Your credentials never touch this page&apos;s storage.
                  </div>
                  <p className="text-[11px] leading-[1.45] text-[#6a6f7a] mt-0.5">
                    The code and password go straight to Telegram through the Tale server and
                    are never saved.
                  </p>
                </div>
              </div>

              {/* Continue without an account */}
              <p className="text-center text-[11.5px] text-[#6a6f7a]">
                Just looking?{' '}
                <button
                  type="button"
                  onClick={handleContinueGuest}
                  className="font-semibold text-[#111113] underline underline-offset-2 hover:text-blue-600 transition-colors cursor-pointer"
                >
                  Continue without an account
                </button>{' '}
                — files stay in this browser.
              </p>
            </div>
          </motion.div>
        </div>

        {/* Floating Trust Pill */}
        <div className="mt-12 flex justify-center lg:justify-end lg:pr-44">
          <div className="inline-flex items-center gap-2 bg-white/85 backdrop-blur-md border border-black/5 rounded-full px-4 py-2 shadow-[0_6px_24px_rgba(0,0,0,0.06)] text-[12px] font-medium text-[#111113]">
            <ShieldCheck className="w-3.5 h-3.5 text-[#5e636e]" />
            Your account, your files
          </div>
        </div>
      </main>

      {/* Features Section */}
      <section id="features" className="relative z-20 max-w-[1120px] mx-auto px-6 sm:px-10 py-20">
        <div className="max-w-[540px] mb-12">
          <span className="text-[12px] font-semibold uppercase tracking-wider text-blue-600">
            Features
          </span>
          <h2 className="text-[32px] sm:text-[38px] font-bold tracking-[-0.03em] text-[#111113] mt-2 mb-3">
            Everything Telegram already stores, finally organised.
          </h2>
          <p className="text-[15px] text-[#5e636e] leading-relaxed">
            Built to feel native, quiet, and fast — whether you have 10 files or 100,000.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {LANDING_FEATURES.map((item, idx) => (
            <motion.div
              key={item.title}
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.4, delay: idx * 0.05 }}
              className="bg-white/85 backdrop-blur rounded-[24px] p-6 border border-black/[0.04] shadow-[0_8px_30px_rgba(15,23,42,0.04)] hover:shadow-[0_14px_38px_rgba(15,23,42,0.08)] transition-all"
            >
              <span className="inline-block text-[11px] font-semibold px-2.5 py-1 rounded-full bg-[#f0f3f7] text-[#454a54] mb-4">
                {item.badge}
              </span>
              <h3 className="text-[17px] font-bold text-[#111113] mb-2">{item.title}</h3>
              <p className="text-[13.5px] leading-[1.6] text-[#5e636e]">{item.description}</p>
            </motion.div>
          ))}
        </div>
      </section>

      {/* How it works Section */}
      <section id="how-it-works" className="relative z-20 max-w-[1120px] mx-auto px-6 sm:px-10 py-16">
        <div className="bg-[#141416] text-white rounded-[32px] p-8 sm:p-12 overflow-hidden relative">
          <div className="absolute -top-24 -right-24 w-72 h-72 rounded-full bg-blue-500/20 blur-3xl pointer-events-none" />
          <div className="max-w-[500px] mb-10 relative">
            <span className="text-[12px] font-semibold uppercase tracking-wider text-blue-400">
              How it works
            </span>
            <h2 className="text-[30px] sm:text-[36px] font-bold tracking-[-0.03em] mt-2">
              Three quiet steps to a personal cloud.
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 relative">
            {LANDING_STEPS.map((st) => (
              <div
                key={st.step}
                className="rounded-2xl bg-white/[0.05] border border-white/10 p-6"
              >
                <div className="text-[12px] font-bold text-blue-400 mb-3">{st.step}</div>
                <h3 className="text-[16px] font-semibold mb-2">{st.title}</h3>
                <p className="text-[13.5px] leading-[1.6] text-white/65">{st.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Apps Section */}
      <section id="apps" className="relative z-20 max-w-[1120px] mx-auto px-6 sm:px-10 py-16">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
          <div>
            <span className="text-[12px] font-semibold uppercase tracking-wider text-blue-600">
              Every device
            </span>
            <h2 className="text-[30px] sm:text-[36px] font-bold tracking-[-0.03em] text-[#111113] mt-1.5">
              Same folders on phone, tablet and desktop.
            </h2>
          </div>
          <button
            onClick={handleContinueGuest}
            className="self-start md:self-auto inline-flex items-center gap-2 bg-[#141416] text-white text-[13px] font-medium px-5 py-2.5 rounded-full hover:bg-[#27272b] transition-colors cursor-pointer"
          >
            Launch Web App
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            {
              icon: Globe,
              name: 'Web App',
              sub: 'Chrome, Edge, Safari, Firefox',
              cta: 'Open in browser',
              action: handleContinueGuest,
            },
            {
              icon: Monitor,
              name: 'Windows',
              sub: 'Microsoft Store · PC folder sync',
              cta: 'Get from Store',
              action: handleContinueGuest,
            },
            {
              icon: Smartphone,
              name: 'Android',
              sub: 'Google Play · Auto folder backup',
              cta: 'Open Google Play',
              action: handleContinueGuest,
            },
            {
              icon: Tablet,
              name: 'iPhone & iPad',
              sub: 'Public beta on Apple TestFlight',
              cta: 'Join TestFlight',
              action: handleContinueGuest,
            },
          ].map((app) => (
            <div
              key={app.name}
              className="bg-white/85 rounded-2xl p-5 border border-black/[0.04] shadow-[0_6px_24px_rgba(15,23,42,0.04)] flex flex-col justify-between"
            >
              <div>
                <div className="w-10 h-10 rounded-xl bg-[#f2f4f8] flex items-center justify-center mb-4">
                  <app.icon className="w-5 h-5 text-[#111113]" />
                </div>
                <h3 className="text-[15.5px] font-bold text-[#111113]">{app.name}</h3>
                <p className="text-[12.5px] text-[#6a6f7a] mt-1 mb-5">{app.sub}</p>
              </div>
              <button
                onClick={app.action}
                className="text-left text-[12.5px] font-semibold text-[#111113] hover:text-blue-600 inline-flex items-center gap-1 cursor-pointer"
              >
                {app.cta}
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* FAQ Section */}
      <section id="faq" className="relative z-20 max-w-[820px] mx-auto px-6 sm:px-10 py-16">
        <h2 className="text-[30px] font-bold tracking-[-0.03em] text-[#111113] text-center mb-8">
          Frequently asked questions
        </h2>
        <div className="space-y-3">
          {LANDING_FAQS.map((item, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div
                key={item.q}
                className="bg-white/90 rounded-2xl border border-black/[0.04] overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setOpenFaq(isOpen ? -1 : idx)}
                  className="w-full px-6 py-4 text-left flex items-center justify-between gap-4 cursor-pointer"
                >
                  <span className="text-[14.5px] font-semibold text-[#111113]">{item.q}</span>
                  <ChevronDown
                    className={`w-4 h-4 text-[#6a6f7a] shrink-0 transition-transform duration-200 ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.22 }}
                    >
                      <div className="px-6 pb-5 text-[13.5px] leading-relaxed text-[#5e636e]">
                        {item.a}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      </section>

      {/* Footer */}
      <footer className="relative z-20 border-t border-black/5 py-10 px-6 sm:px-10 max-w-[1120px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-[12.5px] text-[#6a6f7a]">
        <div className="flex items-center gap-2">
          <TelegramLogo variant="black" size={20} />
          <span className="font-semibold text-[#111113]">Tale Cloud</span>
          <span>· Independent Telegram cloud drive</span>
        </div>
        <div>Your files stay in your own Telegram account.</div>
      </footer>
    </div>
  );
}
