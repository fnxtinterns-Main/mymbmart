# MegaBachatMart — Production Operations Runbook

**Application:** MegaBachatMart (`https://mymbmart.com`)
**Repository:** `fnxtinterns-Main/mymbmart` (`main`)

---

## 1. Safe Deployment Procedure

1. **Pre-Push Local Gate:**
   - Run `git status --short` and `git diff --check` to ensure no secrets or `.env` files are staged.
   - `git push origin main` automatically runs `.githooks/pre-push` (`npm audit --audit-level=high`, `prisma validate`, `next typegen`, `tsc --noEmit`, `next lint`, unit tests, and `next build`).
2. **CI/CD Verification:**
   - Monitor `.github/workflows/ci.yml` (`MegaBachatMart CI/CD Pipeline`) on GitHub Actions until all jobs (`1. Static Analysis & Security Gate`, `2. Build & Container Registry`, `3. Automated Testing`, `4. Deploy & Validate Staging`, `5. Production Approval, Deploy & Rollback Guard`) complete.
3. **Post-Deploy Live Verification:**
   - Probe `GET https://mymbmart.com/api/health` and confirm:
     - `status === "HEALTHY"`
     - `checks.database.status === "UP"`
     - `checks.redis.status === "UP"`
     - `buildId` / `commitSha` reflects the new build.
   - Run `SMOKE_BASE_URL=https://mymbmart.com node scripts/ci-smoke-check.mjs` (verifies `/api/health`, `/api/products`, `/api/advertisements`, `/api/stores`, and confirms `POST /api/internal/outbox/drain` returns `401`/`503`, never `404`).

---

## 2. Running Backups & Verifying Restores

1. **Automated Daily Schedule:**
   - `.github/workflows/backup-and-restore-test.yml` runs daily at `02:00 UTC` (`07:30 IST`) and supports manual `workflow_dispatch`.
2. **Required GitHub Secrets:**
   - `PROD_DATABASE_URL`: Production PostgreSQL 16 URI (`postgresql://USER:URL_ENCODED_PASS@HOST:5432/DB?sslmode=require`). Any `@` in passwords must be encoded as `%40`.
   - `BACKUP_S3_BUCKET`, `BACKUP_AWS_ACCESS_KEY_ID`, `BACKUP_AWS_SECRET_ACCESS_KEY` (and optional `vars.BACKUP_AWS_REGION`, defaulting to `ap-south-1`).
3. **What `verify-backup-restore.mjs` Enforces:**
   - Rejects missing/placeholder hostnames (`host`, `localhost`, `example.com`), missing ports, unencoded `@` in credentials, and DNS failures before running `pg_dump`.
   - Enforces PostgreSQL `16.x` client tools (`pg_dump` and `psql`) to match production PostgreSQL `16.15`.
   - Refuses to restore into `SOURCE_DATABASE_URL` or `PROD_DATABASE_URL`.
   - Generates `.sql.gz`, verifies gzip decompression integrity, writes `.sql.gz.sha256`, restores into `megabachatmart_restore_test`, and compares `tableCount`, `User`, `Store`, `Product`, `Order`, `LedgerTransaction`, and `OutboxEvent` row counts.
   - Uploads both `.sql.gz` and `.sql.gz.sha256` to `s3://$BACKUP_S3_BUCKET/postgres-backups/` with `--sse AES256` and verifies with `aws s3 ls`.

---

## 3. Investigating Failures

| Symptom | Likely Cause | Action |
|---|---|---|
| `CONFIG_PLACEHOLDER_HOST` / `CONFIG_INVALID_URL` | `PROD_DATABASE_URL` has `"host"` or unencoded `@` | Update `PROD_DATABASE_URL` in GitHub Secrets with real host, port `5432`, and `%40` encoding. |
| `AUTH_FAILURE` / `SSL_ERROR` / `CONNECTION_TIMEOUT` | Wrong DB credentials, missing `?sslmode=require`, or firewall | Verify credentials and allow GitHub Actions runner access on port `5432`. |
| `PostgreSQL version mismatch` | Runner lacks PG 16 client tools | Confirm `ubuntu-24.04` runner and `/usr/lib/postgresql/16/bin` in `backup-and-restore-test.yml`. |
| `POST /api/internal/outbox/drain` → `404` | Hostinger is serving an older build | Redeploy/restart Hostinger Node.js app from `main`, then re-run `ci-smoke-check.mjs`. |
| `POST /api/internal/outbox/drain` → `503` | `OUTBOX_CRON_SECRET` missing in Hostinger env | Add `OUTBOX_CRON_SECRET` in Hostinger environment variables and restart app. |
| `POST /api/internal/outbox/drain` → `401` | GitHub `OUTBOX_CRON_SECRET` != Hostinger `OUTBOX_CRON_SECRET` | Align both secrets to the same value. |

---

## 4. Checking AWS S3

- **Application S3 Connectivity Check (Safe, Non-Destructive):**
  - Supply `AWS_REGION`, `AWS_S3_BUCKET`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` in the shell environment and run `node scripts/test-s3-connectivity.mjs`.
  - Uses only `public/site/__connectivity_test__/` and deletes the temporary test object in `finally`.
- **Health Endpoint S3 Check:**
  - `GET /api/health` reports `checks.objectStorage.status === "CONFIGURED"` and `connectivityVerified: false` (it intentionally avoids live S3 calls on every health probe).

---

## 5. Monitoring & Recovering the Outbox Queue Safely

1. **Read-Only Queue Inspection:**
   - Check `GET https://mymbmart.com/api/health` → `checks.queueWorker` (`pendingCount`, `processingCount`, `failedCount`).
2. **Idempotency & Safety:**
   - `OutboxWorkerService.claimBatch()` uses `pg_advisory_xact_lock(749281)` and `FOR UPDATE SKIP LOCKED`, capping batches at `25` events per drain call.
   - Default `ORDER_PLACED` handling marks events `COMPLETED` without sending duplicate customer notifications or altering payments/inventory.
3. **Safe Recovery:**
   - Confirm `POST https://mymbmart.com/api/internal/outbox/drain` returns `401` (not `404`/`503`) on unauthenticated probe.
   - Trigger `.github/workflows/outbox-drain.yml` via `workflow_dispatch` (processes at most 25 events per run) and watch `pendingCount` decrease in `/api/health`.
   - Never delete rows from `"OutboxEvent"` manually; dead-lettered events (`status = 'FAILED'`) after 3 retries can be inspected read-only before requeuing.
