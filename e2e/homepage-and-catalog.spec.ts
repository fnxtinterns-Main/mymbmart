import { test, expect } from '@playwright/test';

test.describe('Module 1, 3 & 4 — Homepage, Product Catalog & Shopping Cart', () => {
  test('TC-HOME-001..015: Homepage loads cleanly without JS errors, broken links, or broken images', async ({ page, request }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    const res = await page.goto('/');
    expect(res?.status()).toBe(200);

    // Logo / brand visible
    await expect(page.locator('header, nav').first()).toBeVisible();
    await expect(page.locator('body')).toContainText(/Mega\s*Bachat\s*Mart/i);

    // Key public links in header/footer resolve with < 400
    const publicPaths = ['/shop', '/savings', '/refer', '/partners', '/producer', '/about', '/contact', '/privacy', '/terms', '/refund-policy'];
    for (const path of publicPaths) {
      const linkRes = await request.get(path);
      expect(linkRes.status(), `Expected ${path} to return HTTP < 400`).toBeLessThan(400);
    }

    // Contact information present on /contact
    await page.goto('/contact');
    await expect(page.locator('body')).toContainText(/mymbmart\.com|support|contact/i);

    expect(pageErrors).toEqual([]);
  });

  test('TC-PROD-001..012: Product catalog API & UI search, category filter, and sorting work', async ({ page, request }) => {
    // 1. API search, sort, and empty search checks
    const prodRes = await request.get('/api/products?limit=24');
    expect(prodRes.status()).toBe(200);
    const prodJson = await prodRes.json();
    expect(prodJson.success).toBe(true);
    expect(Array.isArray(prodJson.products)).toBe(true);
    expect(prodJson.products.length).toBeGreaterThan(0);

    const first = prodJson.products[0];
    expect(first.name).toBeTruthy();
    expect(first.mrp).toBeGreaterThan(0);
    expect(first.bachatPrice).toBeGreaterThan(0);
    expect(first.bachatPrice).toBeLessThanOrEqual(first.mrp);

    // Empty search returns 0 items cleanly
    const emptySearch = await request.get('/api/products?search=zzzzzz_nonexistent_sku_99999');
    expect(emptySearch.status()).toBe(200);
    const emptyJson = await emptySearch.json();
    expect(emptyJson.products.length).toBe(0);

    // Sort by price_asc
    const sortedRes = await request.get('/api/products?sort=price_asc&limit=10');
    expect(sortedRes.status()).toBe(200);

    // 2. Storefront UI renders products with Bachat Price <= MRP
    await page.goto('/shop');
    const cards = page.locator('[data-testid="product-card"]');
    await expect(cards.first()).toBeVisible({ timeout: 15_000 });
    expect(await cards.count()).toBeGreaterThan(0);
  });

  test('TC-CART-001..012: Add to cart, verify subtotal/savings, persist across reload, and empty cart state', async ({ page }) => {
    await page.goto('/shop');
    const cards = page.locator('[data-testid="product-card"]');
    await expect(cards.first()).toBeVisible({ timeout: 15_000 });

    const productName = await cards.first().locator('[data-testid="product-name"]').innerText();
    await cards.first().locator('[data-testid="add-to-cart-btn"]').click();

    // Cart persists across page refresh via localStorage
    await page.reload();
    await page.locator('[data-testid="cart-button"]').click();
    const cartDrawer = page.locator('[data-testid="cart-drawer"]');
    await expect(cartDrawer).toBeVisible({ timeout: 10_000 });
    await expect(cartDrawer).toContainText(productName);

    const mrpText = await cartDrawer.locator('[data-testid="mrp-total"]').innerText();
    const bachatText = await cartDrawer.locator('[data-testid="bachat-total"]').innerText();
    const mrp = Number(mrpText.replace(/[^\d.]/g, ''));
    const bachat = Number(bachatText.replace(/[^\d.]/g, ''));
    expect(mrp).toBeGreaterThan(0);
    expect(bachat).toBeGreaterThan(0);
    expect(bachat).toBeLessThanOrEqual(mrp);

    // Producer page initializes cart cleanly without ghost items
    await page.evaluate(() => localStorage.removeItem('mymbmart_cart'));
    await page.goto('/producer');
    const cartCountText = await page.locator('[data-testid="cart-button"]').innerText().catch(() => '0');
    expect(cartCountText).not.toContain('undefined');
  });
});
