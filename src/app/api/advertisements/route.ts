import { NextResponse } from 'next/server';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { prisma } from '@/lib/prisma';
import { getAllowedCorsHeaders, getJwtSecret, isAdminAuthorized } from '@/lib/securityUtils';
import {
  deleteObject,
  isAuthenticImageBuffer,
  isS3Configured,
  uploadObject,
} from '@/lib/objectStorage';
import { paginateSlice } from '@/lib/validation';
import { sendAdApprovalEmail, sendAdRejectionEmail } from '@/lib/emailService';
import {
  type AdDurationUnit,
  type AdvertisementItem,
  computeAdExpiry,
  deleteAdvertisementById,
  getActiveAdvertisements,
  loadAdvertisements,
  upsertAdvertisement,
} from '@/lib/adStore';

export const dynamic = 'force-dynamic';

function getPartnerSession(req: Request): { shopId?: string; email?: string; ownerName?: string } | null {
  try {
    const cookieHeader = req.headers.get('cookie') || '';
    const authHeader = req.headers.get('authorization') || '';
    const partnerMatch = cookieHeader.match(/mbm_partner_session=([^;]+)/);
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    const tokenToVerify = partnerMatch?.[1] || bearerToken;
    if (!tokenToVerify) return null;
    const decoded: any = jwt.verify(tokenToVerify, getJwtSecret(), { algorithms: ['HS256'] });
    if (decoded?.shopId || decoded?.role === 'SHOP_PARTNER') {
      return {
        shopId: decoded.shopId ? String(decoded.shopId) : undefined,
        email: decoded.email ? String(decoded.email) : undefined,
        ownerName: decoded.ownerName ? String(decoded.ownerName) : undefined,
      };
    }
  } catch {}
  return null;
}

async function isPartnerAuthorizedForShop(
  partnerSession: { shopId?: string; email?: string } | null,
  targetShopId: string
): Promise<boolean> {
  if (!partnerSession?.shopId || !targetShopId) return false;
  if (partnerSession.shopId.toLowerCase() === targetShopId.toLowerCase()) return true;
  try {
    const { shopPartnerStore } = await import('@/lib/shopPartnerStore');
    await shopPartnerStore.syncAccountsFromRedis().catch(() => []);
    const sessionAcc = shopPartnerStore.accounts.find(
      (a) => a.shopId.toLowerCase() === partnerSession.shopId!.toLowerCase()
    );
    const targetAcc = shopPartnerStore.accounts.find(
      (a) => a.shopId.toLowerCase() === targetShopId.toLowerCase()
    );
    if (!sessionAcc || !targetAcc) return false;
    const normEmailA = (sessionAcc.email || partnerSession.email || '').trim().toLowerCase();
    const normEmailB = (targetAcc.email || '').trim().toLowerCase();
    const normPhoneA = (sessionAcc.phone || '').replace(/\D/g, '').slice(-10);
    const normPhoneB = (targetAcc.phone || '').replace(/\D/g, '').slice(-10);
    return (
      Boolean(normEmailA && normEmailB && normEmailA === normEmailB) ||
      Boolean(normPhoneA && normPhoneB && normPhoneA === normPhoneB)
    );
  } catch {
    return false;
  }
}

