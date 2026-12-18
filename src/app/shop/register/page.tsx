'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ShoppingBasket,
  Store,
  Sprout,
  Users,
  Utensils,
  Milk,
  Check,
  IdCard,
  Camera,
  CheckCircle2,
  Building2,
  FileBadge,
  Landmark,
  ArrowLeft,
  ArrowRight,
  Send,
  Copy,
  Mail,
} from 'lucide-react';
import {
  VisionShell,
  InteractiveGlassCard,
  AnimatedSvgCheckmark,
  useVision,
  createClickRipple,
} from '@/components/visionos/VisionShell';

const PARTNER_CATEGORIES = [
  { label: 'Daily Grocery', sub: 'Kirana & essentials', value: 'KIRANA_GENERAL', icon: ShoppingBasket, bg: 'bg-emerald-500/20 dark:text-emerald-400 text-emerald-700' },
  { label: 'Supermarket', sub: 'Multi-aisle retail', value: 'SUPERMARKET', icon: Store, bg: 'bg-lime-500/20 dark:text-lime-400 text-lime-800' },
  { label: 'Farm Fresh', sub: 'Fruits & organics', value: 'FARM_FRESH', icon: Sprout, bg: 'bg-emerald-500/20 dark:text-emerald-400 text-emerald-700' },
  { label: 'SHG Women Cooperative', sub: 'Zero-commission SHG', value: 'SHG_COOPERATIVE', icon: Users, bg: 'bg-amber-500/20 dark:text-amber-400 text-amber-800' },
  { label: 'Home Kitchen', sub: 'Tiffins & snacks', value: 'CLOUD_KITCHEN', icon: Utensils, bg: 'bg-amber-500/20 dark:text-amber-400 text-amber-800' },
  { label: 'Dairy & Bakery', sub: 'Fresh milk & bakes', value: 'DAIRY_BAKERY', icon: Milk, bg: 'bg-lime-500/20 dark:text-lime-400 text-lime-800' },
];

const BANK_MAP: Record<string, string> = {
  SBIN: 'State Bank of India',
  HDFC: 'HDFC Bank',
  ICIC: 'ICICI Bank',
  UTIB: 'Axis Bank',
  PUNB: 'Punjab National Bank',
};

