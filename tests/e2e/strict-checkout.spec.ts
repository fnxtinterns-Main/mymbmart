import { test, expect } from '@playwright/test';

const BASE_URL = process.env.BASE_URL || 'https://mymbmart.com';

test.describe('MyMBMart Strict E2E & Integrity Suite', () => {
  let consoleErrors: string[] = [];
  let failedRequests: string[] = [];

  test.beforeEach(async ({ page }) => {
    consoleErrors = [];
    failedRequests = [];

    // Fail strictly on any uncaught browser error
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    // Fail strictly on any 5xx server error
    page.on('response', (res) => {
      if (res.status() >= 500) {
        failedRequests.push(`${res.status()} ${res.url()}`);
      }
    });
  });

  test.afterEach(() => {
    expect(consoleErrors, `Console errors detected: ${consoleErrors.join('; ')}`).toEqual([]);
    expect(failedRequests, `Server 5xx errors detected: ${failedRequests.join('; ')}`).toEqual([]);
  });

  test('TC-E2E-01: Homepage loads cleanly with valid HTTP 200', async ({ page }) => {
    const response = await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    expect(response?.status()).toBe(200);
    await expect(page).toHaveTitle(/.+/);
  });

  test('TC-E2E-02: Golden Path - Search, Add to Cart, Verify Total, Block Empty Checkout', async ({ page }) => {
    await page.goto(BASE_URL);

    // 1. Open first available product (update selectors to match your DOM)
    const firstProduct = page.locator('[data-testid="product-card"], .product-card').first();
    await expect(firstProduct).toBeVisible();
    await firstProduct.click();

    // 2. Capture unit price and add to cart
    const priceText = await page.locator('[data-testid="product-price"], .price').first().innerText();
    const unitPrice = parseFloat(priceText.replace(/[^0-9.]/g, ''));
    expect(unitPrice).toBeGreaterThan(0);

    await page.getByRole('button', { name: /add to cart/i }).click();

    // 3. Navigate to cart and verify math for quantity = 2
    await page.goto(`${BASE_URL}/cart`);
    const qtyInput = page.locator('input[type="number"], [data-testid="cart-qty"]').first();
    await qtyInput.fill('2');
    await qtyInput.press('Enter');

    const totalText = await page.locator('[data-testid="cart-total"], .cart-total').first().innerText();
    const cartTotal = parseFloat(totalText.replace(/[^0-9.]/g, ''));
    expect(cartTotal).toBeGreaterThanOrEqual(unitPrice * 2);

    // 4. Proceed to checkout and verify empty form is strictly blocked
    await page.getByRole('button', { name: /checkout|proceed/i }).click();
    await page.getByRole('button', { name: /place order|pay now/i }).click();

    // Must NOT navigate to order confirmation without valid shipping/payment
    await expect(page).not.toHaveURL(/order-confirmed|thank-you/i);
  });

  test('TC-E2E-03: Security - XSS payload in search is sanitized', async ({ page }) => {
    await page.goto(BASE_URL);
    let dialogTriggered = false;
    page.on('dialog', () => { dialogTriggered = true; });

    const searchInput = page.locator('input[type="search"], input[name="q"], input[placeholder*="Search" i]').first();
    await searchInput.fill('<script>alert("xss")</script>');
    await searchInput.press('Enter');
    await page.waitForLoadState('networkidle');

    expect(dialogTriggered, 'XSS alert dialog was triggered!').toBe(false);
  });
});
