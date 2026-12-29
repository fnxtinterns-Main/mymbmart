import path from 'node:path';

export const DISCORD_COLORS = {
  CRITICAL: 0xef4444, // Red
  WARNING: 0xf59e0b,  // Orange
  HEALTHY: 0x10b981,  // Emerald Green
};

function clampText(val, maxLen) {
  const str = String(val ?? 'N/A').trim() || 'N/A';
  return str.length > maxLen ? `${str.slice(0, maxLen - 3)}...` : str;
}

function field(name, value, inline = true) {
  return {
    name: clampText(name, 256),
    value: clampText(value, 1024),
    inline,
  };
}

function sanitizeUrl(url) {
  if (!url || typeof url !== 'string') return 'N/A';
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return 'N/A';
  }
}

/** @param {Record<string, any>} opts */
export function buildServerAlertPayload({
  type, // 'CRITICAL' | 'RECOVERED'
  environment = 'production',
  component = 'Application / Health Monitor',
  status = undefined,
  monitorUrl = undefined,
  runUrl = undefined,
  titleOverride = undefined,
  descriptionOverride = undefined,
  timestamp = new Date().toISOString(),
}) {
  const isCritical = type === 'CRITICAL';
  const title =
    titleOverride ||
    (isCritical
      ? 'MEGABACHATMART SERVER MONITOR — CRITICAL'
      : 'MEGABACHATMART SERVER MONITOR — RECOVERED');
  const description =
    descriptionOverride ||
    (isCritical
      ? 'Critical health or API availability failure detected on MegaBachatMart. Immediate investigation recommended.'
      : 'Automated monitoring has detected successful recovery. All probed endpoints and services are responding normally.');

  return {
    username: 'MegaBachatMart Monitor',
    embeds: [
      {
        title,
        description,
        color: isCritical ? DISCORD_COLORS.CRITICAL : DISCORD_COLORS.HEALTHY,
        fields: [
          field('Application', 'MegaBachatMart', true),
          field('Environment', environment, true),
          field('Severity', isCritical ? 'CRITICAL' : 'INFO (RECOVERED)', true),
          field('Component', component, true),
          field('Status', status || (isCritical ? 'DOWN / DEGRADED' : 'HEALTHY'), true),
          field('Monitoring URL', sanitizeUrl(monitorUrl), true),
          ...(runUrl ? [field('Workflow Run', sanitizeUrl(runUrl), false)] : []),
        ],
        footer: { text: 'MegaBachatMart Production Monitor • Automated Alerting' },
        timestamp,
      },
    ],
  };
}

/** @param {Record<string, any>} opts */
export function buildDeploymentPayload({
  outcome, // 'SUCCESS' | 'FAILURE' | 'ROLLBACK'
  environment = 'production',
  commitSha = 'unknown',
  imageTag = 'latest',
  deployStatus = undefined,
  rollbackStatus = undefined,
  runUrl = undefined,
  titleOverride = undefined,
  descriptionOverride = undefined,
  timestamp = new Date().toISOString(),
}) {
  const normalized = outcome === 'ROLLBACK' ? 'ROLLBACK' : outcome === 'FAILURE' ? 'FAILURE' : 'SUCCESS';
  const titleMap = {
    SUCCESS: 'MEGABACHATMART — DEPLOYMENT SUCCESSFUL',
    FAILURE: 'MEGABACHATMART — DEPLOYMENT FAILED',
    ROLLBACK: 'MEGABACHATMART — AUTOMATIC ROLLBACK',
  };
  const descMap = {
    SUCCESS: 'New container image deployed and passed all post-deployment health & smoke checks.',
    FAILURE: 'Production deployment or post-deploy verification failed.',
    ROLLBACK: 'Post-deploy /api/health verification failed. Automatic rollback guard reverted to the previous healthy image.',
  };
  const colorMap = {
    SUCCESS: DISCORD_COLORS.HEALTHY,
    FAILURE: DISCORD_COLORS.CRITICAL,
    ROLLBACK: DISCORD_COLORS.WARNING,
  };

  return {
    username: 'MegaBachatMart Deployer',
    embeds: [
      {
        title: titleOverride || titleMap[normalized],
        description: descriptionOverride || descMap[normalized],
        color: colorMap[normalized],
        fields: [
          field('Application', 'MegaBachatMart', true),
          field('Environment', environment, true),
          field('Commit SHA', String(commitSha).slice(0, 7) || 'unknown', true),
          field('Image Tag', imageTag || 'latest', true),
          field('Deployment Status', deployStatus || normalized, true),
          field(
            'Rollback Status',
            rollbackStatus || (normalized === 'ROLLBACK' ? 'Executed' : 'Not Required'),
            true
          ),
          ...(runUrl ? [field('GitHub Actions Run', sanitizeUrl(runUrl), false)] : []),
        ],
        footer: { text: 'MegaBachatMart CI/CD Pipeline' },
        timestamp,
      },
    ],
  };
}