async function resolveStoreMeta(
  storeId: string,
  storeName?: string,
  partnerEmail?: string,
  partnerOwnerName?: string
): Promise<{ storeName: string; partnerEmail?: string; partnerOwnerName?: string }> {
  let name = (storeName || '').trim();
  let email = (partnerEmail || '').trim();
  let owner = (partnerOwnerName || '').trim();
  if (!storeId) return { storeName: name, partnerEmail: email || undefined, partnerOwnerName: owner || undefined };

  try {
    const { shopPartnerStore } = await import('@/lib/shopPartnerStore');
    await shopPartnerStore.syncAccountsFromRedis().catch(() => []);
    const acc = shopPartnerStore.accounts.find(
      (a) => a.shopId.toLowerCase() === storeId.toLowerCase()
    );
    if (acc) {
      if (!name) name = acc.shopName;
      if (!email && acc.email) email = acc.email;
      if (!owner && acc.ownerName) owner = acc.ownerName;
    } else if (process.env.DATABASE_URL) {
      const seller = await prisma.sellerProfile
        .findFirst({ where: { id: storeId }, include: { user: true } })
        .catch(() => null);
      if (seller) {
        if (!name) name = seller.businessName;
        if (!email && seller.user?.email) email = seller.user.email;
        if (!owner && seller.user?.name) owner = seller.user.name;
      } else {
        const storeRow = await prisma.store
          .findFirst({ where: { OR: [{ id: storeId }, { storeCode: storeId }] } })
          .catch(() => null);
        if (storeRow && !name) name = storeRow.name;
      }
    }
  } catch {}

  return {
    storeName: name,
    partnerEmail: email || undefined,
    partnerOwnerName: owner || undefined,
  };
}

async function saveAdImageData(
  adId: string,
  imageData: string
): Promise<{ url?: string; error?: string; status?: number }> {
  if (imageData.length > 7 * 1024 * 1024) {
    return { error: 'Advertisement image exceeds maximum allowed size of 5MB.', status: 413 };
  }
  const markerIdx = imageData.indexOf(';base64,');
  if (!imageData.startsWith('data:image/') || markerIdx === -1) {
    return { error: 'Invalid image format. Please upload PNG, JPG, or WebP.', status: 400 };
  }
  const mimeType = imageData.slice(5, markerIdx);
  const base64Payload = imageData.slice(markerIdx + 8);
  if (!mimeType || !base64Payload) {
    return { error: 'Invalid image format. Please upload PNG, JPG, or WebP.', status: 400 };
  }
  const ext = mimeType.split('/')[1]?.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'png';
  const normalizedExt = ext === 'jpeg' ? 'jpg' : ext;
  if (!['png', 'jpg', 'webp'].includes(normalizedExt)) {
    return { error: 'Invalid image format. Only PNG, JPG, and WebP images are permitted.', status: 400 };
  }
  const buffer = Buffer.from(base64Payload, 'base64');
  if (buffer.length > 5 * 1024 * 1024) {
    return { error: 'Advertisement image exceeds maximum allowed size of 5MB.', status: 413 };
  }
  if (!isAuthenticImageBuffer(buffer, normalizedExt)) {
    return { error: 'Invalid or corrupted image contents. Please upload an authentic PNG, JPG, or WebP file.', status: 400 };
  }

  const filename = `${adId}-${Date.now()}.${normalizedExt}`;

  if (isS3Configured()) {
    await uploadObject({ category: 'advertisement', filename, body: buffer, contentType: mimeType });
  } else if (process.env.DATABASE_URL) {
    await prisma.storedFile.upsert({
      where: { filename },
      update: { data: buffer, size: buffer.length, mimeType, category: 'advertisement' },
      create: {
        filename,
        category: 'advertisement',
        mimeType,
        size: buffer.length,
        data: buffer,
      },
    });
  }
  return { url: `/api/products/image-upload?file=${encodeURIComponent(filename)}` };
}

async function deleteStoredAdImage(imageUrl?: string): Promise<void> {
  if (!imageUrl || !imageUrl.includes('file=')) return;
  const fileMatch = imageUrl.match(/file=([^&]+)/);
  if (fileMatch?.[1]) {
    const filename = decodeURIComponent(fileMatch[1]);
    if (isS3Configured()) {
      await deleteObject({ category: 'advertisement', filename }).catch(() => {});
    }
    if (process.env.DATABASE_URL) {
      await prisma.storedFile.deleteMany({ where: { filename } }).catch(() => {});
    }
  }
}

