# API TEST REPORT — MY MEGA BACHAT MART

**Generated:** 2026-12-05  
**Base URL:** `http://127.0.0.1:3001` (`E2E_TEST_MODE=true`)

## Verified Endpoints Summary

| Endpoint | Method | Auth | Tested Behaviour | Status |
|---|---|---|---|---|
| `/api/health` | `GET` | Public | Health check returns 200 | PASS |
| `/api/v1/openapi.json` | `GET` | Public | OpenAPI spec returns 200 | PASS |
| `/api/products` | `GET` | Public | Catalog listing, search, sort (`price_asc`), empty search, XSS/SQLi query safety | PASS |
| `/api/stores` | `GET` | Public | Storefront partner locations list returns 200 | PASS |
| `/api/advertisements` | `GET` | Public | Active advertisements list returns 200 | PASS |
| `/api/location/serviceability` | `POST` | Public | Pincode `834001` serviceability check returns 200 (`GET` returns `405`) | PASS |
| `/api/smartchain/explorer` | `GET` | Public | SmartChain explorer audit endpoint returns 200 | PASS |
| `/api/auth/otp` | `POST` | Public | Rejects empty identifier (`400`), rejects wrong OTP (`400`), issues JWT for E2E OTP `123456` (`200`) | PASS |
| `/api/checkout/preview` | `POST` | Public | Ignores tampered client prices, enforces empty cart `400`, computes canonical totals | PASS |
| `/api/checkout/place-order` | `POST` | Public/Session | Creates order with real product (`200`), enforces empty cart `400`; guest `useWalletCredits: true` hits `500` (see `BUG-001`) | PARTIAL |
| `/api/payment/create-intent` | `POST` | Public | Generates `RAZORPAY_UPI_HYBRID` UPI URI & payment options | PASS |
| `/api/payment/webhook` | `POST` | HMAC-SHA256 | Rejects forged `x-razorpay-signature` (`400`) | PASS |
| `/api/orders` | `GET` | Customer/Admin | Rejects unauthenticated request (`401`) | PASS |
| `/api/orders/cancel` | `POST` | Owner/Admin | Rejects unauthorized cancellation (`403`) | PASS |
| `/api/savings` | `GET` | Public/Session | Returns 4-stream savings breakdown (Discounts, Cashback, Referral L1/L2/L3, Credits) | PASS |
| `/api/referrals` | `GET` | Public/Session | Returns `user.referralCode`, `user.inviteUrl`, and 3 tiers (5%, 2%, 1%) | PASS |
| `/api/producer/register` | `GET`/`POST` | Public/Admin | Validates mandatory fields (`400`), strips `bankAccount`/`ifscCode` from public `GET` | PASS |
| `/api/v1/shop/apply` | `POST` | Email OTP JWT | Rejects missing `emailVerificationToken` (`400`) | PASS |
| `/api/v1/shop/login` | `POST` | Public | Rejects invalid credentials (`401`) | PASS |
| `/api/v1/routing/check-availability` | `GET`/`POST` | Public | Flags unserviced pincode (`110001`), rejects empty pincode/items (`400`) | PASS |
| `/api/admin/login` | `POST` | Public | Rejects invalid passcode (`401`), issues HTTP-only `mbm_admin_token` (`200`) | PASS |
| `/api/admin/metrics` | `GET` | Admin | Rejects unauthenticated (`401`), returns metrics with admin cookie (`200`) | PASS |
| `/api/admin/inventory` | `GET` | Admin | Rejects unauthenticated (`401`), returns inventory with admin cookie (`200`) | PASS |
| `/api/admin/reports/master` | `GET` | Admin | Rejects unauthenticated (`401`) | PASS |
| `/api/v1/admin/merchants` | `GET` | Admin | Rejects unauthenticated (`401`), returns merchants with admin cookie (`200`) | PASS |
| `/api/v1/admin/pilot/metrics` | `GET` | Admin | Returns live pilot metrics with admin cookie (`200`) | PASS |
| `/api/store/orders` | `GET` | Partner/Admin | Rejects unauthenticated (`401`) | PASS |
