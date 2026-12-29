import { NextResponse } from 'next/server';
import { getAuthenticatedCustomer } from '@/lib/securityUtils';
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const authUser = getAuthenticatedCustomer(req);
    if (!authUser) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized. Please sign in to export your data.' },
        { status: 401 }
      );
    }

    const rl = await checkRateLimit({
      prefix: 'user-export',
      identifier: `${authUser.userId || authUser.email || authUser.phone || getClientIp(req)}`,
      maxRequests: 10,
      windowSeconds: 300,
    });
    if (!rl.allowed) {
      return rateLimitExceededResponse(rl.retryAfterSeconds);
    }

    let dbUser: any = null;
    if (process.env.DATABASE_URL) {
      const { prisma } = await import('@/lib/prisma');
      const orFilters = [
        ...(authUser.userId ? [{ id: authUser.userId }] : []),
        ...(authUser.memberId ? [{ memberId: authUser.memberId }] : []),
        ...(authUser.phone ? [{ phone: authUser.phone }] : []),
        ...(authUser.email ? [{ email: authUser.email }] : []),
      ];

      if (orFilters.length > 0) {
        dbUser = await prisma.user.findFirst({
          where: { OR: orFilters },
          select: {
            id: true,
            memberId: true,
            name: true,
            phone: true,
            email: true,
            role: true,
            referralCode: true,
            level: true,
            isActive: true,
            createdAt: true,
            updatedAt: true,
            addresses: {
              select: {
                id: true,
                type: true,
                fullAddress: true,
                landmark: true,
                city: true,
                state: true,
                pincode: true,
                isDefault: true,
                createdAt: true,
              },
            },
            rewardAccount: {
              select: {
                balance: true,
                totalSavings: true,
                totalCashbackEarned: true,
                totalReferralEarned: true,
                lifetimeEarned: true,
                entries: {
                  orderBy: { createdAt: 'desc' },
                  take: 200,
                  select: {
                    transactionRef: true,
                    orderId: true,
                    entryType: true,
                    status: true,
                    amount: true,
                    runningBalance: true,
                    title: true,
                    description: true,
                    createdAt: true,
                  },
                },
              },
            },
            orders: {
              orderBy: { createdAt: 'desc' },
              take: 200,
              select: {
                id: true,
                orderNumber: true,
                totalMRP: true,
                totalBachatPrice: true,
                savingsEarned: true,
                deliveryFee: true,
                creditsApplied: true,
                finalPayable: true,
                paymentStatus: true,
                paymentMethod: true,
                orderStatus: true,
                createdAt: true,
                deliveryAddress: {
                  select: {
                    fullAddress: true,
                    pincode: true,
                    city: true,
                    state: true,
                  },
                },
                items: {
                  select: {
                    quantity: true,
                    unitMRP: true,
                    unitBachatPrice: true,
                    cashbackEarned: true,
                    product: { select: { name: true, unit: true } },
                  },
                },
              },
            },
          },
        });
      }
    }

    const exportPayload = {
      exportedAt: new Date().toISOString(),
      service: 'MegaBachatMart (mymbmart.com)',
      session: {
        userId: authUser.userId || null,
        memberId: authUser.memberId || null,
        email: authUser.email || null,
        phone: authUser.phone || null,
        role: authUser.role || 'CUSTOMER',
      },
      profile: dbUser || null,
    };

    return new NextResponse(JSON.stringify(exportPayload, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': 'attachment; filename="mymbmart-data-export.json"',
        'Cache-Control': 'no-store',
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to export user data' },
      { status: 500 }
    );
  }
}
