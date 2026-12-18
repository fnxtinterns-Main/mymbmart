import type { ProductItem } from '@/lib/types';
import { isRedisConfigured, redisGet, redisSet } from '@/lib/redis';

// Base seed products (empty in production; populated only in E2E/unit test mode)
const E2E_SEED_PRODUCTS: ProductItem[] =
  process.env.E2E_TEST_MODE === 'true' || process.env.NODE_ENV === 'test'
    ? [
        {
          id: 'p-1',
          name: 'Fortune Sunlite Refined Sunflower Oil',
          category: 'Groceries',
          unit: '1 Litre Pouch',
          mrp: 160,
          bachatPrice: 138,
          discountPercent: 14,
          cashbackAmount: 10,
          referralRewardAmount: 5,
          image: 'https://images.unsplash.com/photo-1474979266404-7eaacbcd87c5?w=1200&auto=format&fit=crop&q=80',
          isSHG: false,
          inStock: true,
        },
        {
          id: 'p-2',
          name: 'Premium Basmati Rice (Royal Harvest)',
          category: 'Groceries',
          unit: '5 kg Pack',
          mrp: 550,
          bachatPrice: 450,
          discountPercent: 18,
          cashbackAmount: 25,
          referralRewardAmount: 15,
          image: 'https://images.unsplash.com/photo-1586201375761-83865001e31c?w=1200&auto=format&fit=crop&q=80',
          isSHG: false,
          inStock: true,
        },
        {
          id: 'p-3',
          name: 'Organic Stone-Ground Haldi (Turmeric Powder)',
          category: 'Spices',
          unit: '500 g Pack',
          mrp: 180,
          bachatPrice: 130,
          discountPercent: 28,
          cashbackAmount: 10,
          referralRewardAmount: 6,
          image: 'https://images.unsplash.com/photo-1615485290382-441e4d049cb5?w=1200&auto=format&fit=crop&q=80',
          isSHG: true,
          inStock: true,
        },
      ]
    : [];

const INITIAL_PRODUCTS = [
  ...E2E_SEED_PRODUCTS,
].map((p) => ({
  ...p,
  fulfilmentType: p.category === 'Home & Kitchen' ? 'STANDARD_MARKETPLACE' : 'QUICK_COMMERCE',
  deliveryEta: p.category === 'Home & Kitchen' ? '2-3 Days' : '20-30 Mins',
  sku: `MBM-SKU-${p.id.toUpperCase()}`,
  stockQuantity: p.inStock ? 50 : 0,
  cashbackPct: Math.round((p.cashbackAmount / p.bachatPrice) * 100),
  referralPct: Math.round((p.referralRewardAmount / p.bachatPrice) * 100),
}));

// Global in-memory singleton to persist dynamically uploaded shop products
const globalForCatalog = globalThis as unknown as {
  dynamicCatalogProducts?: any[];
  lastCatalogSyncAt?: number;
  inFlightCatalogSync?: Promise<any[]> | null;
};

if (!globalForCatalog.dynamicCatalogProducts) {
  globalForCatalog.dynamicCatalogProducts = [...INITIAL_PRODUCTS];
}

const CATALOG_SYNC_TTL_MS = 15_000;

