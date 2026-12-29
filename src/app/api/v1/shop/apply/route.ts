import '@/lib/envConfig';
import { NextResponse } from 'next/server';
import jwt from 'jsonwebtoken';
import { shopPartnerStore } from '@/lib/shopPartnerStore';
import { getJwtSecret } from '@/lib/securityUtils';
import { checkRateLimit, getClientIp, rateLimitExceededResponse } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const rl = await checkRateLimit({
      prefix: 'shop-apply',
      identifier: getClientIp(req),
      maxRequests: 10,
      windowSeconds: 600,
    });
    if (!rl.allowed) {
      return rateLimitExceededResponse(
        rl.retryAfterSeconds,
        'Too many application submissions from this network. Please wait 10 minutes before retrying.'
      );
    }

    const body = await req.json();

    const {
      shopName,
      ownerName,
      phone,
      email,
      address,
      city,
      state,
      pincode,
      businessType,
      yearsInBusiness,
      fssaiNumber,
      tradeLicenseNumber,
      gstin,
      panNumber,
      bankName,
      bankAccountNumber,
      ifscCode,
      documents,
      emailVerificationToken,
    } = body;

    // Validation for essential fields
    if (!shopName || !ownerName || !phone || !email) {
      return NextResponse.json(
        { success: false, message: 'Shop/Farm name, owner name, email, and contact phone number are required.' },
        { status: 400 }
      );
    }

    const cleanEmail = String(email).trim().toLowerCase();
    let isEmailVerified = false;
    if (emailVerificationToken) {
      try {
        const decoded: any = jwt.verify(String(emailVerificationToken), getJwtSecret(), { algorithms: ['HS256'] });
        if (decoded?.purpose === 'MERCHANT_EMAIL_VERIFY' && decoded?.email === cleanEmail) {
          isEmailVerified = true;
        }
      } catch {}
    }
    if (!isEmailVerified) {
      return NextResponse.json(
        { success: false, message: 'Please verify your email address with OTP before submitting your application.' },
        { status: 400 }
      );
    }

    const cleanPhone = String(phone).replace(/\D/g, '');
    if (cleanPhone.length < 10) {
      return NextResponse.json(
        { success: false, message: 'Please enter a valid 10-digit mobile number (e.g. 9845612300).' },
        { status: 400 }
      );
    }

    // Statutory license & PAN validation
    const cleanFssai = fssaiNumber ? String(fssaiNumber).trim() : '';
    if (!/^\d{14}$/.test(cleanFssai)) {
      return NextResponse.json(
        { success: false, message: 'FSSAI License Number must be a valid 14-digit number.' },
        { status: 400 }
      );
    }

    const cleanTradeLicense = tradeLicenseNumber ? String(tradeLicenseNumber).trim() : '';
    if (!cleanTradeLicense) {
      return NextResponse.json(
        { success: false, message: 'Municipal Trade License Number is required.' },
        { status: 400 }
      );
    }

    const cleanPan = panNumber ? String(panNumber).trim().toUpperCase() : '';
    if (!/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/.test(cleanPan)) {
      return NextResponse.json(
        { success: false, message: 'PAN Number must be a valid 10-character code (e.g. ABCDE1234F).' },
        { status: 400 }
      );
    }

    // All 4 verification document images/copies are mandatory
    const hasFssaiDoc = Boolean(documents?.fssaiCertUrl && String(documents.fssaiCertUrl).trim());
    const hasTradeDoc = Boolean(documents?.tradeLicenseUrl && String(documents.tradeLicenseUrl).trim());
    const hasPanDoc = Boolean(documents?.panCardUrl && String(documents.panCardUrl).trim());
    const hasStoreDoc = Boolean(documents?.storePhotoUrl && String(documents.storePhotoUrl).trim());
    if (!hasFssaiDoc || !hasTradeDoc || !hasPanDoc || !hasStoreDoc) {
      return NextResponse.json(
        { success: false, message: 'All 4 verification uploads (FSSAI License, Trade License, PAN Card, and Storefront Photo) are mandatory.' },
        { status: 400 }
      );
    }

    const effectivePincode = pincode || '834001';
    const effectiveEmail = email && String(email).trim() !== '' 
      ? String(email).trim() 
      : `${cleanPhone}@partner.mymbmart.com`;
    const effectiveAddress = address && String(address).trim() !== '' 
      ? String(address).trim() 
      : `Main Market Area, Pincode ${effectivePincode}`;
    const effectiveTradeLicense = cleanTradeLicense;
    const effectiveBankAcc = bankAccountNumber || 'PENDING_ONBOARDING';
    const effectiveIfsc = ifscCode || 'SBIN000000';
    const effectiveFssai = cleanFssai;

    // Sync existing Redis applications before assigning next sequence number
    await shopPartnerStore.syncFromRedis(true).catch(() => {});

    const application = shopPartnerStore.submitApplication({
      shopName: String(shopName).trim(),
      ownerName: String(ownerName).trim(),
      phone: cleanPhone,
      email: effectiveEmail,
      address: effectiveAddress,
      city: city || 'Ranchi',
      state: state || 'Jharkhand',
      pincode: effectivePincode,
      businessType: businessType || 'KIRANA_GENERAL',
      yearsInBusiness: Number(yearsInBusiness) || 1,
      fssaiNumber: effectiveFssai,
      tradeLicenseNumber: effectiveTradeLicense,
      gstin: gstin || 'UNREGISTERED',
      panNumber: panNumber || 'PENDING',
      bankName: bankName || 'State Bank of India',
      bankAccountNumber: effectiveBankAcc,
      ifscCode: effectiveIfsc,
      documents: documents || {},
    });

    // Authoritative Redis persistence across all subdomains and Passenger worker processes
    await shopPartnerStore.saveToRedis().catch(() => {});

    // Authoritative PostgreSQL persistence across all Node worker processes
    if (process.env.DATABASE_URL) {
      try {
        const { prisma } = await import('@/lib/prisma');
        const last10Phone = cleanPhone.slice(-10);
        let user = await prisma.user.findFirst({
          where: {
            OR: [
              { phone: cleanPhone },
              ...(last10Phone ? [{ phone: last10Phone }] : []),
              { email: effectiveEmail.toLowerCase() },
            ],
          },
        });
        if (!user) {
          user = await prisma.user.create({
            data: {
              name: String(ownerName).trim(),
              phone: cleanPhone,
              email: effectiveEmail,
              memberId: 'MBM-SEL-' + Math.floor(100000 + Math.random() * 900000),
              referralCode: 'REF-' + Math.floor(10000 + Math.random() * 90000),
              role: 'SELLER',
            },
          });
        }
        await prisma.sellerProfile.upsert({
          where: { userId: user.id },
          create: {
            userId: user.id,
            businessName: String(shopName).trim(),
            isSHG: businessType === 'SHG_COOPERATIVE',
            shgGroupName: businessType === 'SHG_COOPERATIVE' ? String(shopName).trim() : null,
            gstin: gstin || null,
            fssaiNumber: effectiveFssai,
            city: city || 'Ranchi',
            state: state || 'Jharkhand',
            isVerified: false,
          },
          update: {
            businessName: String(shopName).trim(),
            gstin: gstin || null,
            fssaiNumber: effectiveFssai,
            city: city || 'Ranchi',
            state: state || 'Jharkhand',
            isVerified: false,
          },
        });
      } catch (dbErr) {
        console.warn('Postgres merchant application persistence notice:', dbErr);
      }
    }

    return NextResponse.json({
      success: true,
      message: `Your application (${application.applicationNumber}) has been submitted successfully to MegaBachatMart!`,
      applicationNumber: application.applicationNumber,
      applicationId: application.id,
      application,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to submit merchant application.' },
      { status: 500 }
    );
  }
}
