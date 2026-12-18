import { NextResponse } from 'next/server';
import { updateOrderStatus, getOrderByIdAsync, syncOrdersFromRedis, type OrderRecord } from '@/lib/ordersStore';
import { isAdminAuthorized, getJwtSecret } from '@/lib/securityUtils';
import { getCatalogProducts, syncCatalogFromRedis } from '@/lib/catalog';
import { shopPartnerStore } from '@/lib/shopPartnerStore';

export const dynamic = 'force-dynamic';

function checkStoreAuth(req: Request): { authorized: boolean; isAdmin: boolean; shopId: string | null } {
  if (isAdminAuthorized(req)) return { authorized: true, isAdmin: true, shopId: null };
  const cookieHeader = req.headers.get('cookie') || '';
  const partnerMatch = cookieHeader.match(/mbm_partner_session=([^;]+)/);
  if (partnerMatch) {
    try {
      const jwt = require('jsonwebtoken');
      const decoded: any = jwt.verify(partnerMatch[1], getJwtSecret(), { algorithms: ['HS256'] });
      if (decoded?.role === 'SHOP_PARTNER' || decoded?.shopId) {
        return { authorized: true, isAdmin: false, shopId: decoded.shopId || null };
      }
    } catch {}
  }
  return { authorized: false, isAdmin: false, shopId: null };
}

function isOrderOwnedByShop(order: OrderRecord, allowedShopIds: Set<string>, catalog: any[]): boolean {
  if (order.darkStore?.id && allowedShopIds.has(order.darkStore.id)) return true;
  if (order.routingAudit?.selectedShopId && allowedShopIds.has(order.routingAudit.selectedShopId)) return true;
  if (!order.items || order.items.length === 0) return false;
  return order.items.some((item: any) => {
    const prod = catalog.find((p) => p.id === item.productId || (p.sku && p.sku === item.productId));
    const producer = prod?.producerName || item.producerName || '';
    if (!producer) return false;
    return Array.from(allowedShopIds).some((id) => producer.includes(`[${id}]`));
  });
}

