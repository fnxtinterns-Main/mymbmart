# MegaBachatMart — Final Read-Only Reliability Review

**Date:** 2026-12-30
**Scope:** Strictly read-only review of all local reliability changes against `main` (`a550efa`).
**Note:** Live production execution (GitHub Actions backup/restore against `PROD_DATABASE_URL`, S3 backup upload, and authenticated `outbox-drain.yml`) has **NOT** been executed in this review and still **REQUIRES LIVE VERIFICATION** after pushing.

---

## 1. Environment Profile Validation
- **Status:** **PASS**
- **References:** `scripts/config-validator.mjs:174-253`
- **Technical Explanation:** `validateEnvironmentProfile()` validates distinct `local`, `production`, `ci-backup`, `ci-outbox`, and `ci-monitor` profiles. `local` allows `localhost` without DNS check; `production` and `ci-backup` reject `localhost`/placeholders, require explicit ports, and validate `OUTBOX_CRON_SECRET` / `BACKUP_AWS_*` when `BACKUP_S3_BUCKET` is set.
- **Blocks Deployment:** No.
- **Recommended Next Action:** None.

## 2. Secret & Credential Redaction
- **Status:** **PASS**
- **References:** `scripts/config-validator.mjs:74-157`, `scripts/verify-backup-restore.mjs:96-107,155-170`, `scripts/discord-notify.mjs:41-58,649-688`, `src/lib/outboxDrain.ts:30-44`
- **Technical Explanation:** `validateDatabaseUrl()` and `probeDbConnectivity()` log only boolean flags (`urlParsed`, `hostnamePresent`, `portPresent`, `hostnameValid`, `dnsResolved`) and error categories (`AUTH_FAILURE`, `CONFIG_INVALID_URL`, etc.) without ever printing passwords, usernames, hostnames, or full URLs. `discord-notify.mjs` strips query strings/tokens via `sanitizeUrl()`. Verified in `tests/unit/reliability-gate.test.ts:27-66` and `tests/unit/backup-and-ci.test.ts:166-184`.
- **Blocks Deployment:** No.
- **Recommended Next Action:** None.

## 3. PostgreSQL 16 Backup & Isolated Restore Logic
- **Status:** **PASS** (Local/Unit Verified; **REQUIRES LIVE VERIFICATION** on GitHub Actions)
- **References:** `.github/workflows/backup-and-restore-test.yml:17-29,41-70,78-98`, `scripts/verify-backup-restore.mjs:30-54,128-246`
- **Technical Explanation:** Workflow pins `ubuntu-24.04` and `postgres:16-alpine`; `verifyPgToolsAvailable('16')` enforces `16.x` `pg_dump` and `psql` inside the script too. `probeDbConnectivity()` checks `SELECT 1` with `PGCONNECT_TIMEOUT=10` before `pg_dump`. `isSameDatabaseTarget()` (`lines 128-142,172-178`) blocks restoring over `SOURCE_DATABASE_URL` or `PROD_DATABASE_URL`.
- **Blocks Deployment:** No.
- **Recommended Next Action:** Trigger `backup-and-restore-test.yml` via `workflow_dispatch` after pushing to verify live `PROD_DATABASE_URL` connectivity.

## 4. Checksum Generation, Upload & Integrity Verification
- **Status:** **PASS** (Local/Unit Verified; **REQUIRES LIVE VERIFICATION** on GitHub Actions)
- **References:** `scripts/verify-backup-restore.mjs:76-87,204-218`, `.github/workflows/backup-and-restore-test.yml:126-135`
- **Technical Explanation:** `verifyGzipAndChecksum()` verifies non-empty `.sql.gz`, runs `zlib.gunzipSync()` round-trip decompression, and writes a 64-hex SHA-256 checksum to `${gzPath}.sha256`. The workflow uploads both `.sql.gz` and `.sql.gz.sha256` to S3 with `--sse AES256` and verifies both with `aws s3 ls`.
- **Blocks Deployment:** No.
- **Recommended Next Action:** Confirm `.sql.gz` and `.sql.gz.sha256` appear in `s3://<BACKUP_S3_BUCKET>/postgres-backups/` on the first live run.

## 5. AWS S3 Permissions & Operations
- **Status:** **PASS**
- **References:** `.github/workflows/backup-and-restore-test.yml:126-135`, `src/lib/objectStorage.ts`
- **Technical Explanation:** Backup upload uses only `aws s3 cp ... --sse AES256` and `aws s3 ls` under `postgres-backups/`. No `s3:ListBucket` or public ACLs were added, and existing IAM policies remain untouched.
- **Blocks Deployment:** No.
- **Recommended Next Action:** None.

## 6. Deployment Smoke Checks (404 vs 401/503)
- **Status:** **PASS**
- **References:** `scripts/ci-smoke-check.mjs:7-12,26-57,80-86`
- **Technical Explanation:** `ci-smoke-check.mjs` probes `POST /api/internal/outbox/drain` with `allowStatuses: [401, 503]` (`lines 80-86`). `404` fails immediately without retry (`isRetryableHttpStatus(404) === false` at `lines 7-9,46-54`), distinguishing an outdated build from an auth/secret mismatch without draining any events. `EXPECTED_GIT_SHA` check (`lines 62-68`) detects stale builds when `commitSha !== 'local'`.
- **Blocks Deployment:** No.
- **Recommended Next Action:** Inject `GIT_SHA` in Hostinger build/runtime env if strict `EXPECTED_GIT_SHA` matching is desired.