function getCorsHeaders(req: Request): Record<string, string> {
  return getAllowedCorsHeaders(req, 'GET, POST, PATCH, DELETE, OPTIONS');
}

export async function OPTIONS(req: Request) {
  return new NextResponse(null, { status: 204, headers: getCorsHeaders(req) });
}

export async function GET(req: Request) {
  const corsHeaders = getCorsHeaders(req);
  try {
    const { searchParams } = new URL(req.url);
    const includeExpired = searchParams.get('includeExpired') === 'true';
    const shopIdParam = searchParams.get('shopId')?.trim();

    if (includeExpired) {
      if (!isAdminAuthorized(req)) {
        return NextResponse.json(
          { success: false, message: 'Unauthorized: Admin authentication required.' },
          { status: 401, headers: corsHeaders }
        );
      }
      const allAds = await loadAdvertisements(true);
      const { items: ads, pagination } = paginateSlice(allAds, searchParams, 25, 100);
      return NextResponse.json({ success: true, ads, pagination }, { headers: corsHeaders });
    }

    if (shopIdParam) {
      const isAdmin = isAdminAuthorized(req);
      const partner = getPartnerSession(req);
      if (!isAdmin && !partner) {
        return NextResponse.json(
          { success: false, message: 'Unauthorized: Partner session required.' },
          { status: 401, headers: corsHeaders }
        );
      }
      if (!isAdmin && !(await isPartnerAuthorizedForShop(partner, shopIdParam))) {
        return NextResponse.json(
          { success: false, message: 'Forbidden: Cannot view advertisements for another store.' },
          { status: 403, headers: corsHeaders }
        );
      }
      const effectiveShopId = shopIdParam;
      const all = await loadAdvertisements(true);
      const filteredAds = all.filter(
        (ad) => ad.storeId && ad.storeId.toLowerCase() === effectiveShopId.toLowerCase()
      );
      const { items: ads, pagination } = paginateSlice(filteredAds, searchParams, 25, 100);
      return NextResponse.json({ success: true, ads, pagination }, { headers: corsHeaders });
    }

    const activeAds = await getActiveAdvertisements();
    const { items: ads, pagination } = paginateSlice(activeAds, searchParams, 25, 100);
    return NextResponse.json({ success: true, ads, pagination }, { headers: corsHeaders });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to load advertisements.' },
      { status: 500, headers: corsHeaders }
    );
  }
}

