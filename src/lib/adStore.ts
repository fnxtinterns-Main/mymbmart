import '@/lib/envConfig';
import { isRedisConfigured, redisGet, redisSet } from '@/lib/redis';
import { prisma } from '@/lib/prisma';

export type AdDurationUnit = 'days' | 'months' | 'years';
export type AdStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface AdvertisementItem {
  id: string;
  title: string;
  discount?: string;
  imageUrl: string;
  linkUrl?: string;
  storeId?: string;
  storeName?: string;
  durationValue: number;
  durationUnit: AdDurationUnit;
  status?: AdStatus;
  submittedBy?: 'ADMIN' | 'PARTNER';
  partnerEmail?: string;
  partnerOwnerName?: string;
  rejectionReason?: string;
  reviewedAt?: string;
  createdAt: string;
  expiresAt: string;
}

const REDIS_KEY = 'mbm:advertisements';
const DB_MANIFEST_FILENAME = 'mbm-ads-manifest.json';
const DB_ITEM_CATEGORY = 'advertisement_item';

function adItemFilename(id: string): string {
  return `mbm-ad-${id}.json`;
}

const globalForAds = globalThis as unknown as {
  __mbmAds?: AdvertisementItem[];
  __mbmAdsLoaded?: boolean;
};

export function computeAdExpiry(startDate: Date, value: number, unit: AdDurationUnit): Date {
  const expiry = new Date(startDate.getTime());
  const safeVal = Math.max(1, Math.floor(value || 1));
  if (unit === 'days') {
    expiry.setDate(expiry.getDate() + safeVal);
  } else if (unit === 'months') {
    expiry.setMonth(expiry.getMonth() + safeVal);
  } else {
    expiry.setFullYear(expiry.getFullYear() + safeVal);
  }
  return expiry;
}

export async function loadAdvertisements(force = false): Promise<AdvertisementItem[]> {
  if (!force && globalForAds.__mbmAdsLoaded && Array.isArray(globalForAds.__mbmAds)) {
    return globalForAds.__mbmAds;
  }

  let loaded: AdvertisementItem[] | null = null;

  if (process.env.DATABASE_URL) {
    try {
      const [itemRows, manifest] = await Promise.all([
        prisma.storedFile.findMany({
          where: { category: DB_ITEM_CATEGORY },
          orderBy: { createdAt: 'asc' },
        }),
        prisma.storedFile.findUnique({
          where: { filename: DB_MANIFEST_FILENAME },
        }),
      ]);

      const items = itemRows
        .map((row) => {
          try {
            return JSON.parse(Buffer.from(row.data).toString('utf8')) as AdvertisementItem;
          } catch {
            return null;
          }
        })
        .filter((x): x is AdvertisementItem => Boolean(x && x.id));

      const seenIds = new Set(items.map((a) => a.id));

      if (manifest?.data) {
        try {
          const parsed = JSON.parse(Buffer.from(manifest.data).toString('utf8'));
          if (Array.isArray(parsed)) {
            for (const legacyAd of parsed) {
              if (!legacyAd?.id || seenIds.has(legacyAd.id)) continue;
              seenIds.add(legacyAd.id);
              items.push(legacyAd);
              const buf = Buffer.from(JSON.stringify(legacyAd), 'utf8');
              await prisma.storedFile
                .upsert({
                  where: { filename: adItemFilename(legacyAd.id) },
                  update: { data: buf, size: buf.length, mimeType: 'application/json', category: DB_ITEM_CATEGORY },
                  create: {
                    filename: adItemFilename(legacyAd.id),
                    category: DB_ITEM_CATEGORY,
                    mimeType: 'application/json',
                    size: buf.length,
                    data: buf,
                  },
                })
                .catch(() => {});
            }
          }
          await prisma.storedFile
            .deleteMany({ where: { filename: DB_MANIFEST_FILENAME } })
            .catch(() => {});
        } catch {}
      }

      if (items.length > 0) {
        loaded = items;
      }
    } catch {}
  }

  if (!loaded && isRedisConfigured()) {
    try {
      const fromRedis = await redisGet<AdvertisementItem[]>(REDIS_KEY);
      if (Array.isArray(fromRedis)) {
        loaded = fromRedis;
      }
    } catch {}
  }

  globalForAds.__mbmAds = loaded || globalForAds.__mbmAds || [];
  globalForAds.__mbmAdsLoaded = true;
  return globalForAds.__mbmAds;
}

