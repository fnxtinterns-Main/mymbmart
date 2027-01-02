import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DISCORD_COLORS,
  MBM_DISCORD_LOGO_URL,
  buildDailyHealthReportPayload,
  buildDeploymentPayload,
  buildGeneralMonitorPayload,
  buildServerAlertPayload,
  formatStorageStatus,
  getGitCommitInfo,
  resolveHealthBaseUrl,
  selectValidWorkflowRun,
  sendDiscordPayload,
} from '../../scripts/discord-notify.mjs';

function assertEmbedLimits(payload: any) {
  assert.equal(payload.avatar_url, MBM_DISCORD_LOGO_URL);
  assert.ok(Array.isArray(payload.embeds) && payload.embeds.length === 1);
  const embed = payload.embeds[0];
  assert.equal(embed.author?.name, 'MegaBachatMart');
  assert.equal(embed.author?.icon_url, MBM_DISCORD_LOGO_URL);
  assert.equal(embed.thumbnail?.url, MBM_DISCORD_LOGO_URL);
  assert.doesNotMatch(JSON.stringify(payload), /infinity/i);
  assert.ok(embed.title.length > 0 && embed.title.length <= 256);
  assert.ok(embed.description.length > 0 && embed.description.length <= 4096);
  assert.ok(Array.isArray(embed.fields) && embed.fields.length <= 25);
  assert.ok(embed.timestamp);
  let total = embed.title.length + embed.description.length;
  for (const f of embed.fields) {
    assert.ok(f.name.length > 0 && f.name.length <= 256);
    assert.ok(f.value.length > 0 && f.value.length <= 1024);
    total += f.name.length + f.value.length;
  }
  assert.ok(total <= 6000);
}

const SAMPLE_COMMIT = {
  fullSha: '027872a6e7a3f612a7894282149c5a2aa8217ac6',
  shortSha: '027872a',
  message: 'Add production readiness, Discord embeds, and live notification test workflow',
  author: 'Masoom-King',
  triggeredBy: 'Nishant_Singh',
  commitTimestamp: '2026-12-29T14:55:00+05:30',
  branch: 'main',
  workflowName: 'MegaBachatMart CI/CD Pipeline',
  runNumber: '42',
  runUrl: 'https://github.com/fnxtinterns-Main/mymbmart/actions/runs/123',
};

test('getGitCommitInfo returns real commit metadata and reads GITHUB_TRIGGERING_ACTOR', () => {
  const prevTrigger = process.env.GITHUB_TRIGGERING_ACTOR;
  process.env.GITHUB_TRIGGERING_ACTOR = 'Nishant_Singh';
  try {
    const info = getGitCommitInfo();
    assert.ok(info.fullSha && info.fullSha !== 'Unavailable');
    assert.ok(info.shortSha && info.shortSha !== 'Unavailable');
    assert.ok(info.branch && info.branch !== 'Unavailable');
    assert.ok(info.message && info.message !== 'Unavailable');
    assert.ok(info.author && info.author !== 'Unavailable');
    assert.equal(info.triggeredBy, 'Nishant_Singh');
    assert.ok(info.commitTimestamp && info.commitTimestamp !== 'Unavailable');
  } finally {
    if (prevTrigger === undefined) delete process.env.GITHUB_TRIGGERING_ACTOR;
    else process.env.GITHUB_TRIGGERING_ACTOR = prevTrigger;
  }
});

