import { NextResponse } from 'next/server';
import jwt from 'jsonwebtoken';
import { getCatalogProducts, removeCatalogProduct, syncCatalogFromRedis } from '@/lib/catalog';
import { searchIndex } from '@/lib/searchIndex';
import { getCdnImageUrl } from '@/lib/cdnImage';
import { getJwtSecret, isAdminAuthorized } from '@/lib/securityUtils';
import { shopPartnerStore } from '@/lib/shopPartnerStore';
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from '@/lib/rateLimit';
import { paginateSlice } from '@/lib/validation';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const rl = await checkRateLimit({
      prefix: 'products-read',
      identifier: getClientIp(req),
      maxRequests: 120,
      windowSeconds: 60,
    });
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl.retryAfterSeconds);
    }

    const { searchParams } = new URL(req.url);
    const category = searchParams.get('category');
    const search = searchParams.get('search');
    const fulfilmentType = searchParams.get('fulfilmentType');
    const isSHG = searchParams.get('isSHG');
    const sort = searchParams.get('sort'); // 'savings_desc', 'price_asc', 'price_desc'
    const minPrice = searchParams.get('minPrice');
    const maxPrice = searchParams.get('maxPrice');

    await syncCatalogFromRedis();
    const catalog = getCatalogProducts();

    // High-speed Inverted Index Search & Filter
    searchIndex.initialize(catalog);
    const { items: indexedItems } = searchIndex.search({
      query: search || undefined,
      category: category || undefined,
      minPrice: minPrice ? Number(minPrice) : undefined,
      maxPrice: maxPrice ? Number(maxPrice) : undefined,
      shgOnly: isSHG === 'true',
      sortBy: (sort as any) || undefined,
    });

    let filtered = indexedItems;

    if (fulfilmentType && fulfilmentType !== 'ALL') {
      filtered = filtered.filter(
        (p) => p.fulfilmentType === fulfilmentType
      );
    }

    // Server-side pagination (default 50, max 100 per request)
    const { items: paginated, pagination } = paginateSlice(filtered, searchParams, 50, 100);
    const totalCount = pagination.total;
    const { page, limit, totalPages } = pagination;

    // Resolve images through CDN delivery pipeline
    const productsWithCdn = paginated.map((p) => {
      const img = getCdnImageUrl((p as any).imageUrl || p.image, { width: 400, quality: 80, format: 'webp' });
      return {
        ...p,
        image: img,
        imageUrl: img,
      };
    });

    return NextResponse.json(
      {
        success: true,
        totalCount,
        page,
        limit,
        totalPages,
        pagination,
        categories: [
          'All',
          'Groceries',
          'Fruits & Vegetables',
          'Dairy & Bakery',
          'FMCG',
          'Consumables',
          'Stationery',
          'Bullion',
          'SHG Specials',
          'Spices',
          'Home & Kitchen',
          'Electronics',
          'Clothing',
        ],
        fulfilmentOptions: ['ALL', 'QUICK_COMMERCE', 'STANDARD_MARKETPLACE'],
        products: productsWithCdn,
      },
      {
        headers: {
          'Cache-Control': 'public, max-age=5, stale-while-revalidate=30',
        },
      }
    );
  } catch (error: any) {
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to fetch catalog' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  try {
    const cookieHeader = req.headers.get('cookie') || '';
    const authHeader = req.headers.get('authorization') || '';
    const isAdmin = isAdminAuthorized(req);
    let isAuthorized = isAdmin;
    let partnerShopId: string | null = null;
    let partnerEmail: string | null = null;

    if (!isAuthorized) {
      const partnerMatch = cookieHeader.match(/mbm_partner_session=([^;]+)/);
      const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
      const tokenToVerify = partnerMatch?.[1] || bearerToken;
      if (tokenToVerify) {
        try {
          const decoded: any = jwt.verify(tokenToVerify, getJwtSecret(), { algorithms: ['HS256'] });
          if (decoded?.shopId || decoded?.role === 'SHOP_PARTNER') {
            isAuthorized = true;
            partnerShopId = decoded.shopId || null;
            partnerEmail = decoded.email || null;
          }
        } catch {}
      }
    }

    if (!isAuthorized) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized. Valid Shop Partner or Admin session required.' },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(req.url);
    let productId = searchParams.get('id') || '';
    if (!productId) {
      try {
        const body = await req.json();
        productId = String(body?.productId || body?.id || '').trim();
      } catch {}
    }

    if (!productId) {
      return NextResponse.json(
        { success: false, message: 'Product id is required.' },
        { status: 400 }
      );
    }

    await syncCatalogFromRedis(true);
    const catalog = getCatalogProducts();
    const target = catalog.find(
      (p) => p.id === productId || (p.sku && p.sku === productId)
    );

    if (!target) {
      return NextResponse.json(
        { success: false, message: 'Product not found.' },
        { status: 404 }
      );
    }

    if (!isAdmin && partnerShopId) {
      const allowedShopIds = new Set<string>([partnerShopId.toLowerCase()]);
      if (partnerEmail) {
        await shopPartnerStore.syncAccountsFromRedis().catch(() => {});
        for (const acc of shopPartnerStore.accounts) {
          if (acc.email?.toLowerCase() === partnerEmail.toLowerCase()) {
            allowedShopIds.add(acc.shopId.toLowerCase());
          }
        }
      }
      const producer = String(target.producerName || '').toLowerCase();
      const ownsProduct = Array.from(allowedShopIds).some((sid) => producer.includes(`[${sid}]`));
      if (!ownsProduct) {
        return NextResponse.json(
          { success: false, message: 'Forbidden: You can only remove products uploaded by your own store.' },
          { status: 403 }
        );
      }
    }

    await removeCatalogProduct(target.id);
    return NextResponse.json({ success: true, removedId: target.id });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to remove product.' },
      { status: 500 }
    );
  }
}
