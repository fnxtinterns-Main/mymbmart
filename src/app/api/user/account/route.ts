import { NextResponse } from 'next/server';
import { getAuthenticatedCustomer } from '@/lib/securityUtils';
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';

export async function DELETE(req: Request) {
  try {
    const authUser = getAuthenticatedCustomer(req);
    if (!authUser) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized. Valid customer session required.' },
        { status: 401 }
      );
    }

    const rl = await checkRateLimit({
      prefix: 'user-delete',
      identifier: `${authUser.userId || authUser.email || authUser.phone || getClientIp(req)}`,
      maxRequests: 5,
      windowSeconds: 600,
    });
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl.retryAfterSeconds);
    }

    let anonymizedUserId: string | null = null;
    let deletedUnusedAddresses = 0;
    let anonymizedOrderAddresses = 0;

    if (process.env.DATABASE_URL) {
      const { prisma } = await import('@/lib/prisma');
      const orFilters = [
        ...(authUser.userId ? [{ id: authUser.userId }] : []),
        ...(authUser.memberId ? [{ memberId: authUser.memberId }] : []),
        ...(authUser.phone ? [{ phone: authUser.phone }] : []),
        ...(authUser.email ? [{ email: authUser.email }] : []),
      ];

      if (orFilters.length > 0) {
        await prisma.$transaction(async (tx) => {
          const dbUser = await tx.user.findFirst({ where: { OR: orFilters } });
          if (!dbUser) return;

          anonymizedUserId = dbUser.id;

          const deleted = await tx.address.deleteMany({
            where: { userId: dbUser.id, orders: { none: {} } },
          });
          deletedUnusedAddresses = deleted.count;

          const redacted = await tx.address.updateMany({
            where: { userId: dbUser.id, orders: { some: {} } },
            data: {
              fullAddress: '[Redacted after account deletion]',
              landmark: null,
              isDefault: false,
            },
          });
          anonymizedOrderAddresses = redacted.count;

          await tx.user.update({
            where: { id: dbUser.id },
            data: {
              name: 'Deleted User',
              phone: `DEL-${dbUser.id.slice(0, 12)}`,
              email: null,
              passwordHash: null,
              isActive: false,
            },
          });
        });
      }
    }

    const response = NextResponse.json({
      success: true,
      message: 'Your account personal data has been deleted/anonymized and your session has been closed.',
      anonymizedUserId,
      deletedUnusedAddresses,
      anonymizedOrderAddresses,
    });

    const isSecureCookie = process.env.NODE_ENV === 'production' && process.env.E2E_TEST_MODE !== 'true';
    response.cookies.set('mbm_session', '', {
      httpOnly: true,
      secure: isSecureCookie,
      sameSite: 'lax',
      maxAge: 0,
      path: '/',
    });
    response.cookies.set('mbm_user_data', '', {
      httpOnly: false,
      secure: isSecureCookie,
      sameSite: 'lax',
      maxAge: 0,
      path: '/',
    });

    return response;
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to delete account' },
      { status: 500 }
    );
  }
}