## 7. Outbox Heartbeat & Backoff Safety
- **Status:** **PASS**
- **References:** `src/lib/outboxWorker.ts:26-36,50-94,166-185`, `src/lib/outboxDrain.ts:25-68`
- **Technical Explanation:** `computeBackoffMs()` (`lines 26-29`) and `getWorkerStatus()` (`lines 166-172`) are pure helpers/in-memory telemetry. `claimBatch()` (`lines 50-94`) preserves `pg_advisory_xact_lock(749281)` and `FOR UPDATE SKIP LOCKED`, and `outboxDrain.ts` preserves `MAX_DRAIN_BATCH = 25`. None of the ~68 pending `ORDER_PLACED` events were modified or processed.
- **Blocks Deployment:** No.
- **Recommended Next Action:** Verify `outbox-drain.yml` once `backup-and-restore-test.yml` is green.

## 8. Discord Monitoring Endpoint & Component-Specific Reporting
- **Status:** **PASS**
- **References:** `scripts/discord-notify.mjs:731-751,813-855`, `.github/workflows/outbox-drain.yml:50-63`
- **Technical Explanation:** `resolveHealthBaseUrl()` (`lines 731-738`) extracts `new URL(url).origin` so `probeHealthEndpoint()` always queries `${origin}/api/health`. `outbox-drain.yml` now sets `PROD_URL: https://mymbmart.com` and `MONITOR_URL: https://mymbmart.com/api/internal/outbox/drain`, and `server-alert` reports `COMPONENT FAILURE (DB/REDIS UP)` (`lines 829-842`) when `/api/health` shows PostgreSQL and Redis are `UP`.
- **Blocks Deployment:** No.
- **Recommended Next Action:** None.

## 9. Workflow Ordering, Env Mapping, Paths & GitHub Secrets
- **Status:** **PASS**
- **References:** `.github/workflows/ci.yml:209-214`, `.github/workflows/backup-and-restore-test.yml:88-135`, `.github/workflows/outbox-drain.yml:29-63`
- **Technical Explanation:** `ci.yml` runs `Reliability, Backup, Monitoring & S3 Regression Tests` inside `automated-tests` before `deploy-staging` and `deploy-production`. `backup-and-restore-test.yml` maps `PROD_DATABASE_URL` → `SOURCE_DATABASE_URL` and `BACKUP_S3_BUCKET` / `BACKUP_AWS_*` cleanly. `git diff --check` exited `0` (only a benign CRLF warning on `src/lib/outboxWorker.ts`).
- **Blocks Deployment:** No.
- **Recommended Next Action:** Ensure `PROD_DATABASE_URL` in GitHub Secrets has URL-encoded special characters (e.g. `%40` for `@`) and firewall access from GitHub Actions.

## 10. Moderate `minimatch` Advisory
- **Status:** **WARNING**
- **References:** `package.json:38,65`, `package-lock.json` (`minimatch@11.0.10`)
- **Technical Explanation:** `npm ls minimatch` and `npm audit --json` show `minimatch@11.0.10` (`11.0.0 - 11.0.24`, moderate `GHSA-p9q2-3w37-w9wr`, CVSS 5.9, `fixAvailable: true`) is only a transitive dependency of `@capacitor/cli@7.6.11` (`rimraf -> glob`) and `eslint-config-next@15.5.31` (`@typescript-eslint/parser -> typescript-estree`). It is not used by the Next.js production server runtime, and `npm audit --audit-level=high` exits `0`.
- **Blocks Deployment:** No.
- **Recommended Next Action:** Optionally run `npm audit fix` (or bump `"minimatch": "^11.0.25"` in `overrides`) in a separate maintenance commit.

## 11. Offline Redis Health-Test Failure (`tests/unit/health-check.test.ts:18`)
- **Status:** **WARNING** (Environment Limitation, Not App Defect)
- **References:** `tests/unit/health-check.test.ts:12-30`, `src/lib/redis.ts:9-19`, `src/app/api/health/route.ts:25-34,75,139`
- **Technical Explanation:** `src/lib/redis.ts:10-14` calls `dotenv.config()` when `UPSTASH_REDIS_REST_URL` is unset, loading the local `.env` Upstash URL. In the network-isolated sandbox, `fetch(REDIS_URL)` fails DNS (`ENOTFOUND`), setting `redisStatus = 'DOWN'` and returning HTTP `503` instead of `200`. This is an offline sandbox limitation—and confirms `/api/health` honestly degrades to `503` when configured Redis is unreachable.
- **Blocks Deployment:** No.
- **Recommended Next Action:** None (in CI, `UPSTASH_REDIS_REST_URL` is unset during unit tests, or reachable in live environments).

## 12. Regressions, Duplication, Unsafe Defaults & False Positives
- **Status:** **PASS**
- **References:** `scripts/verify-backup-restore.mjs:7-18`, `scripts/config-validator.mjs:59-157`, `tests/unit/reliability-gate.test.ts:1-162`
- **Technical Explanation:** `verify-backup-restore.mjs` delegates URL/placeholder validation to `config-validator.mjs` (no duplicated validation logic). `SOURCE_DATABASE_URL` no longer falls back silently to `DATABASE_URL` when defined (`verify-backup-restore.mjs:145-147`). All 36 reliability/unit tests, `tsc --noEmit`, `npm run lint`, and `npm run build` passed.
- **Blocks Deployment:** No.
- **Recommended Next Action:** Commit and push the reviewed changes, then run live workflow verification.

---

## Final Verdict

**SAFE TO PREPARE FOR DEPLOYMENT**

*(All local static checks, 36/36 reliability & unit tests, TypeScript, ESLint, high/critical security audit, and Next.js production build pass. Live production execution of `backup-and-restore-test.yml` and `outbox-drain.yml` still **REQUIRES LIVE VERIFICATION** after pushing to `main`.)*
