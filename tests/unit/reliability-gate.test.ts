import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { NextRequest } from 'next/server';
import { validateDatabaseUrl, validateEnvironmentProfile } from '../../scripts/config-validator.mjs';
import {
  classifyPgError,
  isSameDatabaseTarget,
  verifyGzipAndChecksum,
  verifyPgToolsAvailable,
} from '../../scripts/verify-backup-restore.mjs';
import {
  buildDailyHealthReportPayload,
  buildServerAlertPayload,
  resolveHealthBaseUrl,
} from '../../scripts/discord-notify.mjs';
import { isRetryableHttpStatus } from '../../scripts/ci-smoke-check.mjs';
import { handleOutboxDrain } from '../../src/lib/outboxDrain';
import { computeBackoffMs } from '../../src/lib/outboxWorker';

/**
 * Offline unit & regression suite covering all 15 recurring failure modes.
 * Note: These tests validate configuration, error classification, and script logic offline;
 * live production DB, S3, and Hostinger connectivity require live workflow verification.
 */

test('1-4. Config validator catches missing secret, placeholder host, invalid URL, and DNS failure without leaking secrets', async () => {
  const missing = await validateDatabaseUrl('', 'PROD_DATABASE_URL', { checkDns: false });
  assert.equal(missing.ok, false);
  assert.equal(missing.diagnostics.failureCategory, 'CONFIG_MISSING');

  const placeholder = await validateDatabaseUrl(
    'postgresql://mbm_admin:TopSecret99@host:5432/mymbmart',
    'PROD_DATABASE_URL',
    { checkDns: false }
  );
  assert.equal(placeholder.ok, false);
  assert.equal(placeholder.diagnostics.failureCategory, 'CONFIG_PLACEHOLDER_HOST');
  assert.doesNotMatch(placeholder.reason || '', /TopSecret99/);

  const invalid = await validateDatabaseUrl(
    'postgresql://mbm_admin:Bad@Pass@13.205.112.255:5432/mymbmart',
    'PROD_DATABASE_URL',
    { checkDns: false }
  );
  assert.equal(invalid.ok, false);
  assert.equal(invalid.diagnostics.failureCategory, 'CONFIG_INVALID_URL');
  assert.doesNotMatch(invalid.reason || '', /Bad@Pass/);

  const dnsFail = await validateDatabaseUrl(
    'postgresql://mbm_admin:SecretPass@db.nonexistent.internal:5432/mymbmart',
    'PROD_DATABASE_URL',
    {
      checkDns: true,
      lookupFn: async () => {
        throw new Error('ENOTFOUND');
      },
    }
  );
  assert.equal(dnsFail.ok, false);
  assert.equal(dnsFail.diagnostics.failureCategory, 'TRANSIENT_DNS_FAILURE');
  assert.equal(dnsFail.diagnostics.retryable, true);
});

test('5. PostgreSQL version check rejects mismatched client major version (e.g. 15 vs 16)', () => {
  const mismatch = verifyPgToolsAvailable('16', ((cmd: string) =>
    cmd === 'pg_dump' ? 'pg_dump (PostgreSQL) 15.8' : 'psql (PostgreSQL) 16.4') as any);
  assert.equal(mismatch.ok, false);
  assert.match(mismatch.reason || '', /PostgreSQL version mismatch: expected 16\.x/);

  const ok = verifyPgToolsAvailable('16', ((cmd: string) =>
    cmd === 'pg_dump' ? 'pg_dump (PostgreSQL) 16.4' : 'psql (PostgreSQL) 16.4') as any);
  assert.equal(ok.ok, true);
});

