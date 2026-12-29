import { NextResponse } from 'next/server';
import { getAllowedCorsHeaders } from '@/lib/securityUtils';

export const dynamic = 'force-dynamic';

export async function OPTIONS(req: Request) {
  return new NextResponse(null, { status: 204, headers: getAllowedCorsHeaders(req, 'POST, OPTIONS') });
}

export async function POST(req: Request) {
  const corsHeaders = getAllowedCorsHeaders(req, 'POST, OPTIONS');
  const response = NextResponse.json({ success: true, message: 'Signed out' }, { headers: corsHeaders });

  const isSecureCookie = process.env.NODE_ENV === 'production' && process.env.E2E_TEST_MODE !== 'true';
  const host = (req.headers.get('host') || '').split(':')[0].toLowerCase();
  const cookieDomain = host === 'mymbmart.com' || host.endsWith('.mymbmart.com') ? '.mymbmart.com' : undefined;

  response.cookies.set('mbm_admin_token', '', {
    path: '/',
    ...(cookieDomain ? { domain: cookieDomain } : {}),
    httpOnly: true,
    secure: isSecureCookie,
    sameSite: 'lax',
    maxAge: 0,
  });

  response.cookies.set('mbm_admin_authenticated', '', {
    path: '/',
    ...(cookieDomain ? { domain: cookieDomain } : {}),
    httpOnly: false,
    secure: isSecureCookie,
    sameSite: 'lax',
    maxAge: 0,
  });

  return response;
}
