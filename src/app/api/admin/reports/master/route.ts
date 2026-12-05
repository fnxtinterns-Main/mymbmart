import { NextResponse } from 'next/server';
import { generateMasterPlatformReportCsv } from '@/lib/reportGenerator';
import { isAdminAuthorized } from '@/lib/securityUtils';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    if (!isAdminAuthorized(req)) {
      return NextResponse.json(
        { error: 'Unauthorized. Admin credentials or active session required.' },
        { status: 401 }
      );
    }

    let partners: any[] = [];

    try {
      const { prisma } = await import('@/lib/prisma');
      const [stores, sellers, orders, partnerLocations] = await Promise.all([
        prisma.store.findMany({
          include: {
            subOrders: true,
          },
        }),
        prisma.sellerProfile.findMany({
          include: {
            user: true,
          },
        }),
        prisma.order.findMany({
          include: {
            subOrders: true,
          },
        }),
        prisma.partnerLocation.findMany().catch(() => []),
      ]);
      const locPinByShopId = new Map(partnerLocations.map((l) => [l.shopId, l.pincode]));

      // If stores exist in DB, map them with real order metrics
      if (stores.length > 0 || sellers.length > 0) {
        for (const s of stores) {
          // Distinct orders fulfilled by this specific store
          const storeOrders = orders.filter((o) =>
            o.subOrders?.some((so) => so.storeId === s.id)
          );
          const totalOrders = storeOrders.length;
          const storeGmv = storeOrders
            .filter((o) => (o.orderStatus as string) !== 'CANCELLED' && (o.orderStatus as string) !== 'REFUNDED')
            .reduce((acc, o) => acc + (o.finalPayable || 0), 0);
          const storeRefunds = storeOrders
            .filter((o) => (o.orderStatus as string) === 'REFUNDED')
            .reduce((acc, o) => acc + (o.finalPayable || 0), 0);

          partners.push({
            shopId: s.storeCode,
            shopName: s.name,
            ownerName: 'Store Manager',
            phone: '',
            pincode: locPinByShopId.get(s.storeCode) || locPinByShopId.get(s.id) || '834001',
            businessType: 'DARK_STORE',
            totalOrders,
            gmv: storeGmv,
            refunds: storeRefunds,
            creditLimit: 0,
            creditDrawn: 0,
            status: s.status,
          });
        }

        for (const sp of sellers) {
          partners.push({
            shopId: sp.id,
            shopName: sp.businessName,
            ownerName: sp.user?.name || 'Seller',
            phone: sp.user?.phone || '',
            pincode: locPinByShopId.get(sp.id) || '834001',
            businessType: sp.isSHG ? 'SHG_COOPERATIVE' : 'MARKETPLACE_SELLER',
            totalOrders: 0,
            gmv: 0,
            refunds: 0,
            creditLimit: 0,
            creditDrawn: 0,
            status: sp.isVerified ? 'ACTIVE' : 'PENDING_VERIFICATION',
          });
        }
      }
    } catch (dbErr) {
      console.warn('DB query in master report failed, falling back to empty live audit:', dbErr);
    }

    const csvContent = generateMasterPlatformReportCsv(partners);
    const filename = `MBM_Master_Platform_Consolidated_Report_${new Date().toISOString().slice(0, 10)}.csv`;

    return new Response(csvContent, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || 'Failed to generate master platform report.' },
      { status: 500 }
    );
  }
}
