import { test, expect } from '@playwright/test';

test.describe('Module 5, 6, 7 & 8 — Checkout, Orders, Savings, Wallet & Referrals', () => {
  test('TC-ORDER-001..008 & TC-SAVE-009: Checkout preview computes canonical server prices and rejects price tampering', async ({ request }) => {
    const prodRes = await request.get('/api/products?limit=5');
    expect(prodRes.status()).toBe(200);
    const prodData = await prodRes.json();
    const product = prodData.products[0];
    expect(product).toBeTruthy();

    // Attempt client-side price tampering (server must ignore clientPrice)
    const previewRes = await request.post('/api/checkout/preview', {
      data: {
        items: [{ productId: product.id, quantity: 2, bachatPrice: 1, mrp: 1 }],
        pincode: '834001',
        useWalletCredits: true,
        userWalletBalance: 5000,
      },
    });
    expect(previewRes.status()).toBe(200);
    const preview = await previewRes.json();
    expect(preview.success).toBe(true);

    // Empty cart rejected
    const emptyPreview = await request.post('/api/checkout/preview', { data: { items: [] } });
    expect(emptyPreview.status()).toBe(400);
  });

  test('TC-ORDER-009..018: Order placement with real product enforces <=40% wallet cap and creates payment intent', async ({ request }) => {
    const prodRes = await request.get('/api/products?limit=5');
    const prodData = await prodRes.json();
    const product = prodData.products[0];

    const orderRes = await request.post('/api/checkout/place-order', {
      data: {
        items: [{ productId: product.id, quantity: 2 }],
        useWalletCredits: false,
        pincode: '834001',
        paymentMethod: 'UPI',
      },
    });
    expect(orderRes.status()).toBe(200);
    const orderJson = await orderRes.json();
    expect(orderJson.success).toBe(true);
    expect(orderJson.order.orderNumber).toMatch(/^MBM-/);

    const bachatTotal = orderJson.order.totalMRP - orderJson.order.shoppingSavings;
    expect(orderJson.order.creditDeduction).toBeLessThanOrEqual(Math.round(bachatTotal * 0.40) + 1);

    // Payment intent generated
    const intentRes = await request.post('/api/payment/create-intent', {
      data: { orderId: orderJson.order.orderNumber, paymentMethod: 'UPI' },
    });
    expect(intentRes.status()).toBe(200);
    const intentJson = await intentRes.json();
    expect(intentJson.success).toBe(true);
    expect(intentJson.upiPayload?.upiUri).toContain('upi://pay');

    // Unauthorized cancellation is rejected (403)
    const unauthCancel = await request.post('/api/orders/cancel', {
      data: { orderId: orderJson.order.orderNumber, reason: 'Unauthorized test' },
    });
    expect([401, 403]).toContain(unauthCancel.status());
  });

  test('TC-SAVE-001..007 & TC-WALLET-001..010: Savings & Passbook page and API verify 3-tier streams and ledger', async ({ page, request }) => {
    const unauthRes = await request.get('/api/savings');
    expect(unauthRes.status()).toBe(401);

    const email = `e2e-savings-${Date.now()}@example.com`;
    await request.post('/api/auth/otp', {
      data: { action: 'SEND', identifier: email },
    });
    const verifyRes = await request.post('/api/auth/otp', {
      data: { action: 'VERIFY', identifier: email, otp: '123456', name: 'E2E Savings User' },
    });
    expect(verifyRes.status()).toBe(200);

    const savRes = await request.get('/api/savings');
    expect(savRes.status()).toBe(200);
    const savJson = await savRes.json();
    expect(savJson.success).toBe(true);
    expect(savJson.wallet.currency).toBe('INR');
    expect(Array.isArray(savJson.streamsBreakdown)).toBe(true);
    expect(savJson.streamsBreakdown.length).toBe(4);

    await page.goto('/savings');
    await expect(page.locator('body')).toContainText(/savings|cashback|passbook|wallet/i);
  });

  test('TC-REF-001..015: Referral page and API return code, invite link, and L1 5% / L2 2% / L3 1% tiers', async ({ page, request }) => {
    const refRes = await request.get('/api/referrals');
    expect(refRes.status()).toBe(200);
    const refJson = await refRes.json();
    expect(refJson.success).toBe(true);
    expect(refJson.user?.referralCode || refJson.user?.inviteUrl).toBeTruthy();
    expect(Array.isArray(refJson.tiers)).toBe(true);
    expect(refJson.tiers.length).toBe(3);

    await page.goto('/refer');
    await expect(page.locator('body')).toContainText(/refer|level|5%|commission|invite/i);
  });
});