export async function syncCatalogFromRedis(force = false): Promise<any[]> {
  const now = Date.now();
  if (
    !force &&
    globalForCatalog.lastCatalogSyncAt &&
    now - globalForCatalog.lastCatalogSyncAt < CATALOG_SYNC_TTL_MS
  ) {
    return getCatalogProducts();
  }

  if (globalForCatalog.inFlightCatalogSync) {
    return globalForCatalog.inFlightCatalogSync;
  }

  globalForCatalog.inFlightCatalogSync = (async () => {
    try {
      const [dbProducts, remote] = await Promise.all([
        import('./prisma')
          .then(({ prisma }) =>
            prisma.product.findMany({
              where: { isActive: true },
              include: { category: true },
            })
          )
          .catch(() => null),
        isRedisConfigured()
          ? redisGet<any[]>('catalog:custom_products').catch(() => null)
          : Promise.resolve(null),
      ]);

      const current = getCatalogProducts();

      if (dbProducts && dbProducts.length > 0) {
        for (const p of dbProducts) {
          const mapped = {
            id: p.id,
            sku: p.sku,
            name: p.name,
            category: p.category?.name || 'Groceries',
            unit: p.unit,
            mrp: p.mrp,
            bachatPrice: p.bachatPrice,
            discountPercent: p.discountPct,
            cashbackAmount: Math.round((p.cashbackPct / 100) * p.bachatPrice),
            referralRewardAmount: Math.round(p.bachatPrice * 0.05),
            image: p.imageUrl,
            imageUrl: p.imageUrl,
            isSHG: p.isSHG,
            producerName: p.producerName || undefined,
            inStock: (p.stockQuantity ?? 50) > 0,
            fulfilmentType: p.fulfilmentType,
            deliveryEta: p.fulfilmentType === 'STANDARD_MARKETPLACE' ? '2-3 Days' : '20-30 Mins',
            stockQuantity: typeof p.stockQuantity === 'number' ? p.stockQuantity : 50,
            cashbackPct: p.cashbackPct,
            referralPct: 5,
          };
          const idx = current.findIndex((c) => c.id === mapped.id || c.sku === mapped.sku);
          if (idx >= 0) current[idx] = mapped;
          else current.unshift(mapped);
        }
      }

      if (Array.isArray(remote) && remote.length > 0) {
        for (const r of remote) {
          if (!current.some((c) => c.id === r.id || c.sku === r.sku)) {
            current.unshift(r);
          }
        }
      }

      if (dbProducts !== null || remote !== null) {
        globalForCatalog.lastCatalogSyncAt = Date.now();
      }
    } finally {
      globalForCatalog.inFlightCatalogSync = null;
    }
    return getCatalogProducts();
  })();

  return globalForCatalog.inFlightCatalogSync;
}

export function getCatalogProducts(): any[] {
  if (!globalForCatalog.dynamicCatalogProducts) {
    globalForCatalog.dynamicCatalogProducts = [...INITIAL_PRODUCTS];
  }
  return globalForCatalog.dynamicCatalogProducts;
}

export async function flushCatalogCache(): Promise<void> {
  globalForCatalog.lastCatalogSyncAt = 0;
  if (isRedisConfigured()) {
    await redisSet('catalog:invalidated_at', Date.now()).catch((err) => {
      console.warn('Catalog cache invalidation signal failed:', err);
    });
  }
}

