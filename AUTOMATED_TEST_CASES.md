# AUTOMATED TEST CASES — MY MEGA BACHAT MART

**Test Directory:** `e2e/`  
**Runner:** Playwright (`@playwright/test@1.65.1`, `E2E_TEST_MODE=true`, `http://127.0.0.1:3001`)

| Test File | Test IDs Covered | Scope |
|---|---|---|
| `e2e/homepage-and-catalog.spec.ts` | `TC-HOME-001..015`, `TC-PROD-001..012`, `TC-CART-001..012` | Homepage rendering, zero JS errors, public/footer links, `/contact`, `/api/products` search/sort/empty search, `/shop` product cards, cart add/MRP-vs-Bachat/localStorage persistence, `/producer` cart clean init |
| `e2e/auth-and-security.spec.ts` | `TC-AUTH-001..017`, `TC-SEC-RBAC`, `TC-SEC-INJ-001` | OTP send validation, wrong OTP rejection, E2E OTP login, no password/passcode leak, 401 enforcement on protected admin/partner/customer routes, forged HMAC webhook rejection, SQLi/XSS input safety |
| `e2e/checkout-savings-referrals.spec.ts` | `TC-ORDER-001..018`, `TC-SAVE-001..009`, `TC-WALLET-001..010`, `TC-REF-001..015` | `/api/checkout/preview` server-side price lookup (anti-tampering), empty cart 400, `/api/checkout/place-order` + `/api/payment/create-intent`, unauthorized cancel rejection, `/savings` & `/api/savings` 4-stream breakdown, `/refer` & `/api/referrals` L1 5% / L2 2% / L3 1% tiers |
| `e2e/portals-and-admin.spec.ts` | `TC-PRODUSER-001..003`, `TC-PARTNER-001..003`, `TC-ADMIN-001..022` | `/producer` & `/api/producer/register` validation & bank PII stripping, `/partners`, `/shop/login`, `/shop/register`, `/api/v1/shop/apply` email-OTP enforcement, `/admin/login` & `/api/admin/metrics`, `/api/admin/inventory`, `/api/v1/admin/merchants`, `/api/v1/admin/pilot/metrics` |
| `e2e/api-and-responsive.spec.ts` | `TC-API-001..010`, `TC-RESP-Desktop`, `TC-RESP-Laptop`, `TC-RESP-Tablet`, `TC-RESP-Android-Mobile`, `TC-RESP-iPhone-Mobile` | Public health/OpenAPI/products/stores/ads/serviceability/smartchain endpoints + 5 responsive viewports (`1440x900`, `1280x720`, `768x1024`, `360x800`, `390x844`) zero horizontal overflow check |
| `e2e/golden-path.spec.ts` | Legacy Golden Path | Guest -> cart -> OTP login -> checkout -> order -> admin verification |
| `e2e/regression-suite.spec.ts` | Legacy Regression (12 tests) | Storefront, empty cart, OTP, admin login, forged webhook, wallet cap, routing, order details, multi-page session |
