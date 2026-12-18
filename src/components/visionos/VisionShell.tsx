'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import {
  LogIn,
  UserPlus,
  Store,
  Sun,
  Moon,
  Tag,
  Sparkles,
  Zap,
  CheckCircle2,
  AlertCircle,
  Info,
  ArrowLeft,
} from 'lucide-react';

export type PortalTab = 'login' | 'register' | 'partner_login' | 'partner_register';
type ToastType = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  message: string;
  type: ToastType;
}

interface VisionCtxValue {
  isDark: boolean;
  toggleTheme: () => void;
  showToast: (message: string, type?: ToastType) => void;
  fireConfetti: () => void;
}

const VisionContext = createContext<VisionCtxValue | null>(null);

export function useVision() {
  const ctx = useContext(VisionContext);
  if (!ctx) throw new Error('useVision must be used inside VisionShell');
  return ctx;
}

export function createClickRipple(e: React.MouseEvent<HTMLElement>) {
  const btn = e.currentTarget;
  const circle = document.createElement('span');
  const d = Math.max(btn.clientWidth, btn.clientHeight);
  const rect = btn.getBoundingClientRect();
  circle.style.width = circle.style.height = `${d}px`;
  circle.style.left = `${e.clientX - rect.left - d / 2}px`;
  circle.style.top = `${e.clientY - rect.top - d / 2}px`;
  circle.className = 'ripple-span';
  btn.appendChild(circle);
  setTimeout(() => circle.remove(), 560);
}

export function InteractiveGlassCard({
  children,
  className = '',
  tilt = false,
}: {
  children: React.ReactNode;
  className?: string;
  tilt?: boolean;
}) {
  const cardRef = useRef<HTMLDivElement>(null);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const card = cardRef.current;
    if (!card) return;
    const rect = card.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    card.style.setProperty('--mouse-x', `${x}px`);
    card.style.setProperty('--mouse-y', `${y}px`);
    card.style.setProperty('--glare-opacity', '1');

    const activeTag = document.activeElement?.tagName || '';
    const isTyping = ['INPUT', 'SELECT', 'TEXTAREA'].includes(activeTag);
    if (tilt && window.innerWidth >= 1024 && !isTyping) {
      const rx = (y / rect.height - 0.5) * -2.2;
      const ry = (x / rect.width - 0.5) * 2.2;
      card.style.transform = `perspective(1200px) rotateX(${rx}deg) rotateY(${ry}deg)`;
    } else if (tilt) {
      card.style.transform = 'none';
    }
  };

  const handleMouseLeave = () => {
    const card = cardRef.current;
    if (!card) return;
    card.style.setProperty('--glare-opacity', '0');
    card.style.transform = 'none';
  };

  return (
    <div
      ref={cardRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className={`glass-card interactive-glass ${className}`}
    >
      {children}
    </div>
  );
}

export function AnimatedSvgCheckmark() {
  return (
    <div className="w-20 h-20 mx-auto">
      <svg className="w-full h-full" viewBox="0 0 52 52" aria-hidden="true">
        <circle className="svg-check-circle" cx="26" cy="26" r="24" fill="none" stroke="#10b981" strokeWidth="3" />
        <path
          className="svg-check-mark"
          fill="none"
          stroke="#84cc16"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M14 27l7 7 17-17"
        />
      </svg>
    </div>
  );
}

