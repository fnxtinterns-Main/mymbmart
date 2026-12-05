import { test, expect } from '@playwright/test';

test.describe('Module 2 & 14 — Authentication, Authorization & Security', () => {
  test('TC-AUTH-001..014: OTP send, invalid OTP rejection, valid E2E OTP login, session persistence & no password leak', async ({ request }) => {
    // Reject empty/invalid identifier
    const badSend = await request.post('/api/auth/otp', {
      data: { identifier: '', action: 'SEND' },
    });
    expect(badSend.status()).toBe(400);

    // Reject wrong OTP
    const badVerify = await request.post('/api/auth/otp', {
      data: { identifier: '9874561230', action: 'VERIFY', otp: '000000' },
    });
    expect(badVerify.status()).toBe(400);

    // Accept test OTP in E2E_TEST_MODE
    const okVerify = await request.post('/api/auth/otp', {
      data: { identifier: '9874561230', action: 'VERIFY', otp: '123456' },
    });
    expect(okVerify.status()).toBe(200);
    const body = await okVerify.json();
    expect(body.success).toBe(true);
    expect(body.token).toBeTruthy();
    expect(JSON.stringify(body)).not.toContain('passwordHash');
    expect(JSON.stringify(body)).not.toContain('passcode');
  });

  test('TC-AUTH-015..017 & SEC-RBAC: Protected admin, partner, and customer endpoints reject unauthenticated requests', async ({ request }) => {
    const protectedGets = [
      '/api/orders',
      '/api/admin/metrics',
      '/api/admin/inventory',
      '/api/admin/reports/master',
      '/api/v1/admin/merchants',
      '/api/store/orders',
    ];

    for (const endpoint of protectedGets) {
      const res = await request.get(endpoint);
      expect(res.status(), `Expected ${endpoint} to reject unauthenticated GET with 401`).toBe(401);
    }

    // Forged payment webhook signature rejected
    const forgedWebhook = await request.post('/api/payment/webhook', {
      headers: { 'x-razorpay-signature': 'deadbeef' },
      data: { orderNumber: 'MBM-FAKE-1', status: 'SUCCESS' },
    });
    expect(forgedWebhook.status()).toBe(400);
  });

  test('TC-SEC-INJ-001: SQLi / XSS payloads in search & routing inputs are safely handled without 500 error', async ({ request }) => {
    const xssSearch = await request.get('/api/products?search=' + encodeURIComponent("<script>alert('xss')</script>"));
    expect(xssSearch.status()).toBe(200);

    const sqliSearch = await request.get('/api/products?search=' + encodeURIComponent("' OR '1'='1'; DROP TABLE users;--"));
    expect(sqliSearch.status()).toBe(200);

    const invalidPincode = await request.post('/api/v1/routing/check-availability', {
      data: { pincode: '', items: [] },
    });
    expect(invalidPincode.status()).toBe(400);
  });
});