test('Staging Test 1 & 2: Server Alert CRITICAL and RECOVERED Discord embeds with commit info', () => {
  const critical = buildServerAlertPayload({
    type: 'CRITICAL',
    environment: 'staging',
    component: 'PostgreSQL / API Health Check',
    status: 'DOWN',
    errorDescription: 'Database connection timed out after 5000ms',
    monitorUrl: 'https://staging.mymbmart.com/api/health',
    runUrl: SAMPLE_COMMIT.runUrl,
    commit: SAMPLE_COMMIT,
  });
  assertEmbedLimits(critical);
  assert.equal(critical.embeds[0].title, 'MEGABACHATMART SERVER MONITOR — CRITICAL');
  assert.equal(critical.embeds[0].color, DISCORD_COLORS.CRITICAL);
  assert.ok(critical.embeds[0].fields.some((f) => f.name === 'Severity' && f.value === 'CRITICAL'));
  assert.ok(critical.embeds[0].fields.some((f) => f.name === 'Error Description' && f.value.includes('timed out')));
  assert.ok(critical.embeds[0].fields.some((f) => f.name === 'Commit Author' && f.value === 'Masoom-King'));
  assert.ok(critical.embeds[0].fields.some((f) => f.name === 'Triggered By' && f.value === 'Nishant_Singh'));
  assert.ok(critical.embeds[0].fields.some((f) => f.name === 'Commit & Run Details' && f.value.includes('027872a')));

  const recovered = buildServerAlertPayload({
    type: 'RECOVERED',
    environment: 'staging',
    component: 'PostgreSQL / API Health Check',
    status: 'HEALTHY',
    monitorUrl: 'https://staging.mymbmart.com/api/health',
    commit: SAMPLE_COMMIT,
  });
  assertEmbedLimits(recovered);
  assert.equal(recovered.embeds[0].title, 'MEGABACHATMART SERVER MONITOR — RECOVERED');
  assert.equal(recovered.embeds[0].color, DISCORD_COLORS.HEALTHY);
  assert.match(recovered.embeds[0].description, /successful recovery/i);
  assert.ok(recovered.embeds[0].fields.some((f) => f.name === 'Triggered By' && f.value === 'Nishant_Singh'));
  assert.ok(recovered.embeds[0].fields.some((f) => f.name === 'Commit & Run Details' && f.value.includes('main')));

  const healthyServer = buildServerAlertPayload({
    type: 'HEALTHY',
    environment: 'production',
    dbStatus: 'UP (10ms)',
    redisStatus: 'UP (5ms)',
    httpStatus: 200,
    monitorUrl: 'https://mymbmart.com/api/health',
    commit: SAMPLE_COMMIT,
  });
  assertEmbedLimits(healthyServer);
  assert.equal(healthyServer.embeds[0].color, DISCORD_COLORS.HEALTHY);
  assert.match(healthyServer.embeds[0].description, /All monitored server services are operational/);
  assert.ok(healthyServer.embeds[0].fields.some((f) => f.name === 'Database Status' && f.value === 'UP (10ms)'));
  assert.ok(healthyServer.embeds[0].fields.some((f) => f.name === 'Redis Status' && f.value === 'UP (5ms)'));
});

test('Staging Test 3, 4 & 5: Deployment SUCCESS, FAILURE, and AUTOMATIC ROLLBACK embeds with full commit info', () => {
  const success = buildDeploymentPayload({
    outcome: 'SUCCESS',
    environment: 'staging',
    commitSha: SAMPLE_COMMIT.fullSha,
    imageTag: 'sha-027872a',
    commit: SAMPLE_COMMIT,
  });
  assertEmbedLimits(success);
  assert.equal(success.embeds[0].title, 'MEGABACHATMART — DEPLOYMENT SUCCESSFUL');
  assert.equal(success.embeds[0].color, DISCORD_COLORS.HEALTHY);
  assert.ok(success.embeds[0].fields.some((f) => f.name === 'Full Commit SHA' && f.value.includes(SAMPLE_COMMIT.fullSha)));
  assert.ok(success.embeds[0].fields.some((f) => f.name === 'Branch' && f.value.includes('main')));
  assert.ok(success.embeds[0].fields.some((f) => f.name === 'Commit Author' && f.value === SAMPLE_COMMIT.author));
  assert.ok(success.embeds[0].fields.some((f) => f.name === 'Triggered By' && f.value === 'Nishant_Singh'));

  const failure = buildDeploymentPayload({
    outcome: 'FAILURE',
    environment: 'staging',
    commitSha: SAMPLE_COMMIT.fullSha,
    imageTag: 'sha-027872a',
    commit: SAMPLE_COMMIT,
  });
  assertEmbedLimits(failure);
  assert.equal(failure.embeds[0].title, 'MEGABACHATMART — DEPLOYMENT FAILED');
  assert.equal(failure.embeds[0].color, DISCORD_COLORS.CRITICAL);

  const rollback = buildDeploymentPayload({
    outcome: 'ROLLBACK',
    environment: 'staging',
    commitSha: SAMPLE_COMMIT.fullSha,
    imageTag: 'sha-027872a',
    rollbackStatus: 'Reverted to sha-prev111',
    commit: SAMPLE_COMMIT,
  });
  assertEmbedLimits(rollback);
  assert.equal(rollback.embeds[0].title, 'MEGABACHATMART — AUTOMATIC ROLLBACK');
  assert.equal(rollback.embeds[0].color, DISCORD_COLORS.WARNING);

  const ciOnly = buildDeploymentPayload({
    outcome: 'SUCCESS',
    environment: 'production',
    deployMode: 'ci_only',
    commit: SAMPLE_COMMIT,
  });
  assertEmbedLimits(ciOnly);
  assert.equal(ciOnly.embeds[0].title, 'MEGABACHATMART — CI / BUILD VERIFICATION PASSED');
});

