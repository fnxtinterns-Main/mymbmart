# MegaBachatMart — Backup, Outbox 404 & Monitoring Investigation

**Date:** 2026-12-30
**Repository:** `fnxtinterns-Main/mymbmart`
**Latest Remote Commit:** `a550efa67f072727aaad5d1617c239e70b4611dc`
**Production URL:** `https://mymbmart.com`

---

## 1. Exact Root Cause of Backup Failure

- **Previous Failure (Run `52732002708`, `2026-12-30T10:35:00Z`, commit `55f579e`):**
  - `.github/workflows/backup-and-restore-test.yml` passed Step 4 (ephemeral `127.0.0.1:5432` DB), then in Step 5 mapped `SOURCE_DATABASE_URL: ${{ secrets.PROD_DATABASE_URL }}`.
  - `secrets.PROD_DATABASE_URL` contained the literal placeholder hostname `"host"`, causing `pg_dump` to fail with `could not translate host name "host" to address: Temporary failure in name resolution`.
- **Current Status After Secret Update:**
  - Querying GitHub Actions API (`backup-and-restore-test.yml/runs`) confirms **no new backup workflow run has executed** since commit `55f579e` (`52732002708` is still the latest completed run).
  - Therefore, the health report still shows `Backup: FAILURE`, `Restore Verification: FAILED`, and `Last Backup: Unavailable` because the workflow has not been re-run since `PROD_DATABASE_URL` was updated and `a550efa` was pushed.

---

## 2. Whether the Updated Database Secret Is Being Used

- **Mapping Verified:** `.github/workflows/backup-and-restore-test.yml` maps `SOURCE_DATABASE_URL: ${{ secrets.PROD_DATABASE_URL }}` in Step 5 (`Backup Production Database & Verify Restore`) and Step 6 (`Upload Off-Site Backup to S3/R2`).
- **Preflight Validation (`a550efa`):** `scripts/verify-backup-restore.mjs` now runs `validateDatabaseUrlPreflight()` before `pg_dump`:
  - Uses `SOURCE_DATABASE_URL` whenever defined (no silent fallback to `DATABASE_URL`).
  - Validates `postgres://` / `postgresql://` scheme, hostname presence, explicit port (`1–65535`), rejects placeholder/local hostnames (`host`, `localhost`, `example.com`, etc.), and checks DNS resolution without printing credentials or full URLs.
- **PostgreSQL 16 & Restore/S3 Safety:**
  - Runner is pinned to `ubuntu-24.04` with strict `pg_dump --version` / `psql --version` `16.x` verification matching `postgres:16-alpine`.
  - `isSameDatabaseTarget()` refuses restoring into `SOURCE_DATABASE_URL` or `PROD_DATABASE_URL`.
  - S3 upload uses `--sse AES256` and verifies with `aws s3 ls` when `BACKUP_S3_BUCKET` and AWS credentials are present.
- **Remaining Risks Until Live Run:**
  - Unencoded special characters in passwords (such as `@`) will be rejected by URL parsing in preflight if not percent-encoded (`%40`).
  - Production PostgreSQL firewall/network access from GitHub Actions runners (`5432/tcp`) and `sslmode` requirements can only be confirmed by running `backup-and-restore-test.yml` live.

---

## 3. Exact Root Cause of Outbox HTTP 404 (Run `52797073637`) & Monitoring Inaccuracy

### A. Outbox Endpoint HTTP 404
- **What Happened:** Workflow run `52797073637` (`outbox-drain.yml`, commit `a550efa`) ran at `2026-12-30T16:57:48Z` and received `HTTP 404` from `POST https://mymbmart.com/api/internal/outbox/drain`.
- **Why:** Hostinger was still serving an older deployment from before `/api/internal/outbox/drain` (`src/app/api/internal/outbox/drain/route.ts`) was deployed.
- **Current Live Probe (`2026-12-30T17:04Z`):**
  - `GET https://mymbmart.com/api/health` returned `HTTP 200` with `uptimeSeconds: 2`, `database.status: "UP"`, `redis.status: "UP"`, `objectStorage.connectivityVerified: false`, and `queueWorker.pendingCount: 68`.
  - `POST https://mymbmart.com/api/internal/outbox/drain` (unauthenticated probe, no queue processing triggered) returned **`HTTP 401`** (`Unauthorized`), proving the route is now live on production and `OUTBOX_CRON_SECRET` is configured (missing secret would return `503`).

### B. Outbox Idempotency & Pending `ORDER_PLACED` Safety
- Inspected `src/lib/outboxWorker.ts`, `src/lib/outboxDrain.ts`, and `src/app/api/internal/outbox/drain/route.ts`:
  - `claimBatch(limit)` uses `pg_advisory_xact_lock(749281)` + `FOR UPDATE SKIP LOCKED`, capping `limit` at `25` per request in `outboxDrain.ts`.
  - Default `OutboxWorkerService` handlers for `ORDER_PLACED`, `PAYMENT_RECEIVED`, and `INVENTORY_RESERVED` mark records `COMPLETED` without sending external customer SMS/WhatsApp/email or mutating payments/inventory (no custom `ORDER_PLACED` handler is registered in `outboxDrain.ts`).
  - No pending events were processed or modified during this investigation (`pendingCount` remains `68`).