/** @param {Record<string, any>} opts */
export function buildDailyHealthReportPayload({
  environment = 'production',
  healthData = null,
  healthHttpStatus = null,
  backupJobStatus = 'unknown',
  runUrl = undefined,
  titleOverride = undefined,
  descriptionOverride = undefined,
  timestamp = new Date().toISOString(),
}) {
  const checks = healthData?.checks || null;
  const db = checks?.database;
  const redis = checks?.redis;
  const routing = checks?.routingEngine;
  const stock = checks?.stockLedger;
  const queue = checks?.queueWorker;

  const overallHealth = healthData?.status || (checks ? 'UNKNOWN' : 'UNREACHABLE');
  const dbStatus = db?.status ? `${db.status}${db.latencyMs != null ? ` (${db.latencyMs}ms)` : ''}` : 'Unavailable';
  const redisStatus = redis?.status
    ? `${redis.status}${redis.latencyMs != null ? ` (${redis.latencyMs}ms)` : ''}`
    : 'Unavailable';

  const storeCount = routing?.registeredShops != null ? String(routing.registeredShops) : 'Unavailable';
  const productCount = stock?.productCount != null ? String(stock.productCount) : 'Unavailable';
  const inventoryInfo = stock?.inventoryRows != null ? `${stock.inventoryRows} rows` : 'Unavailable';
  const pendingJobs = queue?.pendingCount != null ? String(queue.pendingCount) : 'Unavailable';
  const processingJobs = queue?.processingCount != null ? String(queue.processingCount) : 'Unavailable';
  const failedJobs = queue?.failedCount != null ? String(queue.failedCount) : 'Unavailable';

  const hasCritical =
    backupJobStatus === 'failure' ||
    overallHealth === 'DOWN' ||
    overallHealth === 'UNREACHABLE' ||
    db?.status === 'DOWN' ||
    redis?.status === 'DOWN';

  const hasWarning =
    !hasCritical &&
    (overallHealth === 'DEGRADED' ||
      db?.status === 'UNCONFIGURED' ||
      redis?.status === 'UNCONFIGURED' ||
      Number(queue?.failedCount || 0) > 0 ||
      backupJobStatus !== 'success');

  const color = hasCritical
    ? DISCORD_COLORS.CRITICAL
    : hasWarning
    ? DISCORD_COLORS.WARNING
    : DISCORD_COLORS.HEALTHY;

  const summaryStatus = hasCritical ? 'CRITICAL' : hasWarning ? 'WARNING' : 'HEALTHY';

  return {
    username: 'MegaBachatMart Daily Report',
    embeds: [
      {
        title: titleOverride || `MEGABACHATMART — DAILY HEALTH & BACKUP REPORT (${summaryStatus})`,
        description:
          descriptionOverride ||
          `Automated daily platform telemetry, database/Redis diagnostics, and backup restoration summary${
            healthHttpStatus ? ` (HTTP ${healthHttpStatus})` : ''
          }.`,
        color,
        fields: [
          field('Application', 'MegaBachatMart', true),
          field('Environment', environment, true),
          field('Overall Health', overallHealth, true),
          field('PostgreSQL', dbStatus, true),
          field('Redis Cache', redisStatus, true),
          field('Backup & Restore', String(backupJobStatus).toUpperCase(), true),
          field('Stores', storeCount, true),
          field('Products', productCount, true),
          field('Inventory', inventoryInfo, true),
          field('Jobs Pending', pendingJobs, true),
          field('Jobs Processing', processingJobs, true),
          field('Jobs Failed', failedJobs, true),
          ...(runUrl ? [field('Verification Run', sanitizeUrl(runUrl), false)] : []),
        ],
        footer: { text: 'MegaBachatMart Daily Health & Backup Monitor' },
        timestamp,
      },
    ],
  };
}

export async function sendDiscordPayload(webhookUrl, payload) {
  if (!webhookUrl) {
    console.log('Discord webhook not configured; skipping notification.');
    return { sent: false, reason: 'missing_webhook' };
  }
  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      console.warn(`Discord webhook returned HTTP ${res.status}`);
      return { sent: false, status: res.status };
    }
    return { sent: true, status: res.status };
  } catch (err) {
    console.warn(`Discord notification skipped: ${err?.message || 'network_error'}`);
    return { sent: false, reason: 'network_error' };
  }
}

