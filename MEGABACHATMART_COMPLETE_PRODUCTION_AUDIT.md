# MegaBachatMart — Complete Production Readiness Audit

**Website:** https://mymbmart.com/  
**Repository:** https://github.com/fnxtinterns-Main/mymbmart  
**Local Directory:** `D:\mymbmart`  
**Audit Date:** 2026-12-30  
**Latest Remote `main` Commit:** `3bc9b480a6ee78d3dd8d92c3ad23c40adb7c2826`  
**Local Uncommitted Fixes Included in This Audit:** `.github/workflows/backup-and-restore-test.yml`, `scripts/verify-backup-restore.mjs`, `tests/unit/backup-and-ci.test.ts`

---

## A. Executive Summary

MegaBachatMart's core application, security hardening, AWS S3 object storage (`mymbmart` in `ap-south-1`), Discord 4-channel notifications, and Outbox drain API are **implemented and verified locally and on Hostinger**. However, **two external operational gates remain `REQUIRES MANUAL VERIFICATION`** before declaring 100% production readiness:

1. **PostgreSQL Backup & Restore (`backup-and-restore-test.yml`):** Permanently fixed locally by pinning `runs-on: ubuntu-24.04` (avoiding Ubuntu 26.04 `resolute` where `postgresql-client-16` was dropped), pinning `node-version: '22'`, and enforcing `16.x` version verification on `pg_dump` and `psql` to match production **PostgreSQL 16.15**. Must be pushed to `main` and executed once via `workflow_dispatch`.
2. **Outbox Queue Drain (`68` pending `ORDER_PLACED` events):** Read-only DB audit confirmed all 68 rows are `ORDER_PLACED` (`retryCount: 0`, unique `idempotencyKey`s) whose worker handler is a safe no-op (`handled = true`), so draining them will not trigger duplicate emails, payments, or stock mutations. Waiting for `OUTBOX_CRON_SECRET` to be set in Hostinger & GitHub Secrets.

---

## B. Root Cause Analysis

### 1. Recurring `backup-and-restore-test.yml` Failures (`E: Unable to locate package postgresql-client-16` & `transaction_timeout`)
- **Exact Root Cause:**
  1. `runs-on: ubuntu-latest` rolled over to **Ubuntu 26.04 (`resolute`)**, which no longer provides `postgresql-client-16` in default Ubuntu apt repositories and ships PostgreSQL `17+` pre-installed.
  2. Production runs **`PostgreSQL 16.15`** (verified via read-only `SELECT version()`).
  3. When `pg_dump` `17+` dumped a `16.x` database, it emitted `SET transaction_timeout = 0;` (a PostgreSQL 17+ GUC), causing `psql` to fail against `postgres:16-alpine` (`ERROR: unrecognized configuration parameter "transaction_timeout"`).
