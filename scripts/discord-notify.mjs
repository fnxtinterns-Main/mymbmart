import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export const MBM_DISCORD_LOGO_URL =
  process.env.MBM_DISCORD_LOGO_URL || 'https://mymbmart.com/images/mymbm-discord-logo.jpg';

function mbmBranding() {
  return {
    author: {
      name: 'MegaBachatMart',
      url: 'https://mymbmart.com',
      icon_url: MBM_DISCORD_LOGO_URL,
    },
    thumbnail: {
      url: MBM_DISCORD_LOGO_URL,
    },
  };
}

export const DISCORD_COLORS = {
  CRITICAL: 0xef4444, // Red
  WARNING: 0xf59e0b,  // Orange
  HEALTHY: 0x10b981,  // Emerald Green
  INFO: 0x3b82f6,     // Blue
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

function extractHost(url) {
  if (!url || typeof url !== 'string') return 'Unavailable';
  try {
    return new URL(url).host || 'Unavailable';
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

  const triggeredBy =
    process.env.GITHUB_TRIGGERING_ACTOR ||
    process.env.GITHUB_ACTOR ||
    '';

  const runNumber = process.env.GITHUB_RUN_NUMBER || '';
  const workflowName = process.env.GITHUB_WORKFLOW || '';
  const runUrl =
    process.env.GITHUB_SERVER_URL && process.env.GITHUB_REPOSITORY && process.env.GITHUB_RUN_ID
      ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
      : undefined;

  return {
    fullSha: fullSha || 'Unavailable',
    shortSha: shortSha || (fullSha ? fullSha.slice(0, 7) : 'Unavailable'),
    message: message || 'Unavailable',
    author: author || 'Unavailable',
    triggeredBy: triggeredBy || 'Unavailable',
    commitTimestamp: commitTimestamp || 'Unavailable',
    branch: branch || 'Unavailable',
    workflowName: workflowName || 'Unavailable',
    runNumber: runNumber || 'Unavailable',
    runUrl,
  };
}

function formatCommitSummary(commit) {
  if (!commit) return 'Unavailable';
  const parts = [
    `Short SHA: \`${commit.shortSha || 'Unavailable'}\` | Branch: \`${commit.branch || 'Unavailable'}\``,
    `Full SHA: \`${commit.fullSha || 'Unavailable'}\``,
    `Message: ${commit.message || 'Unavailable'}`,
    `Committed: ${commit.commitTimestamp || 'Unavailable'}`,
    `Workflow: ${commit.workflowName || 'Unavailable'} (#${commit.runNumber || 'Unavailable'})`,
  ];
  return parts.join('\n');
}

/**
 * Channel 1 (#futurenxt_monitor via ALERT_WEBHOOK_URL): General monitoring & connection status.
 * @param {Record<string, any>} opts
 */
export function buildGeneralMonitorPayload({
  type = 'CONNECTED', // 'CONNECTED' | 'STARTED' | 'HEALTHY' | 'WARNING' | 'UNAVAILABLE' | 'RECOVERED'
  environment = 'production',
  component = 'Production Monitoring Service',
  monitorUrl = undefined,
  serverStatus = undefined,
  appStatus = undefined,
  dbStatus = 'Unavailable',
  lastHealthCheck = undefined,
  runUrl = undefined,
  commit = undefined,
  titleOverride = undefined,
  descriptionOverride = undefined,
  timestamp = new Date().toISOString(),
}) {
  const colorMap = {
    CONNECTED: DISCORD_COLORS.INFO,
    STARTED: DISCORD_COLORS.INFO,
    HEALTHY: DISCORD_COLORS.HEALTHY,
    RECOVERED: DISCORD_COLORS.HEALTHY,
    WARNING: DISCORD_COLORS.WARNING,
    UNAVAILABLE: DISCORD_COLORS.CRITICAL,
  };
  const titleMap = {
    CONNECTED: 'MEGABACHATMART MONITOR — CONNECTION VERIFIED',
    STARTED: 'MEGABACHATMART MONITOR — SERVICE STARTED',
    HEALTHY: 'MEGABACHATMART MONITOR — SYSTEM HEALTHY',
    RECOVERED: 'MEGABACHATMART MONITOR — SERVICE RECOVERED',
    WARNING: 'MEGABACHATMART MONITOR — DEGRADED / WARNING',
    UNAVAILABLE: 'MEGABACHATMART MONITOR — SERVICE UNAVAILABLE',
  };
  const descMap = {
    CONNECTED: 'General monitoring integration is connected and ready to report MegaBachatMart status.',
    STARTED: 'Automated platform monitoring run started.',
    HEALTHY: 'GREEN – MegaBachatMart system is operating normally.',
    RECOVERED: 'Monitoring detected full recovery of MegaBachatMart services.',
    WARNING: 'Monitoring detected degraded performance or non-critical service warnings.',
    UNAVAILABLE: 'Monitoring detected that MegaBachatMart is unreachable or failing critical checks.',
  };

  const resolvedRunUrl = runUrl || commit?.runUrl;

  return {
    username: 'MegaBachatMart Monitor',
    avatar_url: MBM_DISCORD_LOGO_URL,
    embeds: [
      {
        ...mbmBranding(),
        title: clampText(titleOverride || titleMap[type] || titleMap.CONNECTED, 256),
        description: clampText(descriptionOverride || descMap[type] || descMap.CONNECTED, 4096),
        color: colorMap[type] ?? DISCORD_COLORS.INFO,
        fields: [
          field('Application', 'MegaBachatMart', true),
          field('Environment', environment, true),
          field('Host', extractHost(monitorUrl), true),
          field('Monitoring Component', component, true),
          field('Server Status', serverStatus || (type === 'UNAVAILABLE' ? 'DOWN' : type === 'WARNING' ? 'DEGRADED' : 'UP'), true),
          field('Application Status', appStatus || type, true),
          field('Database Connectivity', dbStatus, true),
          field('Last Health Check', lastHealthCheck || timestamp, true),
          field('Commit Author', commit?.author || 'Unavailable', true),
          field('Triggered By', commit?.triggeredBy || 'Unavailable', true),
          ...(commit ? [field('Commit & Run Details', formatCommitSummary(commit), false)] : []),
          ...(resolvedRunUrl ? [field('GitHub Actions Run', sanitizeUrl(resolvedRunUrl), false)] : []),
        ],
        footer: {
          text: clampText(
            commit?.shortSha && commit.shortSha !== 'Unavailable'
              ? `MegaBachatMart Monitor • Commit ${commit.shortSha} (${commit.branch || 'main'})`
              : 'MegaBachatMart Monitor • General Telemetry',
            2048
          ),
        },
        timestamp,
      },
    ],
  };
}

/**
 * Channel 2 (#server_alerts via DISCORD_SERVER_ALERT_WEBHOOK): Server errors, warnings & recovery.
 * @param {Record<string, any>} opts
 */
export function buildServerAlertPayload({
  type, // 'CRITICAL' | 'WARNING' | 'RECOVERED' | 'HEALTHY'
  environment = 'production',
  component = 'Application / Health Monitor',
  status = undefined,
  dbStatus = 'Unavailable',
  redisStatus = 'Unavailable',
  errorType = undefined,
  errorDescription = undefined,
  httpStatus = undefined,
  monitorUrl = undefined,
  runUrl = undefined,
  commit = undefined,
  titleOverride = undefined,
  descriptionOverride = undefined,
  timestamp = new Date().toISOString(),
}) {
  const isCritical = type === 'CRITICAL';
  const isWarning = type === 'WARNING';
  const isRecovered = type === 'RECOVERED';
  const title =
    titleOverride ||
    (isCritical
      ? 'MEGABACHATMART SERVER MONITOR — CRITICAL'
      : isWarning
      ? 'MEGABACHATMART SERVER MONITOR — WARNING'
      : isRecovered
      ? 'MEGABACHATMART SERVER MONITOR — RECOVERED'
      : 'MEGABACHATMART SERVER MONITOR — OPERATIONAL');
  const description =
    descriptionOverride ||
    (isCritical
      ? 'Critical health or API availability failure detected on MegaBachatMart. Immediate investigation recommended.'
      : isWarning
      ? 'Non-critical server warning or elevated latency detected on MegaBachatMart.'
      : isRecovered
      ? 'Automated monitoring has detected successful recovery. All probed endpoints and services are responding normally.'
      : 'GREEN – All monitored server services are operational.');

  const color = isCritical
    ? DISCORD_COLORS.CRITICAL
    : isWarning
    ? DISCORD_COLORS.WARNING
    : DISCORD_COLORS.HEALTHY;

  const resolvedRunUrl = runUrl || commit?.runUrl;

  return {
    username: 'MegaBachatMart Server Monitor',
    avatar_url: MBM_DISCORD_LOGO_URL,
    embeds: [
      {
        ...mbmBranding(),
        title: clampText(title, 256),
        description: clampText(description, 4096),
        color,
        fields: [
          field('Application', 'MegaBachatMart', true),
          field('Environment', environment, true),
          field('Host', extractHost(monitorUrl), true),
          field('Severity', isCritical ? 'CRITICAL' : isWarning ? 'WARNING' : isRecovered ? 'INFO (RECOVERED)' : 'HEALTHY', true),
          field('Affected Component', component, true),
          field('Server / API Status', status || (isCritical ? 'DOWN / DEGRADED' : isWarning ? 'WARNING' : 'OPERATIONAL'), true),
          field('Database Status', dbStatus, true),
          field('Redis Status', redisStatus, true),
          field('Response Status', httpStatus != null ? `HTTP ${httpStatus}` : 'Unavailable', true),
          field('Endpoint / URL', sanitizeUrl(monitorUrl), true),
          field('Commit Author', commit?.author || 'Unavailable', true),
          field('Triggered By', commit?.triggeredBy || 'Unavailable', true),
          ...(errorType ? [field('Error Type', errorType, true)] : []),
          ...(errorDescription ? [field('Error Description', errorDescription, false)] : []),
          ...(commit ? [field('Commit & Run Details', formatCommitSummary(commit), false)] : []),
          ...(resolvedRunUrl ? [field('GitHub Actions Run', sanitizeUrl(resolvedRunUrl), false)] : []),
        ],
        footer: {
          text: clampText(
            commit?.shortSha && commit.shortSha !== 'Unavailable'
              ? `MegaBachatMart Server Monitor • Commit ${commit.shortSha} (${commit.branch || 'main'})`
              : 'MegaBachatMart Server Monitor • Automated Alerting',
            2048
          ),
        },
        timestamp,
      },
    ],
  };
}

/**
 * Channel 3 (#deployment_log via DISCORD_DEPLOYMENT_WEBHOOK): Deployment lifecycle.
 * @param {Record<string, any>} opts
 */
export function buildDeploymentPayload({
  outcome, // 'STARTED' | 'SUCCESS' | 'FAILURE' | 'ROLLBACK'
  environment = 'production',
  deployMode = 'production', // 'production' | 'ci_only'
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
  const normalized =
    outcome === 'STARTED'
      ? 'STARTED'
      : outcome === 'ROLLBACK'
      ? 'ROLLBACK'
      : outcome === 'FAILURE'
      ? 'FAILURE'
      : 'SUCCESS';
  const isCiOnly = deployMode === 'ci_only';
  const titleMap = {
    STARTED: isCiOnly ? 'MEGABACHATMART — CI / BUILD VERIFICATION STARTED' : 'MEGABACHATMART — DEPLOYMENT STARTED',
    SUCCESS: isCiOnly ? 'MEGABACHATMART — CI / BUILD VERIFICATION PASSED' : 'MEGABACHATMART — DEPLOYMENT SUCCESSFUL',
    FAILURE: isCiOnly ? 'MEGABACHATMART — CI / BUILD VERIFICATION FAILED' : 'MEGABACHATMART — DEPLOYMENT FAILED',
    ROLLBACK: 'MEGABACHATMART — AUTOMATIC ROLLBACK',
  };
  const descMap = {
    STARTED: isCiOnly
      ? 'CI/build verification stage started (production SSH deployment skipped).'
      : 'Production deployment pipeline has started for the verified container image.',
    SUCCESS: isCiOnly
      ? 'GREEN – CI/build verification passed. Production SSH deployment was skipped (SSH secrets not configured).'
      : 'GREEN – Deployment completed successfully. All deployment checks passed.',
    FAILURE: 'Production deployment or post-deploy verification failed.',
    ROLLBACK: 'Post-deploy /api/health verification failed. Automatic rollback guard reverted to the previous healthy image.',
  };
  const colorMap = {
    STARTED: DISCORD_COLORS.INFO,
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
    avatar_url: MBM_DISCORD_LOGO_URL,
    embeds: [
      {
        ...mbmBranding(),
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
            rollbackStatus || (normalized === 'ROLLBACK' ? 'Executed' : normalized === 'STARTED' ? 'Pending' : 'Not Required'),
            true
          ),
          field('Workflow', `${commit?.workflowName || 'Unavailable'} (#${commit?.runNumber || 'Unavailable'})`, true),
          field('Commit Author', commit?.author || 'Unavailable', true),
          field('Triggered By', commit?.triggeredBy || 'Unavailable', true),
          field('Commit Timestamp', commit?.commitTimestamp || 'Unavailable', true),
          field('Full Commit SHA', `\`${fullSha}\``, false),
          field('Commit Message', commit?.message || 'Unavailable', false),
          ...(resolvedRunUrl ? [field('GitHub Actions Run', sanitizeUrl(resolvedRunUrl), false)] : []),
        ],
        footer: {
          text: clampText(
            shortSha !== 'Unavailable'
              ? `MegaBachatMart Deployer • Commit ${shortSha}`
              : 'MegaBachatMart Deployer • CI/CD Pipeline',
            2048
          ),
        },
        timestamp,
      },
    ],
  };
}

export function formatStorageStatus(objectStorage) {
  if (!objectStorage) return 'Unavailable';
  if (objectStorage.externalObjectStorage === 'CONFIGURED') {
    return objectStorage.service ? `CONFIGURED (${objectStorage.service})` : 'CONFIGURED (S3/R2)';
  }
  if (objectStorage.service) {
    const countPart = objectStorage.storedFilesCount != null ? ` (${objectStorage.storedFilesCount} files)` : '';
    const extPart = objectStorage.externalObjectStorage ? ` • External: ${objectStorage.externalObjectStorage}` : '';
    return `${objectStorage.service}${countPart}${extPart}`;
  }
  return objectStorage.status || 'Unavailable';
}

export function selectValidWorkflowRun(runs, currentRunId = process.env.GITHUB_RUN_ID, excludeEvents = []) {
  if (!Array.isArray(runs)) return null;
  const excluded = new Set(excludeEvents);
  return (
    runs.find(
      (r) =>
        String(r.id) !== String(currentRunId) &&
        !excluded.has(r.event) &&
        r.conclusion !== 'startup_failure'
    ) || null
  );
}

/**
 * Channel 4 (#daily-health-reports via DISCORD_HEALTH_REPORT_WEBHOOK): Daily platform health & backup report.
 *
 * Classification rules (applied uniformly to embed title, color, and Overall Health):
 * - CRITICAL (Red): API unreachable, DB/Redis DOWN, or a verified scheduled/manual backup failure.
 * - WARNING (Orange): DEGRADED API, DB/Redis/external storage UNCONFIGURED, unavailable critical metrics,
 *   backup UNAVAILABLE, failed queue jobs > 0, or pending queue backlog with no active worker.
 * - HEALTHY (Green): All monitored checks UP/CONFIGURED, backup succeeded, and no failed/stalled queue jobs.
 *
 * @param {Record<string, any>} opts
 */
export function buildDailyHealthReportPayload({
  environment = 'production',
  healthData = null,
  healthHttpStatus = null,
  backupJobStatus = 'unavailable',
  restoreVerificationStatus = undefined,
  lastBackupAt = undefined,
  storageStatus = undefined,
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
  const objectStorage = checks?.objectStorage;

  const rawApiStatus = healthData?.status || (checks ? 'UNKNOWN' : 'UNREACHABLE');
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
  const pendingCount = queue?.pendingCount != null ? Number(queue.pendingCount) : null;
  const processingCount = queue?.processingCount != null ? Number(queue.processingCount) : null;
  const failedCount = queue?.failedCount != null ? Number(queue.failedCount) : null;
  const hasIdlePendingQueue = pendingCount !== null && pendingCount > 0 && processingCount === 0;
  const pendingJobs =
    pendingCount !== null ? (hasIdlePendingQueue ? `${pendingCount} (No Active Worker)` : String(pendingCount)) : 'Unavailable';
  const processingJobs = processingCount !== null ? String(processingCount) : 'Unavailable';
  const failedJobs = failedCount !== null ? String(failedCount) : 'Unavailable';

  const resolvedRestoreStatus =
    restoreVerificationStatus ||
    (backupJobStatus === 'success' ? 'VERIFIED' : backupJobStatus === 'failure' ? 'FAILED' : 'Unavailable');
  const resolvedLastBackupAt = lastBackupAt || 'Unavailable';
  const resolvedStorageStatus = storageStatus || formatStorageStatus(objectStorage);
  const resolvedRunUrl = runUrl || commit?.runUrl;

  const hasCritical =
    backupJobStatus === 'failure' ||
    !checks ||
    rawApiStatus === 'DOWN' ||
    rawApiStatus === 'UNREACHABLE' ||
    db?.status === 'DOWN' ||
    redis?.status === 'DOWN';

  const hasWarning =
    !hasCritical &&
    (rawApiStatus === 'DEGRADED' ||
      !db?.status ||
      db.status === 'UNCONFIGURED' ||
      !redis?.status ||
      redis.status === 'UNCONFIGURED' ||
      objectStorage?.externalObjectStorage === 'UNCONFIGURED' ||
      resolvedStorageStatus === 'Unavailable' ||
      (failedCount !== null && failedCount > 0) ||
      hasIdlePendingQueue ||
      backupJobStatus !== 'success');

  const color = hasCritical
    ? DISCORD_COLORS.CRITICAL
    : hasWarning
    ? DISCORD_COLORS.WARNING
    : DISCORD_COLORS.HEALTHY;

  const summaryStatus = hasCritical ? 'CRITICAL' : hasWarning ? 'WARNING' : 'HEALTHY';
  const overallHealth = summaryStatus;
  const apiAvailability = healthHttpStatus != null ? `HTTP ${healthHttpStatus}` : 'UNAVAILABLE';
  const defaultDesc =
    summaryStatus === 'HEALTHY'
      ? `GREEN – MegaBachatMart is healthy. All monitored services are operating normally (${apiAvailability}).`
      : summaryStatus === 'WARNING'
      ? `WARNING – Platform API is ${rawApiStatus} (${apiAvailability}), with non-critical warnings or unverified items.`
      : `CRITICAL – Critical platform, database, Redis, or backup failure detected (${apiAvailability}).`;

  return {
    username: 'MegaBachatMart Health Monitor',
    avatar_url: MBM_DISCORD_LOGO_URL,
    embeds: [
      {
        ...mbmBranding(),
        title: clampText(
          titleOverride || `MEGABACHATMART — DAILY HEALTH & BACKUP REPORT (${summaryStatus})`,
          256
        ),
        description: clampText(descriptionOverride || defaultDesc, 4096),
        color,
        fields: [
          field('Application', 'MegaBachatMart', true),
          field('Environment', environment, true),
          field('Overall Health', overallHealth, true),
          field('API Availability', apiAvailability, true),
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
          field('Storage Status', resolvedStorageStatus, true),
          field('Last Backup', resolvedLastBackupAt, true),
          field('Commit Author', commit?.author || 'Unavailable', true),
          field('Triggered By', commit?.triggeredBy || 'Unavailable', true),
          ...(commit ? [field('Commit & Run Details', formatCommitSummary(commit), false)] : []),
          ...(resolvedRunUrl ? [field('GitHub Actions Run', sanitizeUrl(resolvedRunUrl), false)] : []),
        ],
        footer: {
          text: clampText(
            commit?.shortSha && commit.shortSha !== 'Unavailable'
              ? `MegaBachatMart Health Monitor • Commit ${commit.shortSha}`
              : 'MegaBachatMart Health Monitor • Daily Report',
            2048
          ),
        },
        timestamp,
      },
    ],
  };
}

function classifyHttpError(status) {
  if (status === 400) return 'bad_payload_400';
  if (status === 401) return 'unauthorized_401';
  if (status === 403) return 'forbidden_403';
  if (status === 404) return 'webhook_not_found_404';
  if (status === 429) return 'rate_limited_429';
  if (status >= 500) return `discord_server_${status}`;
  return `http_${status}`;
}

export async function sendDiscordPayload(webhookUrl, payload, opts = {}) {
  if (!webhookUrl) {
    console.log('Discord webhook not configured; skipping notification.');
    return {
      sent: false,
      status: null,
      reason: 'missing_webhook',
      errorCategory: 'missing_webhook',
      error: 'Webhook secret not configured',
    };
  }

  const maxRetries = opts.maxRetries ?? 2;
  const baseDelayMs = opts.retryDelayMs ?? 600;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(8000),
      });

      if (res.ok) {
        return {
          sent: true,
          status: res.status,
          reason: 'ok',
          errorCategory: null,
          error: null,
        };
      }

      const errorCategory = classifyHttpError(res.status);
      const bodyText = await res.text().catch(() => '');
      const retryable = res.status === 429 || res.status >= 500;

      if (retryable && attempt < maxRetries) {
        let waitMs = baseDelayMs * (attempt + 1);
        if (res.status === 429) {
          const retryHeader = Number(res.headers.get('retry-after'));
          if (Number.isFinite(retryHeader) && retryHeader > 0) {
            waitMs = Math.min(retryHeader * 1000, 5000);
          }
        }
        await new Promise((r) => setTimeout(r, waitMs));
        continue;
      }

      const detail = bodyText ? `: ${bodyText.slice(0, 120)}` : '';
      console.warn(`Discord webhook returned HTTP ${res.status} (${errorCategory})${detail}`);
      if (process.env.GITHUB_STEP_SUMMARY) {
        try {
          fs.appendFileSync(
            process.env.GITHUB_STEP_SUMMARY,
            `\n> **Discord Notification Warning:** Delivery failed with HTTP ${res.status} (\`${errorCategory}\`).\n`
          );
        } catch {}
      }
      return {
        sent: false,
        status: res.status,
        reason: errorCategory,
        errorCategory,
        error: `HTTP ${res.status}`,
      };
    } catch (err) {
      const msg = err?.message || 'network_error';
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, baseDelayMs * (attempt + 1)));
        continue;
      }
      console.warn(`Discord notification skipped: ${msg}`);
      if (process.env.GITHUB_STEP_SUMMARY) {
        try {
          fs.appendFileSync(
            process.env.GITHUB_STEP_SUMMARY,
            `\n> **Discord Notification Warning:** Network error (\`${msg}\`).\n`
          );
        } catch {}
      }
      return {
        sent: false,
        status: null,
        reason: 'network_error',
        errorCategory: 'network_error',
        error: msg,
      };
    }
  }

  return {
    sent: false,
    status: null,
    reason: 'network_error',
    errorCategory: 'network_error',
    error: 'Exhausted retries',
  };
}