async function runCli() {
  const mode = process.argv[2];
  const runUrl =
    process.env.GITHUB_SERVER_URL && process.env.GITHUB_REPOSITORY && process.env.GITHUB_RUN_ID
      ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
      : undefined;

  if (mode === 'server-alert') {
    const webhook = process.env.DISCORD_SERVER_ALERT_WEBHOOK;
    if (!webhook) {
      console.log('Skipping #server-alerts: DISCORD_SERVER_ALERT_WEBHOOK not configured.');
      return;
    }
    const status = process.env.JOB_STATUS || 'failure';
    const prodUrl = process.env.PROD_URL || 'https://mymbmart.com';
    let prevConclusion = null;
    try {
      if (process.env.GITHUB_TOKEN && process.env.GITHUB_API_URL && process.env.GITHUB_REPOSITORY) {
        const apiRes = await fetch(
          `${process.env.GITHUB_API_URL}/repos/${process.env.GITHUB_REPOSITORY}/actions/workflows/monitor.yml/runs?per_page=5&status=completed`,
          {
            headers: {
              Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
              Accept: 'application/vnd.github+json',
            },
            signal: AbortSignal.timeout(5000),
          }
        );
        if (apiRes.ok) {
          const data = await apiRes.json();
          const prev = (data.workflow_runs || []).find(
            (r) => String(r.id) !== String(process.env.GITHUB_RUN_ID)
          );
          prevConclusion = prev?.conclusion || null;
        }
      }
    } catch {}

    let payload = null;
    if (status !== 'success') {
      if (prevConclusion !== 'failure' || process.env.EVENT_NAME === 'workflow_dispatch') {
        payload = buildServerAlertPayload({
          type: 'CRITICAL',
          environment: 'production',
          component: 'API / Database / Redis Health Check',
          status: 'CRITICAL / UNREACHABLE',
          monitorUrl: prodUrl,
          runUrl,
        });
      } else {
        console.log('Suppressing duplicate failure alert (previous run also failed).');
      }
    } else if (prevConclusion === 'failure') {
      payload = buildServerAlertPayload({
        type: 'RECOVERED',
        environment: 'production',
        component: 'API / Database / Redis Health Check',
        status: 'HEALTHY',
        monitorUrl: prodUrl,
        runUrl,
      });
    } else {
      console.log('Production healthy and no prior outage to recover from; no alert needed.');
    }

    if (payload) await sendDiscordPayload(webhook, payload);
    return;
  }

  if (mode === 'deployment') {
    const webhook = process.env.DISCORD_DEPLOYMENT_WEBHOOK;
    if (!webhook) {
      console.log('Skipping #deployment-logs: DISCORD_DEPLOYMENT_WEBHOOK not configured.');
      return;
    }
    const jobStatus = process.env.STATUS || 'success';
    const deployOutcome = process.env.DEPLOY_OUTCOME;
    const smokeOutcome = process.env.SMOKE_OUTCOME;

    const outcome =
      jobStatus === 'success'
        ? 'SUCCESS'
        : deployOutcome === 'failure'
        ? 'ROLLBACK'
        : 'FAILURE';

    const payload = buildDeploymentPayload({
      outcome,
      environment: 'production',
      commitSha: process.env.GITHUB_SHA || 'local',
      imageTag: process.env.IMAGE_TAG || 'latest',
      deployStatus: jobStatus.toUpperCase(),
      rollbackStatus:
        outcome === 'ROLLBACK'
          ? 'Automatic rollback triggered'
          : smokeOutcome === 'failure'
          ? 'Post-deploy smoke check failed'
          : 'Not required',
      runUrl,
    });
    await sendDiscordPayload(webhook, payload);
    return;
  }

  if (mode === 'daily-health') {
    const webhook = process.env.DISCORD_HEALTH_REPORT_WEBHOOK;
    if (!webhook) {
      console.log('Skipping #daily-health-reports: DISCORD_HEALTH_REPORT_WEBHOOK not configured.');
      return;
    }
    const baseUrl = (process.env.PROD_URL || 'https://mymbmart.com').replace(/\/$/, '');
    let healthData = null;
    let healthHttpStatus = null;
    try {
      const res = await fetch(`${baseUrl}/api/health`, { signal: AbortSignal.timeout(8000) });
      healthHttpStatus = res.status;
      healthData = await res.json().catch(() => null);
    } catch {}

    const payload = buildDailyHealthReportPayload({
      environment: 'production',
      healthData,
      healthHttpStatus,
      backupJobStatus: process.env.JOB_STATUS || 'unknown',
      runUrl,
    });
    await sendDiscordPayload(webhook, payload);
    return;
  }

  console.error(`Unknown discord-notify mode: ${mode}`);
  process.exit(1);
}

const isCli =
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

if (isCli) {
  runCli().catch((err) => {
    console.warn('discord-notify non-fatal error:', err?.message || err);
  });
}
