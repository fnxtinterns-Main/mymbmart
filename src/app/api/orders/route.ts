import { NextResponse } from 'next/server';
import { syncOrdersFromRedis } from '@/lib/ordersStore';
import { getAllowedCorsHeaders, isAdminAuthorized, getAuthenticatedCustomer } from '@/lib/securityUtils';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const corsHeaders = getAllowedCorsHeaders(req, 'GET, OPTIONS');
  try {
    const isAdmin = isAdminAuthorized(req);
    const authUser = getAuthenticatedCustomer(req);
    const sessionUserId = authUser?.userId || authUser?.memberId || null;
    const sessionPhone = authUser?.phone || null;

    if (!isAdmin && !sessionUserId) {
      return NextResponse.json(
        { error: 'Unauthorized. Admin credentials or active session required.' },
        { status: 401, headers: corsHeaders }
      );
    }

    let orders: any[] = [];
    let dbSuccess = false;

    try {
      const { prisma } = await import('@/lib/prisma');
      const dbOrders = await prisma.order.findMany({
        where: isAdmin ? {} : { userId: sessionUserId! },
        take: 50,
        orderBy: { createdAt: 'desc' },
        include: { deliveryAddress: true },
      });
      orders = dbOrders.map((dbo) => ({
        id: dbo.id,
        orderNumber: dbo.orderNumber,
        userId: dbo.userId,
        deliveryAddress: dbo.deliveryAddress?.fullAddress || 'Ranchi Central',
        pincode: dbo.deliveryAddress?.pincode || '834001',
        fulfilmentType: 'HOME_DELIVERY',
        status: dbo.orderStatus,
        deliveryOtp: dbo.deliveryOtp || null,
        paymentMethod: dbo.paymentMethod,
        paymentStatus: dbo.paymentStatus,
        totalMRP: dbo.totalMRP,
        totalPayable: dbo.finalPayable,
        shoppingSavings: (dbo.totalMRP - dbo.totalBachatPrice) || 0,
        creditDeduction: dbo.creditsApplied || 0,
        cashbackEarnable: 0,
        cashbackCredited: false,
        items: [],
        splitShipments: [],
        createdAt: dbo.createdAt instanceof Date ? dbo.createdAt.toISOString() : dbo.createdAt,
        timeline: [
          { step: 'Order Placed', time: 'Just now', completed: true },
        ],
      }));
      dbSuccess = true;
    } catch {}

    if (!dbSuccess) {
      orders = await syncOrdersFromRedis();
      if (!isAdmin && sessionUserId) {
        orders = orders.filter(
          (o) => o.userId === sessionUserId || (sessionPhone && o.userPhone === sessionPhone)
        );
      }
    }

    return NextResponse.json(
      {
        success: true,
        count: orders.length,
        orders,
      },
      { headers: corsHeaders }
    );
  } catch (error: any) {
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to fetch orders' },
      { status: 500 }
    );
  }
}
