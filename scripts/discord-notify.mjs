import path from 'node:path';
import { execFileSync } from 'node:child_process';

export const DISCORD_COLORS = {
  CRITICAL: 0xef4444, // Red
  WARNING: 0xf59e0b,  // Orange
  HEALTHY: 0x10b981,  // Emerald Green
};

function clampText(val, maxLen) {
  const str = String(val ?? 'Unavailable').trim() || 'Unavailable';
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
  if (!url || typeof url !== 'string') return 'Unavailable';
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return 'Unavailable';
  }
}

/**
 * Reads actual Git commit and GitHub Actions run metadata without inventing values.
 */
export function getGitCommitInfo() {
  let fullSha = process.env.GITHUB_SHA || '';
  let shortSha = fullSha ? fullSha.slice(0, 7) : '';
  let message = '';
  let author = '';
  let commitTimestamp = '';

  try {
    const raw = execFileSync('git', ['log', '-1', '--format=%H%n%h%n%s%n%an%n%cI'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 3000,
    }).trim();
    const lines = raw.split(/\r?\n/);
    if (lines[0] && !fullSha) fullSha = lines[0].trim();
    if (lines[1] && !shortSha) shortSha = lines[1].trim();
    if (lines[0] && fullSha === lines[0].trim() && lines[1]) shortSha = lines[1].trim();
    if (lines[2]) message = lines[2].trim();
    if (lines[3]) author = lines[3].trim();
    if (lines[4]) commitTimestamp = lines[4].trim();
  } catch {
    // Git metadata unavailable outside a git checkout
  }

  const branch = process.env.GITHUB_REF_NAME || (() => {
    try {
      return execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 2000,
      }).trim();
    } catch {
      return '';
    }
  })();

  const runNumber = process.env.GITHUB_RUN_NUMBER || '';
  const runUrl =
    process.env.GITHUB_SERVER_URL && process.env.GITHUB_REPOSITORY && process.env.GITHUB_RUN_ID
      ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
      : undefined;

  return {
    fullSha: fullSha || 'Unavailable',
    shortSha: shortSha || (fullSha ? fullSha.slice(0, 7) : 'Unavailable'),
    message: message || 'Unavailable',
    author: author || 'Unavailable',
    commitTimestamp: commitTimestamp || 'Unavailable',
    branch: branch || 'Unavailable',
    runNumber: runNumber || 'Unavailable',
    runUrl,
  };
}

function formatCommitSummary(commit) {
  if (!commit) return 'Unavailable';
  const parts = [
    `ID: \`${commit.shortSha || 'Unavailable'}\` (${commit.fullSha || 'Unavailable'})`,
    `Branch: \`${commit.branch || 'Unavailable'}\``,
    `Author: ${commit.author || 'Unavailable'}`,
    `Message: ${commit.message || 'Unavailable'}`,
    `Committed: ${commit.commitTimestamp || 'Unavailable'}`,
    `Workflow Run: #${commit.runNumber || 'Unavailable'}`,
  ];
  return parts.join('\n');
}

