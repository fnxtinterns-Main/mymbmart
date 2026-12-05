# BUG AND ERROR REPORT — MY MEGA BACHAT MART

**Generated:** 2026-12-05

## 1. Application Defect

### BUG-001: Unauthenticated `place-order` with `useWalletCredits: true` returns HTTP `500` instead of `400`
- **Test ID:** `regression-suite.spec.ts` #8 (`Order placement computes wallet cap at exactly ≤ 40%`)
- **API Endpoint:** `POST /api/checkout/place-order` (`src/app/api/checkout/place-order/route.ts` L118-120 & L402-415)
- **Steps to Reproduce:** Send `POST /api/checkout/place-order` in `E2E_TEST_MODE=true` without a session cookie, passing `{ items: [{ productId, quantity: 2 }], useWalletCredits: true, userWalletBalance: 5000 }`.
- **Expected Result:** Server either caps/ignores unverified guest `userWalletBalance` or returns `400 Bad Request` (`Insufficient wallet credit balance`).
- **Actual Result:** Line 119 accepts `userWalletBalance = 5000` in memory, then line 413 throws `Error('Insufficient wallet credit balance.')` inside `prisma.$transaction`, returning HTTP `500`.
- **Severity:** **Medium** (causes `500` on guest wallet credit requests in test mode; PostgreSQL transaction safely rolls back and prevents free credits).
- **Suggested Correction:** Verify `dbUser.rewardAccount.balance` before computing `creditDeduction`, or return HTTP `400` when `Insufficient wallet credit balance` is thrown.

## 2. Legacy Test-Suite Configuration Issues (3 Failures)

### TEST-001: Legacy `golden-path.spec.ts` & `regression-suite.spec.ts` (#6, #11) hardcode `'test@test.com'` / `'MBM#Test001@2026'`
- **Test IDs:** `golden-path.spec.ts`, `regression-suite.spec.ts` #6 & #11
- **Page / Endpoint:** `/admin/login` -> `POST /api/admin/login`
- **Actual Result:** When `.env` sets `ADMIN_EMAIL` / `ADMIN_PIN`, `/api/admin/login` validates against the `.env` values and rejects the hardcoded `'test@test.com'` credentials with `401`.
- **Severity:** **Low** (test-fixture mismatch; `e2e/portals-and-admin.spec.ts` loads `.env` via `dotenv` and passes).
- **Suggested Correction:** Update the two legacy specs to read `process.env.ADMIN_EMAIL` and `process.env.ADMIN_PIN` after calling `dotenv.config()`.
