'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import type { AdvertisementItem } from '@/lib/adStore';

export const AdvertisementMarquee: React.FC = () => {
  const [ads, setAds] = useState<AdvertisementItem[]>([]);

  useEffect(() => {
    fetch('/api/advertisements', { cache: 'no-store' })
      .then((res) => res.json())
      .then((data) => {
        if (data?.success && Array.isArray(data.ads)) {
          setAds(data.ads.filter((ad: AdvertisementItem) => ad.placement !== 'HERO_BANNER'));
        }
      })
      .catch(() => {});
  }, []);

  if (ads.length === 0) {
    return (
      <section
        aria-label="Featured Advertisements"
        className="w-[94%] sm:w-[92%] md:w-[90%] max-w-[80rem] mx-auto"
      >
        <div className="rounded-2xl border border-dashed border-emerald-200 bg-gradient-to-r from-emerald-50/70 via-white to-amber-50/70 px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center space-x-3">
            <span className="bg-[#064E3B] text-white text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-1 rounded-full shrink-0">
              Sponsored
            </span>
            <p className="text-xs sm:text-sm font-bold text-slate-700">
              Featured Store &amp; Brand Advertisements — Promote your local brand or festive offers on MegaBachatMart.
            </p>
          </div>
        </div>
      </section>
    );
  }

  const renderAdCard = (ad: AdvertisementItem, key: string, fullWidth = false) => {
    const card = (
      <div
        key={key}
        className={`relative overflow-hidden rounded-xl border border-slate-200 bg-slate-50 shadow-2xs group ${
          fullWidth
            ? 'w-full h-44 sm:h-52 md:h-60'
            : 'shrink-0 w-[260px] sm:w-[340px] md:w-[400px] h-36 sm:h-44 md:h-52'
        }`}
      >
        <img
          src={ad.imageUrl}
          alt=""
          aria-hidden="true"
          width={400}
          height={208}
          loading="lazy"
          className="absolute inset-0 w-full h-full object-cover blur-xl scale-110 opacity-40 pointer-events-none"
        />
        <img
          src={ad.imageUrl}
          alt={ad.title || 'Advertisement'}
          width={400}
          height={208}
          loading="lazy"
          className="relative z-10 w-full h-full object-contain group-hover:scale-[1.02] transition-transform duration-300"
        />
        <span className="absolute z-20 top-2 left-2 bg-slate-900/75 text-white text-[9px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full">
          Sponsored
        </span>
        {ad.discount && (
          <span className="absolute z-20 top-2 right-2 bg-[#FF5722] text-white text-[10px] font-black px-2.5 py-0.5 rounded-full shadow-xs">
            {ad.discount}
          </span>
        )}
        {(ad.title || ad.storeName) && (
          <div className="absolute z-20 inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/75 via-slate-950/20 to-transparent px-3 py-2 flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-white truncate">{ad.title || ad.storeName}</p>
            {ad.storeId && (
              <span className="shrink-0 bg-emerald-600/90 text-white text-[10px] font-extrabold px-2 py-0.5 rounded-full">
                Visit {ad.storeName || 'Store'} →
              </span>
            )}
          </div>
        )}
      </div>
    );

    if (ad.storeId) {
      return (
        <Link
          key={`${key}-store`}
          href={`/shop?storeId=${encodeURIComponent(ad.storeId)}`}
          className={fullWidth ? 'block w-full cursor-pointer' : 'block shrink-0 cursor-pointer'}
        >
          {card}
        </Link>
      );
    }

    return ad.linkUrl ? (
      <a
        key={`${key}-link`}
        href={ad.linkUrl}
        target="_blank"
        rel="noopener noreferrer"
        className={fullWidth ? 'block w-full' : 'block shrink-0'}
      >
        {card}
      </a>
    ) : (
      card
    );
  };

  // Static layout when 1 to 3 ads are active (no scrolling)
  if (ads.length <= 3) {
    const gridCols =
      ads.length === 1
        ? 'grid-cols-1'
        : ads.length === 2
        ? 'grid-cols-1 sm:grid-cols-2'
        : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3';

    return (
      <section
        aria-label="Featured Advertisements"
        className="w-[94%] sm:w-[92%] md:w-[90%] max-w-[80rem] mx-auto"
      >
        <div className={`grid ${gridCols} gap-4 rounded-2xl border border-emerald-100 bg-white shadow-xs p-3`}>
          {ads.map((ad) => renderAdCard(ad, ad.id, true))}
        </div>
      </section>
    );
  }

  // Smooth left-to-right scrolling marquee when more than 3 ads are active
  const trackItems = [...ads, ...ads];

  return (
    <section
      aria-label="Featured Advertisements"
      className="w-[94%] sm:w-[92%] md:w-[90%] max-w-[80rem] mx-auto"
    >
      <style>{`
        @keyframes mbmScrollLeftToRight {
          0% { transform: translateX(-50%); }
          100% { transform: translateX(0%); }
        }
        .mbm-ad-track {
          display: flex;
          width: max-content;
          animation: mbmScrollLeftToRight 28s linear infinite;
        }
        .mbm-ad-marquee:hover .mbm-ad-track {
          animation-play-state: paused;
        }
      `}</style>

      <div className="mbm-ad-marquee relative overflow-hidden rounded-2xl border border-emerald-100 bg-white shadow-xs py-2.5 px-2">
        <div className="mbm-ad-track gap-4 items-center">
          {trackItems.map((ad, idx) => renderAdCard(ad, `${ad.id}-${idx}`, false))}
        </div>
      </div>
    </section>
  );
};