/** @param {Record<string, any>} opts */
export function buildServerAlertPayload({
  type, // 'CRITICAL' | 'RECOVERED'
  environment = 'production',
  component = 'Application / Health Monitor',
  status = undefined,
  errorDescription = undefined,
  monitorUrl = undefined,
  runUrl = undefined,
  commit = undefined,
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

  const resolvedRunUrl = runUrl || commit?.runUrl;

  return {
    username: 'MegaBachatMart Monitor',
    embeds: [
      {
        title: clampText(title, 256),
        description: clampText(description, 4096),
        color: isCritical ? DISCORD_COLORS.CRITICAL : DISCORD_COLORS.HEALTHY,
        fields: [
          field('Application', 'MegaBachatMart', true),
          field('Environment', environment, true),
          field('Severity', isCritical ? 'CRITICAL' : 'INFO (RECOVERED)', true),
          field('Affected Component', component, true),
          field('Status', status || (isCritical ? 'DOWN / DEGRADED' : 'HEALTHY'), true),
          field('Monitoring URL', sanitizeUrl(monitorUrl), true),
          ...(errorDescription ? [field('Error Description', errorDescription, false)] : []),
          ...(commit ? [field('Commit & Branch', formatCommitSummary(commit), false)] : []),
          ...(resolvedRunUrl ? [field('GitHub Actions Run', sanitizeUrl(resolvedRunUrl), false)] : []),
        ],
        footer: {
          text: clampText(
            commit?.shortSha && commit.shortSha !== 'Unavailable'
              ? `MegaBachatMart Monitor • Commit ${commit.shortSha} (${commit.branch || 'unknown'})`
              : 'MegaBachatMart Production Monitor • Automated Alerting',
            2048
          ),
        },
        timestamp,
      },
    ],
  };
}

/** @param {Record<string, any>} opts */
export function buildDeploymentPayload({
  outcome, // 'SUCCESS' | 'FAILURE' | 'ROLLBACK'
  environment = 'production',
  commitSha = undefined,
  imageTag = 'latest',
  deployStatus = undefined,
  rollbackStatus = undefined,
  runUrl = undefined,
  commit = undefined,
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

  const fullSha = commit?.fullSha && commit.fullSha !== 'Unavailable' ? commit.fullSha : commitSha || 'Unavailable';
  const shortSha =
    commit?.shortSha && commit.shortSha !== 'Unavailable'
      ? commit.shortSha
      : fullSha !== 'Unavailable'
      ? String(fullSha).slice(0, 7)
      : 'Unavailable';
  const resolvedRunUrl = runUrl || commit?.runUrl;

  return {
    username: 'MegaBachatMart Deployer',
    embeds: [
      {
        title: clampText(titleOverride || titleMap[normalized], 256),
        description: clampText(descriptionOverride || descMap[normalized], 4096),
        color: colorMap[normalized],
        fields: [
          field('Application', 'MegaBachatMart', true),
          field('Environment', environment, true),
          field('Short Commit SHA', `\`${shortSha}\``, true),
          field('Branch', `\`${commit?.branch || 'Unavailable'}\``, true),
          field('Image Tag', imageTag || 'latest', true),
          field('Deployment Status', deployStatus || normalized, true),
          field(
            'Rollback Status',
            rollbackStatus || (normalized === 'ROLLBACK' ? 'Executed' : 'Not Required'),
            true
          ),
          field('Workflow Run #', `#${commit?.runNumber || 'Unavailable'}`, true),
          field('Commit Author', commit?.author || 'Unavailable', true),
          field('Full Commit SHA', `\`${fullSha}\``, false),
          field('Commit Message', commit?.message || 'Unavailable', false),
          field('Commit Timestamp', commit?.commitTimestamp || 'Unavailable', true),
          ...(resolvedRunUrl ? [field('GitHub Actions Run', sanitizeUrl(resolvedRunUrl), false)] : []),
        ],
        footer: {
          text: clampText(
            shortSha !== 'Unavailable'
              ? `MegaBachatMart CI/CD Pipeline • Commit ${shortSha}`
              : 'MegaBachatMart CI/CD Pipeline',
            2048
          ),
        },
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
  restoreVerificationStatus = undefined,
  lastBackupAt = undefined,
  runUrl = undefined,
  commit = undefined,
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
  const routingStatus = routing?.status
    ? routing.status
    : routing?.registeredShops != null
    ? 'UP'
    : 'Unavailable';

  const storeCount = routing?.registeredShops != null ? String(routing.registeredShops) : 'Unavailable';
  const productCount = stock?.productCount != null ? String(stock.productCount) : 'Unavailable';
  const inventoryInfo = stock?.inventoryRows != null ? `${stock.inventoryRows} rows` : 'Unavailable';
  const pendingJobs = queue?.pendingCount != null ? String(queue.pendingCount) : 'Unavailable';
  const processingJobs = queue?.processingCount != null ? String(queue.processingCount) : 'Unavailable';
  const failedJobs = queue?.failedCount != null ? String(queue.failedCount) : 'Unavailable';

  const resolvedRestoreStatus =
    restoreVerificationStatus ||
    (backupJobStatus === 'success' ? 'VERIFIED' : backupJobStatus === 'failure' ? 'FAILED' : 'Unavailable');
  const resolvedLastBackupAt = lastBackupAt || 'Unavailable';
  const resolvedRunUrl = runUrl || commit?.runUrl;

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
        title: clampText(
          titleOverride || `MEGABACHATMART — DAILY HEALTH & BACKUP REPORT (${summaryStatus})`,
          256
        ),
        description: clampText(
          descriptionOverride ||
            `Automated daily platform telemetry, database/Redis diagnostics, and backup restoration summary${
              healthHttpStatus ? ` (HTTP ${healthHttpStatus})` : ''
            }.`,
          4096
        ),
        color,
        fields: [
          field('Application', 'MegaBachatMart', true),
          field('Environment', environment, true),
          field('Overall Health', overallHealth, true),
          field('PostgreSQL', dbStatus, true),
          field('Redis Cache', redisStatus, true),
          field('Routing Engine', routingStatus, true),
          field('Registered Stores', storeCount, true),
          field('Product Count', productCount, true),
          field('Inventory Records', inventoryInfo, true),
          field('Jobs Pending', pendingJobs, true),
          field('Jobs Processing', processingJobs, true),
          field('Jobs Failed', failedJobs, true),
          field('Backup Status', String(backupJobStatus).toUpperCase(), true),
          field('Restore Verification', resolvedRestoreStatus, true),
          field('Last Backup', resolvedLastBackupAt, true),
          ...(commit ? [field('Commit & Branch', formatCommitSummary(commit), false)] : []),
          ...(resolvedRunUrl ? [field('Verification Run', sanitizeUrl(resolvedRunUrl), false)] : []),
        ],
        footer: {
          text: clampText(
            commit?.shortSha && commit.shortSha !== 'Unavailable'
              ? `MegaBachatMart Daily Health & Backup Monitor • Commit ${commit.shortSha}`
              : 'MegaBachatMart Daily Health & Backup Monitor',
            2048
          ),
        },
        timestamp,
      },
    ],
  };
}

export async function sendDiscordPayload(webhookUrl, payload) {
  if (!webhookUrl) {
    console.log('Discord webhook not configured; skipping notification.');
    return { sent: false, status: null, reason: 'missing_webhook', error: 'Webhook secret not configured' };
  }
  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      const bodyText = await res.text().catch(() => '');
      const detail = bodyText ? `: ${bodyText.slice(0, 120)}` : '';
      console.warn(`Discord webhook returned HTTP ${res.status}${detail}`);
      return { sent: false, status: res.status, reason: `http_${res.status}`, error: `HTTP ${res.status}` };
    }
    return { sent: true, status: res.status, reason: 'ok', error: null };
  } catch (err) {
    const msg = err?.message || 'network_error';
    console.warn(`Discord notification skipped: ${msg}`);
    return { sent: false, status: null, reason: 'network_error', error: msg };
  }
}

async function runCli() {
  const mode = process.argv[2];
  const commit = getGitCommitInfo();
  const runUrl = commit.runUrl;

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
          errorDescription: `Production monitoring job finished with status "${status}". Check ${prodUrl}/api/health.`,
          monitorUrl: prodUrl,
          runUrl,
          commit,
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
        commit,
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
      commitSha: commit.fullSha,
      imageTag: process.env.IMAGE_TAG || 'latest',
      deployStatus: jobStatus.toUpperCase(),
      rollbackStatus:
        outcome === 'ROLLBACK'
          ? 'Automatic rollback triggered'
          : smokeOutcome === 'failure'
          ? 'Post-deploy smoke check failed'
          : 'Not required',
      runUrl,
      commit,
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

    const backupJobStatus = process.env.JOB_STATUS || 'unknown';
    const payload = buildDailyHealthReportPayload({
      environment: 'production',
      healthData,
      healthHttpStatus,
      backupJobStatus,
      restoreVerificationStatus:
        backupJobStatus === 'success' ? 'VERIFIED' : backupJobStatus === 'failure' ? 'FAILED' : 'Unavailable',
      lastBackupAt: backupJobStatus === 'success' ? new Date().toISOString() : 'Unavailable',
      runUrl,
      commit,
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