export async function upsertAdvertisement(ad: AdvertisementItem): Promise<void> {
  const current = await loadAdvertisements(true);
  const idx = current.findIndex((a) => a.id === ad.id);
  const next = idx === -1 ? [...current, ad] : current.map((a, i) => (i === idx ? ad : a));
  globalForAds.__mbmAds = next;
  globalForAds.__mbmAdsLoaded = true;

  if (process.env.DATABASE_URL) {
    try {
      const buf = Buffer.from(JSON.stringify(ad), 'utf8');
      await prisma.storedFile.upsert({
        where: { filename: adItemFilename(ad.id) },
        update: { data: buf, size: buf.length, mimeType: 'application/json', category: DB_ITEM_CATEGORY },
        create: {
          filename: adItemFilename(ad.id),
          category: DB_ITEM_CATEGORY,
          mimeType: 'application/json',
          size: buf.length,
          data: buf,
        },
      });
    } catch (err) {
      console.warn('Advertisement DB item upsert notice:', err);
    }
  }

  if (isRedisConfigured()) {
    await redisSet(REDIS_KEY, next).catch((err) => {
      console.warn('Advertisement Redis save notice:', err);
    });
  }
}

export async function deleteAdvertisementById(id: string): Promise<void> {
  const current = await loadAdvertisements(true);
  const next = current.filter((a) => a.id !== id);
  globalForAds.__mbmAds = next;
  globalForAds.__mbmAdsLoaded = true;

  if (process.env.DATABASE_URL) {
    try {
      await prisma.storedFile.deleteMany({
        where: { filename: adItemFilename(id) },
      });
    } catch (err) {
      console.warn('Advertisement DB item delete notice:', err);
    }
  }

  if (isRedisConfigured()) {
    await redisSet(REDIS_KEY, next).catch((err) => {
      console.warn('Advertisement Redis delete notice:', err);
    });
  }
}

export async function saveAdvertisements(ads: AdvertisementItem[]): Promise<void> {
  globalForAds.__mbmAds = ads;
  globalForAds.__mbmAdsLoaded = true;

  if (isRedisConfigured()) {
    await redisSet(REDIS_KEY, ads).catch((err) => {
      console.warn('Advertisement Redis save notice:', err);
    });
  }

  if (process.env.DATABASE_URL) {
    try {
      const keepFilenames = ads.map((a) => adItemFilename(a.id));
      await prisma.storedFile.deleteMany({
        where: {
          category: DB_ITEM_CATEGORY,
          ...(keepFilenames.length > 0 ? { filename: { notIn: keepFilenames } } : {}),
        },
      });
      for (const ad of ads) {
        const buf = Buffer.from(JSON.stringify(ad), 'utf8');
        await prisma.storedFile.upsert({
          where: { filename: adItemFilename(ad.id) },
          update: { data: buf, size: buf.length, mimeType: 'application/json', category: DB_ITEM_CATEGORY },
          create: {
            filename: adItemFilename(ad.id),
            category: DB_ITEM_CATEGORY,
            mimeType: 'application/json',
            size: buf.length,
            data: buf,
          },
        });
      }
      const buf = Buffer.from(JSON.stringify(ads), 'utf8');
      await prisma.storedFile.upsert({
        where: { filename: DB_MANIFEST_FILENAME },
        update: { data: buf, size: buf.length, mimeType: 'application/json', category: 'advertisement_meta' },
        create: {
          filename: DB_MANIFEST_FILENAME,
          category: 'advertisement_meta',
          mimeType: 'application/json',
          size: buf.length,
          data: buf,
        },
      });
    } catch (err) {
      console.warn('Advertisement DB manifest save notice:', err);
    }
  }
}

export async function getActiveAdvertisements(): Promise<AdvertisementItem[]> {
  const all = await loadAdvertisements(true);
  const now = Date.now();
  return all.filter(
    (ad) =>
      (ad.status === undefined || ad.status === 'APPROVED') &&
      new Date(ad.expiresAt).getTime() > now
  );
}