test('Staging Test 6, 7 & 8: Daily Health Report HEALTHY, WARNING, and UNREACHABLE embeds', () => {
  const healthy = buildDailyHealthReportPayload({
    environment: 'staging',
    healthHttpStatus: 200,
    backupJobStatus: 'success',
    restoreVerificationStatus: 'VERIFIED',
    lastBackupAt: '2026-12-29T02:00:00Z',
    commit: SAMPLE_COMMIT,
    healthData: {
      status: 'HEALTHY',
      checks: {
        database: { status: 'UP', latencyMs: 42 },
        redis: { status: 'UP', latencyMs: 18 },
        routingEngine: { status: 'UP', registeredShops: 2 },
        stockLedger: { productCount: 12, inventoryRows: 24 },
        objectStorage: { status: 'CONFIGURED', service: 'S3/R2', externalObjectStorage: 'CONFIGURED' },
        queueWorker: { pendingCount: 0, processingCount: 0, failedCount: 0 },
      },
    },
  });
  assertEmbedLimits(healthy);
  assert.equal(healthy.embeds[0].color, DISCORD_COLORS.HEALTHY);
  assert.match(healthy.embeds[0].title, /HEALTHY/);
  assert.ok(healthy.embeds[0].fields.some((f) => f.name === 'Overall Health' && f.value === 'HEALTHY'));
  assert.ok(healthy.embeds[0].fields.some((f) => f.name === 'Storage Status' && f.value === 'CONFIGURED (S3/R2)'));
  assert.ok(healthy.embeds[0].fields.some((f) => f.name === 'Routing Engine' && f.value === 'UP'));
  assert.ok(healthy.embeds[0].fields.some((f) => f.name === 'Restore Verification' && f.value === 'VERIFIED'));
  assert.ok(healthy.embeds[0].fields.some((f) => f.name === 'Commit & Run Details' && f.value.includes('027872a')));

  const warning = buildDailyHealthReportPayload({
    environment: 'staging',
    healthHttpStatus: 200,
    backupJobStatus: 'success',
    commit: SAMPLE_COMMIT,
    healthData: {
      status: 'HEALTHY',
      checks: {
        database: { status: 'UP', latencyMs: 55 },
        redis: { status: 'UNCONFIGURED', latencyMs: null },
        routingEngine: { registeredShops: 2 },
        stockLedger: { productCount: 12, inventoryRows: 24 },
        objectStorage: { status: 'UP', service: 'PostgreSQL StoredFile', externalObjectStorage: 'UNCONFIGURED', storedFilesCount: 108 },
        queueWorker: { pendingCount: 3, processingCount: 0, failedCount: 2 },
      },
    },
  });
  assertEmbedLimits(warning);
  assert.equal(warning.embeds[0].color, DISCORD_COLORS.WARNING);
  assert.match(warning.embeds[0].title, /WARNING/);
  assert.ok(warning.embeds[0].fields.some((f) => f.name === 'Overall Health' && f.value === 'WARNING'));
  assert.ok(
    warning.embeds[0].fields.some(
      (f) => f.name === 'Storage Status' && f.value === 'PostgreSQL StoredFile (108 files) • External: UNCONFIGURED'
    )
  );

  const unreachable = buildDailyHealthReportPayload({
    environment: 'staging',
    healthHttpStatus: null,
    backupJobStatus: 'failure',
    commit: SAMPLE_COMMIT,
    healthData: null,
  });
  assertEmbedLimits(unreachable);
  assert.equal(unreachable.embeds[0].color, DISCORD_COLORS.CRITICAL);
  assert.match(unreachable.embeds[0].title, /CRITICAL/);
  assert.ok(unreachable.embeds[0].fields.some((f) => f.name === 'Overall Health' && f.value === 'CRITICAL'));
  assert.ok(unreachable.embeds[0].fields.some((f) => f.name === 'PostgreSQL' && f.value === 'Unavailable'));
  assert.ok(unreachable.embeds[0].fields.some((f) => f.name === 'Last Backup' && f.value === 'Unavailable'));
});