async function fetchLatestWorkflowRun(workflowFile, opts = {}) {
  try {
    if (process.env.GITHUB_TOKEN && process.env.GITHUB_API_URL && process.env.GITHUB_REPOSITORY) {
      const apiRes = await fetch(
        `${process.env.GITHUB_API_URL}/repos/${process.env.GITHUB_REPOSITORY}/actions/workflows/${workflowFile}/runs?per_page=10&status=completed`,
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
        return selectValidWorkflowRun(
          data.workflow_runs || [],
          process.env.GITHUB_RUN_ID,
          opts.excludeEvents || []
        );
      }
    }
  } catch {}
  return null;
}

async function fetchPreviousMonitorConclusion(workflowFile = process.env.ALERT_WORKFLOW_FILE || 'monitor.yml') {
  const prev = await fetchLatestWorkflowRun(workflowFile);
  return prev?.conclusion || null;
}

export function resolveHealthBaseUrl(url) {
  if (!url || typeof url !== 'string') return 'https://mymbmart.com';
  try {
    return new URL(url).origin;
  } catch {
    return url.replace(/\/$/, '');
  }
}

async function probeHealthEndpoint(baseUrl) {
  let healthData = null;
  let healthHttpStatus = null;
  const origin = resolveHealthBaseUrl(baseUrl);
  try {
    const res = await fetch(`${origin}/api/health`, {
      signal: AbortSignal.timeout(8000),
    });
    healthHttpStatus = res.status;
    healthData = await res.json().catch(() => null);
  } catch {}
  return { healthData, healthHttpStatus };
}

