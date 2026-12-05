import { test, expect } from '@playwright/test';

test.describe('Module 12 & 15 — API Contracts & Responsive Viewports', () => {
  test('TC-API-001..010: Public health, OpenAPI, stores, ads, serviceability & smartchain endpoints respond cleanly', async ({ request }) => {
    const publicGets = [
      '/api/health',
      '/api/v1/openapi.json',
      '/api/products?limit=5',
      '/api/stores',
      '/api/advertisements',
      '/api/smartchain/explorer',
    ];

    for (const endpoint of publicGets) {
      const res = await request.get(endpoint);
      expect(res.status(), `Expected ${endpoint} to return 200`).toBe(200);
    }

    const svcRes = await request.post('/api/location/serviceability', {
      data: { pincode: '834001' },
    });
    expect(svcRes.status()).toBe(200);
  });

  const viewports = [
    { name: 'Desktop', width: 1440, height: 900 },
    { name: 'Laptop', width: 1280, height: 720 },
    { name: 'Tablet', width: 768, height: 1024 },
    { name: 'Android Mobile', width: 360, height: 800 },
    { name: 'iPhone Mobile', width: 390, height: 844 },
  ];

  for (const vp of viewports) {
    test(`TC-RESP-${vp.name.replace(/\s+/g, '-')}: Storefront renders without horizontal overflow at ${vp.width}x${vp.height}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/shop');
      await expect(page.locator('[data-testid="product-card"]').first()).toBeVisible({ timeout: 15_000 });

      const overflow = await page.evaluate(() => {
        return document.documentElement.scrollWidth - document.documentElement.clientWidth;
      });
      expect(overflow, `Horizontal overflow detected on /shop at ${vp.width}px`).toBeLessThanOrEqual(2);
    });
  }
});
