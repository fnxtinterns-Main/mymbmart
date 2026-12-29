import { NextResponse } from 'next/server';
import { initialUser } from '@/lib/data';
import { getAuthenticatedCustomer } from '@/lib/securityUtils';
import { parseJsonBody, readFiniteCoord, readTrimmedString, validationError } from '@/lib/validation';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const authUser = getAuthenticatedCustomer(req);
    if (!authUser) {
      return NextResponse.json({ error: 'Unauthorized. Valid customer session required.' }, { status: 401 });
    }
    let resolvedUser = { ...initialUser };
    let walletBalance = 0;
    let totalSavings = 0;
    let cashback = 0;
    let credits = 0;
    let savedAddresses: any[] = [];

    if (authUser) {
      if (authUser.phone) resolvedUser.phone = authUser.phone;
      if (authUser.email) resolvedUser.email = authUser.email;
      if (authUser.memberId) resolvedUser.id = authUser.memberId;
    }

    if (process.env.DATABASE_URL && authUser) {
      try {
        const { prisma } = await import('@/lib/prisma');
        const dbUser = await prisma.user.findFirst({
          where: {
            OR: [
              ...(authUser.userId ? [{ id: authUser.userId }] : []),
              ...(authUser.memberId ? [{ memberId: authUser.memberId }] : []),
              ...(authUser.phone ? [{ phone: authUser.phone }] : []),
              ...(authUser.email ? [{ email: authUser.email }] : []),
            ]
          },
          include: {
            rewardAccount: true,
            addresses: true,
          }
        });

        if (dbUser) {
          resolvedUser.name = dbUser.name || resolvedUser.name;
          resolvedUser.phone = dbUser.phone || resolvedUser.phone;
          resolvedUser.email = dbUser.email || resolvedUser.email;
          resolvedUser.id = dbUser.memberId || resolvedUser.id;

          if (dbUser.rewardAccount) {
            walletBalance = dbUser.rewardAccount.balance;
            cashback = dbUser.rewardAccount.totalCashbackEarned;
            totalSavings = dbUser.rewardAccount.totalSavings || (dbUser.rewardAccount.totalCashbackEarned + dbUser.rewardAccount.totalReferralEarned);
          }

          if (dbUser.addresses && dbUser.addresses.length > 0) {
            savedAddresses = dbUser.addresses.map((a) => ({
              id: a.id,
              type: a.type,
              fullAddress: a.fullAddress,
              pincode: a.pincode,
              isDefault: a.isDefault,
              latitude: a.latitude,
              longitude: a.longitude,
            }));
          }
        }
      } catch (dbErr) {
        console.warn('Prisma profile read notice:', dbErr);
      }
    }

    return NextResponse.json({
      success: true,
      user: {
        ...resolvedUser,
        savedAddresses,
        wallet: {
          balance: walletBalance,
          totalSavings,
          cashback,
          credits,
        }
      }
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message || 'Failed to fetch user' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const authUser = getAuthenticatedCustomer(req);
    if (!authUser) {
      return NextResponse.json({ error: 'Unauthorized. Valid customer session required.' }, { status: 401 });
    }

    const parsed = await parseJsonBody(req);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data;
    const cleanAddr = readTrimmedString(body.fullAddress, 250);
    const cleanPin = String(body.pincode || '').replace(/\D/g, '').slice(0, 6);
    const type = readTrimmedString(body.type, 24) || 'HOME';
    const landmark = readTrimmedString(body.landmark, 120);

    if (!cleanAddr || cleanPin.length !== 6) {
      return validationError('Valid address and 6-digit PIN code are required');
    }

    const lat = readFiniteCoord(body.latitude, -90, 90, 23.3441);
    const lng = readFiniteCoord(body.longitude, -180, 180, 85.3096);

    let savedAddress: any = {
      id: 'addr-' + Date.now(),
      type,
      fullAddress: cleanAddr,
      landmark: landmark || '',
      pincode: cleanPin,
      isDefault: true,
      latitude: lat,
      longitude: lng,
    };

    if (process.env.DATABASE_URL) {
      const { prisma } = await import('@/lib/prisma');
      const dbUser = await prisma.user.findFirst({
        where: {
          OR: [
            ...(authUser.userId ? [{ id: authUser.userId }] : []),
            ...(authUser.memberId ? [{ memberId: authUser.memberId }] : []),
            ...(authUser.phone ? [{ phone: authUser.phone }] : []),
            ...(authUser.email ? [{ email: authUser.email }] : []),
          ],
        },
      });
      if (dbUser) {
        const existing = await prisma.address.findFirst({
          where: { userId: dbUser.id, isDefault: true },
        });
        const addrPayload = {
          fullAddress: cleanAddr,
          pincode: cleanPin,
          landmark: landmark ? String(landmark).slice(0, 120) : null,
          latitude: lat,
          longitude: lng,
        };
        savedAddress = existing
          ? await prisma.address.update({ where: { id: existing.id }, data: addrPayload })
          : await prisma.address.create({
              data: { userId: dbUser.id, type: String(type || 'HOME'), isDefault: true, ...addrPayload },
            });
      }
    }

    return NextResponse.json({
      success: true,
      message: 'Delivery address saved successfully',
      address: savedAddress,
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message || 'Failed to save address' }, { status: 500 });
  }
}