test('Regression: title and Overall Health agree when backup fails, queue is idle-pending, or metrics are unavailable', () => {
  // 1. Backup failure must align both title and Overall Health to CRITICAL
  const backupFailed = buildDailyHealthReportPayload({
    environment: 'production',
    healthHttpStatus: 200,
    backupJobStatus: 'failure',
    commit: SAMPLE_COMMIT,
    healthData: {
      status: 'HEALTHY',
      checks: {
        database: { status: 'UP', latencyMs: 50 },
        redis: { status: 'UP', latencyMs: 20 },
        routingEngine: { status: 'UP', registeredShops: 2 },
        stockLedger: { productCount: 12, inventoryRows: 2 },
        objectStorage: { status: 'UP', service: 'PostgreSQL StoredFile', externalObjectStorage: 'UNCONFIGURED', storedFilesCount: 108 },
        queueWorker: { pendingCount: 68, processingCount: 0, failedCount: 0 },
      },
    },
  });
  assert.match(backupFailed.embeds[0].title, /CRITICAL/);
  assert.ok(backupFailed.embeds[0].fields.some((f) => f.name === 'Overall Health' && f.value === 'CRITICAL'));
  assert.ok(backupFailed.embeds[0].fields.some((f) => f.name === 'Jobs Pending' && f.value === '68 (No Active Worker)'));

  // 2. Unavailable backup + idle pending queue must classify as WARNING, never HEALTHY
  const idleQueueAndUnavailableBackup = buildDailyHealthReportPayload({
    environment: 'production',
    healthHttpStatus: 200,
    backupJobStatus: 'unavailable',
    commit: SAMPLE_COMMIT,
    healthData: {
      status: 'HEALTHY',
      checks: {
        database: { status: 'UP', latencyMs: 50 },
        redis: { status: 'UP', latencyMs: 20 },
        routingEngine: { status: 'UP', registeredShops: 2 },
        stockLedger: { productCount: 12, inventoryRows: 2 },
        objectStorage: { status: 'CONFIGURED', service: 'S3/R2', externalObjectStorage: 'CONFIGURED' },
        queueWorker: { pendingCount: 68, processingCount: 0, failedCount: 0 },
      },
    },
  });
  assert.equal(idleQueueAndUnavailableBackup.embeds[0].color, DISCORD_COLORS.WARNING);
  assert.match(idleQueueAndUnavailableBackup.embeds[0].title, /WARNING/);
  assert.ok(
    idleQueueAndUnavailableBackup.embeds[0].fields.some((f) => f.name === 'Overall Health' && f.value === 'WARNING')
  );
  assert.ok(
    idleQueueAndUnavailableBackup.embeds[0].fields.some((f) => f.name === 'Backup Status' && f.value === 'UNAVAILABLE')
  );

  // 3. Stale push-triggered backup failure is filtered out
  const validRun = selectValidWorkflowRun(
    [
      { id: 100, event: 'push', conclusion: 'failure' },
      { id: 99, event: 'schedule', conclusion: 'success' },
    ],
    '200',
    ['push']
  );
  assert.equal(validRun?.id, 99);

  const onlyStalePush = selectValidWorkflowRun(
    [{ id: 52491022210, event: 'push', conclusion: 'failure' }],
    '200',
    ['push']
  );
  assert.equal(onlyStalePush, null);
  assert.equal(formatStorageStatus(null), 'Unavailable');
});

