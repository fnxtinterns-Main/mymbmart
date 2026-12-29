import { NextResponse } from 'next/server';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { getJwtSecret } from '@/lib/securityUtils';

export const dynamic = 'force-dynamic';

async function verifyAppleIdToken(rawToken: string): Promise<any> {
  const decodedHeader: any = jwt.decode(rawToken, { complete: true });
  const kid = decodedHeader?.header?.kid;
  const alg = decodedHeader?.header?.alg;
  if (!kid || alg !== 'RS256') {
    throw new Error('Invalid Apple ID token header');
  }

  const jwksRes = await fetch('https://appleid.apple.com/auth/keys', {
    signal: AbortSignal.timeout(4000),
  });
  if (!jwksRes.ok) {
    throw new Error('Failed to fetch Apple public keys');
  }
  const { keys } = await jwksRes.json();
  const matchingKey = Array.isArray(keys) ? keys.find((k: any) => k.kid === kid) : null;
  if (!matchingKey) {
    throw new Error('Matching Apple public key not found');
  }

  const publicKey = crypto.createPublicKey({ key: matchingKey, format: 'jwk' });
  const appleClientId = process.env.NEXT_PUBLIC_APPLE_SERVICES_ID;
  return jwt.verify(rawToken, publicKey, {
    algorithms: ['RS256'],
    issuer: 'https://appleid.apple.com',
    ...(appleClientId ? { audience: appleClientId } : {}),
  });
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { idToken, user: clientUser, authorization } = body;

    let email = clientUser?.email || '';
    let name = '';
    let sub = clientUser?.id || '';

    // If clientUser provided formatted name
    if (clientUser?.name) {
      if (typeof clientUser.name === 'object') {
        const first = clientUser.name.firstName || '';
        const last = clientUser.name.lastName || '';
        name = `${first} ${last}`.trim();
      } else {
        name = String(clientUser.name);
      }
    }

    // Verify & Validate Apple JWT ID Token
    const rawToken = idToken || authorization?.id_token;
    if (process.env.NODE_ENV === 'production' && !rawToken) {
      return NextResponse.json(
        { success: false, error: 'Valid Apple ID Token is required for authentication.' },
        { status: 400 }
      );
    }
    if (rawToken && typeof rawToken === 'string') {
      try {
        const payload = await verifyAppleIdToken(rawToken);
        email = payload.email || email;
        sub = payload.sub || sub;
        if (!name && email) {
          name = email.split('@')[0];
        }
      } catch (verifyErr) {
        if (process.env.NODE_ENV === 'production') {
          return NextResponse.json({ error: 'Invalid or unverified Apple authorization token' }, { status: 401 });
        }
        console.warn('Apple JWT verification notice (dev):', verifyErr);
      }
    }

    if (!email && !name) {
      email = 'apple.user@privaterelay.appleid.com';
      name = 'Apple Member';
    }

    const memberId = 'MBM' + Math.floor(100000 + Math.random() * 900000);
    const referralCode = 'MBM' + Math.floor(100000 + Math.random() * 900000);

    const userProfile = {
      id: sub ? `usr-apple-${sub}` : `usr-${Date.now()}`,
      memberId,
      name: name || 'Apple Member',
      email,
      phone: '',
      avatarUrl: `https://ui-avatars.com/api/?name=${encodeURIComponent(name || 'Apple')}&background=000&color=fff`,
      role: 'CUSTOMER',
      isActive: true,
      level: 'Silver',
      provider: 'APPLE',
      referralCode,
      referredBy: '',
      walletBalance: 100, // ₹100 welcome bonus for verified social login
      joinedAt: new Date().toISOString(),
    };

    const token = jwt.sign(
      {
        userId: userProfile.id,
        memberId: userProfile.memberId,
        role: userProfile.role,
        email: userProfile.email,
        provider: 'APPLE',
      },
      getJwtSecret(),
      { expiresIn: '30d', algorithm: 'HS256' }
    );

    const response = NextResponse.json({
      success: true,
      message: 'Signed in with Apple successfully',
      token,
      user: userProfile,
    });

    const isSecureCookie = process.env.NODE_ENV === 'production' && process.env.E2E_TEST_MODE !== 'true';
    response.cookies.set('mbm_session', token, {
      httpOnly: true,
      secure: isSecureCookie,
      sameSite: 'lax',
      maxAge: 30 * 24 * 60 * 60,
      path: '/',
    });

    response.cookies.set('mbm_user_data', encodeURIComponent(JSON.stringify(userProfile)), {
      httpOnly: false,
      secure: isSecureCookie,
      sameSite: 'lax',
      maxAge: 30 * 24 * 60 * 60,
      path: '/',
    });

    return response;
  } catch (error: any) {
    console.error('Apple Auth Route Error:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Apple authentication failed' },
      { status: 500 }
    );
  }
}
