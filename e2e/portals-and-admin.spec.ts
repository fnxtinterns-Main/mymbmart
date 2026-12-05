import { test, expect } from '@playwright/test';

test.describe('Module 9, 10 & 11 — Producer, Partner/Merchant & Admin Portals', () => {
  test('TC-PRODUSER-001..003: Producer portal loads and validates mandatory registration fields without exposing bank details publicly', async ({ page, request }) => {
    await page.goto('/producer');
    await expect(page.locator('body')).toContainText(/producer|shg|partner/i);

    // Reject missing mandatory fields
    const badProducer = await request.post('/api/producer/register', {
      data: { businessName: '', phone: '' },
    });
    expect(badProducer.status()).toBe(400);

    // Public GET must strip bankAccount / ifscCode
    const listRes = await request.get('/api/producer/register');
    expect(listRes.status()).toBe(200);
    const listJson = await listRes.json();
    expect(listJson.success).toBe(true);
    for (const p of listJson.producers || []) {
      expect(p.bankAccount).toBeUndefined();
      expect(p.ifscCode).toBeUndefined();
    }
  });

  test('TC-PARTNER-001..003: Partner hub, shop register & login pages load and APIs enforce email OTP and credentials', async ({ page, request }) => {
    for (const path of ['/partners', '/shop/login', '/shop/register']) {
      const res = await page.goto(path);
      expect(res?.status()).toBe(200);
    }

    // Shop apply rejects missing email verification token
    const applyRes = await request.post('/api/v1/shop/apply', {
      data: { shopName: 'Test Store', ownerName: 'Test', phone: '9874561230', email: 'test@example.com' },
    });
    expect(applyRes.status()).toBe(400);

    // Shop login rejects invalid credentials
    const badLogin = await request.post('/api/v1/shop/login', {
      data: { identifier: 'NONEXISTENT_SHOP', password: 'wrong' },
    });
    expect(badLogin.status()).toBe(401);
  });

  test('TC-ADMIN-001..022: Admin login enforces credentials and grants access to metrics, inventory, merchants, and pilot KPIs', async ({ page, request }) => {
    try {
      const dotenv = await import('dotenv');
      dotenv.config();
    } catch {}
    const adminEmail = process.env.ADMIN_EMAIL || 'test@test.com';
    const adminPin = process.env.ADMIN_PIN || 'MBM#Test001@2026';

    // Reject wrong credentials
    const badAdmin = await request.post('/api/admin/login', {
      data: { email: 'wrong@mymbmart.com', passcode: 'WRONG_PASS' },
    });
    expect(badAdmin.status()).toBe(401);

    // Browser admin login & protected API checks
    await page.goto('/admin/login');
    await page.getByLabel(/email|store id/i).fill(adminEmail);
    await page.getByLabel(/password|passcode/i).fill(adminPin);
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page).toHaveURL(/\/admin(\?|$)/, { timeout: 10_000 });

    // Verify admin APIs succeed with the authenticated session cookie
    const metricsRes = await page.request.get('/api/admin/metrics');
    expect(metricsRes.status()).toBe(200);

    const invRes = await page.request.get('/api/admin/inventory');
    expect(invRes.status()).toBe(200);

    const merchantsRes = await page.request.get('/api/v1/admin/merchants');
    expect(merchantsRes.status()).toBe(200);

    const pilotRes = await page.request.get('/api/v1/admin/pilot/metrics');
    expect(pilotRes.status()).toBe(200);
  });
});