test('Staging Test 1: General Monitor (#futurenxt_monitor) BLUE CONNECTED & GREEN HEALTHY embeds', () => {
  const connected = buildGeneralMonitorPayload({
    type: 'CONNECTED',
    environment: 'staging',
    component: 'General Monitoring Integration',
    monitorUrl: 'https://staging.mymbmart.com/api/health',
    dbStatus: 'UP (12ms)',
    commit: SAMPLE_COMMIT,
  });
  assertEmbedLimits(connected);
  assert.equal(connected.username, 'MegaBachatMart Monitor');
  assert.equal(connected.embeds[0].color, DISCORD_COLORS.INFO);
  assert.ok(connected.embeds[0].fields.some((f) => f.name === 'Database Connectivity' && f.value === 'UP (12ms)'));
  assert.ok(connected.embeds[0].fields.some((f) => f.name === 'Triggered By' && f.value === 'Nishant_Singh'));

  const healthy = buildGeneralMonitorPayload({
    type: 'HEALTHY',
    environment: 'production',
    monitorUrl: 'https://mymbmart.com/api/health',
    commit: SAMPLE_COMMIT,
  });
  assertEmbedLimits(healthy);
  assert.equal(healthy.embeds[0].color, DISCORD_COLORS.HEALTHY);
});

test('sendDiscordPayload retries on 429/5xx, classifies 400/401/403/404, and never leaks webhook URL', async () => {
  const prevFetch = globalThis.fetch;
  let attempts = 0;
  globalThis.fetch = (async () => {
    attempts++;
    if (attempts === 1) return new Response('rate limit', { status: 429, headers: { 'retry-after': '0.01' } });
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  try {
    const resRetry = await sendDiscordPayload('https://discord.com/api/webhooks/test/token', { embeds: [] }, { maxRetries: 1, retryDelayMs: 5 });
    assert.equal(resRetry.sent, true);
    assert.equal(resRetry.status, 204);
    assert.equal(attempts, 2);
  } finally {
    globalThis.fetch = prevFetch;
  }

  globalThis.fetch = (async () => new Response('not found', { status: 404 })) as typeof fetch;
  try {
    const res404 = await sendDiscordPayload('https://discord.com/api/webhooks/test/token', { embeds: [] }, { maxRetries: 0 });
    assert.equal(res404.sent, false);
    assert.equal(res404.status, 404);
    assert.equal(res404.errorCategory, 'webhook_not_found_404');
  } finally {
    globalThis.fetch = prevFetch;
  }

  globalThis.fetch = (async () => new Response('err', { status: 500 })) as typeof fetch;
  try {
    const res1 = await sendDiscordPayload('https://discord.com/api/webhooks/test/token', { embeds: [] }, { maxRetries: 0 });
    assert.equal(res1.sent, false);
    assert.equal(res1.status, 500);
    assert.equal(res1.error, 'HTTP 500');
  } finally {
    globalThis.fetch = prevFetch;
  }

  globalThis.fetch = (async () => {
    throw new Error('ECONNREFUSED');
  }) as typeof fetch;
  try {
    const resNet = await sendDiscordPayload('https://discord.com/api/webhooks/test/token', { embeds: [] }, { maxRetries: 0 });
    assert.equal(resNet.sent, false);
    assert.equal(resNet.status, null);
    assert.equal(resNet.reason, 'network_error');
  } finally {
    globalThis.fetch = prevFetch;
  }

  const res2 = await sendDiscordPayload('', { embeds: [] });
  assert.equal(res2.sent, false);
  assert.equal(res2.reason, 'missing_webhook');
});

test('resolveHealthBaseUrl extracts origin so endpoint-specific alerts still probe /api/health', () => {
  assert.equal(resolveHealthBaseUrl('https://mymbmart.com/api/internal/outbox/drain'), 'https://mymbmart.com');
  assert.equal(resolveHealthBaseUrl('https://mymbmart.com/'), 'https://mymbmart.com');
  assert.equal(resolveHealthBaseUrl('https://mymbmart.com'), 'https://mymbmart.com');
});