- **Relevant Files:** `.github/workflows/backup-and-restore-test.yml` (lines 15, 35–65), `scripts/verify-backup-restore.mjs` (lines 81–125).
- **Why Previous Fixes Did Not Solve It:** Earlier commits checked `command -v pg_dump` (which accepted `ubuntu-latest`'s pre-installed `pg_dump` `17+` -> `transaction_timeout` failure) or ran `apt-get install postgresql-client-16` on `ubuntu-latest` after `ubuntu-latest` rolled to Ubuntu 26.04 (`E: Unable to locate package postgresql-client-16`).
- **Permanent Solution Implemented:**
  - Pinned `runs-on: ubuntu-24.04` (Ubuntu 24.04 LTS `noble`, where `postgresql-client-16` is an official package) and upgraded `node-version` to `'22'`.
  - Added strict `16.x` major-version verification on both `pg_dump --version` and `psql --version` (exits `1` on mismatch).
  - Hardened `scripts/verify-backup-restore.mjs` to validate non-empty SQL dumps and compressed `.sql.gz` archives and clean up temporary raw `.sql` files in `try / finally`.

### 2. Earlier `npm audit` Push Failure (`tar <=8.2.0`)
- **Exact Root Cause:** `@capacitor/cli@7.6.11` depended on `tar@^8.0.2` (`tar@8.1.0`), which was affected by high-severity advisories (`GHSA-q6pp-gp3x-fc7h`, `GHSA-qxp6-2fh7-hvwj`).
- **Relevant File:** `package.json` (line 71), `package-lock.json`.
- **Permanent Solution:** Updated `overrides.tar` to `"^8.2.1"` (resolved to `tar@8.2.3`), committed in `7c7cc08`.

### 3. Next.js 15 Route Export Build Failure on Outbox Endpoint
- **Exact Root Cause:** Exporting helper functions (`verifyBearerSecret`, `handleOutboxDrain`) directly from `src/app/api/internal/outbox/drain/route.ts` failed Next.js 15's route type validator.
- **Permanent Solution:** Moved helpers to `src/lib/outboxDrain.ts` and exported only `dynamic` and `POST` from `route.ts`, committed in `d4a3b62`.

### 4. Discord Health Report Inconsistency & Broken Logo
- **Exact Root Cause:**
  1. `buildDailyHealthReportPayload` copied `Overall Health` directly from `/api/health` (`HEALTHY`) while computing the title (`CRITICAL`) from `backupJobStatus`, and `hourly-health` hardcoded `Storage Status: Unavailable` and read stale `push` YAML-parse failures (`52491022210`).
  2. Discord embeds had no `avatar_url`, `author.icon_url`, or `thumbnail.url`, causing Discord to fall back to a shared webhook avatar (Infinity Learning), and `mymbm-discord-logo.jpg` had not yet been deployed to Hostinger.
- **Permanent Solution:** Unified `Overall Health` and embed title classification, read `healthData.checks.objectStorage`, filtered out `push` backup runs in `selectValidWorkflowRun()`, and deployed `public/images/mymbm-discord-logo.jpg` (`HTTP 200 | image/jpeg`, `09398da`–`b9801ae`).

---

## C. Files Changed (Current Local Uncommitted Fixes)
- `.github/workflows/backup-and-restore-test.yml` — pinned `ubuntu-24.04`, `node-version: '22'`, and strict PostgreSQL `16.x` client verification.
- `scripts/verify-backup-restore.mjs` — added non-empty dump/archive checks and `try / finally` temp `.sql` cleanup.
- `tests/unit/backup-and-ci.test.ts` — added regression assertions for `ubuntu-24.04` and PostgreSQL `16.x` verification.

---

## D. Test Results

| Check / Suite | Result | Scope & Notes |
|---|---|---|
| `node --check` (`verify-backup-restore.mjs`, `discord-notify.mjs`, `test-s3-connectivity.mjs`) | **PASS** | All 3 scripts valid JS syntax. |
| Workflow YAML validation (`js-yaml` across all 6 `.github/workflows/*.yml`) | **PASS** | All 6 workflows valid YAML; `0` `secrets.*` in `if:`. |
| `npx prisma validate` | **PASS** | `prisma/schema.prisma` valid. |
| `npx tsc --noEmit` | **PASS** | `0` TypeScript errors. |
| Offline Unit Suites (11 suites, 40 tests) | **PASS (`40/40`)** | `admin-httponly-auth` (`4`), `backup-and-ci` (`2`), `caching-and-isolation` (`2`), `checkout-n-plus-one` (`1`), `discord-embeds` (`7`), `external-timeouts` (`2`), `object-storage` (`9`), `outbox-drain` (`6`), `pagination` (`1`), `rate-limit` (`3`), `validation-and-raw-sql` (`3`). |
| `npm run build` (`next build`) | **PASS** | Compiled cleanly, `39/39` static pages + all API routes built. |
| `npm run lint` | **PASS** | `0` errors (4 pre-existing `react-hooks/exhaustive-deps` warnings). |
| `npm audit --audit-level=high` | **PASS** | `0` high/critical vulnerabilities (`1` pre-existing moderate `minimatch`). |
| `user-data-rights.test.ts` (auth check + live DB test) | **BLOCKED (1/2)** | `401` auth check passed; DB create/delete test blocked in sandbox (`13.205.112.255:5432` unreachable offline). |
| `health-check.test.ts` (Redis unreachable in sandbox) | **BLOCKED (1/2)** | `UPSTASH_REDIS_REST_URL` unreachable offline (`ENOTFOUND`), returning `503` instead of `200`. |

---

## E. GitHub Actions
- **`ci.yml`, `monitor.yml`, `health-report.yml`, `discord-live-test.yml`, `outbox-drain.yml`:** All valid YAML, least-privilege `permissions` set (`contents: read`, plus `actions: read` on `outbox-drain.yml`, `packages: write` on `ci.yml`).
- **`backup-and-restore-test.yml`:** Technically ready once the `ubuntu-24.04` + PostgreSQL `16.x` fix is pushed to `main` and tested via `workflow_dispatch`. Uses an isolated `postgres:16-alpine` service container and `megabachatmart_restore_test` DB; `verify-backup-restore.mjs` explicitly refuses restoring into `SOURCE_DATABASE_URL` or `PROD_DATABASE_URL`.

---

## F. AWS S3
- **Verified:** Live `https://mymbmart.com/api/health` reports `service: "AWS S3"`, `bucket: "mymbmart"`, `region: "ap-south-1"`, `externalObjectStorage: "CONFIGURED"`, `connectivityVerified: false`. Controlled live S3 test (`scripts/test-s3-connectivity.mjs`) passed `PutObjectCommand` (`AES256`, no public ACL), `GetObjectCommand`, content verification, and `DeleteObjectCommand` accepted (`403 AccessDenied` on final `GetObject` expected without `s3:ListBucket`).
- **Unverified:** Live end-to-end backup upload to `s3://mymbmart/postgres-backups/` (pending `backup-and-restore-test.yml` run with `BACKUP_S3_*` secrets) and optional migration of the 108 legacy `StoredFile` rows (still served seamlessly via `StoredFile` fallback).

---

## G. Security
- **Audit result:** `0` high/critical npm vulnerabilities (`tar@8.2.3` patched). Admin auth uses `HttpOnly` cookies + CSRF origin checks; KYC `GET` enforces `isAdminAuthorized(req)` before any S3/DB read; `/api/internal/outbox/drain` uses `SHA-256` + `crypto.timingSafeEqual` Bearer auth (`503` if unset, `401` if invalid); `AWS_*` and `OUTBOX_CRON_SECRET` are never hardcoded or logged.

---

## H. Outbox
- **Current state:** `68` `PENDING` `ORDER_PLACED` events (`retryCount: 0`, `68` unique `idempotencyKey`s), `0` `PROCESSING`, `0` `FAILED`.
- **Duplicate risk assessment:** **Safe.** `OutboxWorkerService` has no email/SMS/payment handlers registered for `ORDER_PLACED` (default branch executes `handled = true` only), and `claimBatch()` uses `pg_advisory_xact_lock(749281)` + `FOR UPDATE SKIP LOCKED`.
- **Safe recovery procedure:** Configure `OUTBOX_CRON_SECRET` in Hostinger (restart app) and GitHub Secrets, then trigger `outbox-drain.yml` once via `workflow_dispatch` (drains 25/run; clears 68 rows in 3 runs).

---

## I. Production Readiness Table

| Subsystem | Status | Evidence |
|---|---|---|
| Core Next.js App & Build | **PASS** | `next build` (`39/39` pages), `tsc --noEmit` (`0` errors), `next lint` (`0` errors) |
| Security & Dependencies | **PASS** | `npm audit --audit-level=high` (`0` high/critical), `tar@8.2.3`, `40/40` offline unit tests |
| AWS S3 Application Storage | **PASS** | Live `PutObject`/`GetObject`/`DeleteObject` verified; `/api/health` shows `AWS S3` |
| Discord 4-Channel Monitoring & Logo | **PASS** | `mymbm-discord-logo.jpg` HTTP `200`; `7/7` embed & classification tests pass |
| PostgreSQL Backup & Restore (`backup-and-restore-test.yml`) | **REQUIRES MANUAL VERIFICATION** | Fixed locally (`ubuntu-24.04` + PG `16.x`); needs push + manual `workflow_dispatch` run |
| Outbox Scheduler (`outbox-drain.yml`) | **REQUIRES MANUAL VERIFICATION** | Endpoint & workflow built/tested (`6/6`); needs `OUTBOX_CRON_SECRET` set + 1st run |

---

## J. Remaining Actions (Your Intervention Required)
1. **Approve committing and pushing** the 3 local backup-workflow/test fixes (`.github/workflows/backup-and-restore-test.yml`, `scripts/verify-backup-restore.mjs`, `tests/unit/backup-and-ci.test.ts`) plus `MEGABACHATMART_COMPLETE_PRODUCTION_AUDIT.md` to `main`.
2. **Verify GitHub Secrets for Backup (`Settings → Secrets and variables → Actions`):** Ensure `PROD_DATABASE_URL`, `BACKUP_S3_BUCKET` (`mymbmart`), `BACKUP_AWS_ACCESS_KEY_ID`, and `BACKUP_AWS_SECRET_ACCESS_KEY` (dedicated `mymbmart-backup-ci` IAM user with `s3:ListBucket` + `s3:PutObject` on `postgres-backups/*`) are set, then trigger `backup-and-restore-test.yml` via **Run workflow**.
3. **Configure `OUTBOX_CRON_SECRET`:** Add the same 32-byte hex secret to **Hostinger Environment Variables** (restart app) and **GitHub Repository Secrets**, then trigger `outbox-drain.yml` via **Run workflow**.

---

## K. Final Recommendation
**Ready for final operational activation (pending the 3 steps in Section J).** Push the `ubuntu-24.04` + PostgreSQL `16.x` backup fix, run one manual `backup-and-restore-test.yml` verification, and set `OUTBOX_CRON_SECRET` on Hostinger/GitHub to bring every subsystem to `PASS`.
