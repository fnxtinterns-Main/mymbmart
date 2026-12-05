import { test, expect } from '@playwright/test';

test.describe('Post-Deployment Smoke Tests', () => {
  test('should return 200 OK from /api/health and core storefront pages', async ({ request }) => {
    for (const path of ['/api/health', '/', '/shop', '/api/products?limit=1']) {
      const res = await request.get(path);
      expect(res.status(), `Smoke check failed for ${path}`).toBe(200);
    }
  });
});
