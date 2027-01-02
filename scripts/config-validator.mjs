import dns from 'node:dns/promises';

const PLACEHOLDER_HOSTNAMES = new Set([
  'host',
  'hostname',
  'db_host',
  'db-host',
  'your-host',
  'your_host',
  'placeholder',
  'localhost',
  'example.com',
  'example.org',
  'example.net',
  'test.com',
  'changeme',
]);

const PLACEHOLDER_VALUES = new Set([
  'changeme',
  'your-secret',
  'your_secret',
  'placeholder',
  'replace-me',
  'replace_me',
  'xxx',
  'todo',
  'none',
]);

export function isPlaceholderHost(hostname) {
  if (!hostname || typeof hostname !== 'string') return true;
  const normalized = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!normalized) return true;
  if (PLACEHOLDER_HOSTNAMES.has(normalized)) return true;
  return (
    normalized.endsWith('.example.com') ||
    normalized.endsWith('.example.org') ||
    normalized.endsWith('.example.net') ||
    normalized.endsWith('.local') ||
    normalized.includes('placeholder') ||
    normalized.startsWith('<') ||
    normalized.endsWith('>')
  );
}

export function isPlaceholderSecret(value) {
  if (!value || typeof value !== 'string') return true;
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) return true;
  if (PLACEHOLDER_VALUES.has(trimmed)) return true;
  return (
    trimmed.includes('placeholder') ||
    trimmed.includes('changeme') ||
    (trimmed.startsWith('<') && trimmed.endsWith('>'))
  );
}

export async function validateDatabaseUrl(rawUrl, envVarName, options = {}) {
  const { allowLocalhost = false, checkDns = true, lookupFn = dns.lookup } = options;
  const diagnostics = {
    envVar: envVarName,
    exists: Boolean(rawUrl && String(rawUrl).trim()),
    urlParsed: false,
    schemeValid: false,
    hostnamePresent: false,
    portPresent: false,
    hostnameValid: false,
    dnsResolved: false,
    failureCategory: null,
    retryable: false,
  };

  if (!diagnostics.exists) {
    diagnostics.failureCategory = 'CONFIG_MISSING';
    return { ok: false, diagnostics, reason: `${envVarName} is missing or empty.` };
  }

  let parsed;
  try {
    parsed = new URL(rawUrl);
    diagnostics.urlParsed = true;
  } catch {
    diagnostics.failureCategory = 'CONFIG_INVALID_URL';
    return {
      ok: false,
      diagnostics,
      reason: `${envVarName} is not a valid URL (if the password contains '@', encode it as '%40').`,
    };
  }

  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) {
    diagnostics.failureCategory = 'CONFIG_INVALID_SCHEME';
    return {
      ok: false,
      diagnostics,
      reason: `${envVarName} must use postgres:// or postgresql://.`,
    };
  }
  diagnostics.schemeValid = true;

  // Reject unencoded '@' inside credentials (e.g. postgresql://user:p@ss@host:5432/db),
  // which WHATWG URL accepts but libpq/pg_dump/Prisma misparse.
  const authorityPart = rawUrl.slice(rawUrl.indexOf('://') + 3).split('/')[0];
  if ((authorityPart.match(/@/g) || []).length > 1) {
    diagnostics.urlParsed = false;
    diagnostics.failureCategory = 'CONFIG_INVALID_URL';
    return {
      ok: false,
      diagnostics,
      reason: `${envVarName} contains unencoded '@' in credentials; percent-encode '@' as '%40'.`,
    };
  }

  diagnostics.hostnamePresent = Boolean(parsed.hostname);
  const portNum = Number(parsed.port);
  diagnostics.portPresent = Boolean(parsed.port) && Number.isInteger(portNum) && portNum >= 1 && portNum <= 65535;

  if (!diagnostics.hostnamePresent) {
    diagnostics.failureCategory = 'CONFIG_MISSING_HOST';
    return { ok: false, diagnostics, reason: `${envVarName} is missing a hostname.` };
  }

  if (!diagnostics.portPresent) {
    diagnostics.failureCategory = 'CONFIG_MISSING_PORT';
    return { ok: false, diagnostics, reason: `${envVarName} is missing an explicit port (e.g. :5432).` };
  }

  const hostLower = parsed.hostname.trim().toLowerCase();
  const blockedAsPlaceholder = allowLocalhost && hostLower === 'localhost' ? false : isPlaceholderHost(hostLower);
  if (blockedAsPlaceholder) {
    diagnostics.failureCategory = 'CONFIG_PLACEHOLDER_HOST';
    return {
      ok: false,
      diagnostics,
      reason: `${envVarName} uses a rejected placeholder or local hostname.`,
    };
  }
  diagnostics.hostnameValid = true;

  if (checkDns) {
    try {
      await lookupFn(parsed.hostname);
      diagnostics.dnsResolved = true;
    } catch {
      diagnostics.failureCategory = 'TRANSIENT_DNS_FAILURE';
      diagnostics.retryable = true;
      return {
        ok: false,
        diagnostics,
        reason: `${envVarName} hostname failed DNS resolution.`,
      };
    }
  }

  return { ok: true, diagnostics, reason: null };
}

