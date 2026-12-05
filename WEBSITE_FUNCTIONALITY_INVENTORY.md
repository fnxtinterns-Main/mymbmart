# MY MEGA BACHAT MART — COMPLETE WEBSITE FUNCTIONALITY INVENTORY

**Generated:** 2026-12-05  
**Source Code Audited:** `src/app/` (24 pages), `src/app/api/` (52 API routes), `src/lib/` (stores & engines), `prisma/schema.prisma` (24 models)

---

## 1. Frontend Pages & Routes (24 Routes)

| Route | Role | Expected Behaviour | API Dependencies | Test Case IDs | Status |
|---|---|---|---|---|---|
| `/` | Customer / Guest | Homepage with hero banner, search, categories, featured products, savings CTA, footer | `/api/products`, `/api/advertisements` | TC-HOME-001..015 | Implemented |
| `/shop` | Customer / Guest | Storefront catalog, search, category/SHG/price/sort filters, store selection, add-to-cart | `/api/products`, `/api/stores`, `/api/advertisements` | TC-PROD-001..012, TC-CART-001..012 | Implemented |
| `/checkout` | Customer | Delivery address, pincode availability, split wallet (≤40% cap) + gateway summary, place order | `/api/checkout/preview`, `/api/checkout/place-order`, `/api/payment/create-intent`, `/api/v1/routing/check-availability` | TC-ORDER-001..011 | Implemented |
| `/orders` | Customer | Customer order history list & status overview | `/api/orders` | TC-ORDER-012 | Implemented |
| `/orders/[id]` | Customer | Order detail, tracking timeline, delivery OTP, cancellation action | `/api/orders/[id]`, `/api/orders/cancel` | TC-ORDER-013..018 | Implemented |
| `/order-confirmation` | Customer | Post-checkout confirmation screen displaying order reference | `/api/orders/[id]` | TC-ORDER-009 | Implemented |
| `/savings` | Customer | Savings & Wallet dashboard: instant discounts, cashback, referral rewards, passbook ledger | `/api/savings`, `/api/smartchain/explorer` | TC-SAVE-001..009, TC-WALLET-001..012 | Implemented |
| `/refer` | Customer | Referral hub: referral code, invite link, 3-tier tree (L1 5%, L2 2%, L3 1%), earnings | `/api/referrals`, `/api/promoter/team` | TC-REF-001..015 | Implemented |
| `/profile` | Customer | Profile view/edit, saved addresses, account settings, logout | `/api/user/profile`, `/api/auth/otp` | TC-AUTH-012, TC-AUTH-014..016 | Implemented |
| `/producer` | Producer / SHG | Producer/SHG onboarding & registration portal | `/api/producer/register` | TC-PRODUSER-001..012 | Implemented |
| `/partners` | Partner / Merchant | Partner hub overview, store onboarding info, links to login/register | `/api/stores` | TC-PARTNER-001 | Implemented |
| `/shop/register` | Partner / Merchant | Multi-step merchant/shop registration with email OTP & document upload | `/api/v1/shop/verify-email`, `/api/v1/shop/upload-doc`, `/api/v1/shop/apply` | TC-PARTNER-002 | Implemented |
| `/shop/login` | Partner / Merchant | Partner login via Store ID/Phone + password (rate-limited) | `/api/v1/shop/login` | TC-PARTNER-003 | Implemented |
| `/shop/portal` | Partner / Merchant | Merchant dashboard: orders, stock updates, CSV bulk upload, branches, ad requests | `/api/store/orders`, `/api/v1/shop/update-stock`, `/api/v1/shop/upload-csv`, `/api/v1/shop/branches`, `/api/advertisements` | TC-PARTNER-004..012 | Implemented |
| `/admin/login` | Admin | Admin login with email & passcode (`mbm_admin_token` HTTP-only cookie) | `/api/admin/login` | TC-ADMIN-001 | Implemented |
| `/admin` | Admin | Admin control panel: metrics, orders, inventory, merchants, ads, routing, pilot KPIs, reports | `/api/admin/metrics`, `/api/admin/inventory`, `/api/v1/admin/merchants`, `/api/v1/admin/pilot/metrics`, `/api/admin/reports/master` | TC-ADMIN-002..022 | Implemented |
| `/admin/orders` | Admin | Dedicated admin orders management view | `/api/orders`, `/api/store/orders` | TC-ADMIN-015 | Implemented |
| `/about` | Public | About Mega Bachat Mart informational page | None | TC-HOME-011, TC-HOME-014 | Implemented |
| `/contact` | Public | Contact information & support page | None | TC-HOME-012 | Implemented |
| `/privacy` | Public | Privacy policy page | None | TC-HOME-011 | Implemented |
| `/terms` | Public | Terms & conditions page | None | TC-HOME-011 | Implemented |
| `/refund-policy` | Public | Refund & cancellation policy page | None | TC-HOME-011 | Implemented |
| `/api-docs` | Developer | OpenAPI documentation viewer | `/api/v1/openapi.json` | TC-API-DOCS-001 | Implemented |