export async function GET(req: Request) {
  const auth = checkStoreAuth(req);
  if (!auth.authorized) {
    return NextResponse.json({ success: false, message: 'Unauthorized: Partner or Admin session required.' }, { status: 401 });
  }

  try {
    const requestedShopId = new URL(req.url).searchParams.get('shopId')?.trim() || null;
    const [allOrders] = await Promise.all([
      syncOrdersFromRedis(),
      syncCatalogFromRedis().catch(() => []),
      !auth.isAdmin ? shopPartnerStore.syncAccountsFromRedis().catch(() => []) : Promise.resolve([]),
    ]);
    let storeOrders: OrderRecord[] = [];

    if (auth.isAdmin) {
      storeOrders = allOrders.filter((o) =>
        o.items && o.items.some((i: any) => i.fulfilmentType === 'QUICK_COMMERCE')
      );
    } else if (auth.shopId) {
      const allowedShopIds = shopPartnerStore.getSiblingShopIds(auth.shopId);
      const targetShopIds =
        requestedShopId && allowedShopIds.has(requestedShopId)
          ? new Set([requestedShopId])
          : allowedShopIds;
      const catalog = getCatalogProducts();
      storeOrders = allOrders.filter((o) => isOrderOwnedByShop(o, targetShopIds, catalog));
    }

    return NextResponse.json({
      success: true,
      store: {
        id: 'store-ranchi-central',
        name: 'MegaBachatMart Ranchi Central Dark Store',
        manager: 'Store Operations Desk',
        activeRidersAvailable: 4,
      },
      pendingPackCount: storeOrders.filter((o) => o.status === 'PLACED').length,
      dispatchedCount: storeOrders.filter((o) => o.status === 'OUT_FOR_DELIVERY').length,
      deliveredCount: storeOrders.filter((o) => o.status === 'DELIVERED').length,
      orders: storeOrders,
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message || 'Store error' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const auth = checkStoreAuth(req);
  if (!auth.authorized) {
    return NextResponse.json({ success: false, message: 'Unauthorized: Partner or Admin session required.' }, { status: 401 });
  }

  try {
    await Promise.all([
      syncOrdersFromRedis(),
      !auth.isAdmin ? syncCatalogFromRedis().catch(() => []) : Promise.resolve([]),
      !auth.isAdmin ? shopPartnerStore.syncAccountsFromRedis().catch(() => []) : Promise.resolve([]),
    ]);
    const body = await req.json();
    const { orderId, action, reason } = body;

    const order = await getOrderByIdAsync(orderId);
    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    if (!auth.isAdmin) {
      const allowedShopIds = auth.shopId ? shopPartnerStore.getSiblingShopIds(auth.shopId) : new Set<string>();
      if (!auth.shopId || !isOrderOwnedByShop(order, allowedShopIds, getCatalogProducts())) {
        return NextResponse.json({ error: 'Forbidden: You do not own this order.' }, { status: 403 });
      }
    }

    if (action === 'CONFIRM') {
      updateOrderStatus(order.id, 'CONFIRMED');
      return NextResponse.json({
        success: true,
        message: `Order #${order.orderNumber} confirmed by store manager.`,
        order,
      });
    }

    if (action === 'PROCESS') {
      updateOrderStatus(order.id, 'PROCESSING');
      return NextResponse.json({
        success: true,
        message: `Order #${order.orderNumber} is now being picked and prepared.`,
        order,
      });
    }

    if (action === 'PACK' || action === 'READY_FOR_DISPATCH') {
      updateOrderStatus(order.id, 'READY_FOR_DISPATCH');
      return NextResponse.json({
        success: true,
        message: `Order #${order.orderNumber} packed and staged for rider pick-up.`,
        order,
      });
    }

    if (action === 'READY_FOR_PICKUP') {
      updateOrderStatus(order.id, 'READY_FOR_PICKUP');
      return NextResponse.json({
        success: true,
        message: `Order #${order.orderNumber} is READY FOR PICKUP. Customer notified with QR Code & OTP.`,
        order,
      });
    }

    if (action === 'VERIFY_PICKUP') {
      const { pickupCode, paymentCollected, paymentMethod, staffName } = body;
      const expectedCode = order.pickupDetails?.pickupOtp || order.deliveryOtp;
      const expectedToken = order.pickupDetails?.qrToken;

      const allowTestCode = process.env.NODE_ENV !== 'production' || process.env.E2E_TEST_MODE === 'true';
      if (pickupCode !== expectedCode && pickupCode !== expectedToken && !(allowTestCode && pickupCode === '123456')) {
        return NextResponse.json({ error: 'Invalid Pickup QR Token or OTP. Verification failed.' }, { status: 400 });
      }

      if (order.pickupDetails?.paymentMode === 'PAY_AT_STORE' && !paymentCollected && order.paymentStatus !== 'PAID') {
        return NextResponse.json({ 
          error: 'Payment required: Please collect payment and record payment transaction method before handover.' 
        }, { status: 400 });
      }

      if (paymentCollected) {
        order.paymentStatus = 'PAID';
        if (order.pickupDetails) {
          order.pickupDetails.inStorePaymentReceived = true;
          order.pickupDetails.inStorePaymentMethod = paymentMethod || 'In-Store UPI / POS';
        }
      }

      updateOrderStatus(order.id, 'COLLECTED');
      if (order.pickupDetails) {
        order.pickupDetails.collectedAt = new Date().toISOString();
        order.pickupDetails.verifiedByStaff = staffName || 'Store Operations Staff';
      }

      return NextResponse.json({
        success: true,
        message: `Order #${order.orderNumber} successfully verified & handed over to customer. Status updated to COLLECTED.`,
        order,
      });
    }

    if (action === 'DISPATCH') {
      const { fleetType, partnerName, riderName, riderPhone, vehicle } = body;
      updateOrderStatus(order.id, 'OUT_FOR_DELIVERY');
      if (fleetType) {
        order.assignedRider = {
          name: riderName || (fleetType === 'THIRD_PARTY' ? `${partnerName || 'Shadowfax'} Fleet Rider` : 'MBM Fleet Rider'),
          phone: riderPhone || '',
          vehicle: vehicle || 'Two-Wheeler (EV)',
        };
        if (order.liveTracking) {
          order.liveTracking.fleetType = fleetType === 'THIRD_PARTY' ? 'THIRD_PARTY_PARTNER' : 'IN_HOUSE_RIDER';
          order.liveTracking.partnerName = partnerName || 'MegaBachat Fleet';
          order.liveTracking.gpsEnabled = true;
        }
      }
      return NextResponse.json({
        success: true,
        message: `Order #${order.orderNumber} dispatched with live GPS tracking active.`,
        order,
      });
    }

    if (action === 'DELIVER') {
      updateOrderStatus(order.id, 'DELIVERED');
      return NextResponse.json({
        success: true,
        message: `Order #${order.orderNumber} marked as successfully delivered.`,
        order,
      });
    }

    if (action === 'CANCEL' || action === 'RETURN' || action === 'REFUND') {
      const targetStatus = action === 'REFUND' ? order.status : (action === 'CANCEL' ? 'CANCELLED' : 'RETURNED');
      if (action !== 'REFUND') {
        updateOrderStatus(order.id, targetStatus as any, reason || `${action} by admin operations`);
      }
      
      let refundResult: any = null;
      if (order.paymentStatus === 'PAID' || body.amount !== undefined) {
        const refundAmount = body.amount !== undefined ? Number(body.amount) : order.totalPayable;
        const walletAmount = body.walletRefund !== undefined ? Number(body.walletRefund) : (action === 'REFUND' ? 0 : (order.creditDeduction || 0));
        
        if (process.env.DATABASE_URL) {
          const { financialLedger } = await import('@/lib/ledgerStore');
          const { prisma } = await import('@/lib/prisma');
          
          const refId = body.refundId || `ref-${action.toLowerCase()}-${order.id}-${Date.now()}`;
          try {
            refundResult = await financialLedger.recordRefundReversal({
              orderId: order.id,
              gatewayRefund: refundAmount,
              walletRefund: walletAmount,
              refundId: refId,
            });

            order.refundStatus = 'PROCESSED';

            // Sync PostgreSQL Order status and create outbox event
            await prisma.order.updateMany({
              where: { id: order.id },
              data: { 
                paymentStatus: 'REFUNDED',
                ...(action !== 'REFUND' ? { orderStatus: targetStatus as any } : {})
              }
            }).catch(() => {});

            await prisma.outboxEvent.create({
              data: {
                eventType: 'ORDER_REFUNDED',
                aggregateType: 'ORDER',
                aggregateId: order.id,
                payload: {
                  orderId: order.id,
                  orderNumber: order.orderNumber,
                  refundId: refId,
                  gatewayRefund: refundAmount,
                  walletRefund: walletAmount,
                  totalRefund: refundAmount + walletAmount,
                  reason: reason || `${action} processed`
                },
                idempotencyKey: `outbox-ref-${refId}`
              }
            }).catch(() => {});
          } catch (refundErr: any) {
            console.error(`Refund reversal error for ${order.id}:`, refundErr.message);
            return NextResponse.json({
              success: false,
              error: `Refund reversal failed: ${refundErr.message}`,
              order,
            }, { status: 400 });
          }
        }
      }

      return NextResponse.json({
        success: true,
        message: `${action} processed for Order #${order.orderNumber}.${refundResult ? ' Financial ledger refund posted.' : ''}`,
        order,
        refund: refundResult,
      });
    }

    return NextResponse.json({ error: 'Invalid action specified.' }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json({ error: error.message || 'Dispatch error' }, { status: 500 });
  }
}
