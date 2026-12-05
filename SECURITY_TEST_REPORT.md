# SECURITY TEST REPORT — MY MEGA BACHAT MART

**Generated:** 2026-12-05

## 1. Security Controls Verified (PASS)

| Control | Test Case | Result |
|---|---|---|
| **Broken Access Control (Admin/Partner/Customer APIs)** | `TC-AUTH-015..017 & SEC-RBAC` | PASS — `/api/orders`, `/api/admin/metrics`, `/api/admin/inventory`, `/api/admin/reports/master`, `/api/v1/admin/merchants`, `/api/store/orders` all return `401` without valid JWT/session cookies. |
| **Admin Login Brute/Wrong Passcode** | `TC-ADMIN-001` | PASS — Invalid email/passcode returns `401` and sets no cookie. |
| **Payment Webhook Spoofing** | `TC-SEC-WEBHOOK` | PASS — Forged `x-razorpay-signature` rejected with `400` via timing-safe HMAC-SHA256 verification. |
| **Client Price Tampering** | `TC-SAVE-009` | PASS — `/api/checkout/preview` looks up canonical `mrp` and `bachatPrice` from PostgreSQL/catalog and ignores client-supplied prices. |
| **PII & Secret Exposure** | `TC-AUTH-014`, `TC-PRODUSER-003` | PASS — OTP login response omits `passwordHash`/`passcode`; `/api/producer/register` `GET` strips `bankAccount` and `ifscCode` for non-admin callers. |
| **Input Validation / XSS & SQLi Safety** | `TC-SEC-INJ-001` | PASS — `<script>alert('xss')</script>` and `' OR '1'='1'; DROP TABLE users;--` in `/api/products?search=` return `200` safely without server errors. |
| **Unauthorized Order Cancellation** | `TC-ORDER-016` | PASS — Unauthenticated `/api/orders/cancel` rejected with `403`. |
| **Dependency Vulnerabilities** | `npm audit --audit-level=high` | PASS — 0 high or critical vulnerabilities (1 low in `minimatch`). |

## 2. Security Notes / Findings

1. **Wallet Credit Tampering Test Mode Edge Case (`BUG-001`):** In `E2E_TEST_MODE=true`, unauthenticated `place-order` with `useWalletCredits: true` passes `userWalletBalance` into memory before PostgreSQL `RewardAccount` rejects it with `500` (`Insufficient wallet credit balance.`). PostgreSQL blocks unauthorized credit deduction, but returning `400` earlier is cleaner.
2. **Untested External OAuth:** Live Google OAuth (`NEXT_PUBLIC_GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`) and Apple Sign-In (`RS256` live token) were not tested in local headless E2E.
