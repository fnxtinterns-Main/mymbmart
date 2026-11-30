import { NextResponse } from 'next/server';
import { shopPartnerStore } from '@/lib/shopPartnerStore';
import { geocodeAddress } from '@/lib/geoUtils';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    await shopPartnerStore.syncAccountsFromRedis().catch(() => []);
    const account = shopPartnerStore.accounts.find(
      (a) => a.shopId === id && a.status === 'ACTIVE'
    );

    if (!account) {
      return NextResponse.json({ success: false, message: 'Store not found' }, { status: 404 });
    }

    let dbStore: { latitude: number; longitude: number; address: string; city: string } | null = null;
    try {
      dbStore = await prisma.store.findFirst({
        where: { OR: [{ id }, { storeCode: id }] },
        select: { latitude: true, longitude: true, address: true, city: true },
      });
    } catch {}

    const pincode = account.pincode || '834001';
    const coords =
      dbStore && dbStore.latitude && dbStore.longitude
        ? { latitude: dbStore.latitude, longitude: dbStore.longitude }
        : await geocodeAddress(`${account.address}, ${pincode}, India`, pincode);

    return NextResponse.json({
      success: true,
      store: {
        shopId: account.shopId,
        shopName: account.shopName,
        address: dbStore?.address || account.address,
        city: dbStore?.city || 'Ranchi',
        pincode,
        latitude: coords.latitude,
        longitude: coords.longitude,
        phone: account.phone || null,
        openingHours: (account as any).openingHours || '08:00 AM – 10:00 PM',
        businessType: account.businessType,
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to fetch store' },
      { status: 500 }
    );
  }
}