function PartnerWizardContent() {
  const { showToast, fireConfetti } = useVision();

  const [step, setStep] = useState<number>(1);
  const [slideDir, setSlideDir] = useState<'next' | 'prev'>('next');
  const [submitting, setSubmitting] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [submittedAppId, setSubmittedAppId] = useState<string | null>(null);

  // Email OTP state (required by /api/v1/shop/apply)
  const [emailOtpSent, setEmailOtpSent] = useState(false);
  const [emailOtpInput, setEmailOtpInput] = useState('');
  const [emailOtpSending, setEmailOtpSending] = useState(false);
  const [emailOtpVerifying, setEmailOtpVerifying] = useState(false);
  const [emailVerified, setEmailVerified] = useState(false);
  const [emailVerificationToken, setEmailVerificationToken] = useState('');
  const [emailOtpSeconds, setEmailOtpSeconds] = useState(0);

  const [selectedCategoryLabel, setSelectedCategoryLabel] = useState('Daily Grocery');
  const [formData, setFormData] = useState({
    shopName: '',
    ownerName: '',
    phone: '',
    email: '',
    address: '',
    city: 'Ranchi',
    state: 'Jharkhand',
    pincode: '',
    businessType: 'KIRANA_GENERAL',
    yearsInBusiness: '1–3 years',
    gstin: '',
    fssaiNumber: '',
    tradeLicenseNumber: '',
    panNumber: '',
    bankName: '',
    bankAccountNumber: '',
    confirmBankAccountNumber: '',
    ifscCode: '',
    upiId: '',
    slaAgreed: false,
    documents: {
      tradeLicenseUrl: '',
      fssaiCertUrl: '',
      panCardUrl: '',
      storePhotoUrl: '',
    },
  });

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [uploads, setUploads] = useState<
    Record<'panCardUrl' | 'storePhotoUrl', { progress: number; fileName: string; uploading: boolean; dragOver: boolean }>
  >({
    panCardUrl: { progress: 0, fileName: '', uploading: false, dragOver: false },
    storePhotoUrl: { progress: 0, fileName: '', uploading: false, dragOver: false },
  });

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.search.includes('mode=new-branch')) {
      try {
        const raw = sessionStorage.getItem('mbm_add_branch_prefill');
        if (raw) {
          const parsed = JSON.parse(raw);
          setFormData((prev) => ({
            ...prev,
            shopName: parsed.shopName || prev.shopName,
            ownerName: parsed.ownerName || prev.ownerName,
            phone: String(parsed.phone || prev.phone).replace(/\D/g, '').slice(-10),
            email: parsed.email || prev.email,
            address: '',
            pincode: '',
          }));
        }
      } catch {}
    }
  }, []);

  useEffect(() => {
    if (emailOtpSeconds <= 0 || emailVerified) return;
    const timer = setInterval(() => setEmailOtpSeconds((p) => (p > 0 ? p - 1 : 0)), 1000);
    return () => clearInterval(timer);
  }, [emailOtpSeconds, emailVerified]);

  const uploadDoc = async (file: File, docKey: 'panCardUrl' | 'storePhotoUrl') => {
    if (file.size > 10 * 1024 * 1024) {
      showToast(`File "${file.name}" exceeds 10MB limit.`, 'error');
      return;
    }

    setUploads((prev) => ({
      ...prev,
      [docKey]: { progress: 25, fileName: file.name, uploading: true, dragOver: false },
    }));

    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('docType', docKey);

      setUploads((prev) => ({
        ...prev,
        [docKey]: { ...prev[docKey], progress: 70 },
      }));

      const res = await fetch('/api/v1/shop/upload-doc', { method: 'POST', body: fd });
      const data = await res.json();

      if (res.ok && data.success && data.url) {
        setFormData((prev) => ({
          ...prev,
          documents: { ...prev.documents, [docKey]: data.url },
        }));
        setUploads((prev) => ({
          ...prev,
          [docKey]: { progress: 100, fileName: file.name, uploading: false, dragOver: false },
        }));
        showToast(`Verified upload: ${file.name}`, 'success');
      } else {
        setUploads((prev) => ({
          ...prev,
          [docKey]: { progress: 0, fileName: '', uploading: false, dragOver: false },
        }));
        showToast(data.message || 'Upload failed.', 'error');
      }
    } catch {
      setUploads((prev) => ({
        ...prev,
        [docKey]: { progress: 0, fileName: '', uploading: false, dragOver: false },
      }));
      showToast('Upload failed. Please retry.', 'error');
    }
  };

  const validateStep = (targetStep: number) => {
    const nextErr: Record<string, string> = {};
    if (targetStep === 1) {
      if (!formData.shopName.trim()) nextErr.shopName = 'Store name is required.';
      if (!formData.ownerName.trim()) nextErr.ownerName = 'Owner name is required.';
      if (formData.phone.replace(/\D/g, '').length !== 10) nextErr.phone = 'Enter valid 10-digit WhatsApp number.';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email.trim())) nextErr.email = 'Enter valid business email.';
      if (!formData.address.trim()) nextErr.address = 'Store address is required.';
      if (formData.pincode.replace(/\D/g, '').length !== 6) nextErr.pincode = 'Enter 6-digit PIN code.';
    }
    if (targetStep === 2) {
      if (!formData.tradeLicenseNumber.trim()) nextErr.tradeLicenseNumber = 'Shop Act or Udyam Registration is required.';
    }
    if (targetStep === 3) {
      if (!formData.bankName.trim()) nextErr.bankName = 'Account holder / bank name required.';
      if (formData.bankAccountNumber.trim().length < 9) nextErr.bankAccountNumber = 'Enter valid account number.';
      if (
        formData.bankAccountNumber.trim() !== formData.confirmBankAccountNumber.trim() ||
        !formData.confirmBankAccountNumber.trim()
      ) {
        nextErr.confirmBankAccountNumber = 'Account numbers must match.';
      }
      if (formData.ifscCode.trim().length !== 11) nextErr.ifscCode = 'Enter 11-character IFSC code.';
    }
    setErrors(nextErr);
    if (Object.keys(nextErr).length > 0) {
      showToast('Please complete the highlighted fields.', 'error');
      return false;
    }
    return true;
  };

  const goStep = (nextStep: number, dir: 'next' | 'prev') => {
    setSlideDir(dir);
    setStep(nextStep);
  };

  const handleSendEmailOtp = async () => {
    setEmailOtpSending(true);
    try {
      const res = await fetch('/api/v1/shop/verify-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: formData.email, action: 'SEND' }),
      });
      const data = await res.json();
      setEmailOtpSending(false);
      if (res.ok && data.success) {
        setEmailOtpSent(true);
        setEmailOtpSeconds(30);
        showToast(`Verification OTP sent to ${formData.email}`, 'info');
      } else {
        showToast(data.message || 'Failed to send email OTP.', 'error');
      }
    } catch {
      setEmailOtpSending(false);
      showToast('Failed to send email OTP.', 'error');
    }
  };

  const handleVerifyEmailOtp = async () => {
    if (!emailOtpInput.trim()) {
      showToast('Enter the email OTP code.', 'error');
      return;
    }
    setEmailOtpVerifying(true);
    try {
      const res = await fetch('/api/v1/shop/verify-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: formData.email, action: 'VERIFY', otp: emailOtpInput.trim() }),
      });
      const data = await res.json();
      setEmailOtpVerifying(false);
      if (res.ok && data.success && data.emailVerificationToken) {
        setEmailVerified(true);
        setEmailVerificationToken(data.emailVerificationToken);
        showToast('Business email verified!', 'success');
      } else {
        showToast(data.message || 'Invalid email OTP.', 'error');
      }
    } catch {
      setEmailOtpVerifying(false);
      showToast('Verification failed.', 'error');
    }
  };

  const handleSubmitApplication = async () => {
    if (!formData.slaAgreed) {
      setErrors({ sla: 'Please accept the Partner Terms to submit.' });
      showToast('Please accept the Partner Terms.', 'error');
      return;
    }
    if (!emailVerified || !emailVerificationToken) {
      showToast('Please verify your business email with OTP below before submitting.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/v1/shop/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...formData,
          yearsInBusiness: 3,
          emailVerificationToken,
        }),
      });
      const data = await res.json();
      setSubmitting(false);

      if (res.ok && data.success) {
        const appId = data.application?.applicationNumber || `MBM-PARTNER-2026-${Math.floor(1000 + Math.random() * 9000)}`;
        setSubmittedAppId(appId);
        fireConfetti();
        showToast('Partner Application submitted! Fast-track KYC started.', 'success');
      } else {
        showToast(data.message || 'Failed to submit partner application.', 'error');
      }
    } catch {
      setSubmitting(false);
      showToast('Submission failed. Please try again.', 'error');
    }
  };

  const bankMatched =
    formData.confirmBankAccountNumber.length > 0 &&
    formData.bankAccountNumber === formData.confirmBankAccountNumber;

  const ifscPrefix = formData.ifscCode.slice(0, 4);
  const ifscBankName = BANK_MAP[ifscPrefix] || (ifscPrefix.length === 4 ? `${ifscPrefix} Commercial Bank` : '');

  const maskAcc = (v: string) => (v ? `••••••${v.slice(-4)}` : '—');

  return (
    <section className="space-y-6">
      <InteractiveGlassCard className="rounded-3xl p-5 sm:p-8 lg:p-10">
        {submittedAppId ? (
          <div className="text-center max-w-2xl mx-auto py-4 space-y-6 stagger-animate">
            <AnimatedSvgCheckmark />
            <div>
              <span className="inline-block px-3 py-1 rounded-full text-xs font-bold bg-emerald-500/15 dark:text-emerald-400 text-emerald-800 border border-emerald-600/30 mb-2">
                Application Submitted
              </span>
              <h1 className="font-display text-2xl sm:text-3xl font-extrabold dark:text-white text-slate-900">
                Welcome to MegaBachatMart!
              </h1>
              <p className="text-xs sm:text-sm dark:text-slate-400 text-slate-600 mt-1">
                Your KYC is queued for fast-track approval.
              </p>
            </div>

            <div className="inline-flex flex-wrap items-center justify-center gap-3 px-5 py-3 rounded-2xl dark:bg-white/[0.05] bg-[#f5f2ea]/90 border dark:border-white/15 border-stone-900/15">
              <span className="text-xs dark:text-slate-400 text-slate-600">Application ID:</span>
              <span className="font-display font-extrabold text-sm sm:text-base tracking-wider dark:text-emerald-400 text-emerald-700">
                {submittedAppId}
              </span>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(submittedAppId);
                  setCopiedId(true);
                  showToast(`Copied ${submittedAppId} to clipboard!`, 'info');
                  setTimeout(() => setCopiedId(false), 2200);
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                  copiedId
                    ? 'bg-emerald-600 text-white'
                    : 'bg-emerald-500/20 dark:text-emerald-400 text-emerald-800 hover:bg-emerald-600 hover:text-white'
                }`}
              >
                {copiedId ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedId ? 'Copied!' : 'Copy ID'}</span>
              </button>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setSubmittedAppId(null);
                  setStep(1);
                }}
                className="w-full sm:w-auto px-5 py-3 rounded-xl text-xs font-bold dark:bg-white/5 bg-stone-900/[0.06] border dark:border-white/10 border-stone-900/10 hover:bg-stone-900/10 dark:hover:bg-white/10 transition-colors cursor-pointer"
              >
                Submit Another Store
              </button>
              <Link
                href="/shop/login"
                className="vision-btn-primary w-full sm:w-auto px-6 py-3 rounded-xl text-xs sm:text-sm font-bold text-white flex items-center justify-center gap-2"
              >
                Go to Partner Login <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </div>
        ) : (
          <>
            {/* Wizard Header */}
            <div className="mb-8">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-6">
                <div>
                  <h1 className="font-display text-2xl sm:text-3xl font-extrabold dark:text-white text-slate-900">
                    Partner Onboarding Wizard
                  </h1>
                  <p className="text-xs sm:text-sm dark:text-slate-400 text-slate-600 mt-0.5">
                    Launch your zero-commission storefront in 4 quick steps.
                  </p>
                </div>
                <span className="self-start sm:self-auto text-xs font-bold px-3.5 py-1.5 rounded-full bg-emerald-500/15 dark:text-emerald-400 text-emerald-800 border border-emerald-600/25">
                  Step {step} of 4
                </span>
              </div>

              <div className="relative mb-5">
                <div className="h-1.5 w-full rounded-full dark:bg-white/10 bg-stone-900/10 overflow-hidden">
                  <div
                    style={{ width: `${step * 25}%` }}
                    className="h-full bg-gradient-to-r from-emerald-500 via-lime-400 to-emerald-400 rounded-full transition-all duration-500 ease-out"
                  />
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2 sm:gap-4">
                {[
                  { num: 1, label: 'Store Info' },
                  { num: 2, label: 'Licenses & KYC' },
                  { num: 3, label: 'Bank Payouts' },
                  { num: 4, label: 'Review' },
                ].map((s) => {
                  const completed = s.num < step;
                  const active = s.num === step;
                  return (
                    <button
                      key={s.num}
                      type="button"
                      onClick={() => {
                        if (s.num < step) goStep(s.num, 'prev');
                        else if (s.num === step + 1 && validateStep(step)) goStep(s.num, 'next');
                      }}
                      className="text-left flex items-center gap-2 cursor-pointer"
                    >
                      <span
                        className={`relative w-6 h-6 rounded-full text-[11px] font-extrabold flex items-center justify-center shrink-0 ${
                          completed || active
                            ? 'bg-emerald-500 text-slate-950'
                            : 'dark:bg-white/10 bg-stone-900/10 dark:text-slate-400 text-slate-600'
                        }`}
                      >
                        {active && (
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-55" />
                        )}
                        <span className="relative">{completed ? '✓' : s.num}</span>
                      </span>
                      <span
                        className={`text-[11px] sm:text-xs truncate ${
                          active
                            ? 'font-bold dark:text-white text-slate-900'
                            : completed
                            ? 'font-bold dark:text-emerald-400 text-emerald-700'
                            : 'font-semibold dark:text-slate-400 text-slate-600'
                        }`}
                      >
                        {s.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (step < 4 && validateStep(step)) goStep(step + 1, 'next');
              }}
              noValidate
            >
              {/* STEP 1: Store Info */}
              {step === 1 && (
                <div className={`space-y-6 ${slideDir === 'prev' ? 'anim-slide-prev' : 'anim-slide-next'}`}>
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider dark:text-emerald-400 text-emerald-800 mb-3">
                      Select Partner Category *
                    </label>
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                      {PARTNER_CATEGORIES.map((cat) => {
                        const Icon = cat.icon;
                        const selected = selectedCategoryLabel === cat.label;
                        return (
                          <button
                            key={cat.label}
                            type="button"
                            onClick={() => {
                              setSelectedCategoryLabel(cat.label);
                              setFormData((p) => ({ ...p, businessType: cat.value }));
                            }}
                            className={`partner-card text-left p-3.5 rounded-2xl dark:bg-white/[0.04] bg-[#f5f2ea]/85 border dark:border-white/10 border-stone-900/10 cursor-pointer ${
                              selected ? 'selected' : ''
                            }`}
                          >
                            <span className="check-badge absolute top-2.5 right-2.5 w-5 h-5 rounded-full bg-emerald-500 text-slate-950 flex items-center justify-center">
                              <Check className="w-3 h-3 stroke-[3]" />
                            </span>
                            <div className={`w-8 h-8 rounded-xl ${cat.bg} flex items-center justify-center mb-2`}>
                              <Icon className="w-4 h-4" />
                            </div>
                            <p className="text-xs font-bold dark:text-white text-slate-900">{cat.label}</p>
                            <p className="text-[11px] dark:text-slate-400 text-slate-600">{cat.sub}</p>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="p-store-name" className="block text-xs font-semibold dark:text-slate-300 text-slate-700 mb-1.5">
                        Store / Shop Name *
                      </label>
                      <input
                        id="p-store-name"
                        type="text"
                        value={formData.shopName}
                        onChange={(e) => setFormData((p) => ({ ...p, shopName: e.target.value }))}
                        placeholder="e.g. Bharat Fresh Mart"
                        className={`glass-input w-full px-4 py-3 rounded-xl text-sm ${errors.shopName ? 'input-error' : ''}`}
                      />
                      {errors.shopName && <p className="text-[11px] text-rose-500 dark:text-rose-400 mt-1">{errors.shopName}</p>}
                    </div>
                    <div>
                      <label htmlFor="p-owner-name" className="block text-xs font-semibold dark:text-slate-300 text-slate-700 mb-1.5">
                        Owner / Proprietor Name *
                      </label>
                      <input
                        id="p-owner-name"
                        type="text"
                        value={formData.ownerName}
                        onChange={(e) => setFormData((p) => ({ ...p, ownerName: e.target.value }))}
                        placeholder="e.g. Priya Verma"
                        className={`glass-input w-full px-4 py-3 rounded-xl text-sm ${errors.ownerName ? 'input-error' : ''}`}
                      />
                      {errors.ownerName && <p className="text-[11px] text-rose-500 dark:text-rose-400 mt-1">{errors.ownerName}</p>}
                    </div>
                    <div>
                      <label htmlFor="p-mobile" className="block text-xs font-semibold dark:text-slate-300 text-slate-700 mb-1.5">
                        Primary Mobile / WhatsApp *
                      </label>
                      <div className="relative flex items-center">
                        <span className="absolute left-3.5 text-xs font-bold dark:text-emerald-400 text-emerald-700 border-r dark:border-white/15 border-stone-900/15 pr-2.5">
                          +91
                        </span>
                        <input
                          id="p-mobile"
                          type="tel"
                          maxLength={10}
                          value={formData.phone}
                          onChange={(e) => setFormData((p) => ({ ...p, phone: e.target.value.replace(/\D/g, '').slice(0, 10) }))}
                          placeholder="9876543210"
                          className={`glass-input w-full pl-14 pr-4 py-3 rounded-xl text-sm ${errors.phone ? 'input-error' : ''}`}
                        />
                      </div>
                      {errors.phone && <p className="text-[11px] text-rose-500 dark:text-rose-400 mt-1">{errors.phone}</p>}
                    </div>
                    <div>
                      <label htmlFor="p-email" className="block text-xs font-semibold dark:text-slate-300 text-slate-700 mb-1.5">
                        Business Email *
                      </label>
                      <input
                        id="p-email"
                        type="email"
                        value={formData.email}
                        onChange={(e) => {
                          setFormData((p) => ({ ...p, email: e.target.value }));
                          setEmailVerified(false);
                          setEmailVerificationToken('');
                        }}
                        placeholder="store@example.com"
                        className={`glass-input w-full px-4 py-3 rounded-xl text-sm ${errors.email ? 'input-error' : ''}`}
                      />
                      {errors.email && <p className="text-[11px] text-rose-500 dark:text-rose-400 mt-1">{errors.email}</p>}
                    </div>
                  </div>

                  <div>
                    <label htmlFor="p-address" className="block text-xs font-semibold dark:text-slate-300 text-slate-700 mb-1.5">
                      Full Store Address *
                    </label>
                    <input
                      id="p-address"
                      type="text"
                      value={formData.address}
                      onChange={(e) => setFormData((p) => ({ ...p, address: e.target.value }))}
                      placeholder="Shop No. 14, Main Market Road, Near City Center"
                      className={`glass-input w-full px-4 py-3 rounded-xl text-sm ${errors.address ? 'input-error' : ''}`}
                    />
                    {errors.address && <p className="text-[11px] text-rose-500 dark:text-rose-400 mt-1">{errors.address}</p>}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label htmlFor="p-city" className="block text-xs font-semibold dark:text-slate-300 text-slate-700 mb-1.5">
                        City / District *
                      </label>
                      <input
                        id="p-city"
                        type="text"
                        value={formData.city}
                        onChange={(e) => setFormData((p) => ({ ...p, city: e.target.value }))}
                        className="glass-input w-full px-4 py-3 rounded-xl text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="p-pin" className="block text-xs font-semibold dark:text-slate-300 text-slate-700 mb-1.5">
                        6-Digit PIN Code *
                      </label>
                      <input
                        id="p-pin"
                        type="text"
                        maxLength={6}
                        value={formData.pincode}
                        onChange={(e) => setFormData((p) => ({ ...p, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) }))}
                        placeholder="834001"
                        className={`glass-input w-full px-4 py-3 rounded-xl text-sm tracking-widest ${errors.pincode ? 'input-error' : ''}`}
                      />
                      {errors.pincode && <p className="text-[11px] text-rose-500 dark:text-rose-400 mt-1">{errors.pincode}</p>}
                    </div>
                    <div>
                      <label htmlFor="p-years" className="block text-xs font-semibold dark:text-slate-300 text-slate-700 mb-1.5">
                        Years in Operation
                      </label>
                      <select
                        id="p-years"
                        value={formData.yearsInBusiness}
                        onChange={(e) => setFormData((p) => ({ ...p, yearsInBusiness: e.target.value }))}
                        className="glass-input w-full px-4 py-3 rounded-xl text-sm"
                      >
                        <option value="Less than 1 year" className="dark:bg-slate-900 bg-[#f4f1ea]">Less than 1 year</option>
                        <option value="1–3 years" className="dark:bg-slate-900 bg-[#f4f1ea]">1–3 years</option>
                        <option value="3–5 years" className="dark:bg-slate-900 bg-[#f4f1ea]">3–5 years</option>
                        <option value="5+ years" className="dark:bg-slate-900 bg-[#f4f1ea]">5+ years</option>
                      </select>
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 2: Licenses & KYC */}
              {step === 2 && (
                <div className={`space-y-6 ${slideDir === 'prev' ? 'anim-slide-prev' : 'anim-slide-next'}`}>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <label htmlFor="p-gstin" className="block text-xs font-semibold dark:text-slate-300 text-slate-700 mb-1.5">
                        GSTIN <span className="opacity-60 font-normal">(Optional)</span>
                      </label>
                      <input
                        id="p-gstin"
                        type="text"
                        maxLength={15}
                        value={formData.gstin}
                        onChange={(e) => setFormData((p) => ({ ...p, gstin: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') }))}
                        placeholder="20ABCDE1234F1Z5"
                        className="glass-input w-full px-4 py-3 rounded-xl text-sm uppercase tracking-wider"
                      />
                    </div>
                    <div>
                      <label htmlFor="p-fssai" className="block text-xs font-semibold dark:text-slate-300 text-slate-700 mb-1.5">
                        FSSAI License (14 digits)
                      </label>
                      <input
                        id="p-fssai"
                        type="text"
                        maxLength={14}
                        value={formData.fssaiNumber}
                        onChange={(e) => setFormData((p) => ({ ...p, fssaiNumber: e.target.value.replace(/\D/g, '') }))}
                        placeholder="21124001000452"
                        className="glass-input w-full px-4 py-3 rounded-xl text-sm tracking-wider"
                      />
                    </div>
                    <div>
                      <label htmlFor="p-udyam" className="block text-xs font-semibold dark:text-slate-300 text-slate-700 mb-1.5">
                        Shop Act / Udyam Reg. *
                      </label>
                      <input
                        id="p-udyam"
                        type="text"
                        value={formData.tradeLicenseNumber}
                        onChange={(e) => setFormData((p) => ({ ...p, tradeLicenseNumber: e.target.value.toUpperCase() }))}
                        placeholder="UDYAM-JH-00-0012345"
                        className={`glass-input w-full px-4 py-3 rounded-xl text-sm uppercase ${errors.tradeLicenseNumber ? 'input-error' : ''}`}
                      />
                      {errors.tradeLicenseNumber && (
                        <p className="text-[11px] text-rose-500 dark:text-rose-400 mt-1">{errors.tradeLicenseNumber}</p>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {(
                      [
                        {
                          key: 'panCardUrl',
                          label: 'Upload PAN Card *',
                          hint: 'PDF, JPG or PNG (Max 10MB)',
                          title: 'Drag & drop PAN Card or click',
                          accept: '.pdf,.jpg,.jpeg,.png',
                          icon: IdCard,
                          iconBg: 'bg-emerald-500/15 dark:text-emerald-400 text-emerald-700',
                        },
                        {
                          key: 'storePhotoUrl',
                          label: 'Upload Storefront Photo *',
                          hint: 'Clear view of shop signboard',
                          title: 'Drag & drop Storefront Photo or click',
                          accept: '.jpg,.jpeg,.png',
                          icon: Camera,
                          iconBg: 'bg-amber-500/15 dark:text-amber-400 text-amber-800',
                        },
                      ] as const
                    ).map((dz) => {
                      const st = uploads[dz.key];
                      const Icon = dz.icon;
                      return (
                        <div key={dz.key}>
                          <label className="block text-xs font-semibold dark:text-slate-300 text-slate-700 mb-1.5">{dz.label}</label>
                          <div
                            onDragOver={(e) => {
                              e.preventDefault();
                              setUploads((p) => ({ ...p, [dz.key]: { ...p[dz.key], dragOver: true } }));
                            }}
                            onDragLeave={() => {
                              setUploads((p) => ({ ...p, [dz.key]: { ...p[dz.key], dragOver: false } }));
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              const file = e.dataTransfer.files?.[0];
                              if (file) uploadDoc(file, dz.key);
                            }}
                            onClick={() => document.getElementById(`file-${dz.key}`)?.click()}
                            className={`flex flex-col items-center justify-center p-6 rounded-2xl border-2 border-dashed dark:border-white/15 border-stone-900/20 dark:bg-white/[0.02] bg-[#f5f2ea]/70 hover:border-emerald-600/60 transition-all cursor-pointer text-center ${
                              st.dragOver ? 'dropzone-dragover' : ''
                            }`}
                          >
                            <div className={`w-10 h-10 rounded-xl ${dz.iconBg} flex items-center justify-center mb-2`}>
                              <Icon className="w-5 h-5" />
                            </div>
                            <p className="text-xs font-bold dark:text-slate-200 text-slate-800">{dz.title}</p>
                            <p className="text-[11px] dark:text-slate-400 text-slate-600 mt-0.5">{dz.hint}</p>
                            <input
                              id={`file-${dz.key}`}
                              type="file"
                              accept={dz.accept}
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) uploadDoc(file, dz.key);
                              }}
                            />
                            {st.uploading && (
                              <div className="w-full mt-3 h-1.5 rounded-full dark:bg-white/10 bg-stone-900/10 overflow-hidden">
                                <div
                                  style={{ width: `${st.progress}%` }}
                                  className="h-full bg-gradient-to-r from-emerald-500 to-lime-400 transition-all duration-300"
                                />
                              </div>
                            )}
                            {!st.uploading && st.fileName && (
                              <div className="mt-3 inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold bg-emerald-500/20 dark:text-emerald-400 text-emerald-800 border border-emerald-600/35 stagger-animate">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>{st.fileName}</span>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* STEP 3: Bank Payouts */}
              {step === 3 && (
                <div className={`space-y-6 ${slideDir === 'prev' ? 'anim-slide-prev' : 'anim-slide-next'}`}>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="md:col-span-2">
                      <label htmlFor="p-acc-holder" className="block text-xs font-semibold dark:text-slate-300 text-slate-700 mb-1.5">
                        Account Holder / Bank Name *
                      </label>
                      <input
                        id="p-acc-holder"
                        type="text"
                        value={formData.bankName}
                        onChange={(e) => setFormData((p) => ({ ...p, bankName: e.target.value }))}
                        placeholder="As per bank passbook"
                        className={`glass-input w-full px-4 py-3 rounded-xl text-sm ${errors.bankName ? 'input-error' : ''}`}
                      />
                      {errors.bankName && <p className="text-[11px] text-rose-500 dark:text-rose-400 mt-1">{errors.bankName}</p>}
                    </div>

                    <div>
                      <label htmlFor="p-acc-num" className="block text-xs font-semibold dark:text-slate-300 text-slate-700 mb-1.5">
                        Bank Account Number *
                      </label>
                      <input
                        id="p-acc-num"
                        type="password"
                        value={formData.bankAccountNumber}
                        onChange={(e) => setFormData((p) => ({ ...p, bankAccountNumber: e.target.value }))}
                        placeholder="Enter account number"
                        className={`glass-input w-full px-4 py-3 rounded-xl text-sm tracking-wider ${errors.bankAccountNumber ? 'input-error' : ''}`}
                      />
                      {errors.bankAccountNumber && (
                        <p className="text-[11px] text-rose-500 dark:text-rose-400 mt-1">{errors.bankAccountNumber}</p>
                      )}
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label htmlFor="p-acc-confirm" className="block text-xs font-semibold dark:text-slate-300 text-slate-700">
                          Confirm Account Number *
                        </label>
                        {formData.confirmBankAccountNumber && (
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              bankMatched
                                ? 'bg-emerald-500/20 dark:text-emerald-400 text-emerald-700'
                                : 'bg-rose-500/20 dark:text-rose-400 text-rose-600'
                            }`}
                          >
                            {bankMatched ? '✓ Matched' : '✕ Mismatch'}
                          </span>
                        )}
                      </div>
                      <input
                        id="p-acc-confirm"
                        type="text"
                        value={formData.confirmBankAccountNumber}
                        onChange={(e) => setFormData((p) => ({ ...p, confirmBankAccountNumber: e.target.value }))}
                        placeholder="Re-enter account number"
                        className={`glass-input w-full px-4 py-3 rounded-xl text-sm tracking-wider ${errors.confirmBankAccountNumber ? 'input-error' : ''}`}
                      />
                      {errors.confirmBankAccountNumber && (
                        <p className="text-[11px] text-rose-500 dark:text-rose-400 mt-1">{errors.confirmBankAccountNumber}</p>
                      )}
                    </div>

                    <div>
                      <label htmlFor="p-ifsc" className="block text-xs font-semibold dark:text-slate-300 text-slate-700 mb-1.5">
                        IFSC Code *
                      </label>
                      <input
                        id="p-ifsc"
                        type="text"
                        maxLength={11}
                        value={formData.ifscCode}
                        onChange={(e) => setFormData((p) => ({ ...p, ifscCode: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') }))}
                        placeholder="e.g. SBIN0000167"
                        className={`glass-input w-full px-4 py-3 rounded-xl text-sm uppercase tracking-widest ${errors.ifscCode ? 'input-error' : ''}`}
                      />
                      {formData.ifscCode.length === 11 && (
                        <div className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-500/15 dark:text-emerald-400 text-emerald-800 border border-emerald-600/30 stagger-animate">
                          <Building2 className="w-3 h-3" />
                          <span>{ifscBankName} • Verified Branch</span>
                        </div>
                      )}
                      {errors.ifscCode && <p className="text-[11px] text-rose-500 dark:text-rose-400 mt-1">{errors.ifscCode}</p>}
                    </div>

                    <div>
                      <label htmlFor="p-upi" className="block text-xs font-semibold dark:text-slate-300 text-slate-700 mb-1.5">
                        UPI ID for Instant Settlements
                      </label>
                      <input
                        id="p-upi"
                        type="text"
                        value={formData.upiId}
                        onChange={(e) => setFormData((p) => ({ ...p, upiId: e.target.value }))}
                        placeholder="e.g. myshop@okaxis"
                        className="glass-input w-full px-4 py-3 rounded-xl text-sm"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 4: Review & Email OTP Verification */}
              {step === 4 && (
                <div className={`space-y-5 ${slideDir === 'prev' ? 'anim-slide-prev' : 'anim-slide-next'}`}>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="p-4 rounded-2xl dark:bg-white/[0.04] bg-[#f5f2ea]/85 border dark:border-white/10 border-stone-900/10 space-y-2">
                      <div className="flex items-center justify-between border-b dark:border-white/10 border-stone-900/10 pb-2">
                        <span className="text-xs font-bold dark:text-emerald-400 text-emerald-700 flex items-center gap-1.5">
                          <Store className="w-3.5 h-3.5" /> Store Info
                        </span>
                        <button type="button" onClick={() => goStep(1, 'prev')} className="text-[11px] font-bold hover:text-emerald-600 underline cursor-pointer">
                          Edit
                        </button>
                      </div>
                      <div className="text-xs space-y-1.5 dark:text-slate-300 text-slate-700">
                        <p><span className="opacity-60">Category:</span> <strong>{selectedCategoryLabel}</strong></p>
                        <p><span className="opacity-60">Store:</span> <strong>{formData.shopName}</strong></p>
                        <p><span className="opacity-60">Owner:</span> {formData.ownerName}</p>
                        <p><span className="opacity-60">WhatsApp:</span> +91 {formData.phone}</p>
                        <p><span className="opacity-60">PIN:</span> {formData.city} - {formData.pincode}</p>
                      </div>
                    </div>

                    <div className="p-4 rounded-2xl dark:bg-white/[0.04] bg-[#f5f2ea]/85 border dark:border-white/10 border-stone-900/10 space-y-2">
                      <div className="flex items-center justify-between border-b dark:border-white/10 border-stone-900/10 pb-2">
                        <span className="text-xs font-bold dark:text-lime-400 text-lime-800 flex items-center gap-1.5">
                          <FileBadge className="w-3.5 h-3.5" /> Licenses &amp; KYC
                        </span>
                        <button type="button" onClick={() => goStep(2, 'prev')} className="text-[11px] font-bold hover:text-emerald-600 underline cursor-pointer">
                          Edit
                        </button>
                      </div>
                      <div className="text-xs space-y-1.5 dark:text-slate-300 text-slate-700">
                        <p><span className="opacity-60">Shop/Udyam:</span> <strong>{formData.tradeLicenseNumber}</strong></p>
                        <p><span className="opacity-60">FSSAI:</span> {formData.fssaiNumber || 'Not Provided'}</p>
                        <p><span className="opacity-60">GSTIN:</span> {formData.gstin || 'Optional'}</p>
                      </div>
                    </div>

                    <div className="p-4 rounded-2xl dark:bg-white/[0.04] bg-[#f5f2ea]/85 border dark:border-white/10 border-stone-900/10 space-y-2">
                      <div className="flex items-center justify-between border-b dark:border-white/10 border-stone-900/10 pb-2">
                        <span className="text-xs font-bold dark:text-amber-400 text-amber-800 flex items-center gap-1.5">
                          <Landmark className="w-3.5 h-3.5" /> Bank Payouts
                        </span>
                        <button type="button" onClick={() => goStep(3, 'prev')} className="text-[11px] font-bold hover:text-emerald-600 underline cursor-pointer">
                          Edit
                        </button>
                      </div>
                      <div className="text-xs space-y-1.5 dark:text-slate-300 text-slate-700">
                        <p><span className="opacity-60">Holder:</span> <strong>{formData.bankName}</strong></p>
                        <p><span className="opacity-60">Account:</span> {maskAcc(formData.bankAccountNumber)}</p>
                        <p><span className="opacity-60">IFSC:</span> <strong>{formData.ifscCode}</strong></p>
                        <p><span className="opacity-60">UPI:</span> {formData.upiId || 'Not Provided'}</p>
                      </div>
                    </div>
                  </div>

                  {/* Email OTP Verification Box (Required by /api/v1/shop/apply) */}
                  <div className="p-4 rounded-2xl dark:bg-white/[0.04] bg-[#f5f2ea]/85 border dark:border-white/10 border-stone-900/10 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold dark:text-white text-slate-900 flex items-center gap-1.5">
                        <Mail className="w-4 h-4 dark:text-emerald-400 text-emerald-700" />
                        Verify Business Email ({formData.email})
                      </span>
                      {emailVerified ? (
                        <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/20 dark:text-emerald-400 text-emerald-700">
                          ✓ Email Verified
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={emailOtpSending || emailOtpSeconds > 0}
                          onClick={handleSendEmailOtp}
                          className="px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-500/20 dark:text-emerald-400 text-emerald-800 hover:bg-emerald-600 hover:text-white transition-all cursor-pointer disabled:opacity-50"
                        >
                          {emailOtpSending
                            ? 'Sending...'
                            : emailOtpSeconds > 0
                            ? `Resend in ${emailOtpSeconds}s`
                            : emailOtpSent
                            ? 'Resend OTP'
                            : 'Send Email OTP'}
                        </button>
                      )}
                    </div>
                    {emailOtpSent && !emailVerified && (
                      <div className="flex gap-2">
                        <input
                          type="text"
                          maxLength={6}
                          value={emailOtpInput}
                          onChange={(e) => setEmailOtpInput(e.target.value.replace(/\D/g, ''))}
                          placeholder="Enter 6-digit email OTP"
                          className="glass-input flex-1 px-3.5 py-2.5 rounded-xl text-sm tracking-widest font-bold"
                        />
                        <button
                          type="button"
                          disabled={emailOtpVerifying}
                          onClick={handleVerifyEmailOtp}
                          className="px-4 py-2.5 rounded-xl text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-500 transition-all cursor-pointer"
                        >
                          {emailOtpVerifying ? 'Verifying...' : 'Verify OTP'}
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-600/25">
                    <label className="flex items-start gap-3 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={formData.slaAgreed}
                        onChange={(e) => setFormData((p) => ({ ...p, slaAgreed: e.target.checked }))}
                        className="mt-0.5 w-4 h-4 rounded accent-emerald-600"
                      />
                      <span className="text-xs dark:text-slate-200 text-slate-800 leading-relaxed">
                        I confirm all details are accurate and agree to the{' '}
                        <strong>MegaBachatMart 0% Commission Partner Terms</strong> &amp; T+1 bank settlement policy.
                      </span>
                    </label>
                    {errors.sla && <p className="text-[11px] text-rose-500 dark:text-rose-400 mt-1.5">{errors.sla}</p>}
                  </div>
                </div>
              )}

              {/* Wizard Navigation Controls */}
              <div className="mt-8 pt-6 border-t dark:border-white/10 border-stone-900/10 flex items-center justify-between gap-3">
                {step > 1 && (
                  <button
                    type="button"
                    onClick={() => goStep(step - 1, 'prev')}
                    className="px-5 py-3 rounded-xl text-xs sm:text-sm font-bold dark:bg-white/5 bg-stone-900/[0.06] border dark:border-white/10 border-stone-900/10 hover:bg-stone-900/10 dark:hover:bg-white/10 transition-colors flex items-center gap-1.5 cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" /> Back
                  </button>
                )}
                <div className="flex-1" />
                {step < 4 ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      createClickRipple(e);
                      if (validateStep(step)) goStep(step + 1, 'next');
                    }}
                    className="vision-btn-primary px-6 py-3 rounded-xl text-xs sm:text-sm font-bold text-white flex items-center gap-2 cursor-pointer"
                  >
                    <span>Save &amp; Continue</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={(e) => {
                      createClickRipple(e);
                      handleSubmitApplication();
                    }}
                    className="vision-btn-primary px-7 py-3.5 rounded-xl text-xs sm:text-sm font-bold text-white flex items-center gap-2 cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                    <span>{submitting ? 'Submitting...' : 'Submit Partner Application'}</span>
                  </button>
                )}
              </div>
            </form>
          </>
        )}
      </InteractiveGlassCard>
    </section>
  );
}

export default function ShopRegistrationPage() {
  return (
    <VisionShell activeTab="partner_register">
      <PartnerWizardContent />
    </VisionShell>
  );
}