export function VisionShell({
  activeTab,
  children,
}: {
  activeTab: PortalTab;
  children: React.ReactNode;
}) {
  const [isDark, setIsDark] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const bgCanvasRef = useRef<HTMLCanvasElement>(null);
  const confettiCanvasRef = useRef<HTMLCanvasElement>(null);
  const isDarkRef = useRef(isDark);

  useEffect(() => {
    const saved = localStorage.getItem('mbm_theme_v2');
    const dark = saved === 'dark';
    setIsDark(dark);
    isDarkRef.current = dark;
    document.documentElement.classList.toggle('dark', dark);
  }, []);

  const toggleTheme = useCallback(() => {
    setIsDark((prev) => {
      const next = !prev;
      isDarkRef.current = next;
      localStorage.setItem('mbm_theme_v2', next ? 'dark' : 'light');
      document.documentElement.classList.toggle('dark', next);
      return next;
    });
  }, []);

  const showToast = useCallback((message: string, type: ToastType = 'success') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3400);
  }, []);

  const fireConfetti = useCallback(() => {
    const canvas = confettiCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    const colors = ['#10b981', '#84cc16', '#f59e0b', '#34d399', '#fde047', '#f4f1ea'];
    let pieces = Array.from({ length: 110 }, () => ({
      x: window.innerWidth / 2 + (Math.random() - 0.5) * 140,
      y: window.innerHeight * 0.45,
      vx: (Math.random() - 0.5) * 14,
      vy: Math.random() * -13 - 4,
      w: Math.random() * 8 + 5,
      h: Math.random() * 5 + 3,
      rot: Math.random() * 360,
      vRot: (Math.random() - 0.5) * 12,
      color: colors[Math.floor(Math.random() * colors.length)],
      life: 1,
    }));

    const render = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      pieces.forEach((p) => {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.32;
        p.rot += p.vRot;
        p.life -= 0.011;
        if (p.life > 0) {
          ctx.save();
          ctx.globalAlpha = Math.max(0, p.life);
          ctx.translate(p.x, p.y);
          ctx.rotate((p.rot * Math.PI) / 180);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          ctx.restore();
        }
      });
      pieces = pieces.filter((p) => p.life > 0);
      if (pieces.length > 0) requestAnimationFrame(render);
      else ctx.clearRect(0, 0, canvas.width, canvas.height);
    };
    requestAnimationFrame(render);
  }, []);

  useEffect(() => {
    const canvas = bgCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let animId = 0;
    let particles: { x: number; y: number; vx: number; vy: number; r: number; color: string }[] = [];
    const mouse = { x: -999, y: -999 };

    const resize = () => {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
      const count = Math.min(52, Math.floor((width * height) / 26000));
      particles = Array.from({ length: count }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.38,
        vy: (Math.random() - 0.5) * 0.38,
        r: Math.random() * 1.8 + 0.9,
        color: Math.random() > 0.35 ? '16, 185, 129' : Math.random() > 0.5 ? '132, 204, 22' : '217, 119, 6',
      }));
    };

    const onMouseMove = (e: MouseEvent) => {
      mouse.x = e.clientX;
      mouse.y = e.clientY;
    };
    const onMouseLeave = () => {
      mouse.x = -999;
      mouse.y = -999;
    };

    window.addEventListener('resize', resize);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseleave', onMouseLeave);
    resize();

    const animate = () => {
      ctx.clearRect(0, 0, width, height);
      const dark = isDarkRef.current;
      const alphaScale = dark ? 0.55 : 0.42;

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        if (p.x < 0 || p.x > width) p.vx *= -1;
        if (p.y < 0 || p.y > height) p.vy *= -1;

        const dxm = mouse.x - p.x;
        const dym = mouse.y - p.y;
        const distM = Math.hypot(dxm, dym);
        if (distM < 140 && distM > 1) {
          p.x -= (dxm / distM) * 0.45;
          p.y -= (dym / distM) * 0.45;
        }

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${p.color}, ${alphaScale})`;
        ctx.fill();

        for (let j = i + 1; j < particles.length; j++) {
          const q = particles[j];
          const dist = Math.hypot(p.x - q.x, p.y - q.y);
          if (dist < 115) {
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(q.x, q.y);
            ctx.strokeStyle = `rgba(16, 185, 129, ${(1 - dist / 115) * (dark ? 0.14 : 0.13)})`;
            ctx.lineWidth = 0.7;
            ctx.stroke();
          }
        }
      }
      animId = requestAnimationFrame(animate);
    };
    animId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseleave', onMouseLeave);
    };
  }, []);

  const isPartnerContext = activeTab === 'partner_login' || activeTab === 'partner_register';
  const navIndex = activeTab === 'register' || activeTab === 'partner_register' ? 1 : 0;

  return (
    <VisionContext.Provider value={{ isDark, toggleTheme, showToast, fireConfetti }}>
      <div
        className={`min-h-screen overflow-x-hidden relative transition-colors duration-500 selection:bg-emerald-500/30 selection:text-emerald-200 ${
          isDark ? 'dark bg-mesh-dark text-slate-100' : 'bg-[#e9e5dc] text-slate-900'
        }`}
      >
        <div className="fixed inset-0 overflow-hidden pointer-events-none z-0">
          <div className="aurora-blob-1 absolute -top-28 -left-24 w-[28rem] h-[28rem] bg-emerald-500/20 blur-[115px]" />
          <div className="aurora-blob-2 absolute top-1/3 -right-24 w-[30rem] h-[30rem] bg-lime-400/15 blur-[125px]" />
          <div className="aurora-blob-3 absolute -bottom-32 left-1/3 w-[26rem] h-[26rem] bg-amber-500/15 blur-[120px]" />
        </div>
        <canvas ref={bgCanvasRef} className="fixed inset-0 w-full h-full pointer-events-none z-0" />
        <canvas ref={confettiCanvasRef} className="fixed inset-0 w-full h-full pointer-events-none z-50" />

        {/* 3 Floating Translucent Glass Micro-Badges (Desktop xl+) */}
        <div className="hidden xl:block fixed inset-0 pointer-events-none z-0 overflow-hidden">
          <div className="float-badge-1 absolute top-32 left-7 glass-pill rounded-2xl px-3.5 py-2.5 flex items-center gap-2.5 opacity-85">
            <div className="w-7 h-7 rounded-lg bg-emerald-500/20 dark:text-emerald-400 text-emerald-700 flex items-center justify-center">
              <Tag className="w-3.5 h-3.5" />
            </div>
            <div>
              <p className="text-[11px] font-bold dark:text-white text-slate-900">5%–30% Instant Savings</p>
              <p className="text-[10px] dark:text-emerald-300/75 text-emerald-800">Wholesale-grade daily mart</p>
            </div>
          </div>

          <div className="float-badge-2 absolute top-1/2 right-7 glass-pill rounded-2xl px-3.5 py-2.5 flex items-center gap-2.5 opacity-85">
            <div className="w-7 h-7 rounded-lg bg-lime-500/20 dark:text-lime-400 text-lime-800 flex items-center justify-center">
              <Sparkles className="w-3.5 h-3.5" />
            </div>
            <div>
              <p className="text-[11px] font-bold dark:text-white text-slate-900">Zero Commission SHG</p>
              <p className="text-[10px] dark:text-lime-300/75 text-lime-800">100% margin to local sellers</p>
            </div>
          </div>

          <div className="float-badge-3 absolute bottom-20 left-10 glass-pill rounded-2xl px-3.5 py-2.5 flex items-center gap-2.5 opacity-85">
            <div className="w-7 h-7 rounded-lg bg-amber-500/20 dark:text-amber-400 text-amber-800 flex items-center justify-center">
              <Zap className="w-3.5 h-3.5" />
            </div>
            <div>
              <p className="text-[11px] font-bold dark:text-white text-slate-900">Instant UPI Payouts</p>
              <p className="text-[10px] dark:text-amber-300/75 text-amber-800">Direct T+1 bank settlement</p>
            </div>
          </div>
        </div>

        {/* Glassmorphic Toast Stack */}
        <div className="fixed top-5 right-5 z-50 flex flex-col gap-2.5 max-w-sm w-[calc(100vw-2.5rem)] pointer-events-none">
          {toasts.map((t) => {
            const cls =
              t.type === 'success'
                ? 'border-emerald-600/40 dark:bg-emerald-950/85 bg-[#f4f1ea]/95 text-emerald-700 dark:text-emerald-200'
                : t.type === 'error'
                ? 'border-rose-500/40 dark:bg-rose-950/85 bg-[#f4f1ea]/95 text-rose-600 dark:text-rose-200'
                : 'border-amber-600/40 dark:bg-slate-900/90 bg-[#f4f1ea]/95 text-amber-700 dark:text-amber-200';
            const Icon = t.type === 'success' ? CheckCircle2 : t.type === 'error' ? AlertCircle : Info;
            return (
              <div
                key={t.id}
                className={`pointer-events-auto backdrop-blur-xl border ${cls} rounded-2xl px-4 py-3 shadow-2xl flex items-center gap-3 text-xs font-semibold stagger-animate`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="flex-1 leading-snug">{t.message}</span>
              </div>
            );
          })}
        </div>

        {/* Contextual Header (Customer Storefront vs Partner Hub separated cleanly) */}
        <header className="sticky top-0 z-40 w-full px-4 sm:px-6 pt-4 pb-2">
          <div className="max-w-6xl mx-auto glass-pill rounded-2xl px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-3">
            <Link href={isPartnerContext ? '/partners' : '/'} className="flex items-center gap-2.5 group">
              <div className="relative w-32 sm:w-40 h-9 sm:h-11 rounded-xl bg-[#f4f1ea] px-2 py-1 shadow-xs shrink-0 overflow-hidden">
                <Image
                  src="/images/LOgo.jpeg"
                  alt="MegaBachatMart"
                  fill
                  priority
                  className="object-contain object-center group-hover:scale-102 transition-transform"
                />
              </div>
              <span className="hidden sm:inline-block text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-emerald-500/15 dark:text-emerald-400 text-emerald-700 border border-emerald-500/25">
                {isPartnerContext ? 'Partner Hub' : 'Storefront'}
              </span>
            </Link>

            {isPartnerContext ? (
              <nav
                aria-label="Partner Portal Navigation"
                className="relative order-3 sm:order-2 w-full sm:w-auto grid grid-cols-2 p-1 rounded-xl dark:bg-white/5 bg-stone-900/[0.06] border dark:border-white/10 border-stone-900/10"
              >
                <div
                  style={{ transform: `translateX(${navIndex * 100}%)` }}
                  className="spring-slider absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-lg bg-gradient-to-r from-emerald-500 to-emerald-600 shadow-lg shadow-emerald-500/30 pointer-events-none"
                />
                <Link
                  href="/shop/login"
                  className={`relative z-10 px-4 sm:px-5 py-2 rounded-lg text-xs sm:text-sm font-bold transition-colors flex items-center justify-center gap-1.5 ${
                    activeTab === 'partner_login' ? 'text-white' : 'dark:text-slate-300 text-slate-700'
                  }`}
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>Partner Login</span>
                </Link>
                <Link
                  href="/shop/register"
                  className={`relative z-10 px-4 sm:px-5 py-2 rounded-lg text-xs sm:text-sm font-bold transition-colors flex items-center justify-center gap-1.5 ${
                    activeTab === 'partner_register' ? 'text-white' : 'dark:text-slate-300 text-slate-700'
                  }`}
                >
                  <Store className="w-3.5 h-3.5" />
                  <span>Apply as Partner</span>
                </Link>
              </nav>
            ) : (
              <nav
                aria-label="Customer Auth Navigation"
                className="relative order-3 sm:order-2 w-full sm:w-auto grid grid-cols-2 p-1 rounded-xl dark:bg-white/5 bg-stone-900/[0.06] border dark:border-white/10 border-stone-900/10"
              >
                <div
                  style={{ transform: `translateX(${navIndex * 100}%)` }}
                  className="spring-slider absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-lg bg-gradient-to-r from-emerald-500 to-emerald-600 shadow-lg shadow-emerald-500/30 pointer-events-none"
                />
                <Link
                  href="/login"
                  className={`relative z-10 px-4 sm:px-5 py-2 rounded-lg text-xs sm:text-sm font-bold transition-colors flex items-center justify-center gap-1.5 ${
                    activeTab === 'login' ? 'text-white' : 'dark:text-slate-300 text-slate-700'
                  }`}
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>Login</span>
                </Link>
                <Link
                  href="/register"
                  className={`relative z-10 px-4 sm:px-5 py-2 rounded-lg text-xs sm:text-sm font-bold transition-colors flex items-center justify-center gap-1.5 ${
                    activeTab === 'register' ? 'text-white' : 'dark:text-slate-300 text-slate-700'
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Register</span>
                </Link>
              </nav>
            )}

            <div className="order-2 sm:order-3 flex items-center gap-2">
              <Link
                href={isPartnerContext ? '/partners' : '/'}
                className="hidden md:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl dark:bg-white/5 bg-stone-900/[0.06] hover:bg-emerald-500/15 border dark:border-white/10 border-stone-900/10 text-xs font-bold dark:text-slate-200 text-slate-800 transition-all"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{isPartnerContext ? 'Partner Hub' : 'Storefront'}</span>
              </Link>
              <button
                type="button"
                onClick={toggleTheme}
                aria-label="Toggle Dark or Off-White Glass Theme"
                className="group px-3 py-2 rounded-xl dark:bg-white/5 bg-stone-900/[0.06] hover:bg-emerald-500/15 border dark:border-white/10 border-stone-900/10 transition-all flex items-center gap-2 text-xs font-bold dark:text-slate-200 text-slate-800 cursor-pointer"
              >
                <span key={isDark ? 'moon' : 'sun'} className="icon-spin-in flex items-center justify-center">
                  {isDark ? <Moon className="w-4 h-4 text-emerald-400" /> : <Sun className="w-4 h-4 text-amber-600" />}
                </span>
                <span className="hidden md:inline">{isDark ? 'Dark Glass' : 'Off-White'}</span>
              </button>
            </div>
          </div>
        </header>

        <main className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-10">{children}</main>
      </div>
    </VisionContext.Provider>
  );
}
