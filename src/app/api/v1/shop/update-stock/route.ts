import { NextResponse } from 'next/server';
import jwt from 'jsonwebtoken';
import { getCatalogProducts, updateCatalogProductStock } from '@/lib/catalog';
import { isAdminAuthorized, getJwtSecret } from '@/lib/securityUtils';
import { shopPartnerStore } from '@/lib/shopPartnerStore';
import { parseJsonBody, readBoundedInt, readTrimmedString, validationError } from '@/lib/validation';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const cookieHeader = req.headers.get('cookie') || '';
    const authHeader = req.headers.get('authorization') || '';
    const isAdmin = isAdminAuthorized(req);
    let isAuthorized = isAdmin;
    let partnerShopId: string | null = null;

    if (!isAuthorized) {
      const partnerMatch = cookieHeader.match(/mbm_partner_session=([^;]+)/);
      const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
      const tokenToVerify = partnerMatch?.[1] || bearerToken;

      if (tokenToVerify) {
        try {
          const decoded: any = jwt.verify(tokenToVerify, getJwtSecret(), { algorithms: ['HS256'] });
          if (decoded?.shopId || decoded?.role === 'SHOP_PARTNER') {
            isAuthorized = true;
            partnerShopId = decoded.shopId || null;
          }
        } catch {}
      }
    }

    if (!isAuthorized && process.env.NODE_ENV === 'production') {
      return NextResponse.json(
        { success: false, message: 'Unauthorized. Valid Shop Partner or Admin session required.' },
        { status: 401 }
      );
    }

    const parsed = await parseJsonBody(req);
    if (!parsed.ok) return parsed.response;
    const body = parsed.data;
    const productId = readTrimmedString(body.productId, 120);
    const stockQuantity = readBoundedInt(body.stockQuantity, 0, 1_000_000);

    if (!productId || stockQuantity === null) {
      return validationError('Valid productId and non-negative numeric stockQuantity are required.');
    }

    if (!isAdmin && partnerShopId) {
      const cleanId = String(productId).toLowerCase();
      const prod = getCatalogProducts().find(
        (p) => p.id.toLowerCase() === cleanId || (p.sku && p.sku.toLowerCase() === cleanId)
      );
      if (prod?.producerName && !prod.producerName.includes(`[${partnerShopId}]`)) {
        const siblingIds = shopPartnerStore.getSiblingShopIds(partnerShopId);
        const isSiblingOwned = Array.from(siblingIds).some((id) =>
          prod.producerName!.includes(`[${id}]`)
        );

        if (!isSiblingOwned) {
          return NextResponse.json(
            { success: false, message: 'Forbidden. You do not own this product.' },
            { status: 403 }
          );
        }
      }
    }

    const cleanQty = Math.max(0, Math.round(Number(stockQuantity)));
    const updated = await updateCatalogProductStock(String(productId), cleanQty);

    return NextResponse.json({
      success: true,
      productId,
      stockQuantity: cleanQty,
      inStock: cleanQty > 0,
      product: updated,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to update stock.' },
      { status: 500 }
    );
  }
}