async function runCli() {
  const mode = process.argv[2];
  const commit = getGitCommitInfo();
  const runUrl = commit.runUrl;

  if (mode === 'general-monitor') {
    const webhook = process.env.ALERT_WEBHOOK_URL;
    if (!webhook) {
      console.log('Skipping #futurenxt_monitor: ALERT_WEBHOOK_URL not configured.');
      return;
    }
    const status = process.env.JOB_STATUS || 'success';
    const prodUrl = process.env.PROD_URL || 'https://mymbmart.com';
    const prevConclusion = await fetchPreviousMonitorConclusion();
    const { healthData, healthHttpStatus } = await probeHealthEndpoint(prodUrl);
    const dbCheck = healthData?.checks?.database;
    const dbStatus = dbCheck?.status
      ? `${dbCheck.status}${dbCheck.latencyMs != null ? ` (${dbCheck.latencyMs}ms)` : ''}`
      : 'Unavailable';

    let monitorType = null;
    if (status !== 'success') {
      if (prevConclusion !== 'failure' || process.env.EVENT_NAME === 'workflow_dispatch' || process.env.EVENT_NAME === 'push') {
        monitorType = 'UNAVAILABLE';
      } else {
        console.log('Suppressing duplicate #futurenxt_monitor outage alert (previous run also failed).');
      }
    } else if (prevConclusion === 'failure') {
      monitorType = 'RECOVERED';
    } else if (process.env.EVENT_NAME === 'workflow_dispatch' || process.env.EVENT_NAME === 'push') {
      monitorType = healthData?.status === 'DEGRADED' ? 'WARNING' : 'HEALTHY';
    } else {
      console.log('Monitoring healthy and no transition; skipping #futurenxt_monitor routine ping.');
    }

    if (monitorType) {
      const payload = buildGeneralMonitorPayload({
        type: monitorType,
        environment: 'production',
        component: 'Production Monitoring & API Smoke Check',
        monitorUrl: prodUrl,
        serverStatus: status === 'success' ? 'UP' : 'DOWN',
        appStatus: healthData?.status || (healthHttpStatus ? `HTTP ${healthHttpStatus}` : status.toUpperCase()),
        dbStatus,
        lastHealthCheck: new Date().toISOString(),
        runUrl,
        commit,
      });
      await sendDiscordPayload(webhook, payload);
    }
    return;
  }

  if (mode === 'server-alert') {
    const webhook = process.env.DISCORD_SERVER_ALERT_WEBHOOK;
    if (!webhook) {
      console.log('Skipping #server_alerts: DISCORD_SERVER_ALERT_WEBHOOK not configured.');
      return;
    }
    const status = process.env.JOB_STATUS || 'failure';
    const prodUrl = process.env.PROD_URL || 'https://mymbmart.com';
    const monitorUrl = process.env.MONITOR_URL || prodUrl;
    const componentName = process.env.ALERT_COMPONENT || 'API / Database / Redis Health Check';
    const prevConclusion = await fetchPreviousMonitorConclusion();
    const { healthData, healthHttpStatus } = await probeHealthEndpoint(prodUrl);
    const dbCheck = healthData?.checks?.database;
    const redisCheck = healthData?.checks?.redis;
    const dbStatus = dbCheck?.status
      ? `${dbCheck.status}${dbCheck.latencyMs != null ? ` (${dbCheck.latencyMs}ms)` : ''}`
      : 'Unavailable';
    const redisStatus = redisCheck?.status
      ? `${redisCheck.status}${redisCheck.latencyMs != null ? ` (${redisCheck.latencyMs}ms)` : ''}`
      : 'Unavailable';

    let payload = null;
    if (status !== 'success' || dbCheck?.status === 'DOWN' || redisCheck?.status === 'DOWN') {
      if (prevConclusion !== 'failure' || process.env.EVENT_NAME === 'workflow_dispatch' || process.env.EVENT_NAME === 'push') {
        const infraHealthy = healthHttpStatus === 200 && dbCheck?.status === 'UP' && redisCheck?.status === 'UP';
        payload = buildServerAlertPayload({
          type: 'CRITICAL',
          environment: 'production',
          component: componentName,
          status: infraHealthy ? 'COMPONENT FAILURE (DB/REDIS UP)' : 'CRITICAL / UNREACHABLE',
          dbStatus,
          redisStatus,
          httpStatus: healthHttpStatus,
          errorType: infraHealthy ? 'ComponentEndpointFailure' : 'HealthCheckFailure',
          errorDescription: infraHealthy
            ? `Workflow "${componentName}" failed (${status}), while /api/health reports PostgreSQL and Redis are UP. Check ${monitorUrl}.`
            : `Monitoring job finished with status "${status}". Check ${monitorUrl}.`,
          monitorUrl,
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
        component: componentName,
        status: 'OPERATIONAL (RECOVERED)',
        dbStatus,
        redisStatus,
        httpStatus: healthHttpStatus ?? 200,
        monitorUrl,
        runUrl,
        commit,
      });
    } else if (process.env.EVENT_NAME === 'workflow_dispatch' || process.env.EVENT_NAME === 'push') {
      payload = buildServerAlertPayload({
        type: healthData?.status === 'DEGRADED' ? 'WARNING' : 'HEALTHY',
        environment: 'production',
        component: 'API / Database / Redis Health Check',
        status: healthData?.status === 'DEGRADED' ? 'DEGRADED' : 'OPERATIONAL',
        dbStatus,
        redisStatus,
        httpStatus: healthHttpStatus,
        monitorUrl,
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
      console.log('Skipping #deployment_log: DISCORD_DEPLOYMENT_WEBHOOK not configured.');
      return;
    }
    const jobStatus = process.env.STATUS || 'success';
    const deployOutcome = process.env.DEPLOY_OUTCOME;
    const deployMode = process.env.DEPLOY_MODE === 'ci_only' ? 'ci_only' : 'production';
    const smokeOutcome = process.env.SMOKE_OUTCOME;

    const outcome =
      jobStatus === 'started'
        ? 'STARTED'
        : jobStatus === 'success'
        ? 'SUCCESS'
        : deployOutcome === 'failure'
        ? 'ROLLBACK'
        : 'FAILURE';

    const payload = buildDeploymentPayload({
      outcome,
      environment: 'production',
      deployMode,
      commitSha: commit.fullSha,
      imageTag: process.env.IMAGE_TAG || 'latest',
      deployStatus: jobStatus.toUpperCase(),
      rollbackStatus:
        outcome === 'ROLLBACK'
          ? 'Automatic rollback triggered'
          : outcome === 'STARTED'
          ? 'Pending'
          : smokeOutcome === 'failure'
          ? 'Post-deploy smoke check failed'
          : 'Not required',
      runUrl,
      commit,
    });
    await sendDiscordPayload(webhook, payload);
    return;
  }

  if (mode === 'hourly-health') {
    const webhook = process.env.DISCORD_HEALTH_REPORT_WEBHOOK;
    if (!webhook) {
      console.log('Skipping #daily-health-reports: DISCORD_HEALTH_REPORT_WEBHOOK not configured.');
      return;
    }
    const baseUrl = (process.env.PROD_URL || 'https://mymbmart.com').replace(/\/$/, '');
    const { healthData, healthHttpStatus } = await probeHealthEndpoint(baseUrl);
    const latestBackupRun = await fetchLatestWorkflowRun('backup-and-restore-test.yml', {
      excludeEvents: ['push'],
    });

    const backupJobStatus =
      latestBackupRun?.conclusion === 'success'
        ? 'success'
        : latestBackupRun?.conclusion === 'failure'
        ? 'failure'
        : 'unavailable';
    const restoreVerificationStatus =
      backupJobStatus === 'success' ? 'VERIFIED' : backupJobStatus === 'failure' ? 'FAILED' : 'Unavailable';
    const lastBackupAt =
      backupJobStatus === 'success' && latestBackupRun?.updated_at
        ? latestBackupRun.updated_at
        : 'Unavailable';

    const payload = buildDailyHealthReportPayload({
      environment: 'production',
      healthData,
      healthHttpStatus,
      backupJobStatus,
      restoreVerificationStatus,
      lastBackupAt,
      storageStatus: formatStorageStatus(healthData?.checks?.objectStorage),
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
    const { healthData, healthHttpStatus } = await probeHealthEndpoint(baseUrl);

    const backupJobStatus = process.env.JOB_STATUS || 'unknown';
    const payload = buildDailyHealthReportPayload({
      environment: 'production',
      healthData,
      healthHttpStatus,
      backupJobStatus,
      restoreVerificationStatus:
        backupJobStatus === 'success' ? 'VERIFIED' : backupJobStatus === 'failure' ? 'FAILED' : 'Unavailable',
      lastBackupAt: backupJobStatus === 'success' ? new Date().toISOString() : 'Unavailable',
      storageStatus: process.env.STORAGE_STATUS || 'Unavailable',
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
