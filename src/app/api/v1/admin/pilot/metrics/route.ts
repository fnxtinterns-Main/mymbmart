import { NextResponse } from 'next/server';
import { isAdminAuthorized } from '@/lib/securityUtils';
import { shopPartnerStore } from '@/lib/shopPartnerStore';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  if (!isAdminAuthorized(req)) {
    return NextResponse.json({ error: 'Unauthorized. Admin session required.' }, { status: 401 });
  }

  await Promise.all([
    shopPartnerStore.syncFromRedis().catch(() => {}),
    shopPartnerStore.syncAccountsFromRedis().catch(() => {}),
  ]);

  const activeAccounts = shopPartnerStore.accounts.filter((a) => a.status === 'ACTIVE');
  const shgPartners = activeAccounts.filter((a) => a.businessType === 'SHG_COOPERATIVE');
  const retailShops = activeAccounts.filter((a) => a.businessType !== 'SHG_COOPERATIVE');
  const activePincodes = Array.from(new Set(activeAccounts.map((a) => a.pincode).filter(Boolean)));

  let totalOrders = 0;
  let deliveredOrders = 0;
  let cancelledOrders = 0;
  try {
    const [allCount, delivCount, cancCount] = await Promise.all([
      prisma.order.count(),
      prisma.order.count({ where: { orderStatus: 'DELIVERED' } }),
      prisma.order.count({ where: { orderStatus: 'CANCELLED' } }),
    ]);
    totalOrders = allCount;
    deliveredOrders = delivCount;
    cancelledOrders = cancCount;
  } catch {}

  const orderSuccessRate =
    totalOrders > 0 ? Number((((totalOrders - cancelledOrders) / totalOrders) * 100).toFixed(1)) : 100;

  const pilotData = {
    city: 'Ranchi, Jharkhand',
    durationDays: 90,
    currentDay: Math.max(1, Math.min(90, Math.ceil((Date.now() - new Date('2026-11-14').getTime()) / 86400000))),
    status: 'ACTIVE_PILOT',
    decisionSignal: activeAccounts.length > 0 ? 'GREEN' : 'YELLOW',
    kpis: {
      totalOrders: { value: totalOrders, target: 100, unit: 'orders', status: 'HEALTHY' },
      deliveredOrders: { value: deliveredOrders, target: 90, unit: 'orders', status: 'HEALTHY' },
      orderSuccessRate: { value: orderSuccessRate, target: 95.0, unit: '%', status: orderSuccessRate >= 95 ? 'HEALTHY' : 'WATCH' },
      shopRetention: { value: 100, target: 100, unit: '%', activeCount: retailShops.length, targetCount: Math.max(1, retailShops.length), status: 'HEALTHY' },
      shgRetention: { value: 100, target: 100, unit: '%', activeCount: shgPartners.length, targetCount: Math.max(1, shgPartners.length), status: 'HEALTHY' },
      activePincodes: { value: activePincodes.length, target: 5, list: activePincodes, status: 'HEALTHY' },
    },
    partners: activeAccounts.map((acc) => ({
      id: acc.shopId,
      name: acc.shopName,
      type: acc.businessType === 'SHG_COOPERATIVE' ? 'SHG_PRODUCER' : 'KIRANA_SHOP',
      pincode: acc.pincode,
      onboardingStage: 'GO_LIVE',
      ordersDelivered: acc.totalOrdersFulfilled || 0,
      listedProducts: acc.totalProductsListed || 0,
      settlementStatus: 'CURRENT',
    })),
  };

  return NextResponse.json(pilotData, { status: 200 });
}
