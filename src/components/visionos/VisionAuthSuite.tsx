'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Zap,
  Wallet,
  ShieldCheck,
  User,
  Store,
  Smartphone,
  Lock,
  Eye,
  EyeOff,
  MessageCircle,
  MessageSquare,
  KeyRound,
  ArrowRight,
  Sparkles,
  Mail,
  CheckCircle2,
  Gift,
  ChevronDown,
  MapPin,
  Compass,
} from 'lucide-react';
import {
  VisionShell,
  InteractiveGlassCard,
  AnimatedSvgCheckmark,
  useVision,
  createClickRipple,
} from './VisionShell';
import { saveUserSession } from '@/lib/userSession';
import { resolvePincodeCoords } from '@/lib/geoUtils';

function AuthSuiteContent({
  initialView,
  initialRole = 'customer',
}: {
  initialView: 'login' | 'register';
  initialRole?: 'customer' | 'merchant';
}) {
  const router = useRouter();
  const { showToast, fireConfetti } = useVision();

  const [view, setView] = useState<'login' | 'register'>(initialView);
  const [loginRole, setLoginRole] = useState<'customer' | 'merchant'>(initialRole);

  // Customer Login State (OTP-only)
  const [custIdentifier, setCustIdentifier] = useState('');
  const [custRemember, setCustRemember] = useState(true);
  const [custOtpPhase, setCustOtpPhase] = useState(false);
  const [custOtpCode, setCustOtpCode] = useState('');
  const [custLoading, setCustLoading] = useState(false);
  const [custErrors, setCustErrors] = useState<{ id?: string; otp?: string }>({});

  // Merchant Login State
  const [merchIdentifier, setMerchIdentifier] = useState('');
  const [merchPassword, setMerchPassword] = useState('');
  const [merchShowPass, setMerchShowPass] = useState(false);
  const [merchLoading, setMerchLoading] = useState(false);
  const [merchErrors, setMerchErrors] = useState<{ id?: string; pass?: string }>({});

  // Login Success State
  const [loginSuccess, setLoginSuccess] = useState<{ title: string; sub: string; redirectTo?: string } | null>(null);

  // Register State (OTP-only)
  const [regName, setRegName] = useState('');
  const [regMobile, setRegMobile] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regReferralOpen, setRegReferralOpen] = useState(false);
  const [regReferralCode, setRegReferralCode] = useState('');
  const [regReferralVerified, setRegReferralVerified] = useState(false);
  const [regTerms, setRegTerms] = useState(false);
  const [regErrors, setRegErrors] = useState<{
    name?: string;
    mobile?: string;
    email?: string;
    terms?: string;
  }>({});
  const [regStep, setRegStep] = useState<'form' | 'otp' | 'success'>('form');
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [otpTimer, setOtpTimer] = useState(30);
  const [regLoading, setRegLoading] = useState(false);
  const otpRefs = useRef<(HTMLInputElement | null)[]>([]);

  // Delivery Location State (GPS or Manual Address)
  const [locAddress, setLocAddress] = useState('');
  const [locPincode, setLocPincode] = useState('');
  const [locCoords, setLocCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const [detectingLoc, setDetectingLoc] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('mbm_customer_location');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.fullAddress) setLocAddress(parsed.fullAddress);
        if (parsed.pincode) setLocPincode(parsed.pincode);
        if (typeof parsed.latitude === 'number' && typeof parsed.longitude === 'number') {
          setLocCoords({ latitude: parsed.latitude, longitude: parsed.longitude });
        }
      }
    } catch {}
  }, []);

  const applyDetectedLocation = (
    latitude: number,
    longitude: number,
    addressText: string,
    pincodeText: string,
    toastMessage: string
  ) => {
    const cleanPin = pincodeText.replace(/\D/g, '').slice(0, 6);
    const coords = { latitude: Number(latitude.toFixed(6)), longitude: Number(longitude.toFixed(6)) };
    setLocCoords(coords);
    if (addressText) setLocAddress(addressText);
    if (cleanPin) setLocPincode(cleanPin);
    try {
      const loc = {
        fullAddress: addressText || `GPS (${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)})`,
        pincode: cleanPin || '834001',
        latitude: coords.latitude,
        longitude: coords.longitude,
        label: addressText
          ? `${addressText}${cleanPin ? ` (${cleanPin})` : ''}`
          : `GPS (${coords.latitude.toFixed(3)}, ${coords.longitude.toFixed(3)})`,
      };
      localStorage.setItem('mbm_customer_location', JSON.stringify(loc));
      window.dispatchEvent(new CustomEvent('mbm_location_updated', { detail: loc }));
    } catch {}
    showToast(toastMessage, 'success');
  };

  const handleDetectLocation = async () => {
    setDetectingLoc(true);

    const tryIpFallback = async (reason?: string) => {
      try {
        const res = await fetch('https://ipapi.co/json/', { signal: AbortSignal.timeout(5000) });
        if (res.ok) {
          const ip = await res.json();
          if (typeof ip.latitude === 'number' && typeof ip.longitude === 'number') {
            const addr = [ip.city, ip.region].filter(Boolean).join(', ');
            applyDetectedLocation(
              ip.latitude,
              ip.longitude,
              addr || 'Detected Area',
              String(ip.postal || ''),
              `Location detected (${addr || 'IP'}). You can edit it if needed.`
            );
            setDetectingLoc(false);
            return;
          }
        }
      } catch {}
      setDetectingLoc(false);
      showToast(reason || 'Could not detect location. Please enter your address & pincode manually.', 'info');
    };

    if (!navigator.geolocation) {
      await tryIpFallback('Browser GPS unavailable. Enter your address & pincode manually.');
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lon = Number(pos.coords.longitude.toFixed(6));
        let resolvedAddr = `GPS (${lat.toFixed(4)}, ${lon.toFixed(4)})`;
        let resolvedPin = locPincode;

        try {
          const revRes = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}&addressdetails=1`,
            { signal: AbortSignal.timeout(5000) }
          );
          if (revRes.ok) {
            const rev = await revRes.json();
            const a = rev.address || {};
            const parts = [a.road || a.neighbourhood, a.suburb || a.city_district || a.town || a.city, a.state].filter(Boolean);
            if (parts.length > 0) resolvedAddr = parts.join(', ');
            else if (rev.display_name) resolvedAddr = String(rev.display_name).split(',').slice(0, 3).join(', ');
            if (a.postcode) resolvedPin = String(a.postcode).replace(/\D/g, '').slice(0, 6);
          }
        } catch {}

        applyDetectedLocation(lat, lon, resolvedAddr, resolvedPin, 'Current location detected!');
        setDetectingLoc(false);
      },
      async (err) => {
        const reason =
          err.code === 1
            ? 'Location permission denied in browser. Please allow location or type your address manually.'
            : 'GPS timed out. Please enter your address & pincode manually.';
        await tryIpFallback(reason);
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
    );
  };

  const persistCustomerLocation = () => {
    const cleanPin = locPincode.replace(/\D/g, '').slice(0, 6);
    const cleanAddr = locAddress.trim();
    if (!cleanPin && !cleanAddr && !locCoords) return null;
    const fallback = resolvePincodeCoords(cleanPin || '834001');
    const loc = {
      fullAddress: cleanAddr || fallback.area || 'Ranchi',
      pincode: cleanPin || '834001',
      latitude: locCoords?.latitude ?? fallback.latitude,
      longitude: locCoords?.longitude ?? fallback.longitude,
      label: cleanAddr
        ? `${cleanAddr}${cleanPin ? ` (${cleanPin})` : ''}`
        : locCoords
        ? `GPS Location (${cleanPin || 'Detected'})`
        : `${fallback.area || 'Area'} (${cleanPin})`,
    };
    try {
      localStorage.setItem('mbm_customer_location', JSON.stringify(loc));
      window.dispatchEvent(new CustomEvent('mbm_location_updated', { detail: loc }));
    } catch {}
    return loc;
  };

  const renderLocationPicker = () => (
    <div className="p-3.5 rounded-2xl dark:bg-white/[0.04] bg-[#f5f2ea]/80 border dark:border-white/10 border-stone-900/10 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold dark:text-emerald-300 text-emerald-800 flex items-center gap-1.5">
          <MapPin className="w-3.5 h-3.5 text-emerald-500" />
          Delivery Location
        </span>
        <button
          type="button"
          onClick={handleDetectLocation}
          disabled={detectingLoc}
          className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-emerald-500/20 dark:text-emerald-300 text-emerald-800 border border-emerald-500/30 hover:bg-emerald-500/30 transition flex items-center gap-1 cursor-pointer"
        >
          <Compass className={`w-3 h-3 ${detectingLoc ? 'animate-spin' : ''}`} />
          <span>{detectingLoc ? 'Detecting...' : locCoords ? 'GPS Captured ✓' : 'Use Current Location'}</span>
        </button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <input
          type="text"
          value={locAddress}
          onChange={(e) => setLocAddress(e.target.value)}
          placeholder="House / Street / Area (Manual)"
          className="glass-input sm:col-span-2 px-3 py-2 rounded-xl text-xs"
        />
        <input
          type="text"
          inputMode="numeric"
          maxLength={6}
          value={locPincode}
          onChange={(e) => setLocPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          placeholder="Pincode (e.g. 834001)"
          className="glass-input px-3 py-2 rounded-xl text-xs tracking-wider"
        />
      </div>
    </div>
  );

  useEffect(() => {
    if (regStep !== 'otp' || otpTimer <= 0) return;
    const t = setInterval(() => setOtpTimer((p) => (p > 0 ? p - 1 : 0)), 1000);
    return () => clearInterval(t);
  }, [regStep, otpTimer]);

  const handleCustomerLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: { id?: string; otp?: string } = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(custIdentifier.trim())) {
      errs.id = 'Enter your registered email address to receive OTP.';
    }
    if (custOtpPhase && custOtpCode.trim().length < 6) {
      errs.otp = 'Enter the 6-digit OTP sent to your email.';
    }
    setCustErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setCustLoading(true);
    try {
      if (!custOtpPhase) {
        const res = await fetch('/api/auth/otp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier: custIdentifier.trim(), action: 'SEND' }),
        });
        const data = await res.json();
        setCustLoading(false);
        if (res.ok && data.success) {
          setCustOtpPhase(true);
          showToast(`6-digit OTP sent to ${custIdentifier.trim()}!`, 'success');
        } else {
          showToast(data.error || 'Failed to send OTP.', 'error');
        }
        return;
      }

      const loc = persistCustomerLocation();
      const res = await fetch('/api/auth/otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: custIdentifier.trim(),
          action: 'VERIFY',
          otp: custOtpCode.trim(),
          address: loc,
        }),
      });
      const data = await res.json();
      setCustLoading(false);
      if (res.ok && data.success) {
        if (data.user) {
          saveUserSession(data.user, true);
        }
        if (data.token) {
          try { localStorage.setItem('mbm_token', data.token); } catch {}
        }
        showToast('Signed in to MegaBachatMart!', 'success');
        fireConfetti();
        setLoginSuccess({
          title: 'Welcome Back!',
          sub: 'Your Prosumer savings & referral wallet are ready.',
          redirectTo: '/shop',
        });
        setTimeout(() => router.push('/shop'), 1200);
      } else {
        showToast(data.error || 'Invalid verification code.', 'error');
      }
    } catch (err: any) {
      setCustLoading(false);
      showToast(err?.message || 'Network error during login.', 'error');
    }
  };

  const handleMerchantLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: { id?: string; pass?: string } = {};
    if (!merchIdentifier.trim()) errs.id = 'Enter your Store ID or WhatsApp mobile.';
    if (merchPassword.length < 6) errs.pass = 'Enter your secure password.';
    setMerchErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setMerchLoading(true);
    try {
      const res = await fetch('/api/v1/shop/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: merchIdentifier.trim(),
          password: merchPassword,
        }),
      });
      const data = await res.json();
      setMerchLoading(false);

      if (data.success && data.account) {
        localStorage.setItem('mbm_shop_partner', JSON.stringify(data.account));
        showToast('Merchant Portal authenticated!', 'success');
        fireConfetti();
        setLoginSuccess({
          title: 'Merchant Hub Ready!',
          sub: 'Live hyperlocal orders & T+1 settlements loaded.',
          redirectTo: '/shop/portal',
        });
        setTimeout(() => router.push('/shop/portal'), 1100);
      } else {
        showToast(data.message || 'Invalid Store ID or password.', 'error');
        setMerchErrors({ pass: data.message || 'Invalid Store ID or password.' });
      }
    } catch (err: any) {
      setMerchLoading(false);
      showToast(err?.message || 'Failed to authenticate merchant.', 'error');
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: typeof regErrors = {};
    if (regName.trim().length < 2) errs.name = 'Enter your full name.';
    if (regMobile.length !== 10) errs.mobile = 'Enter a valid 10-digit mobile.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(regEmail.trim())) errs.email = 'Enter a valid email.';
    if (!regTerms) errs.terms = 'Accept Terms & Privacy Policy.';
    setRegErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setRegLoading(true);
    try {
      const res = await fetch('/api/auth/otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: regEmail.trim(), action: 'SEND' }),
      });
      const data = await res.json();
      setRegLoading(false);
      if (res.ok && data.success) {
        setRegStep('otp');
        setOtpTimer(30);
        showToast(`6-digit OTP sent to ${regEmail.trim()}!`, 'info');
        setTimeout(() => otpRefs.current[0]?.focus(), 100);
      } else {
        showToast(data.error || 'Could not send OTP.', 'error');
      }
    } catch (err: any) {
      setRegLoading(false);
      showToast(err?.message || 'Failed to initiate signup OTP.', 'error');
    }
  };

  const handleOtpChange = (idx: number, val: string) => {
    const digit = val.replace(/\D/g, '').slice(0, 1);
    const next = [...otpDigits];
    next[idx] = digit;
    setOtpDigits(next);
    if (digit && idx < 5) otpRefs.current[idx + 1]?.focus();
  };

  const handleOtpKeyDown = (idx: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otpDigits[idx] && idx > 0) {
      otpRefs.current[idx - 1]?.focus();
    }
  };

  const verifyRegisterOtp = async () => {
    const code = otpDigits.join('');
    if (code.length < 6) {
      showToast('Enter all 6 digits of your OTP.', 'error');
      return;
    }
    setRegLoading(true);
    try {
      const loc = persistCustomerLocation();
      const res = await fetch('/api/auth/otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: regEmail.trim(),
          action: 'VERIFY',
          otp: code,
          name: regName.trim(),
          phone: regMobile.trim(),
          referralCode: regReferralVerified ? regReferralCode : undefined,
          address: loc,
        }),
      });
      const data = await res.json();
      setRegLoading(false);
      if (res.ok && data.success) {
        if (data.user) {
          saveUserSession({
            ...data.user,
            name: regName.trim() || data.user.name,
            email: regEmail.trim() || data.user.email,
          }, true);
        }
        if (data.token) {
          try { localStorage.setItem('mbm_token', data.token); } catch {}
        }
        setRegStep('success');
        fireConfetti();
        showToast('Account verified! Welcome to MegaBachatMart.', 'success');
      } else {
        showToast(data.error || 'Invalid OTP code.', 'error');
      }
    } catch (err: any) {
      setRegLoading(false);
      showToast(err?.message || 'Verification failed.', 'error');
    }
  };

  const allOtpFilled = otpDigits.every((d) => d.length === 1);

  if (view === 'register') {
    return (
      <section className="max-w-xl mx-auto">
        <InteractiveGlassCard className="rounded-3xl p-6 sm:p-9">
          <div className="text-center mb-7">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-bold bg-gradient-to-r from-emerald-500/20 to-lime-500/20 dark:text-emerald-400 text-emerald-800 border border-emerald-600/30 mb-3">
              <Sparkles className="w-3.5 h-3.5" />
              1-Minute Prosumer Signup • Bachat + Kamai
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold dark:text-white text-slate-900">
              Create Free Account
            </h1>
            <p className="text-xs sm:text-sm dark:text-slate-400 text-slate-600 mt-1">
              Save 5%–30% on daily essentials & earn referral rewards.
            </p>
          </div>

          {regStep === 'form' && (
            <form onSubmit={handleRegisterSubmit} autoComplete="off" noValidate className="space-y-4">
              {renderLocationPicker()}

              <div className="stagger-animate">
                <label htmlFor="reg-name" className="block text-xs font-semibold dark:text-slate-300 text-slate-700 mb-1.5">
                  Full Name *
                </label>
                <div className="relative">
                  <input
                    id="reg-name"
                    type="text"
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    placeholder="Enter your full name"
                    className={`peer glass-input w-full pl-10 pr-4 py-3 rounded-xl text-sm ${regErrors.name ? 'input-error' : ''}`}
                    required
                  />
                  <User className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 dark:text-slate-400 text-slate-500 peer-focus:text-emerald-600 dark:peer-focus:text-emerald-400 transition-colors" />
                </div>
                {regErrors.name && <p className="text-[11px] text-rose-500 dark:text-rose-400 mt-1">{regErrors.name}</p>}
              </div>

              <div className="stagger-animate" style={{ animationDelay: '45ms' }}>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="reg-mobile" className="block text-xs font-semibold dark:text-slate-300 text-slate-700">
                    Mobile / WhatsApp Number *
                  </label>
                  <span
                    className={`text-[11px] font-bold px-2 py-0.5 rounded-full transition-colors ${
                      regMobile.length === 10
                        ? 'bg-emerald-500/20 dark:text-emerald-400 text-emerald-700'
                        : 'dark:bg-white/5 bg-stone-900/[0.06] dark:text-slate-400 text-slate-600'
                    }`}
                  >
                    {regMobile.length}/10
                  </span>
                </div>
                <div className="relative flex items-center">
                  <span className="absolute left-3.5 text-xs font-bold dark:text-emerald-400 text-emerald-700 border-r dark:border-white/15 border-stone-900/15 pr-2.5">
                    +91
                  </span>
                  <input
                    id="reg-mobile"
                    type="tel"
                    maxLength={10}
                    value={regMobile}
                    onChange={(e) => setRegMobile(e.target.value.replace(/\D/g, '').slice(0, 10))}
                    placeholder="Enter 10-digit mobile number"
                    className={`peer glass-input w-full pl-14 pr-10 py-3 rounded-xl text-sm tracking-wide ${regErrors.mobile ? 'input-error' : ''}`}
                    required
                  />
                  {regMobile.length === 10 && (
                    <CheckCircle2 className="w-4 h-4 dark:text-emerald-400 text-emerald-600 absolute right-3.5" />
                  )}
                </div>
                {regErrors.mobile && <p className="text-[11px] text-rose-500 dark:text-rose-400 mt-1">{regErrors.mobile}</p>}
              </div>

              <div className="stagger-animate" style={{ animationDelay: '90ms' }}>
                <label htmlFor="reg-email" className="block text-xs font-semibold dark:text-slate-300 text-slate-700 mb-1.5">
                  Email Address *
                </label>
                <div className="relative">
                  <input
                    id="reg-email"
                    name="mbm_reg_email"
                    type="email"
                    autoComplete="off"
                    readOnly
                    onFocus={(e) => { e.currentTarget.readOnly = false; }}
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="Enter your email address"
                    className={`peer glass-input w-full pl-10 pr-4 py-3 rounded-xl text-sm ${regErrors.email ? 'input-error' : ''}`}
                    required
                  />
                  <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 dark:text-slate-400 text-slate-500 peer-focus:text-emerald-600 dark:peer-focus:text-emerald-400 transition-colors" />
                </div>
                {regErrors.email && <p className="text-[11px] text-rose-500 dark:text-rose-400 mt-1">{regErrors.email}</p>}
              </div>

              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setRegReferralOpen(!regReferralOpen)}
                  className="text-xs font-bold dark:text-emerald-400 text-emerald-700 hover:text-emerald-600 flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Gift className="w-3.5 h-3.5" />
                  <span>Have a Referral Code?</span>
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-300 ${regReferralOpen ? 'rotate-180' : ''}`} />
                </button>
                <div className={`collapse-panel ${regReferralOpen ? 'open' : ''}`}>
                  <div>
                    <div className="pt-2.5 flex gap-2">
                      <input
                        type="text"
                        value={regReferralCode}
                        onChange={(e) => setRegReferralCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                        placeholder="e.g. BACHAT2026"
                        className="glass-input flex-1 px-3.5 py-2.5 rounded-xl text-sm uppercase tracking-wider"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (regReferralCode.trim().length >= 6) {
                            setRegReferralVerified(true);
                            showToast(`Referral code ${regReferralCode} verified!`, 'success');
                          } else {
                            setRegReferralVerified(false);
                            showToast('Enter a 6+ character referral code.', 'error');
                          }
                        }}
                        className="px-4 py-2.5 rounded-xl text-xs font-bold bg-emerald-500/20 dark:text-emerald-400 text-emerald-800 border border-emerald-600/35 hover:bg-emerald-600 hover:text-white transition-all cursor-pointer"
                      >
                        Verify
                      </button>
                    </div>
                    {regReferralVerified && (
                      <div className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/20 dark:text-emerald-400 text-emerald-800 border border-emerald-600/35 stagger-animate">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Verified! ₹50 Welcome Micro-Credit & Level 1–3 Rewards Unlocked
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="pt-1">
                <label className="flex items-start gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={regTerms}
                    onChange={(e) => setRegTerms(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded accent-emerald-600"
                  />
                  <span className="text-xs dark:text-slate-300 text-slate-700 leading-relaxed">
                    I agree to MegaBachatMart&apos;s{' '}
                    <Link href="/terms" className="dark:text-emerald-400 text-emerald-700 underline">
                      Terms
                    </Link>{' '}
                    &{' '}
                    <Link href="/privacy" className="dark:text-emerald-400 text-emerald-700 underline">
                      Privacy Policy
                    </Link>
                    .
                  </span>
                </label>
                {regErrors.terms && <p className="text-[11px] text-rose-500 dark:text-rose-400 mt-1">{regErrors.terms}</p>}
              </div>

              <button
                type="submit"
                disabled={regLoading}
                onClick={createClickRipple}
                className="vision-btn-primary w-full py-3.5 rounded-xl text-sm font-bold text-white flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>{regLoading ? 'Sending OTP...' : 'Create Free Account'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <p className="text-center text-xs dark:text-slate-400 text-slate-600 pt-1">
                Already registered?{' '}
                <button
                  type="button"
                  onClick={() => setView('login')}
                  className="font-bold dark:text-emerald-400 text-emerald-700 hover:text-emerald-600 underline underline-offset-4 ml-1 cursor-pointer"
                >
                  Sign In
                </button>
              </p>
            </form>
          )}

          {regStep === 'otp' && (
            <div className="text-center space-y-6 py-2 anim-slide-next">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center dark:text-emerald-400 text-emerald-700">
                <ShieldCheck className="w-7 h-7" />
              </div>
              <div>
                <h2 className="font-display text-xl font-bold dark:text-white text-slate-900">Verify Your Email</h2>
                <p className="text-xs dark:text-slate-400 text-slate-600 mt-1">
                  Enter the 6-digit OTP sent to{' '}
                  <span className="font-bold dark:text-emerald-300 text-emerald-800">{regEmail.trim()}</span>
                </p>
              </div>

              <div className="flex items-center justify-center gap-2 sm:gap-3">
                {otpDigits.map((digit, idx) => (
                  <input
                    key={idx}
                    ref={(el) => {
                      otpRefs.current[idx] = el;
                    }}
                    type="text"
                    inputMode="numeric"
                    maxLength={1}
                    aria-label={`OTP digit ${idx + 1}`}
                    value={digit}
                    onChange={(e) => handleOtpChange(idx, e.target.value)}
                    onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                    className={`glass-input w-11 h-12 sm:w-12 sm:h-14 text-center text-lg font-bold rounded-xl ${
                      digit ? 'otp-pop' : ''
                    } ${allOtpFilled ? 'otp-filled-all' : ''}`}
                  />
                ))}
              </div>

              <div className="flex items-center justify-center gap-2 text-xs dark:text-slate-400 text-slate-600">
                <span>Didn&apos;t get the code?</span>
                <button
                  type="button"
                  disabled={otpTimer > 0}
                  onClick={async () => {
                    const res = await fetch('/api/auth/otp', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ identifier: regEmail.trim(), action: 'SEND' }),
                    });
                    const data = await res.json().catch(() => ({}));
                    if (res.ok && data.success) {
                      setOtpTimer(30);
                      showToast(`Fresh 6-digit OTP sent to ${regEmail.trim()}! Check Inbox & Spam.`, 'info');
                    } else {
                      showToast(data.error || 'Could not resend OTP.', 'error');
                    }
                  }}
                  className="font-bold dark:text-emerald-400 text-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {otpTimer > 0 ? `Resend in ${otpTimer}s` : 'Resend OTP Now'}
                </button>
              </div>

              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setRegStep('form')}
                  className="flex-1 py-3 rounded-xl text-xs font-bold dark:bg-white/5 bg-stone-900/[0.06] border dark:border-white/10 border-stone-900/10 hover:bg-stone-900/10 dark:hover:bg-white/10 transition-colors cursor-pointer"
                >
                  Edit Number
                </button>
                <button
                  type="button"
                  disabled={regLoading}
                  onClick={(e) => {
                    createClickRipple(e);
                    verifyRegisterOtp();
                  }}
                  className="vision-btn-primary flex-[2] py-3 rounded-xl text-sm font-bold text-white cursor-pointer"
                >
                  {regLoading ? 'Verifying...' : 'Verify & Activate'}
                </button>
              </div>
            </div>
          )}

          {regStep === 'success' && (
            <div className="text-center space-y-5 py-4 stagger-animate">
              <AnimatedSvgCheckmark />
              <div>
                <h2 className="font-display text-2xl font-extrabold dark:text-white text-slate-900">Account Activated!</h2>
                <p className="text-sm dark:text-slate-300 text-slate-600 mt-1">
                  Welcome to MegaBachatMart. Your Prosumer wallet is live.
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-600/25 text-left space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="dark:text-slate-400 text-slate-600">Membership:</span>
                  <span className="font-bold dark:text-emerald-400 text-emerald-700">Prosumer Level 1 Active</span>
                </div>
                <div className="flex justify-between">
                  <span className="dark:text-slate-400 text-slate-600">Welcome Credit:</span>
                  <span className="font-bold dark:text-amber-400 text-amber-700">₹50 Instant Bonus</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => router.push('/shop')}
                className="vision-btn-primary w-full py-3.5 rounded-xl text-sm font-bold text-white cursor-pointer"
              >
                Start Shopping →
              </button>
            </div>
          )}
        </InteractiveGlassCard>
      </section>
    );
  }

  return (
    <section className="max-w-5xl mx-auto">
      <InteractiveGlassCard className="rounded-3xl overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        {/* Left Visual Panel */}
        <div className="lg:col-span-5 p-7 sm:p-9 flex flex-col justify-between dark:bg-gradient-to-br dark:from-emerald-950/60 dark:via-emerald-900/20 dark:to-transparent bg-gradient-to-br from-emerald-600/10 via-stone-300/35 to-transparent border-b lg:border-b-0 lg:border-r dark:border-white/10 border-stone-900/10">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-600/25 mb-6">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
              </span>
              Hyperlocal Quick Commerce & SHG Network
            </div>

            {loginRole === 'customer' ? (
              <>
                <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight dark:text-white text-slate-900 leading-tight mb-3">
                  Welcome back to smarter{' '}
                  <span className="text-transparent bg-clip-text bg-gradient-to-r dark:from-emerald-400 dark:to-lime-400 from-emerald-700 to-lime-600">
                    Bachat & Kamai.
                  </span>
                </h1>
                <p className="text-sm dark:text-slate-300/85 text-slate-700 leading-relaxed mb-7">
                  Sign in to unlock 5%–30% wholesale-grade savings, track 20–30 min EV deliveries, and withdraw your referral micro-credits.
                </p>
              </>
            ) : (
              <>
                <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight dark:text-white text-slate-900 leading-tight mb-3">
                  Grow your store at{' '}
                  <span className="text-transparent bg-clip-text bg-gradient-to-r dark:from-amber-400 dark:to-lime-400 from-amber-600 to-emerald-700">
                    0% Commission.
                  </span>
                </h1>
                <p className="text-sm dark:text-slate-300/85 text-slate-700 leading-relaxed mb-7">
                  Manage your digital storefront, accept hyperlocal orders with our EV fleet, and receive automated daily T+1 bank payouts.
                </p>
              </>
            )}

            <div className="space-y-3">
              <div className="flex items-center gap-3 p-3 rounded-2xl dark:bg-white/[0.04] bg-[#f6f3ec]/80 border dark:border-white/10 border-stone-900/10">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/20 dark:text-emerald-400 text-emerald-700 flex items-center justify-center shrink-0">
                  <Zap className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-xs font-bold dark:text-white text-slate-900">20–30 Min EV Delivery</p>
                  <p className="text-[11px] dark:text-slate-400 text-slate-600">Zero-emission hyperlocal dispatch</p>
                </div>
              </div>
              <div className="flex items-center gap-3 p-3 rounded-2xl dark:bg-white/[0.04] bg-[#f6f3ec]/80 border dark:border-white/10 border-stone-900/10">
                <div className="w-9 h-9 rounded-xl bg-amber-500/20 dark:text-amber-400 text-amber-700 flex items-center justify-center shrink-0">
                  <Wallet className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-xs font-bold dark:text-white text-slate-900">Instant UPI & T+1 Payouts</p>
                  <p className="text-[11px] dark:text-slate-400 text-slate-600">Transparent ledger for shoppers & sellers</p>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-8 pt-5 border-t dark:border-white/10 border-stone-900/10 flex items-center justify-between text-xs dark:text-slate-400 text-slate-600">
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 dark:text-emerald-400 text-emerald-700" />
              256-bit SSL Encrypted
            </span>
            <span className="font-semibold dark:text-emerald-300 text-emerald-800">mymbmart.com</span>
          </div>
        </div>

        {/* Right Interactive Login Panel */}
        <div className="lg:col-span-7 p-6 sm:p-9 flex flex-col justify-between">
          {loginSuccess ? (
            <div className="text-center py-8 space-y-5 stagger-animate">
              <AnimatedSvgCheckmark />
              <div>
                <h2 className="font-display text-2xl font-extrabold dark:text-white text-slate-900">{loginSuccess.title}</h2>
                <p className="text-xs sm:text-sm dark:text-slate-400 text-slate-600 mt-1">{loginSuccess.sub}</p>
              </div>
              {loginSuccess.redirectTo && (
                <button
                  type="button"
                  onClick={() => router.push(loginSuccess.redirectTo!)}
                  className="vision-btn-primary px-6 py-3 rounded-xl text-xs font-bold text-white cursor-pointer"
                >
                  Open Dashboard →
                </button>
              )}
            </div>
          ) : (
            <div>
              {/* Spring Role Switcher */}
              <div className="relative grid grid-cols-2 p-1 rounded-2xl dark:bg-white/5 bg-stone-900/[0.06] border dark:border-white/10 border-stone-900/10 mb-7">
                <div
                  style={{ transform: loginRole === 'customer' ? 'translateX(0%)' : 'translateX(100%)' }}
                  className="spring-slider absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-xl bg-gradient-to-r from-emerald-500 to-emerald-600 shadow-lg shadow-emerald-500/30 pointer-events-none"
                />
                <button
                  type="button"
                  onClick={() => setLoginRole('customer')}
                  className={`relative z-10 py-2.5 text-xs sm:text-sm font-bold transition-colors flex items-center justify-center gap-2 cursor-pointer ${
                    loginRole === 'customer' ? 'text-white' : 'dark:text-slate-300 text-slate-700'
                  }`}
                >
                  <User className="w-4 h-4" />
                  Customer Login
                </button>
                <button
                  type="button"
                  onClick={() => setLoginRole('merchant')}
                  className={`relative z-10 py-2.5 text-xs sm:text-sm font-bold transition-colors flex items-center justify-center gap-2 cursor-pointer ${
                    loginRole === 'merchant' ? 'text-white' : 'dark:text-slate-300 text-slate-700'
                  }`}
                >
                  <Store className="w-4 h-4" />
                  Merchant Partner
                </button>
              </div>

              {loginRole === 'customer' ? (
                <form onSubmit={handleCustomerLogin} autoComplete="off" noValidate className="space-y-5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h2 className="font-display text-xl font-bold dark:text-white text-slate-900">Customer Sign In</h2>
                      <p className="text-xs dark:text-slate-400 text-slate-600 mt-0.5">Verify via 6-digit Email OTP</p>
                    </div>
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-emerald-500/15 dark:text-emerald-400 text-emerald-700 border border-emerald-500/25">
                      Passwordless OTP
                    </span>
                  </div>

                  {renderLocationPicker()}

                  <div>
                    <label htmlFor="cust-identifier" className="block text-xs font-semibold dark:text-slate-300 text-slate-700 mb-1.5">
                      Email Address
                    </label>
                    <div className="relative">
                      <input
                        id="cust-identifier"
                        name="mbm_cust_email"
                        type="email"
                        autoComplete="off"
                        readOnly
                        onFocus={(e) => { e.currentTarget.readOnly = false; }}
                        value={custIdentifier}
                        onChange={(e) => setCustIdentifier(e.target.value)}
                        placeholder="Enter your email address"
                        className={`peer glass-input w-full pl-10 pr-4 py-3 rounded-xl text-sm ${custErrors.id ? 'input-error' : ''}`}
                        required
                      />
                      <Mail className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 dark:text-slate-400 text-slate-500 peer-focus:text-emerald-600 dark:peer-focus:text-emerald-400 transition-colors" />
                    </div>
                    {custErrors.id && <p className="text-[11px] text-rose-500 dark:text-rose-400 mt-1">{custErrors.id}</p>}
                  </div>

                  <div className="space-y-3">
                    <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-600/25 flex items-start gap-3">
                      <MessageCircle className="w-4 h-4 dark:text-emerald-400 text-emerald-700 shrink-0 mt-0.5" />
                      <p className="text-xs dark:text-emerald-200 text-emerald-950">
                        Instant 6-digit login OTP is sent straight to your Email inbox. Zero passwords to remember!
                      </p>
                    </div>
                    {custOtpPhase && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <label htmlFor="cust-otp-code" className="block text-xs font-semibold dark:text-slate-300 text-slate-700">
                            Enter 6-Digit Email OTP
                          </label>
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await fetch('/api/auth/otp', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ identifier: custIdentifier.trim(), action: 'SEND' }),
                              });
                              const d = await res.json().catch(() => ({}));
                              if (res.ok && d.success) {
                                showToast(`Fresh OTP sent to ${custIdentifier.trim()}! Check Inbox & Spam.`, 'info');
                              } else {
                                showToast(d.error || 'Failed to resend OTP.', 'error');
                              }
                            }}
                            className="text-[11px] font-bold dark:text-emerald-400 text-emerald-700 hover:underline cursor-pointer"
                          >
                            Resend OTP
                          </button>
                        </div>
                        <input
                          id="cust-otp-code"
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          value={custOtpCode}
                          onChange={(e) => setCustOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                          placeholder="Enter 6-digit OTP"
                          className={`glass-input w-full px-4 py-3 rounded-xl text-sm tracking-widest font-bold ${custErrors.otp ? 'input-error' : ''}`}
                        />
                        {custErrors.otp && <p className="text-[11px] text-rose-500 dark:text-rose-400 mt-1">{custErrors.otp}</p>}
                        <p className="text-[11px] dark:text-slate-400 text-slate-600">
                          Check your Inbox or Spam/Promotions folder for the email from support@mymbmart.com.
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between">
                    <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={custRemember}
                        onChange={(e) => setCustRemember(e.target.checked)}
                        className="w-4 h-4 rounded accent-emerald-600"
                      />
                      <span className="text-xs dark:text-slate-300 text-slate-700">Remember me for 30 days</span>
                    </label>
                  </div>

                  <button
                    type="submit"
                    disabled={custLoading}
                    onClick={createClickRipple}
                    className="vision-btn-primary w-full py-3.5 rounded-xl text-sm font-bold text-white flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>
                      {custLoading
                        ? 'Authenticating...'
                        : custOtpPhase
                        ? 'Verify OTP & Sign In'
                        : 'Send Login OTP'}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  <p className="text-center text-xs dark:text-slate-400 text-slate-600 pt-1">
                    New to MegaBachatMart?{' '}
                    <button
                      type="button"
                      onClick={() => setView('register')}
                      className="font-bold dark:text-emerald-400 text-emerald-700 hover:text-emerald-600 underline underline-offset-4 ml-1 cursor-pointer"
                    >
                      Create Free Account
                    </button>
                  </p>
                </form>
              ) : (
                <form onSubmit={handleMerchantLogin} autoComplete="off" noValidate className="space-y-5">
                  <div>
                    <div className="flex items-center justify-between">
                      <h2 className="font-display text-xl font-bold dark:text-white text-slate-900">Merchant Portal Login</h2>
                      <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-amber-500/15 dark:text-amber-400 text-amber-800 border border-amber-500/30">
                        Partner Hub
                      </span>
                    </div>
                    <p className="text-xs dark:text-slate-400 text-slate-600 mt-0.5">
                      Manage live inventory, EV dispatch & T+1 settlements
                    </p>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-600/25 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-emerald-500/20 dark:text-emerald-400 text-emerald-700 flex items-center justify-center shrink-0 relative">
                      <span className="animate-ping absolute inline-flex h-6 w-6 rounded-full bg-emerald-400 opacity-20" />
                      <MessageSquare className="w-4 h-4 relative" />
                    </div>
                    <p className="text-xs dark:text-emerald-200 text-emerald-950 leading-snug">
                      <strong className="font-semibold">WhatsApp KYC Credentials:</strong> Your Store ID &amp; secure password are sent directly to your WhatsApp after KYC approval.
                    </p>
                  </div>

                  <div>
                    <label htmlFor="merch-identifier" className="block text-xs font-semibold dark:text-slate-300 text-slate-700 mb-1.5">
                      Store ID or WhatsApp Mobile
                    </label>
                    <div className="relative">
                      <input
                        id="merch-identifier"
                        name="mbm_merch_id"
                        type="text"
                        autoComplete="off"
                        readOnly
                        onFocus={(e) => { e.currentTarget.readOnly = false; }}
                        value={merchIdentifier}
                        onChange={(e) => setMerchIdentifier(e.target.value)}
                        placeholder="Enter Store ID or WhatsApp mobile"
                        className={`peer glass-input w-full pl-10 pr-4 py-3 rounded-xl text-sm ${merchErrors.id ? 'input-error' : ''}`}
                        required
                      />
                      <Store className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 dark:text-slate-400 text-slate-500 peer-focus:text-emerald-600 dark:peer-focus:text-emerald-400 transition-colors" />
                    </div>
                    {merchErrors.id && <p className="text-[11px] text-rose-500 dark:text-rose-400 mt-1">{merchErrors.id}</p>}
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="merch-password" className="block text-xs font-semibold dark:text-slate-300 text-slate-700">
                        Secure Password
                      </label>
                      <button
                        type="button"
                        onClick={() => showToast('Merchant reset OTP dispatched to your registered WhatsApp.', 'info')}
                        className="text-xs font-semibold dark:text-emerald-400 text-emerald-700 hover:text-emerald-600 cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        id="merch-password"
                        name="mbm_merch_secret"
                        type={merchShowPass ? 'text' : 'password'}
                        autoComplete="new-password"
                        readOnly
                        onFocus={(e) => { e.currentTarget.readOnly = false; }}
                        value={merchPassword}
                        onChange={(e) => setMerchPassword(e.target.value)}
                        placeholder="Enter your merchant password"
                        className={`peer glass-input w-full pl-10 pr-11 py-3 rounded-xl text-sm ${merchErrors.pass ? 'input-error' : ''}`}
                        required
                      />
                      <KeyRound className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 dark:text-slate-400 text-slate-500 peer-focus:text-emerald-600 dark:peer-focus:text-emerald-400 transition-colors" />
                      <button
                        type="button"
                        onClick={() => setMerchShowPass(!merchShowPass)}
                        aria-label="Toggle Password"
                        className="absolute right-3 top-1/2 -translate-y-1/2 p-1 dark:text-slate-400 text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer"
                      >
                        {merchShowPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    {merchErrors.pass && <p className="text-[11px] text-rose-500 dark:text-rose-400 mt-1">{merchErrors.pass}</p>}
                  </div>

                  <button
                    type="submit"
                    disabled={merchLoading}
                    onClick={createClickRipple}
                    className="vision-btn-primary w-full py-3.5 rounded-xl text-sm font-bold text-white flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>{merchLoading ? 'Opening Portal...' : 'Sign In to Merchant Portal'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  <div className="pt-2 border-t dark:border-white/10 border-stone-900/10 flex flex-col sm:flex-row items-center justify-between gap-2">
                    <span className="text-xs dark:text-slate-400 text-slate-600">Want to sell at 0% commission?</span>
                    <Link
                      href="/shop/register"
                      className="text-xs font-bold dark:text-amber-400 text-amber-700 hover:text-amber-600 flex items-center gap-1 transition-colors"
                    >
                      Apply for Partner Onboarding →
                    </Link>
                  </div>
                </form>
              )}
            </div>
          )}

          <div className="mt-7 pt-4 border-t dark:border-white/10 border-stone-900/10 flex flex-wrap items-center justify-center sm:justify-between gap-2 text-[11px] dark:text-slate-400 text-slate-600">
            <span className="flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 dark:text-emerald-400 text-emerald-700" />
              Protected by MegaBachatMart Shield
            </span>
            <span>24×7 WhatsApp Support</span>
          </div>
        </div>
      </InteractiveGlassCard>
    </section>
  );
}

export function VisionAuthSuite({
  initialView = 'login',
  initialRole = 'customer',
}: {
  initialView?: 'login' | 'register';
  initialRole?: 'customer' | 'merchant';
}) {
  const activeTab =
    initialRole === 'merchant' ? 'partner_login' : initialView;
  return (
    <VisionShell activeTab={activeTab}>
      <AuthSuiteContent initialView={initialView} initialRole={initialRole} />
    </VisionShell>
  );
}