---

## 2. API Endpoints Inventory (52 Routes)

### Auth & User
- `POST /api/auth/otp` — Send/verify OTP (`123456` in `E2E_TEST_MODE`), issues `mbm_session` JWT cookie (`TC-AUTH-001..014`)
- `GET /api/auth/google` — Google OAuth 2.0 callback (requires `NEXT_PUBLIC_GOOGLE_CLIENT_ID` & `GOOGLE_CLIENT_SECRET`)
- `POST /api/auth/apple` — Apple Sign-In RS256 JWKS verification
- `GET/POST /api/user/profile` — Authenticated customer profile, wallet summary & saved addresses (`TC-AUTH-015..017`)

### Catalog, Stores & Media
- `GET /api/products` — Inverted-index search, category/SHG/price/sort/fulfilment filters, pagination (`TC-PROD-001..012`)
- `POST /api/products/image-upload` — Product image upload & validation (`TC-PRODUSER-005..006`)
- `GET /api/stores`, `GET /api/stores/[id]`, `POST /api/stores/block`, `GET/POST /api/stores/reviews` — Nearby stores, ratings, blocking
- `GET /api/location/serviceability` — Pincode/location serviceability
- `GET /api/media/[...path]` — Stored file media serving
- `GET/POST/PATCH/DELETE /api/advertisements` — Storefront banner ads & partner ad approval workflow

### Cart, Checkout, Payments & Orders
- `POST /api/checkout/preview` — Server-side canonical MRP/Bachat/delivery/wallet calculation (`TC-CART-007..009`, `TC-ORDER-004..008`)
- `POST /api/checkout/place-order` — Order placement, ≤40% wallet cap, stock decrement, OutboxEvent, ledger (`TC-ORDER-009..011`, `TC-ORDER-017`)
- `POST /api/payment/create-intent` — UPI/Card/Wallet/COD payment intent (`TC-ORDER-009`)
- `POST /api/payment/webhook` — HMAC-SHA256 verified Razorpay/UPI webhook & double-entry settlement (`TC-SEC-WEBHOOK-001`)
- `GET /api/orders`, `GET/PATCH /api/orders/[id]` — Authenticated/admin order list & detail (`TC-ORDER-012..015`)
- `POST /api/orders/cancel` — Ownership/admin verified pre-dispatch cancellation & stock replenishment (`TC-ORDER-016`, `TC-ORDER-018`)
- `POST /api/rider/verify-delivery` — Delivery OTP verification & rider completion

### Savings, Wallet & Referrals
- `GET /api/savings` — Instant discounts, cashback, 3-tier referral rewards (L1 5%, L2 2%, L3 1%), passbook ledger (`TC-SAVE-001..009`, `TC-WALLET-001..012`)
- `GET /api/referrals` — Referral code, invite URL, L1/L2/L3 counts & earnings (`TC-REF-001..015`)
- `GET /api/promoter/team` — Promoter team hierarchy
- `GET /api/smartchain/explorer` — SmartChain audit hash verification

### Producer, Partner & Merchant
- `GET/POST /api/producer/register` — Producer/SHG registration (`TC-PRODUSER-001..003`)
- `POST /api/v1/shop/verify-email` — Merchant email OTP verification (`123456` in `E2E_TEST_MODE`)
- `POST /api/v1/shop/upload-doc` — Merchant KYC/license upload
- `POST /api/v1/shop/apply` — Merchant application submission (`TC-PARTNER-002`)
- `POST /api/v1/shop/login` — Partner authentication with rate limiting (`TC-PARTNER-003`)
- `GET/POST /api/v1/shop/branches` — Partner branch management
- `GET /api/v1/shop/template-csv`, `POST /api/v1/shop/upload-csv` — Bulk CSV catalog upload
- `POST /api/v1/shop/update-stock` — Partner-isolated stock updates (`TC-PARTNER-008`, `TC-PARTNER-011`)
- `GET/PATCH /api/store/orders` — Partner-isolated store order management (`TC-PARTNER-009..012`)

### Routing & Admin
- `POST /api/v1/routing/check-availability`, `POST /api/v1/routing/route`, `POST /api/v1/routing/re-route` — Hyperlocal dark-store routing
- `POST /api/admin/login` — Admin cookie + JWT issuance (`TC-ADMIN-001`)
- `GET /api/admin/metrics`, `GET/POST /api/admin/inventory`, `GET/POST /api/admin/pickup-slots`, `GET /api/admin/reports/master`, `POST /api/admin/test-smtp`
- `GET/POST/PATCH /api/v1/admin/merchants`, `GET /api/v1/admin/pilot/metrics`, `GET /api/v1/admin/routing/*`
- `GET /api/health`, `GET /api/v1/openapi.json` — Health & OpenAPI spec