### C. Monitoring Accuracy Bug (DB/Redis Reported as `Unavailable` on 404)
- **Root Cause:** `.github/workflows/outbox-drain.yml` passed `PROD_URL: https://mymbmart.com/api/internal/outbox/drain` to `scripts/discord-notify.mjs server-alert`.
- `probeHealthEndpoint(baseUrl)` appended `/api/health` directly to `baseUrl`, requesting `https://mymbmart.com/api/internal/outbox/drain/api/health` (which returns 404 HTML). Because JSON parsing failed, `healthData` became `null`, causing `Database Status` and `Redis Status` to report `Unavailable` even though both were `UP`.

---

## 4. Whether Hostinger Deployment Is Outdated

- At `16:57:48Z` (run `52797073637`), Hostinger was running an outdated build without `/api/internal/outbox/drain`.
- By `17:04:11Z`, Hostinger had restarted (`uptimeSeconds: 2`) and is now serving `/api/internal/outbox/drain` (`HTTP 401` on unauthenticated `POST`) and the updated `/api/health` payload.
- Note: `.github/workflows/ci.yml` (`deploy-production`) checks `PROD_SSH_HOST`/`PROD_SSH_KEY` and skips SSH deploy when unconfigured (`ci_only` mode), while Hostinger deploys independently from GitHub (`commitSha` in `/api/health` reports `"local"` when `GIT_SHA` is not injected into the Hostinger runtime environment).

---

## 5. Files Requiring Changes

Local changes applied (uncommitted, unpushed):
1. [scripts/discord-notify.mjs](file:///d:/mymbmart/scripts/discord-notify.mjs)
2. [.github/workflows/outbox-drain.yml](file:///d:/mymbmart/.github/workflows/outbox-drain.yml)
3. [tests/unit/discord-embeds.test.ts](file:///d:/mymbmart/tests/unit/discord-embeds.test.ts)
4. [MEGABACHATMART_BACKUP_OUTBOX_INVESTIGATION.md](file:///d:/mymbmart/MEGABACHATMART_BACKUP_OUTBOX_INVESTIGATION.md) (this report)

---

## 6. Permanent Fixes Implemented Locally

1. **Origin-Safe Health Probing (`scripts/discord-notify.mjs`):**
   - Added `resolveHealthBaseUrl(url)` so `probeHealthEndpoint()` extracts `new URL(url).origin` and always probes `${origin}/api/health`.
2. **Independent Component Health Reporting (`scripts/discord-notify.mjs` & `.github/workflows/outbox-drain.yml`):**
   - Separated `PROD_URL` (`https://mymbmart.com`) from `MONITOR_URL` (`https://mymbmart.com/api/internal/outbox/drain`) in `outbox-drain.yml`.
   - When a workflow/endpoint fails while `/api/health` returns `200` with `database: UP` and `redis: UP`, `server-alert` reports `COMPONENT FAILURE (DB/REDIS UP)` (`ComponentEndpointFailure`) with live PostgreSQL and Redis latencies instead of falsely marking DB/Redis as `Unavailable`.
3. **Unit Test Coverage (`tests/unit/discord-embeds.test.ts`):**
   - Added unit test for `resolveHealthBaseUrl()`.

---

## 7. Tests Performed

- `node --check scripts/discord-notify.mjs`: passed.
- `node --experimental-loader ./scripts/loader.mjs --test tests/unit/backup-and-ci.test.ts tests/unit/discord-embeds.test.ts tests/unit/outbox-drain.test.ts`: **17/17 passed** (`0` failed, `0` skipped).
- `npx tsc --noEmit`: passed (`exit 0`).
- Live read-only checks on `https://mymbmart.com`:
  - `GET /api/health` → `HTTP 200` (`database: UP`, `redis: UP`, `queueWorker.pendingCount: 68`).
  - Unauthenticated `POST /api/internal/outbox/drain` → `HTTP 401` (confirms route exists and `OUTBOX_CRON_SECRET` is set on Hostinger without processing any queue items).

---

## 8. Remaining Manual Steps

1. Commit and push the local fixes (`scripts/discord-notify.mjs`, `.github/workflows/outbox-drain.yml`, `tests/unit/discord-embeds.test.ts`, and this report if desired) to `main`.
2. Confirm `PROD_DATABASE_URL` in GitHub Secrets uses the real production host, explicit port (`5432`), and percent-encoded password characters (e.g. `%40` for `@`), and that the production PostgreSQL firewall allows connections from GitHub Actions runners.
3. Confirm `OUTBOX_CRON_SECRET` in GitHub Repository Secrets matches the `OUTBOX_CRON_SECRET` value configured in Hostinger.

---

## 9. Safe Order of Deployment and Verification

1. **Commit & Push** the monitoring accuracy fix to `main`.
2. **Verify Backup & Restore First:** Manually dispatch **MegaBachatMart Daily Backup & Restore Verification** (`backup-and-restore-test.yml`) via `workflow_dispatch`. Confirm preflight passes, `pg_dump` succeeds against `PROD_DATABASE_URL`, restore into `megabachatmart_restore_test` passes row-count verification, and S3 upload succeeds.
3. **Verify Outbox Drain:** After backup is confirmed green, allow or manually dispatch **MegaBachatMart Outbox Queue Drain** (`outbox-drain.yml`) and confirm `HTTP 200` and that `pendingCount` decreases cleanly without errors in `#server_alerts`.
4. **Verify Hourly Health Report:** Confirm `#daily-health-reports` reports `HEALTHY`, `Backup Status: SUCCESS`, and `Restore Verification: VERIFIED`.