export async function POST(req: Request) {
  const corsHeaders = getCorsHeaders(req);
  const isAdmin = isAdminAuthorized(req);
  const partnerSession = getPartnerSession(req);

  if (!isAdmin && !partnerSession) {
    return NextResponse.json(
      { success: false, message: 'Unauthorized: Admin or Partner authentication required.' },
      { status: 401, headers: corsHeaders }
    );
  }

  try {
    const body = await req.json();
    const isPartnerSubmission = body?.submittedBy === 'PARTNER' || !isAdmin;

    const {
      title = '',
      discount = '',
      imageData,
      imageUrl: providedUrl,
      linkUrl = '',
      storeId = '',
      storeName = '',
      partnerEmail = '',
      partnerOwnerName = '',
      durationValue,
      durationUnit,
      placement,
    } = body;

    const requestedStoreId = String(storeId || '').trim();
    if (!isAdmin && requestedStoreId && !(await isPartnerAuthorizedForShop(partnerSession, requestedStoreId))) {
      return NextResponse.json(
        { success: false, message: 'Forbidden: Cannot submit advertisements for another store.' },
        { status: 403, headers: corsHeaders }
      );
    }

    const cleanStoreId = String(requestedStoreId || partnerSession?.shopId || '').trim();
    if (isPartnerSubmission && !cleanStoreId) {
      return NextResponse.json(
        { success: false, message: 'Store ID is required for partner advertisement requests.' },
        { status: 400, headers: corsHeaders }
      );
    }

    const unit: AdDurationUnit =
      durationUnit === 'months' || durationUnit === 'years' ? durationUnit : 'days';
    const val = Math.max(1, Math.min(365, Math.floor(Number(durationValue) || 1)));

    let finalImageUrl = typeof providedUrl === 'string' ? providedUrl.trim() : '';
    const adId = `ad-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;

    if (typeof imageData === 'string' && imageData.startsWith('data:image/')) {
      const savedImg = await saveAdImageData(adId, imageData);
      if (savedImg.error) {
        return NextResponse.json(
          { success: false, message: savedImg.error },
          { status: savedImg.status || 400, headers: corsHeaders }
        );
      }
      finalImageUrl = savedImg.url || '';
    }

    if (!finalImageUrl) {
      return NextResponse.json(
        { success: false, message: 'Please upload an advertisement image.' },
        { status: 400, headers: corsHeaders }
      );
    }

    const resolvedMeta = await resolveStoreMeta(
      cleanStoreId,
      String(storeName || ''),
      String(partnerEmail || partnerSession?.email || ''),
      String(partnerOwnerName || partnerSession?.ownerName || '')
    );

    const now = new Date();
    const expiresAt = computeAdExpiry(now, val, unit);

    const newAd: AdvertisementItem = {
      id: adId,
      title: String(title || '').trim() || 'Featured Offer',
      discount: String(discount || '').trim() || undefined,
      imageUrl: finalImageUrl,
      linkUrl: String(linkUrl || '').trim() || undefined,
      placement: !isPartnerSubmission && placement === 'HERO_BANNER' ? 'HERO_BANNER' : 'MARQUEE',
      storeId: cleanStoreId || undefined,
      storeName: resolvedMeta.storeName || undefined,
      durationValue: val,
      durationUnit: unit,
      status: isPartnerSubmission ? 'PENDING' : 'APPROVED',
      submittedBy: isPartnerSubmission ? 'PARTNER' : 'ADMIN',
      partnerEmail: resolvedMeta.partnerEmail,
      partnerOwnerName: resolvedMeta.partnerOwnerName,
      createdAt: now.toISOString(),
      expiresAt: expiresAt.toISOString(),
    };

    try {
      await upsertAdvertisement(newAd);
    } catch (dbErr) {
      if (finalImageUrl.includes('file=')) {
        await deleteStoredAdImage(finalImageUrl);
      }
      throw dbErr;
    }

    return NextResponse.json({ success: true, ad: newAd }, { headers: corsHeaders });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to publish advertisement.' },
      { status: 500, headers: corsHeaders }
    );
  }
}

export async function PATCH(req: Request) {
  const corsHeaders = getCorsHeaders(req);
  const isAdmin = isAdminAuthorized(req);
  const partnerSession = getPartnerSession(req);

  try {
    const body = await req.json();
    const id = String(body?.id || '').trim();
    const action = String(body?.action || '').trim().toUpperCase();

    if (!id) {
      return NextResponse.json(
        { success: false, message: 'Advertisement id is required.' },
        { status: 400, headers: corsHeaders }
      );
    }

    const existing = await loadAdvertisements(true);
    const idx = existing.findIndex((a) => a.id === id);
    if (idx === -1) {
      return NextResponse.json(
        { success: false, message: 'Advertisement not found.' },
        { status: 404, headers: corsHeaders }
      );
    }
    const targetAd = existing[idx];

    // Partner edit flow
    if (action === 'EDIT') {
      if (!isAdmin && !partnerSession) {
        return NextResponse.json(
          { success: false, message: 'Unauthorized: Partner session required.' },
          { status: 401, headers: corsHeaders }
        );
      }
      if (
        !isAdmin &&
        (!targetAd.storeId || !(await isPartnerAuthorizedForShop(partnerSession, targetAd.storeId)))
      ) {
        return NextResponse.json(
          { success: false, message: 'Forbidden: You can only edit your own store advertisements.' },
          { status: 403, headers: corsHeaders }
        );
      }
      const requestedStoreId = body?.storeId !== undefined ? String(body.storeId).trim() : '';
      if (
        !isAdmin &&
        requestedStoreId &&
        !(await isPartnerAuthorizedForShop(partnerSession, requestedStoreId))
      ) {
        return NextResponse.json(
          { success: false, message: 'Forbidden: Cannot reassign advertisement to another store.' },
          { status: 403, headers: corsHeaders }
        );
      }

      let nextImageUrl = targetAd.imageUrl;
      if (typeof body?.imageData === 'string' && body.imageData.startsWith('data:image/')) {
        const savedImg = await saveAdImageData(id, body.imageData);
        if (savedImg.error) {
          return NextResponse.json(
            { success: false, message: savedImg.error },
            { status: savedImg.status || 400, headers: corsHeaders }
          );
        }
        nextImageUrl = savedImg.url || nextImageUrl;
      }

      const unit: AdDurationUnit =
        body?.durationUnit === 'months' || body?.durationUnit === 'years'
          ? body.durationUnit
          : body?.durationUnit === 'days'
          ? 'days'
          : targetAd.durationUnit;
      const val = body?.durationValue
        ? Math.max(1, Math.min(365, Math.floor(Number(body.durationValue) || 1)))
        : targetAd.durationValue;

      const nextStoreId = String(body?.storeId ?? targetAd.storeId ?? '').trim();
      const resolvedMeta = await resolveStoreMeta(
        nextStoreId,
        String(body?.storeName ?? targetAd.storeName ?? ''),
        targetAd.partnerEmail,
        targetAd.partnerOwnerName
      );
      const now = new Date();
      const updatedAd: AdvertisementItem = {
        ...targetAd,
        title: String(body?.title ?? targetAd.title).trim() || targetAd.title,
        discount:
          body?.discount !== undefined
            ? String(body.discount).trim() || undefined
            : targetAd.discount,
        imageUrl: nextImageUrl,
        storeId: nextStoreId || undefined,
        storeName: resolvedMeta.storeName || undefined,
        durationValue: val,
        durationUnit: unit,
        partnerEmail: resolvedMeta.partnerEmail,
        partnerOwnerName: resolvedMeta.partnerOwnerName,
        status:
          body?.submittedBy === 'PARTNER' || targetAd.submittedBy === 'PARTNER' || !isAdmin
            ? 'PENDING'
            : targetAd.status || 'APPROVED',
        rejectionReason: undefined,
        expiresAt: computeAdExpiry(now, val, unit).toISOString(),
      };

      try {
        await upsertAdvertisement(updatedAd);
      } catch (dbErr) {
        if (nextImageUrl !== targetAd.imageUrl && nextImageUrl.includes('file=')) {
          await deleteStoredAdImage(nextImageUrl);
        }
        throw dbErr;
      }
      if (nextImageUrl !== targetAd.imageUrl) {
        await deleteStoredAdImage(targetAd.imageUrl);
      }
      return NextResponse.json({ success: true, ad: updatedAd }, { headers: corsHeaders });
    }

    // Admin actions: APPROVE, REJECT, or connect store
    if (!isAdmin) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized: Admin authentication required.' },
        { status: 401, headers: corsHeaders }
      );
    }

    if (action === 'APPROVE') {
      const now = new Date();
      const expiresAt = computeAdExpiry(now, targetAd.durationValue, targetAd.durationUnit);
      const resolvedMeta = await resolveStoreMeta(
        targetAd.storeId || '',
        targetAd.storeName,
        targetAd.partnerEmail,
        targetAd.partnerOwnerName
      );
      const updatedAd: AdvertisementItem = {
        ...targetAd,
        storeName: resolvedMeta.storeName || targetAd.storeName,
        partnerEmail: resolvedMeta.partnerEmail,
        partnerOwnerName: resolvedMeta.partnerOwnerName,
        status: 'APPROVED',
        rejectionReason: undefined,
        reviewedAt: now.toISOString(),
        createdAt: now.toISOString(),
        expiresAt: expiresAt.toISOString(),
      };
      await upsertAdvertisement(updatedAd);

      let emailSent = false;
      if (resolvedMeta.partnerEmail) {
        emailSent = await sendAdApprovalEmail({
          email: resolvedMeta.partnerEmail,
          ownerName: resolvedMeta.partnerOwnerName,
          shopName: updatedAd.storeName || updatedAd.storeId || 'Your Store',
          shopId: updatedAd.storeId || '',
          title: updatedAd.title,
          discount: updatedAd.discount,
          durationValue: updatedAd.durationValue,
          durationUnit: updatedAd.durationUnit,
          expiresAt: updatedAd.expiresAt,
        }).catch(() => false);
      }

      return NextResponse.json({ success: true, ad: updatedAd, emailSent }, { headers: corsHeaders });
    }

    if (action === 'REJECT') {
      const reason = String(body?.reason || '').trim();
      const now = new Date();
      const resolvedMeta = await resolveStoreMeta(
        targetAd.storeId || '',
        targetAd.storeName,
        targetAd.partnerEmail,
        targetAd.partnerOwnerName
      );
      const updatedAd: AdvertisementItem = {
        ...targetAd,
        storeName: resolvedMeta.storeName || targetAd.storeName,
        partnerEmail: resolvedMeta.partnerEmail,
        partnerOwnerName: resolvedMeta.partnerOwnerName,
        status: 'REJECTED',
        rejectionReason: reason || 'Not approved by admin.',
        reviewedAt: now.toISOString(),
      };
      await upsertAdvertisement(updatedAd);

      let emailSent = false;
      if (resolvedMeta.partnerEmail) {
        emailSent = await sendAdRejectionEmail({
          email: resolvedMeta.partnerEmail,
          ownerName: resolvedMeta.partnerOwnerName,
          shopName: updatedAd.storeName || updatedAd.storeId || 'Your Store',
          shopId: updatedAd.storeId || '',
          title: updatedAd.title,
          reason: updatedAd.rejectionReason,
        }).catch(() => false);
      }

      return NextResponse.json({ success: true, ad: updatedAd, emailSent }, { headers: corsHeaders });
    }

    const cleanStoreId = String(body?.storeId || '').trim();
    const resolvedMeta = await resolveStoreMeta(cleanStoreId, String(body?.storeName || ''));

    const updatedAd: AdvertisementItem = {
      ...targetAd,
      storeId: cleanStoreId || undefined,
      storeName: resolvedMeta.storeName || undefined,
    };
    await upsertAdvertisement(updatedAd);

    return NextResponse.json({ success: true, ad: updatedAd }, { headers: corsHeaders });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to update advertisement.' },
      { status: 500, headers: corsHeaders }
    );
  }
}

export async function DELETE(req: Request) {
  const corsHeaders = getCorsHeaders(req);
  if (!isAdminAuthorized(req)) {
    return NextResponse.json(
      { success: false, message: 'Unauthorized: Admin authentication required.' },
      { status: 401, headers: corsHeaders }
    );
  }

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id')?.trim();
    if (!id) {
      return NextResponse.json(
        { success: false, message: 'Advertisement id is required.' },
        { status: 400, headers: corsHeaders }
      );
    }

    const existing = await loadAdvertisements(true);
    const target = existing.find((a) => a.id === id);
    if (!target) {
      return NextResponse.json(
        { success: false, message: 'Advertisement not found.' },
        { status: 404, headers: corsHeaders }
      );
    }

    await deleteAdvertisementById(id);
    await deleteStoredAdImage(target.imageUrl);

    return NextResponse.json({ success: true, deletedId: id }, { headers: corsHeaders });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to delete advertisement.' },
      { status: 500, headers: corsHeaders }
    );
  }
}
