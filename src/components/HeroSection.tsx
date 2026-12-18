'use client';

import React, { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { 
  PiggyBank, 
  Users, 
  Handshake, 
  ArrowRight, 
  ShieldCheck, 
  Sparkles, 
  BadgeCheck, 
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { InteractiveGlassCard } from '@/components/visionos/VisionShell';

interface HeroBannerSlide {
  src: string;
  alt: string;
  href: string;
  isDefaultPrimary?: boolean;
}

const DEFAULT_HERO_BANNERS: HeroBannerSlide[] = [
  {
    src: '/images/hero_banner.jpg',
    alt: 'MegaBachatMart - Bachat Bhi. Kamai Bhi! Save 5% Instantly.',
    href: '/shop',
    isDefaultPrimary: true,
  },
  {
    src: '/images/mobile_recharge_banner.jpg',
    alt: 'MegaBachatMart Mobile Recharge Discount - Save 5% to 30%',
    href: '/shop',
  },
];

interface HeroSectionProps {
  onShopClick: () => void;
  onJoinClick: () => void;
  onSavingsClick: () => void;
}

export const HeroSection: React.FC<HeroSectionProps> = ({
  onShopClick,
  onJoinClick,
  onSavingsClick,
}) => {
  const [banners, setBanners] = useState<HeroBannerSlide[]>(DEFAULT_HERO_BANNERS);
  const [activeSlide, setActiveSlide] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const trackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch('/api/advertisements', { cache: 'no-store' })
      .then((res) => res.json())
      .then((data) => {
        if (data?.success && Array.isArray(data.ads)) {
          const uploadedHeroBanners: HeroBannerSlide[] = data.ads
            .filter((ad: any) => ad?.placement === 'HERO_BANNER' && ad?.imageUrl)
            .map((ad: any) => ({
              src: ad.imageUrl,
              alt: ad.title || 'MegaBachatMart Promotional Banner',
              href: ad.storeId
                ? `/shop?storeId=${encodeURIComponent(ad.storeId)}`
                : ad.linkUrl || '/shop',
            }));
          if (uploadedHeroBanners.length > 0) {
            setBanners([...DEFAULT_HERO_BANNERS, ...uploadedHeroBanners]);
          }
        }
      })
      .catch(() => {});
  }, []);

  const goToSlide = (next: number) => {
    const idx = (next + banners.length) % banners.length;
    setActiveSlide(idx);
    const el = trackRef.current;
    if (el) el.scrollTo({ left: idx * el.clientWidth, behavior: 'smooth' });
  };

  useEffect(() => {
    if (isPaused || banners.length <= 1) return;
    const timer = setInterval(() => {
      setActiveSlide((prev) => {
        const next = (prev + 1) % banners.length;
        const el = trackRef.current;
        if (el) el.scrollTo({ left: next * el.clientWidth, behavior: 'smooth' });
        return next;
      });
    }, 4500);
    return () => clearInterval(timer);
  }, [isPaused, banners.length]);

  return (
    <section className="relative overflow-hidden w-full max-w-full pt-[1rem] pb-[2.5rem] sm:pt-[1.5rem] sm:pb-[3.5rem]">
      <div className="w-[94%] sm:w-[92%] md:w-[90%] max-w-[80rem] min-[1920px]:max-w-[100rem] min-[2560px]:max-w-[120rem] mx-auto space-y-[1.5rem] sm:space-y-[2rem]">
        
        {/* 1. Top Hero Graphic Banner Carousel (Native Smooth Horizontal Scroll for 100% Sharpness) */}
        <div
          onMouseEnter={() => setIsPaused(true)}
          onMouseLeave={() => setIsPaused(false)}
          className="relative rounded-[1.5rem] sm:rounded-[2rem] overflow-hidden border border-slate-200 shadow-lg bg-white group w-[100%]"
        >
          <div
            ref={trackRef}
            className="flex overflow-x-hidden scroll-smooth"
          >
            {banners.map((banner, idx) => (
              <div
                key={`${banner.src}-${idx}`}
                className="relative w-full shrink-0 aspect-[3840/1271] bg-white"
              >
                <Image
                  src={banner.src}
                  alt={banner.alt}
                  fill
                  priority={idx === 0}
                  unoptimized
                  quality={100}
                  sizes="100vw"
                  className="object-cover object-center"
                />
                {banner.isDefaultPrimary && (
                  <div
                    aria-hidden="true"
                    style={{ backgroundColor: '#ffffff' }}
                    className="pointer-events-none absolute top-[6.8%] right-[2.2%] w-[15.6%] h-[23%] rounded-r-full flex flex-col justify-center pl-[1.1%] leading-[1.12]"
                  >
                    <span className="font-extrabold text-[#064E3B] text-[clamp(0.5rem,1.45vw,1.65rem)] tracking-tight">
                      Save 5%
                    </span>
                    <span className="font-bold text-[#064E3B] text-[clamp(0.45rem,1.25vw,1.45rem)] tracking-tight">
                      Instantly
                    </span>
                  </div>
                )}
                <Link
                  href={banner.href}
                  className="absolute inset-0 z-10"
                  aria-label={banner.alt}
                />
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={() => goToSlide(activeSlide - 1)}
            aria-label="Previous banner"
            className="absolute left-3 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-white/85 hover:bg-white text-slate-800 shadow-md flex items-center justify-center opacity-0 group-hover:opacity-100 transition cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => goToSlide(activeSlide + 1)}
            aria-label="Next banner"
            className="absolute right-3 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-white/85 hover:bg-white text-slate-800 shadow-md flex items-center justify-center opacity-0 group-hover:opacity-100 transition cursor-pointer"
          >
            <ChevronRight className="w-5 h-5" />
          </button>

          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 bg-black/30 backdrop-blur-xs px-3 py-1.5 rounded-full">
            {banners.map((banner, idx) => (
              <button
                key={banner.src}
                type="button"
                onClick={() => goToSlide(idx)}
                aria-label={`Show banner ${idx + 1}`}
                className={`h-2 rounded-full transition-all cursor-pointer ${
                  activeSlide === idx ? 'w-6 bg-white' : 'w-2 bg-white/55 hover:bg-white/80'
                }`}
              />
            ))}
          </div>
        </div>

        {/* 2. Interactive Mission & Feature Pitch Card (VisionOS Liquid Glass) */}
        <InteractiveGlassCard tilt={false} className="w-[100%] rounded-[1.5rem] sm:rounded-[2rem] p-[1.25rem] sm:p-[2rem] lg:p-[2.5rem] relative overflow-hidden">
          
          {/* Subtle Glows */}
          <div className="absolute -top-24 -right-24 w-96 h-96 bg-brand-green/10 rounded-full blur-3xl pointer-events-none"></div>
          <div className="absolute -bottom-24 -left-24 w-96 h-96 bg-brand-orange/10 rounded-full blur-3xl pointer-events-none"></div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-[1.5rem] lg:gap-[2.5rem] items-center">
            
            {/* Left Column: Headlines, Pitch & CTAs */}
            <div className="lg:col-span-7 space-y-[1.25rem]">
              
              {/* Top Tag Pill */}
              <div className="inline-flex items-center space-x-[0.5rem] bg-white/90 border-[1px] border-emerald-300 px-[0.875rem] py-[0.375rem] rounded-full text-[0.75rem] font-bold text-brand-forest shadow-2xs">
                <Sparkles className="w-[1rem] h-[1rem] text-brand-orange animate-pulse" />
                <span>The PROSUMER Movement: Producer + Consumer</span>
              </div>

              {/* Headline */}
              <div className="space-y-[0.5rem]">
                <h1 className="text-[1.75rem] sm:text-[2.5rem] lg:text-[3.25rem] font-black tracking-tight leading-none text-slate-900">
                  <span className="text-brand-forest">Bachat Bhi. </span>
                  <span className="text-brand-orange drop-shadow-2xs">Kamai Bhi!</span>
                  <span className="sr-only"> — MegaBachatMart Hyperlocal Quick Commerce & Community SHG Marketplace</span>
                </h1>
                <p className="text-[1rem] sm:text-[1.25rem] font-bold text-brand-charcoal">
                  Shop Smart. Save More. Together.
                </p>
              </div>

              {/* Supporting Copy in English */}
              <p className="text-slate-600 text-[0.875rem] leading-relaxed max-w-[36rem] font-normal">
                <strong>MegaBachatMart</strong> is India's community e-commerce movement where households save on everyday groceries, 
                Self Help Groups (SHGs) and women entrepreneurs sell direct, and every member earns referral micro-credit.
              </p>

              {/* Action Buttons */}
              <div className="flex flex-wrap gap-3 pt-1">
                <button
                  onClick={onShopClick}
                  className="bg-brand-orange hover:bg-brand-orange-hover text-white font-black px-7 py-3 rounded-full shadow-lg shadow-orange-500/25 flex items-center space-x-2 transition-all transform hover:-translate-y-0.5 active:translate-y-0 text-xs sm:text-sm"
                >
                  <span>Shop Now</span>
                  <ArrowRight className="w-4 h-4" />
                </button>

                <button
                  onClick={onJoinClick}
                  className="bg-white hover:bg-emerald-50 text-brand-forest font-bold px-6 py-3 rounded-full border border-emerald-600 shadow-2xs transition-all text-xs sm:text-sm flex items-center space-x-1.5"
                >
                  <span>Join Free</span>
                </button>

                <button
                  onClick={onSavingsClick}
                  className="bg-brand-green hover:bg-brand-green-hover text-white font-bold px-6 py-3 rounded-full shadow-md shadow-emerald-600/20 transition-all text-xs sm:text-sm flex items-center space-x-1.5"
                >
                  <span>View Savings</span>
                </button>
              </div>

              {/* Trust Badge Strip */}
              <div className="pt-4 border-t border-emerald-100 flex flex-wrap items-center gap-y-2 gap-x-6 text-xs text-slate-600 font-medium">
                <span className="flex items-center space-x-1.5">
                  <ShieldCheck className="w-4 h-4 text-brand-green" />
                  <span>Powered by FutureNxt E-Commerce</span>
                </span>
                <span className="flex items-center space-x-1.5">
                  <BadgeCheck className="w-4 h-4 text-brand-blue" />
                  <span>Digital Support by TechNxtAI</span>
                </span>
                <span className="flex items-center space-x-1.5">
                  <CheckCircle2 className="w-4 h-4 text-amber-600" />
                  <span>Transparent Digital Finance</span>
                </span>
              </div>
            </div>

            {/* Right Column: 3 Feature Cards (White Elevated Cards on Mint) */}
            <div className="lg:col-span-5 flex flex-col space-y-3.5">
              
              {/* Feature Pill 1: Save 5% - 30% Instantly */}
              <div className="bg-white rounded-2xl p-4 sm:p-5 flex items-center space-x-4 border border-emerald-100 shadow-sm hover:shadow-md hover:border-emerald-300 transition-all">
                <div className="w-12 h-12 rounded-2xl bg-brand-mint text-brand-green flex items-center justify-center shrink-0 border border-emerald-200">
                  <PiggyBank className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-slate-900">Save 5% – 30% Instantly</h3>
                  <p className="text-[11px] sm:text-xs text-slate-500">Direct producer pricing & community bulk discounts on daily essentials.</p>
                </div>
              </div>

              {/* Feature Pill 2: Earn via Referrals */}
              <div className="bg-white rounded-2xl p-4 sm:p-5 flex items-center space-x-4 border border-orange-100 shadow-sm hover:shadow-md hover:border-orange-300 transition-all">
                <div className="w-12 h-12 rounded-2xl bg-orange-50 text-brand-orange flex items-center justify-center shrink-0 border border-orange-200">
                  <Users className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-slate-900">Earn via Referrals</h3>
                  <p className="text-[11px] sm:text-xs text-slate-500">Micro-credits on Level 1, 2, and 3 downline member shopping habits.</p>
                </div>
              </div>

              {/* Feature Pill 3: Easy & 100% Trusted */}
              <div className="bg-white rounded-2xl p-4 sm:p-5 flex items-center space-x-4 border border-sky-100 shadow-sm hover:shadow-md hover:border-sky-300 transition-all">
                <div className="w-12 h-12 rounded-2xl bg-brand-blue-light text-brand-blue flex items-center justify-center shrink-0 border border-sky-200">
                  <Handshake className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-slate-900">Easy & 100% Trusted</h3>
                  <p className="text-[11px] sm:text-xs text-slate-500">Empowering SHGs, women makers, and local farmers with zero middlemen.</p>
                </div>
              </div>

            </div>

          </div>
        </InteractiveGlassCard>

        {/* 3. 3 Pillars of Prosumer Revolution Strip (VisionOS Glass) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          
          <div className="bg-white rounded-2xl p-5 border border-emerald-100 shadow-xs flex items-start space-x-4 hover:border-emerald-300 transition">
            <div className="w-10 h-10 rounded-xl bg-brand-mint text-brand-forest flex items-center justify-center font-black text-sm shrink-0">
              1
            </div>
            <div>
              <h4 className="font-bold text-brand-forest text-sm">Producer Consumer</h4>
              <p className="text-xs text-slate-600 mt-1">
                Women entrepreneurs & SHGs sell direct. No intermediaries, no heavy cuts, full dignity.
              </p>
            </div>
          </div>

          <div className="bg-white rounded-2xl p-5 border border-orange-100 shadow-xs flex items-start space-x-4 hover:border-orange-300 transition">
            <div className="w-10 h-10 rounded-xl bg-orange-100 text-brand-orange flex items-center justify-center font-black text-sm shrink-0">
              2
            </div>
            <div>
              <h4 className="font-bold text-brand-orange text-sm">Promoter Consumer</h4>
              <p className="text-xs text-slate-600 mt-1">
                Every member is a promoter. Earn transparent micro-credits on family & team referrals.
              </p>
            </div>
          </div>

          <div className="bg-white rounded-2xl p-5 border border-sky-100 shadow-xs flex items-start space-x-4 hover:border-sky-300 transition">
            <div className="w-10 h-10 rounded-xl bg-brand-blue-light text-brand-blue flex items-center justify-center font-black text-sm shrink-0">
              3
            </div>
            <div>
              <h4 className="font-bold text-brand-blue text-sm">Power Consumer</h4>
              <p className="text-xs text-slate-600 mt-1">
                Save ₹500 to ₹2,000 every month on household expenses via collective bulk power.
              </p>
            </div>
          </div>

        </div>

      </div>
    </section>
  );
};
