import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { shopPartnerStore } from '@/lib/shopPartnerStore';
import { getCatalogProducts, syncCatalogFromRedis } from '@/lib/catalog';
import { doesProductBelongToStore } from '@/lib/selectedStore';
import {
  geocodeAddress,
  getGoogleMapsDirectionsUrl,
  getGoogleMapsDistances,
  haversineDistanceKm,
} from '@/lib/geoUtils';
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from '@/lib/rateLimit';
import { getTtlCache, setTtlCache } from '@/lib/ttlCache';
import { paginateSlice } from '@/lib/validation';

const PUBLIC_STORES_CACHE_KEY = 'stores:public-catalog';
const PUBLIC_STORES_TTL_MS = 30_000;

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const rl = await checkRateLimit({
      prefix: 'stores-read',
      identifier: getClientIp(req),
      maxRequests: 60,
      windowSeconds: 60,
    });
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl.retryAfterSeconds);
    }

    const { searchParams } = new URL(req.url);
    const latParam = parseFloat(searchParams.get('lat') || '');
    const lngParam = parseFloat(searchParams.get('lng') || '');
    const pincodeParam = searchParams.get('pincode') || '';
    const addressParam = searchParams.get('address') || '';
    const userId = searchParams.get('userId') || '';

    let userLat = latParam;
    let userLng = lngParam;
    if (isNaN(userLat) || isNaN(userLng)) {
      const geo = await geocodeAddress(
        [addressParam, pincodeParam, 'India'].filter(Boolean).join(', '),
        pincodeParam || '834001'
      );
      userLat = geo.latitude;
      userLng = geo.longitude;
    }

    const [blockedRows, cachedPublicStores] = await Promise.all([
      userId
        ? prisma.blockedStore.findMany({ where: { userId } }).catch(() => [])
        : Promise.resolve([]),
      Promise.resolve(getTtlCache<any[]>(PUBLIC_STORES_CACHE_KEY)),
    ]);

    const blockedMap = new Map(blockedRows.map((b) => [b.shopId, b]));
    let publicStores = cachedPublicStores;

    if (!publicStores) {
      await Promise.all([
        shopPartnerStore.syncAccountsFromRedis(true).catch(() => {}),
        shopPartnerStore.syncFromRedis(true).catch(() => {}),
        syncCatalogFromRedis().catch(() => {}),
      ]);

      const catalog = getCatalogProducts();

      const [partnerLocations, allReviews, verifiedSellers] = await Promise.all([
        prisma.partnerLocation.findMany().catch(() => []),
        prisma.storeReview.findMany({ orderBy: { createdAt: 'desc' } }).catch(() => []),
        prisma.sellerProfile
          .findMany({ where: { isVerified: true }, include: { user: true } })
          .catch(() => []),
      ]);

      const locationMap = new Map(partnerLocations.map((l) => [l.shopId, l]));

      // Aggregate overall partner rating across all shops sharing the same partner shopName
      const reviewStatsByName = new Map<string, { sum: number; count: number }>();
      for (const r of allReviews) {
        const key = r.shopName.trim().toLowerCase();
        const curr = reviewStatsByName.get(key) || { sum: 0, count: 0 };
        curr.sum += r.rating;
        curr.count += 1;
        reviewStatsByName.set(key, curr);
      }

      const countListedProducts = (shopId: string, shopName: string, pincode: string): number => {
        if (!shopName.trim()) return 0;
        return catalog.filter((p) => doesProductBelongToStore(p.producerName, shopId, shopName, pincode)).length;
      };

      const builtStores: any[] = [];
      const seenShopIds = new Set<string>();

      // All approved ACTIVE partner branches
      const activeAccounts = [...shopPartnerStore.accounts]
        .reverse()
        .filter((acc) => {
          if (acc.status !== 'ACTIVE') return false;
          if (seenShopIds.has(acc.shopId)) return false;
          seenShopIds.add(acc.shopId);
          return true;
        });

      const activeResolved = await Promise.all(
        activeAccounts.map(async (acc) => {
          const savedLoc = locationMap.get(acc.shopId);
          const pincode = savedLoc?.pincode || acc.pincode || '834001';
          const listedCount = countListedProducts(acc.shopId, acc.shopName, pincode);
          const coords = savedLoc
            ? { latitude: savedLoc.latitude, longitude: savedLoc.longitude }
            : await geocodeAddress(`${acc.address}, ${pincode}, India`, pincode);

          const stats = reviewStatsByName.get(acc.shopName.trim().toLowerCase());

          return {
            shopId: acc.shopId,
            shopName: acc.shopName,
            address: savedLoc?.address || acc.address,
            city: savedLoc?.city || 'Ranchi',
            pincode,
            latitude: coords.latitude,
            longitude: coords.longitude,
            phone: acc.phone || null,
            openingHours: (acc as any).openingHours || '08:00 AM – 10:00 PM',
            businessType: acc.businessType,
            listedProductCount: listedCount,
            avgRating: stats ? Number((stats.sum / stats.count).toFixed(1)) : 0,
            reviewCount: stats ? stats.count : 0,
            hasVerifiedLocation: Boolean(savedLoc),
          };
        })
      );
      builtStores.push(...activeResolved);

      // Also include verified SellerProfile stores only if they have listed products
      for (const s of verifiedSellers) {
        if (seenShopIds.has(s.id)) continue;
        const alreadyByName = builtStores.some(
          (c) => c.shopName.trim().toLowerCase() === s.businessName.trim().toLowerCase()
        );
        if (alreadyByName) continue;
        const savedLoc = locationMap.get(s.id);
        const pincode = savedLoc?.pincode || '834001';
        const listedCount = countListedProducts(s.id, s.businessName, pincode);
        if (listedCount <= 0) continue;

        const coords = savedLoc
          ? { latitude: savedLoc.latitude, longitude: savedLoc.longitude }
          : await geocodeAddress(`${s.city}, ${s.state}, ${pincode}, India`, pincode);

        const stats = reviewStatsByName.get(s.businessName.trim().toLowerCase());

        seenShopIds.add(s.id);
        builtStores.push({
          shopId: s.id,
          shopName: s.businessName,
          address: savedLoc?.address || `${s.city}, ${s.state}`,
          city: savedLoc?.city || s.city,
          pincode,
          latitude: coords.latitude,
          longitude: coords.longitude,
          businessType: s.isSHG ? 'SHG_COOPERATIVE' : 'KIRANA_GENERAL',
          listedProductCount: listedCount,
          avgRating: stats ? Number((stats.sum / stats.count).toFixed(1)) : 0,
          reviewCount: stats ? stats.count : 0,
          hasVerifiedLocation: Boolean(savedLoc),
        });
      }

      publicStores = setTtlCache(PUBLIC_STORES_CACHE_KEY, builtStores, PUBLIC_STORES_TTL_MS);
    }

    const candidateStores = publicStores.map((st) => {
      const blocked = blockedMap.get(st.shopId);
      return {
        ...st,
        isBlocked: Boolean(blocked),
        blockReason: blocked?.reason || null,
      };
    });

    const requestedScope = (searchParams.get('scope') || 'radius').toLowerCase();
    const scope: 'radius' | 'district' | 'state' | 'country' =
      requestedScope === 'district' || requestedScope === 'state' || requestedScope === 'country'
        ? requestedScope
        : 'radius';
    const requestedRadius = Number(searchParams.get('radiusKm') || '25');
    const radiusKm = Number.isFinite(requestedRadius) ? Math.min(50, Math.max(5, requestedRadius)) : 25;

    const maxApproxKm =
      scope === 'country' ? Infinity : scope === 'state' ? 500 : scope === 'district' ? 120 : 50;

    // Pre-filter via fast Haversine and cap at 20 for Google Distance Matrix billing guardrail
    const preFiltered = candidateStores
      .map((st) => ({
        store: st,
        approxKm: haversineDistanceKm(userLat, userLng, st.latitude, st.longitude),
      }))
      .filter((item) => item.approxKm <= maxApproxKm)
      .sort((a, b) => a.approxKm - b.approxKm)
      .slice(0, 20);

    const targetStores = preFiltered.map((p) => p.store);

    const distances = await getGoogleMapsDistances(
      userLat,
      userLng,
      targetStores.map((st) => ({ latitude: st.latitude, longitude: st.longitude }))
    );

    const cleanUserPincode = pincodeParam.replace(/\D/g, '').slice(0, 6);
    const userPinDistrictPrefix = cleanUserPincode.slice(0, 3);
    const userPinStatePrefix = cleanUserPincode.slice(0, 2);

    const stores = targetStores
      .map((st, idx) => ({
        ...st,
        samePincode: Boolean(cleanUserPincode && st.pincode === cleanUserPincode),
        distanceKm: distances[idx]?.distanceKm ?? 0,
        durationText: distances[idx]?.durationText || null,
        distanceSource: distances[idx]?.source || 'gps_haversine',
        googleMapsUrl: getGoogleMapsDirectionsUrl(userLat, userLng, st.latitude, st.longitude),
      }))
      .filter((st) => {
        if (scope === 'country') return true;
        if (scope === 'state') {
          const sameStatePin = Boolean(userPinStatePrefix && String(st.pincode || '').startsWith(userPinStatePrefix));
          return sameStatePin || st.distanceKm <= 500;
        }
        if (scope === 'district') {
          const sameDistrictPin = Boolean(userPinDistrictPrefix && String(st.pincode || '').startsWith(userPinDistrictPrefix));
          return sameDistrictPin || st.distanceKm <= 100;
        }
        return st.distanceKm <= radiusKm || (st.samePincode && st.distanceKm <= Math.max(radiusKm, 25));
      })
      .sort((a, b) => {
        if (a.samePincode !== b.samePincode) return a.samePincode ? -1 : 1;
        return a.distanceKm - b.distanceKm;
      });

    const { items: paginatedStores, pagination } = paginateSlice(stores, searchParams, 25, 100);

    return NextResponse.json({
      success: true,
      userCoords: { latitude: userLat, longitude: userLng, pincode: pincodeParam || null },
      pagination,
      stores: paginatedStores,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to load nearby stores.' },
      { status: 500 }
    );
  }
}