test('6-8. Backup integrity, invalid archive detection, and restore isolation + PG error classification', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbm-rel-'));
  try {
    const emptyGz = path.join(tmpDir, 'empty.sql.gz');
    fs.writeFileSync(emptyGz, Buffer.alloc(0));
    assert.throws(() => verifyGzipAndChecksum(emptyGz), /empty/i);

    const corruptGz = path.join(tmpDir, 'corrupt.sql.gz');
    fs.writeFileSync(corruptGz, Buffer.from('not-a-gzip'));
    assert.throws(() => verifyGzipAndChecksum(corruptGz));

    const validGz = path.join(tmpDir, 'valid.sql.gz');
    fs.writeFileSync(validGz, zlib.gzipSync(Buffer.from('SELECT 1;')));
    const info = verifyGzipAndChecksum(validGz);
    assert.ok(info.sizeBytes > 0);
    assert.ok(info.decompressedBytes > 0);
    assert.match(info.sha256, /^[a-f0-9]{64}$/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  assert.equal(classifyPgError({ message: 'FATAL: password authentication failed for user' }).category, 'AUTH_FAILURE');
  assert.equal(classifyPgError({ message: 'FATAL: password authentication failed' }).retryable, false);
  assert.equal(classifyPgError({ message: 'timeout expired' }).category, 'CONNECTION_TIMEOUT');
  assert.equal(
    isSameDatabaseTarget('postgresql://u:p@db.prod:5432/mymbmart', 'postgresql://u:p@db.prod/mymbmart'),
    true
  );
});

test('9. S3 / backup profile validation detects missing backup S3 credentials when bucket is set', async () => {
  const res = await validateEnvironmentProfile(
    'ci-backup',
    {
      SOURCE_DATABASE_URL: 'postgresql://u:p@13.205.112.255:5432/mymbmart',
      RESTORE_TEST_DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/restore_test',
      BACKUP_S3_BUCKET: 'mymbmart',
      BACKUP_AWS_ACCESS_KEY_ID: '',
      BACKUP_AWS_SECRET_ACCESS_KEY: 'placeholder',
    } as any,
    { checkDns: false }
  );
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => (e || '').includes('BACKUP_AWS_ACCESS_KEY_ID')));
  assert.ok(res.errors.some((e) => (e || '').includes('BACKUP_AWS_SECRET_ACCESS_KEY')));
});

test('10-12. Outbox drain handles missing secret (503), auth failure (401), 404 non-retryable detection, and backoff', async () => {
  const prevSecret = process.env.OUTBOX_CRON_SECRET;
  try {
    delete process.env.OUTBOX_CRON_SECRET;
    const req503 = new NextRequest('https://mymbmart.com/api/internal/outbox/drain', { method: 'POST' });
    const res503 = await handleOutboxDrain(req503);
    assert.equal(res503.status, 503);

    process.env.OUTBOX_CRON_SECRET = 'valid-cron-secret-value';
    const req401 = new NextRequest('https://mymbmart.com/api/internal/outbox/drain', {
      method: 'POST',
      headers: { authorization: 'Bearer wrong-secret' },
    });
    const res401 = await handleOutboxDrain(req401);
    assert.equal(res401.status, 401);
  } finally {
    if (prevSecret === undefined) delete process.env.OUTBOX_CRON_SECRET;
    else process.env.OUTBOX_CRON_SECRET = prevSecret;
  }

  // HTTP 404 from outdated deployment must NOT be retried as transient
  assert.equal(isRetryableHttpStatus(404), false);
  assert.equal(isRetryableHttpStatus(401), false);
  assert.equal(isRetryableHttpStatus(503), true);

  assert.equal(computeBackoffMs(0, 1000, 60000), 1000);
  assert.equal(computeBackoffMs(2, 1000, 60000), 4000);
  assert.equal(computeBackoffMs(10, 1000, 60000), 60000);
});

test('13-15. Monitoring base URL origin extraction and accurate DB/Redis/Backup health reporting', () => {
  assert.equal(resolveHealthBaseUrl('https://mymbmart.com/api/internal/outbox/drain'), 'https://mymbmart.com');

  const alertPayload = buildServerAlertPayload({
    type: 'CRITICAL',
    component: 'Outbox Queue Drain Scheduler',
    status: 'COMPONENT FAILURE (DB/REDIS UP)',
    dbStatus: 'UP (120ms)',
    redisStatus: 'UP (45ms)',
    httpStatus: 200,
    monitorUrl: 'https://mymbmart.com/api/internal/outbox/drain',
  });
  const fields = alertPayload.embeds[0].fields;
  assert.ok(fields.some((f) => f.name === 'Database Status' && f.value === 'UP (120ms)'));
  assert.ok(fields.some((f) => f.name === 'Redis Status' && f.value === 'UP (45ms)'));

  const healthBackupFailed = buildDailyHealthReportPayload({
    environment: 'production',
    healthHttpStatus: 200,
    backupJobStatus: 'failure',
    healthData: {
      status: 'HEALTHY',
      checks: {
        database: { status: 'UP', latencyMs: 50 },
        redis: { status: 'UP', latencyMs: 20 },
        routingEngine: { registeredShops: 2 },
        stockLedger: { productCount: 12, inventoryRows: 2 },
        objectStorage: { status: 'CONFIGURED', service: 'AWS S3', externalObjectStorage: 'CONFIGURED' },
        queueWorker: { pendingCount: 68, processingCount: 0, failedCount: 0 },
      },
    },
  });
  assert.match(healthBackupFailed.embeds[0].title, /CRITICAL/);
  assert.ok(healthBackupFailed.embeds[0].fields.some((f) => f.name === 'Overall Health' && f.value === 'CRITICAL'));
});