export function validateDiscordWebhookUrl(rawUrl, envVarName) {
  if (!rawUrl || !String(rawUrl).trim()) {
    return { ok: false, envVar: envVarName, reason: `${envVarName} is missing.` };
  }
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' || !/(discord\.com|discordapp\.com)$/i.test(parsed.hostname)) {
      return { ok: false, envVar: envVarName, reason: `${envVarName} must be an https://discord.com webhook URL.` };
    }
    return { ok: true, envVar: envVarName, reason: null };
  } catch {
    return { ok: false, envVar: envVarName, reason: `${envVarName} is not a valid URL.` };
  }
}

export async function validateEnvironmentProfile(profile, env = process.env, options = {}) {
  const errors = [];
  const warnings = [];

  const requireSecret = (name) => {
    const val = env[name];
    if (!val || isPlaceholderSecret(val)) {
      errors.push(`${name} is missing or uses a placeholder value.`);
      return false;
    }
    return true;
  };

  if (profile === 'local') {
    const dbRes = await validateDatabaseUrl(env.DATABASE_URL, 'DATABASE_URL', {
      allowLocalhost: true,
      checkDns: false,
      ...options,
    });
    if (!dbRes.ok) errors.push(dbRes.reason);
    if (!env.REDIS_URL) warnings.push('REDIS_URL not set (rate limiting/cache will use in-memory fallback).');
  } else if (profile === 'production') {
    const dbRes = await validateDatabaseUrl(env.DATABASE_URL, 'DATABASE_URL', {
      allowLocalhost: false,
      checkDns: options.checkDns ?? false,
      ...options,
    });
    if (!dbRes.ok) errors.push(dbRes.reason);
    requireSecret('OUTBOX_CRON_SECRET');
    if (!env.REDIS_URL) warnings.push('REDIS_URL not set in production.');
    if (!env.AWS_S3_BUCKET || !env.AWS_REGION || !env.AWS_ACCESS_KEY_ID || !env.AWS_SECRET_ACCESS_KEY) {
      warnings.push('AWS S3 app storage credentials/bucket incomplete (falling back to PostgreSQL StoredFile).');
    }
  } else if (profile === 'ci-backup') {
    const sourceVar = env.SOURCE_DATABASE_URL !== undefined ? 'SOURCE_DATABASE_URL' : 'PROD_DATABASE_URL';
    const sourceRes = await validateDatabaseUrl(env[sourceVar], sourceVar, {
      allowLocalhost: false,
      checkDns: options.checkDns ?? true,
      ...options,
    });
    if (!sourceRes.ok) errors.push(sourceRes.reason);

    const restoreRes = await validateDatabaseUrl(env.RESTORE_TEST_DATABASE_URL, 'RESTORE_TEST_DATABASE_URL', {
      allowLocalhost: true,
      checkDns: options.checkDns ?? true,
      ...options,
    });
    if (!restoreRes.ok) errors.push(restoreRes.reason);

    if (env.BACKUP_S3_BUCKET) {
      if (!env.BACKUP_AWS_REGION && !env.AWS_REGION) warnings.push('BACKUP_AWS_REGION not set; defaulting to ap-south-1.');
      requireSecret('BACKUP_AWS_ACCESS_KEY_ID');
      requireSecret('BACKUP_AWS_SECRET_ACCESS_KEY');
    } else {
      warnings.push('BACKUP_S3_BUCKET not set (off-site S3 upload skipped).');
    }
  } else if (profile === 'ci-outbox') {
    requireSecret('OUTBOX_CRON_SECRET');
    const hookRes = validateDiscordWebhookUrl(env.DISCORD_SERVER_ALERT_WEBHOOK, 'DISCORD_SERVER_ALERT_WEBHOOK');
    if (!hookRes.ok) warnings.push(hookRes.reason);
  } else if (profile === 'ci-monitor') {
    for (const hook of ['ALERT_WEBHOOK_URL', 'DISCORD_SERVER_ALERT_WEBHOOK', 'DISCORD_HEALTH_REPORT_WEBHOOK']) {
      if (env[hook]) {
        const res = validateDiscordWebhookUrl(env[hook], hook);
        if (!res.ok) errors.push(res.reason);
      } else {
        warnings.push(`${hook} not configured.`);
      }
    }
  } else {
    errors.push(`Unknown validation profile: ${profile}`);
  }

  return {
    ok: errors.length === 0,
    profile,
    errors,
    warnings,
  };
}
