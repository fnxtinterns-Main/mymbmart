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
    await Promise.all([
      shopPartnerStore.syncAccountsFromRedis(true).catch(() => []),
      shopPartnerStore.syncFromRedis(true).catch(() => []),
    ]);
    const account = shopPartnerStore.accounts.find(
      (a) => a.shopId === id && a.status === 'ACTIVE'
    );

    if (!account) {
      const seller = await prisma.sellerProfile
        .findFirst({ where: { id, isVerified: true }, include: { user: true } })
        .catch(() => null);

      if (seller) {
        const pincode = '834001';
        const coords = await geocodeAddress(`${seller.city}, ${seller.state}, ${pincode}, India`, pincode);
        return NextResponse.json({
          success: true,
          store: {
            shopId: seller.id,
            shopName: seller.businessName,
            address: `${seller.city}, ${seller.state}`,
            city: seller.city,
            pincode,
            latitude: coords.latitude,
            longitude: coords.longitude,
            phone: seller.user?.phone || null,
            openingHours: '08:00 AM – 10:00 PM',
            businessType: seller.isSHG ? 'SHG_COOPERATIVE' : 'KIRANA_GENERAL',
          },
        });
      }

      const storeRow = await prisma.store
        .findFirst({ where: { OR: [{ id }, { storeCode: id }] } })
        .catch(() => null);

      if (!storeRow) {
        return NextResponse.json({ success: false, message: 'Store not found' }, { status: 404 });
      }

      return NextResponse.json({
        success: true,
        store: {
          shopId: storeRow.storeCode || storeRow.id,
          shopName: storeRow.name,
          address: storeRow.address,
          city: storeRow.city,
          pincode: '834001',
          latitude: storeRow.latitude,
          longitude: storeRow.longitude,
          phone: null,
          openingHours: '08:00 AM – 10:00 PM',
          businessType: 'KIRANA_GENERAL',
        },
      });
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