export async function addCatalogProducts(newProducts: ProductItem[]): Promise<void> {
  const current = getCatalogProducts();
  newProducts.forEach((np) => {
    const qty =
      typeof (np as any).stockQuantity === 'number'
        ? Math.max(0, Math.round((np as any).stockQuantity))
        : np.inStock
        ? 50
        : 0;
    const formatted = {
      ...np,
      imageUrl: np.image,
      fulfilmentType: np.category === 'Home & Kitchen' ? 'STANDARD_MARKETPLACE' : 'QUICK_COMMERCE',
      deliveryEta: '20-30 Mins',
      sku: `MBM-SKU-${np.id.toUpperCase()}`,
      inStock: qty > 0,
      stockQuantity: qty,
      cashbackPct: Math.round((np.cashbackAmount / np.bachatPrice) * 100),
      referralPct: Math.round((np.referralRewardAmount / np.bachatPrice) * 100),
    };

    const existingIdx = current.findIndex((p) => p.id === formatted.id);
    if (existingIdx >= 0) {
      current[existingIdx] = formatted;
    } else {
      // Add newly uploaded partner product right to the front so consumers see it immediately!
      current.unshift(formatted);
    }
  });

  // 1. Sync to Redis cache
  globalForCatalog.lastCatalogSyncAt = 0;
  if (isRedisConfigured()) {
    await redisSet('catalog:custom_products', current).catch(() => {});
  }

  // 2. Persist to PostgreSQL permanent database
  try {
    const { prisma } = await import('./prisma');
    const categoryIdBySlug = new Map<string, string>();
    for (const np of newProducts) {
      const catName = (np.category || 'Groceries').trim() || 'Groceries';
      const catSlug =
        catName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || 'groceries';

      let resolvedCatId = categoryIdBySlug.get(catSlug);
      if (!resolvedCatId) {
        const catRecord = await prisma.category.upsert({
          where: { slug: catSlug },
          update: { name: catName },
          create: { name: catName, slug: catSlug },
        });
        resolvedCatId = catRecord.id;
        categoryIdBySlug.set(catSlug, resolvedCatId);
      }

      const skuCode = `MBM-SKU-${np.id.toUpperCase()}`;
      const qty =
        typeof (np as any).stockQuantity === 'number'
          ? Math.max(0, Math.round((np as any).stockQuantity))
          : np.inStock
          ? 50
          : 0;
      await prisma.product.upsert({
        where: { sku: skuCode },
        update: {
          name: np.name,
          categoryId: resolvedCatId,
          mrp: np.mrp,
          bachatPrice: np.bachatPrice,
          imageUrl: np.image,
          producerName: np.producerName || null,
          stockQuantity: qty,
        },
        create: {
          id: np.id,
          sku: skuCode,
          name: np.name,
          slug: `prod-${np.id.toLowerCase()}-${Date.now().toString().slice(-4)}`,
          categoryId: resolvedCatId,
          unit: np.unit || '1 Unit',
          mrp: np.mrp,
          bachatPrice: np.bachatPrice,
          discountPct: np.discountPercent || 0,
          imageUrl: np.image,
          isSHG: Boolean(np.isSHG),
          producerName: np.producerName || null,
          stockQuantity: qty,
          fulfilmentType: np.category === 'Home & Kitchen' ? 'STANDARD_MARKETPLACE' : 'QUICK_COMMERCE',
        },
      });
    }
  } catch (dbErr) {
    console.warn('PostgreSQL product catalog upsert deferred:', dbErr);
  }
}

export async function updateCatalogProductStock(productId: string, stockQuantity: number): Promise<any | null> {
  const qty = Math.max(0, Math.round(Number(stockQuantity) || 0));
  const current = getCatalogProducts();
  const cleanId = productId.toLowerCase();
  const target = current.find(
    (p) => p.id.toLowerCase() === cleanId || (p.sku && p.sku.toLowerCase() === cleanId)
  );

  if (target) {
    target.stockQuantity = qty;
    target.inStock = qty > 0;
  }

  if (isRedisConfigured()) {
    await redisSet('catalog:custom_products', current).catch(() => {});
  }

  try {
    const { prisma } = await import('./prisma');
    const skuCode = `MBM-SKU-${productId.toUpperCase()}`;
    await prisma.product.updateMany({
      where: {
        OR: [{ id: productId }, { sku: productId }, { sku: skuCode }],
      },
      data: { stockQuantity: qty },
    });
  } catch (dbErr) {
    console.warn('PostgreSQL stock update deferred:', dbErr);
  }

  return target || null;
}

export async function removeCatalogProduct(productId: string): Promise<boolean> {
  const cleanId = productId.trim().toLowerCase();
  const current = getCatalogProducts();
  const next = current.filter(
    (p) => p.id.toLowerCase() !== cleanId && !(p.sku && p.sku.toLowerCase() === cleanId)
  );
  const removed = next.length < current.length;

  globalForCatalog.dynamicCatalogProducts = next;
  globalForCatalog.lastCatalogSyncAt = 0;

  if (isRedisConfigured()) {
    await redisSet('catalog:custom_products', next).catch(() => {});
  }

  try {
    const { prisma } = await import('./prisma');
    const skuCode = `MBM-SKU-${productId.toUpperCase()}`;
    await prisma.product.updateMany({
      where: {
        OR: [{ id: productId }, { sku: productId }, { sku: skuCode }],
      },
      data: { isActive: false },
    });
  } catch (dbErr) {
    console.warn('PostgreSQL product deactivation deferred:', dbErr);
  }

  return removed;
}

// Backward compatible export
export const CATALOG_PRODUCTS = getCatalogProducts();
