import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { getJwtSecret } from '@/lib/securityUtils';
import { redisCommand, redisDel, isRedisConfigured } from '@/lib/redis';

export const dynamic = 'force-dynamic';

let isDotenvAttempted = false;
const globalForAdminRateLimit = globalThis as typeof globalThis & {
  __mbmAdminLoginFails?: Map<string, { count: number; resetAt: number }>;
};
const localAdminFails =
  globalForAdminRateLimit.__mbmAdminLoginFails ||
  (globalForAdminRateLimit.__mbmAdminLoginFails = new Map());

export async function POST(req: Request) {
  try {
    // Attempt to load .env at most once per process if missing from environment
    if (!isDotenvAttempted && (!process.env.ADMIN_PIN || !process.env.ADMIN_EMAIL || !process.env.JWT_SECRET)) {
      isDotenvAttempted = true;
      try {
        const dotenv = await import('dotenv');
        dotenv.config();
        const path = await import('path');
        dotenv.config({ path: path.resolve(process.cwd(), '.env') });
        dotenv.config({ path: path.resolve(process.cwd(), '.env.production') });
      } catch {}
    }

    const { email, passcode } = await req.json();
    const cleanEmail = (email || '').toString().trim().toLowerCase();
    const cleanPass = (passcode || '').toString().trim();
    const clientIp = (req.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim();
    const limitId = `${clientIp}:${cleanEmail || 'anon'}`;
    const redisKey = `rate-limit:admin-login:${limitId}`;

    const memEntry = localAdminFails.get(limitId);
    if (memEntry && memEntry.resetAt > Date.now() && memEntry.count >= 5) {
      return NextResponse.json(
        { success: false, error: 'Too many failed admin login attempts. Please wait 15 minutes.' },
        { status: 429 }
      );
    }
    if (isRedisConfigured()) {
      const attempts = await redisCommand('get', redisKey).catch(() => null);
      if (attempts && Number(attempts) >= 5) {
        return NextResponse.json(
          { success: false, error: 'Too many failed admin login attempts. Please wait 15 minutes.' },
          { status: 429 }
        );
      }
    }

    const envAdminEmail = (process.env.ADMIN_EMAIL || '').toLowerCase().trim();
    const envAdminPin = (process.env.ADMIN_PIN || '').trim();
    const JWT_SECRET = getJwtSecret();

    if (!envAdminPin || !envAdminEmail) {
      return NextResponse.json(
        { success: false, error: 'Server authentication misconfigured: ADMIN_EMAIL and ADMIN_PIN are required.' },
        { status: 500 }
      );
    }

    const matchEmail = cleanEmail === envAdminEmail;
    const matchPass = cleanPass.length === envAdminPin.length && crypto.timingSafeEqual(Buffer.from(cleanPass), Buffer.from(envAdminPin));
    const isAuthorized = matchEmail && matchPass;

    if (!isAuthorized) {
      const prev = localAdminFails.get(limitId);
      const nextCount = prev && prev.resetAt > Date.now() ? prev.count + 1 : 1;
      localAdminFails.set(limitId, { count: nextCount, resetAt: Date.now() + 900_000 });
      if (isRedisConfigured()) {
        const count = await redisCommand('incr', redisKey).catch(() => null);
        if (count === 1) await redisCommand('expire', redisKey, 900).catch(() => {});
      }
      return NextResponse.json(
        { success: false, error: 'Invalid Administrator Email or Security Passcode. Access denied.' },
        { status: 401 }
      );
    }

    localAdminFails.delete(limitId);
    if (isRedisConfigured()) await redisDel(redisKey).catch(() => {});

    const { default: jwt } = await import('jsonwebtoken');
    const adminToken = jwt.sign(
      { role: 'ADMIN', email: cleanEmail },
      JWT_SECRET,
      { expiresIn: '24h', algorithm: 'HS256' }
    );

    const response = NextResponse.json({
      success: true,
      role: 'Super Admin',
      name: 'Super Admin',
      token: adminToken,
    });

    // Set signed cryptographic admin token in HTTP-only cookie
    const isSecureCookie = process.env.NODE_ENV === 'production' && process.env.E2E_TEST_MODE !== 'true';
    const host = (req.headers.get('host') || '').split(':')[0].toLowerCase();
    const cookieDomain = host === 'mymbmart.com' || host.endsWith('.mymbmart.com') ? '.mymbmart.com' : undefined;
    response.cookies.set('mbm_admin_token', adminToken, {
      path: '/',
      ...(cookieDomain ? { domain: cookieDomain } : {}),
      httpOnly: true,
      secure: isSecureCookie,
      sameSite: 'lax',
      maxAge: 86400,
    });

    // Also set frontend status flag for UI compatibility
    response.cookies.set('mbm_admin_authenticated', 'true', {
      path: '/',
      ...(cookieDomain ? { domain: cookieDomain } : {}),
      httpOnly: false,
      secure: isSecureCookie,
      sameSite: 'lax',
      maxAge: 86400,
    });

    return response;
  } catch {
    return NextResponse.json(
      { success: false, error: 'Authentication service encountered an error' },
      { status: 500 }
    );
  }
}
