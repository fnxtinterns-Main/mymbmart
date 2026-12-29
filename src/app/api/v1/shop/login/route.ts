import '@/lib/envConfig';
import { NextResponse } from 'next/server';
import jwt from 'jsonwebtoken';
import { shopPartnerStore } from '@/lib/shopPartnerStore';
import { getJwtSecret } from '@/lib/securityUtils';
import { checkRateLimit, getClientIp, isRateLimited, rateLimitExceededResponse, resetRateLimit } from '@/lib/rateLimit';
import { prisma } from '@/lib/prisma';
import { geocodeAddress } from '@/lib/geoUtils';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { identifier, password } = body;

    if (!identifier || !password) {
      return NextResponse.json(
        { success: false, message: 'Store ID / Phone and password are required.' },
        { status: 400 }
      );
    }

    const cleanId = String(identifier).trim().toLowerCase();
    const limitId = `${getClientIp(req)}:${cleanId}`;

    // Rate Limiting: Max 10 failed attempts per 10 minutes (Redis + in-memory fallback)
    const lockState = await isRateLimited({
      prefix: 'partner-login',
      identifier: limitId,
      maxRequests: 10,
      windowSeconds: 600,
    });
    if (!lockState.allowed) {
      return rateLimitExceededResponse(
        lockState.retryAfterSeconds,
        'Too many failed login attempts. Please wait 10 minutes before retrying.'
      );
    }

    // Synchronize cross-process accounts and approved applications from Upstash Redis
    await Promise.all([
      shopPartnerStore.syncAccountsFromRedis().catch(() => {}),
      shopPartnerStore.syncFromRedis().catch(() => {}),
    ]);

    const account = shopPartnerStore.authenticateShop(identifier, password);
    if (!account) {
      await checkRateLimit({
        prefix: 'partner-login',
        identifier: limitId,
        maxRequests: 10,
        windowSeconds: 600,
      });

      return NextResponse.json(
        { success: false, message: 'Invalid credentials. Please verify your Store ID and password.' },
        { status: 401 }
      );
    }

    // Clear failed attempts on successful login
    await resetRateLimit('partner-login', limitId);

    if (account.status !== 'ACTIVE') {
      return NextResponse.json(
        { success: false, message: 'Your merchant account is suspended. Please contact Ranchi Central HQ.' },
        { status: 403 }
      );
    }

    // Ensure PartnerLocation is seeded from the store's registered address/pincode if not yet recorded
    let resolvedLat: number | undefined;
    let resolvedLng: number | undefined;
    try {
      const existingLoc = await prisma.partnerLocation.findUnique({ where: { shopId: account.shopId } });
      if (existingLoc) {
        resolvedLat = existingLoc.latitude;
        resolvedLng = existingLoc.longitude;
      } else {
        const regCoords = await geocodeAddress(`${account.address}, ${account.pincode}, India`, account.pincode);
        resolvedLat = regCoords.latitude;
        resolvedLng = regCoords.longitude;
        await prisma.partnerLocation.create({
          data: {
            shopId: account.shopId,
            shopName: account.shopName,
            address: account.address,
            pincode: account.pincode,
            latitude: resolvedLat,
            longitude: resolvedLng,
          },
        });
      }
    } catch {}

    // Sign session token for partner portal requests
    const token = jwt.sign(
      {
        shopId: account.shopId,
        shopName: account.shopName,
        phone: account.phone,
        role: 'SHOP_PARTNER',
      },
      getJwtSecret(),
      { expiresIn: '30d', algorithm: 'HS256' }
    );

    const response = NextResponse.json({
      success: true,
      message: `Welcome back, ${account.shopName}!`,
      token,
      account: {
        shopId: account.shopId,
        shopName: account.shopName,
        ownerName: account.ownerName,
        email: account.email,
        phone: account.phone,
        pincode: account.pincode,
        address: account.address,
        latitude: resolvedLat,
        longitude: resolvedLng,
        businessType: account.businessType,
        joinedAt: account.joinedAt,
        totalProductsListed: account.totalProductsListed,
        totalStockUnits: account.totalStockUnits,
        totalOrdersFulfilled: account.totalOrdersFulfilled,
        rating: account.rating,
      },
    });

    const isSecureCookie = process.env.NODE_ENV === 'production' && process.env.E2E_TEST_MODE !== 'true';
    response.cookies.set('mbm_partner_session', token, {
      httpOnly: true,
      secure: isSecureCookie,
      sameSite: 'lax',
      maxAge: 30 * 24 * 60 * 60,
      path: '/',
    });

    return response;
  } catch (error: any) {
    return NextResponse.json(
      { success: false, message: error.message || 'Login failed.' },
      { status: 500 }
    );
  }
}
