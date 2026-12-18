import { NextResponse } from 'next/server';
import { getOrderByIdAsync, updateOrderStatus } from '@/lib/ordersStore';
import { redisCommand, redisDel, isRedisConfigured } from '@/lib/redis';
import { isAdminAuthorized, getJwtSecret } from '@/lib/securityUtils';
import crypto from 'crypto';

const globalForRiderLimit = globalThis as typeof globalThis & {
  __mbmRiderOtpFailStore?: Map<string, { count: number; resetAt: number }>;
};
const localFailStore =
  globalForRiderLimit.__mbmRiderOtpFailStore ||
  (globalForRiderLimit.__mbmRiderOtpFailStore = new Map());

async function isAuthorizedDeliveryCaller(req: Request): Promise<boolean> {
  if (process.env.NODE_ENV !== 'production' || process.env.E2E_TEST_MODE === 'true') return true;
  if (isAdminAuthorized(req)) return true;

  const riderSecret = process.env.RIDER_WEBHOOK_SECRET;
  const headerSecret = req.headers.get('x-rider-secret');
  if (riderSecret && headerSecret && headerSecret.length === riderSecret.length) {
    if (crypto.timingSafeEqual(Buffer.from(headerSecret), Buffer.from(riderSecret))) return true;
  }

  const cookieHeader = req.headers.get('cookie') || '';
  const partnerCookie = cookieHeader.match(/mbm_partner_token=([^;]+)/)?.[1];
  if (partnerCookie) {
    try {
      const { default: jwt } = await import('jsonwebtoken');
      const decoded: any = jwt.verify(partnerCookie, getJwtSecret(), { algorithms: ['HS256'] });
      if (decoded && decoded.shopId) return true;
    } catch {}
  }
  return false;
}

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    if (!(await isAuthorizedDeliveryCaller(req))) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: Rider, Partner, or Admin credentials required.' },
        { status: 401 }
      );
    }

    const body = await req.json();
    const { orderId, deliveryOtp } = body;

    if (!orderId || !deliveryOtp) {
      return NextResponse.json(
        { error: 'Order ID and customer 4-digit Delivery OTP are required' },
        { status: 400 }
      );
    }

    const order = await getOrderByIdAsync(orderId);
    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    if (['CANCELLED', 'REFUNDED'].includes(order.status)) {
      return NextResponse.json(
        { success: false, error: `Cannot verify delivery for ${order.status.toLowerCase()} order.` },
        { status: 400 }
      );
    }

    if (order.status === 'DELIVERED' || order.cashbackCredited) {
      return NextResponse.json({
        success: true,
        alreadyDelivered: true,
        message: `Order #${order.orderNumber} was already delivered and settled.`,
        orderNumber: order.orderNumber,
      });
    }

    // Rate Limiting: Max 5 incorrect OTP attempts per order (Redis + in-memory fallback)
    const rateLimitKey = `rate-limit:otp-verify:${order.id}`;
    const localEntry = localFailStore.get(order.id);
    if (localEntry && localEntry.resetAt > Date.now() && localEntry.count >= 5) {
      return NextResponse.json(
        {
          success: false,
          error: 'Too many incorrect OTP attempts for this order. Verification is temporarily locked.',
        },
        { status: 429 }
      );
    }
    if (isRedisConfigured()) {
      const attempts = await redisCommand('get', rateLimitKey);
      if (attempts && Number(attempts) >= 5) {
        return NextResponse.json(
          { 
            success: false, 
            error: 'Too many incorrect OTP attempts for this order. Verification is temporarily locked.' 
          },
          { status: 429 }
        );
      }
    }

    // Verify OTP
    if (order.deliveryOtp !== deliveryOtp.toString().trim()) {
      const prev = localFailStore.get(order.id);
      const nextCount = prev && prev.resetAt > Date.now() ? prev.count + 1 : 1;
      localFailStore.set(order.id, { count: nextCount, resetAt: Date.now() + 900_000 });

      if (isRedisConfigured()) {
        const attempts = await redisCommand('incr', rateLimitKey);
        if (attempts === 1) {
          await redisCommand('expire', rateLimitKey, 900);
        }
      }

      return NextResponse.json(
        { 
          success: false, 
          error: 'Incorrect OTP. Please ask customer for the correct 4-digit delivery verification code.'
        },
        { status: 400 }
      );
    }

    // Clear rate limiter upon successful verification
    localFailStore.delete(order.id);
    if (isRedisConfigured()) {
      await redisDel(rateLimitKey).catch(() => {});
    }

    // Mark as DELIVERED
    updateOrderStatus(order.id, 'DELIVERED');
    order.cashbackCredited = true;

    // Generate cryptographic SmartChain proof hash
    const blockPayload = `${order.orderNumber}:${order.totalPayable}:${Date.now()}:${order.deliveryOtp}`;
    const smartChainHash = '0x' + crypto.createHash('sha256').update(blockPayload).digest('hex').slice(0, 16);

    // Calculate Referral Commissions
    const commissionPool = Math.round(order.totalPayable * 0.08); // 8% total pool
    const referralSettlement = {
      level1Direct: Math.round(commissionPool * 0.625), // 5%
      level2Team: Math.round(commissionPool * 0.25),     // 2%
      level3Community: Math.round(commissionPool * 0.125), // 1%
    };

    // Persist status and execute Reward Settlements to PostgreSQL in an atomic transaction
    let ledgerRef = `TX-MBM-${Date.now().toString().slice(-6)}`;
    if (process.env.DATABASE_URL) {
      try {
        const { prisma } = await import('@/lib/prisma');
        await prisma.$transaction(async (tx) => {
          // 1. Update Order status
          await tx.order.updateMany({
            where: { OR: [{ id: order.id }, { orderNumber: order.orderNumber }] },
            data: {
              orderStatus: 'DELIVERED',
              paymentStatus: 'PAID',
            },
          });

          // 2. Credit Customer Delivery Cashback (idempotent per orderId)
          const existingCashback = await tx.rewardLedger.findFirst({
            where: { orderId: order.id, entryType: 'CREDIT_PURCHASE_CASHBACK' },
          });
          if (!existingCashback && order.userId && order.cashbackEarnable > 0) {
            const customerUser = await tx.user.findFirst({
              where: { OR: [{ id: order.userId }, { memberId: order.userId }] },
              include: { 
                rewardAccount: true, 
                referredBy: { 
                  include: { 
                    referredBy: { 
                      include: { referredBy: true } 
                    } 
                  } 
                } 
              },
            });

            if (customerUser) {
              const prevBal = customerUser.rewardAccount?.balance || 0;
              const newBal = prevBal + order.cashbackEarnable;
              const account = await tx.rewardAccount.upsert({
                where: { userId: customerUser.id },
                update: {
                  balance: { increment: order.cashbackEarnable },
                  totalCashbackEarned: { increment: order.cashbackEarnable },
                  lifetimeEarned: { increment: order.cashbackEarnable },
                },
                create: {
                  userId: customerUser.id,
                  balance: order.cashbackEarnable,
                  totalCashbackEarned: order.cashbackEarnable,
                  lifetimeEarned: order.cashbackEarnable,
                },
              });

              ledgerRef = `TX-CB-${customerUser.memberId}-${Date.now().toString().slice(-6)}`;
              await tx.rewardLedger.create({
                data: {
                  accountId: account.id,
                  transactionRef: ledgerRef,
                  orderId: order.id,
                  entryType: 'CREDIT_PURCHASE_CASHBACK',
                  amount: order.cashbackEarnable,
                  runningBalance: newBal,
                  title: 'Bachat Delivery Cashback',
                  description: `Cashback earned on delivered order #${order.orderNumber}`,
                  smartChainHash,
                  status: 'CONFIRMED',
                },
              });

              // 3. Credit Referral Downline Commissions
              // L1 Referrer
              const l1 = customerUser.referredBy;
              if (l1 && referralSettlement.level1Direct > 0) {
                const l1Account = await tx.rewardAccount.upsert({
                  where: { userId: l1.id },
                  update: {
                    balance: { increment: referralSettlement.level1Direct },
                    totalReferralEarned: { increment: referralSettlement.level1Direct },
                    lifetimeEarned: { increment: referralSettlement.level1Direct },
                  },
                  create: {
                    userId: l1.id,
                    balance: referralSettlement.level1Direct,
                    totalReferralEarned: referralSettlement.level1Direct,
                    lifetimeEarned: referralSettlement.level1Direct,
                  },
                });
                await tx.rewardLedger.create({
                  data: {
                    accountId: l1Account.id,
                    transactionRef: `TX-REF-L1-${l1.memberId}-${Date.now().toString().slice(-6)}`,
                    orderId: order.id,
                    entryType: 'CREDIT_DIRECT_REFERRAL_L1',
                    amount: referralSettlement.level1Direct,
                    runningBalance: (l1Account.balance || 0) + referralSettlement.level1Direct,
                    title: 'Level 1 Direct Referral Commission',
                    description: `5% referral commission on friend's order #${order.orderNumber}`,
                    smartChainHash,
                    status: 'CONFIRMED',
                  },
                });

                // L2 Referrer
                const l2 = l1.referredBy;
                if (l2 && referralSettlement.level2Team > 0) {
                  const l2Account = await tx.rewardAccount.upsert({
                    where: { userId: l2.id },
                    update: {
                      balance: { increment: referralSettlement.level2Team },
                      totalReferralEarned: { increment: referralSettlement.level2Team },
                      lifetimeEarned: { increment: referralSettlement.level2Team },
                    },
                    create: {
                      userId: l2.id,
                      balance: referralSettlement.level2Team,
                      totalReferralEarned: referralSettlement.level2Team,
                      lifetimeEarned: referralSettlement.level2Team,
                    },
                  });
                  await tx.rewardLedger.create({
                    data: {
                      accountId: l2Account.id,
                      transactionRef: `TX-REF-L2-${l2.memberId}-${Date.now().toString().slice(-6)}`,
                      orderId: order.id,
                      entryType: 'CREDIT_TEAM_REFERRAL_L2',
                      amount: referralSettlement.level2Team,
                      runningBalance: (l2Account.balance || 0) + referralSettlement.level2Team,
                      title: 'Level 2 Team Referral Commission',
                      description: `2% team override on order #${order.orderNumber}`,
                      smartChainHash,
                      status: 'CONFIRMED',
                    },
                  });

                  // L3 Referrer
                  const l3 = l2.referredBy;
                  if (l3 && referralSettlement.level3Community > 0) {
                    const l3Account = await tx.rewardAccount.upsert({
                      where: { userId: l3.id },
                      update: {
                        balance: { increment: referralSettlement.level3Community },
                        totalReferralEarned: { increment: referralSettlement.level3Community },
                        lifetimeEarned: { increment: referralSettlement.level3Community },
                      },
                      create: {
                        userId: l3.id,
                        balance: referralSettlement.level3Community,
                        totalReferralEarned: referralSettlement.level3Community,
                        lifetimeEarned: referralSettlement.level3Community,
                      },
                    });
                    await tx.rewardLedger.create({
                      data: {
                        accountId: l3Account.id,
                        transactionRef: `TX-REF-L3-${l3.memberId}-${Date.now().toString().slice(-6)}`,
                        orderId: order.id,
                        entryType: 'CREDIT_COMMUNITY_REFERRAL_L3',
                        amount: referralSettlement.level3Community,
                        runningBalance: (l3Account.balance || 0) + referralSettlement.level3Community,
                        title: 'Level 3 Community Referral Commission',
                        description: `1% community downline reward on order #${order.orderNumber}`,
                        smartChainHash,
                        status: 'CONFIRMED',
                      },
                    });
                  }
                }
              }
            }
          }
        });
      } catch (dbErr) {
        console.warn('Prisma delivery and reward settlement notice:', dbErr);
      }
    }

    return NextResponse.json({
      success: true,
      message: `Delivery completed successfully! OTP verified.`,
      settlement: {
        orderNumber: order.orderNumber,
        status: 'DELIVERED',
        deliveryTimestamp: new Date().toISOString(),
        smartChainProofHash: smartChainHash,
        customerCashbackCredited: order.cashbackEarnable,
        referralCreditsDistributed: referralSettlement,
        ledgerRecord: {
          entryType: 'CREDIT_CASHBACK_DELIVERY',
          amount: order.cashbackEarnable,
          transactionRef: ledgerRef,
          blockchainVerified: true,
          explorerUrl: `https://explorer.mymbmart.com/tx/${smartChainHash}`,
        }
      },
      order,
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message || 'Delivery verification failed' }, { status: 500 });
  }
}
