import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DISCORD_COLORS,
  buildDailyHealthReportPayload,
  buildDeploymentPayload,
  buildServerAlertPayload,
  sendDiscordPayload,
} from '../../scripts/discord-notify.mjs';

function assertEmbedLimits(payload: any) {
  assert.ok(Array.isArray(payload.embeds) && payload.embeds.length === 1);
  const embed = payload.embeds[0];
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

test('Staging Test 1 & 2: Server Alert CRITICAL and RECOVERED Discord embeds', () => {
  const critical = buildServerAlertPayload({
    type: 'CRITICAL',
    environment: 'staging',
    component: 'PostgreSQL / API Health Check',
    status: 'DOWN',
    monitorUrl: 'https://staging.mymbmart.com/api/health',
    runUrl: 'https://github.com/fnxtinterns-Main/mymbmart/actions/runs/123',
  });
  assertEmbedLimits(critical);
  assert.equal(critical.embeds[0].title, 'MEGABACHATMART SERVER MONITOR — CRITICAL');
  assert.equal(critical.embeds[0].color, DISCORD_COLORS.CRITICAL);
  assert.ok(critical.embeds[0].fields.some((f) => f.name === 'Severity' && f.value === 'CRITICAL'));

  const recovered = buildServerAlertPayload({
    type: 'RECOVERED',
    environment: 'staging',
    component: 'PostgreSQL / API Health Check',
    status: 'HEALTHY',
    monitorUrl: 'https://staging.mymbmart.com/api/health',
  });
  assertEmbedLimits(recovered);
  assert.equal(recovered.embeds[0].title, 'MEGABACHATMART SERVER MONITOR — RECOVERED');
  assert.equal(recovered.embeds[0].color, DISCORD_COLORS.HEALTHY);
  assert.match(recovered.embeds[0].description, /successful recovery/i);
});

test('Staging Test 3, 4 & 5: Deployment SUCCESS, FAILURE, and AUTOMATIC ROLLBACK embeds', () => {
  const success = buildDeploymentPayload({
    outcome: 'SUCCESS',
    environment: 'staging',
    commitSha: 'abc1234def',
    imageTag: 'sha-abc1234',
    runUrl: 'https://github.com/fnxtinterns-Main/mymbmart/actions/runs/200',
  });
  assertEmbedLimits(success);
  assert.equal(success.embeds[0].title, 'MEGABACHATMART — DEPLOYMENT SUCCESSFUL');
  assert.equal(success.embeds[0].color, DISCORD_COLORS.HEALTHY);

  const failure = buildDeploymentPayload({
    outcome: 'FAILURE',
    environment: 'staging',
    commitSha: 'abc1234def',
    imageTag: 'sha-abc1234',
  });
  assertEmbedLimits(failure);
  assert.equal(failure.embeds[0].title, 'MEGABACHATMART — DEPLOYMENT FAILED');
  assert.equal(failure.embeds[0].color, DISCORD_COLORS.CRITICAL);

  const rollback = buildDeploymentPayload({
    outcome: 'ROLLBACK',
    environment: 'staging',
    commitSha: 'abc1234def',
    imageTag: 'sha-abc1234',
    rollbackStatus: 'Reverted to sha-prev111',
  });
  assertEmbedLimits(rollback);
  assert.equal(rollback.embeds[0].title, 'MEGABACHATMART — AUTOMATIC ROLLBACK');
  assert.equal(rollback.embeds[0].color, DISCORD_COLORS.WARNING);
});

test('Staging Test 6 & 7: Daily Health Report HEALTHY (green), WARNING (orange), and missing data (red)', () => {
  const healthy = buildDailyHealthReportPayload({
    environment: 'staging',
    healthHttpStatus: 200,
    backupJobStatus: 'success',
    healthData: {
      status: 'HEALTHY',
      checks: {
        database: { status: 'UP', latencyMs: 42 },
        redis: { status: 'UP', latencyMs: 18 },
        routingEngine: { registeredShops: 2 },
        stockLedger: { productCount: 12, inventoryRows: 24 },
        queueWorker: { pendingCount: 0, processingCount: 0, failedCount: 0 },
      },
    },
  });
  assertEmbedLimits(healthy);
  assert.equal(healthy.embeds[0].color, DISCORD_COLORS.HEALTHY);
  assert.match(healthy.embeds[0].title, /HEALTHY/);

  const warning = buildDailyHealthReportPayload({
    environment: 'staging',
    healthHttpStatus: 200,
    backupJobStatus: 'success',
    healthData: {
      status: 'HEALTHY',
      checks: {
        database: { status: 'UP', latencyMs: 55 },
        redis: { status: 'UNCONFIGURED', latencyMs: null },
        routingEngine: { registeredShops: 2 },
        stockLedger: { productCount: 12, inventoryRows: 24 },
        queueWorker: { pendingCount: 3, processingCount: 0, failedCount: 2 },
      },
    },
  });
  assertEmbedLimits(warning);
  assert.equal(warning.embeds[0].color, DISCORD_COLORS.WARNING);
  assert.match(warning.embeds[0].title, /WARNING/);

  const unreachable = buildDailyHealthReportPayload({
    environment: 'staging',
    healthHttpStatus: null,
    backupJobStatus: 'failure',
    healthData: null,
  });
  assertEmbedLimits(unreachable);
  assert.equal(unreachable.embeds[0].color, DISCORD_COLORS.CRITICAL);
  assert.ok(unreachable.embeds[0].fields.some((f) => f.name === 'PostgreSQL' && f.value === 'Unavailable'));
});

test('sendDiscordPayload fails safely (non-blocking) when webhook returns 500 or network error', async () => {
  const prevFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response('err', { status: 500 })) as typeof fetch;
  try {
    const res1 = await sendDiscordPayload('https://discord.com/api/webhooks/test/token', { embeds: [] });
    assert.equal(res1.sent, false);
    assert.equal(res1.status, 500);
  } finally {
    globalThis.fetch = prevFetch;
  }

  const res2 = await sendDiscordPayload('', { embeds: [] });
  assert.equal(res2.sent, false);
  assert.equal(res2.reason, 'missing_webhook');
});
