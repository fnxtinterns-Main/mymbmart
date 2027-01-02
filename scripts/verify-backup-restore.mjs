import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { isPlaceholderHost, validateDatabaseUrl } from './config-validator.mjs';

export function isPlaceholderHostname(hostname) {
  return isPlaceholderHost(hostname);
}

export async function validateDatabaseUrlPreflight(rawUrl, envVarName, options = {}) {
  return validateDatabaseUrl(rawUrl, envVarName, {
    lookupFn: dns.lookup,
    ...options,
  });
}

/**
 * Verifies a PostgreSQL backup by dumping SOURCE_DATABASE_URL via pg_dump,
 * verifying archive integrity + SHA-256 checksum, restoring into RESTORE_TEST_DATABASE_URL
 * via psql, and comparing row counts across core tables.
 */
export function buildBackupFilePath(outDir = 'backups', now = new Date()) {
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  return path.join(outDir, `mbm-backup-${stamp}.sql.gz`);
}

export function parsePgMajorVersion(versionOutput) {
  const match = String(versionOutput || '').match(/\b(\d+)\.\d+/);
  return match ? match[1] : null;
}

export function verifyPgToolsAvailable(expectedMajor = '16', execFn = execFileSync) {
  try {
    const pgDumpOut = execFn('pg_dump', ['--version'], { encoding: 'utf8' });
    const psqlOut = execFn('psql', ['--version'], { encoding: 'utf8' });
    const dumpMajor = parsePgMajorVersion(pgDumpOut);
    const psqlMajor = parsePgMajorVersion(psqlOut);
    if (expectedMajor && (dumpMajor !== String(expectedMajor) || psqlMajor !== String(expectedMajor))) {
      return {
        ok: false,
        reason: `PostgreSQL version mismatch: expected ${expectedMajor}.x, got pg_dump=${dumpMajor || 'unknown'}, psql=${psqlMajor || 'unknown'}`,
      };
    }
    return { ok: true, dumpMajor, psqlMajor, reason: null };
  } catch {
    return {
      ok: false,
      reason: 'pg_dump and psql binaries are required on PATH to run backup & restore verification.',
    };
  }
}

export function classifyPgError(err) {
  const text = `${err?.message || ''}\n${err?.stderr?.toString?.() || ''}`.toLowerCase();
  if (text.includes('password authentication failed') || text.includes('no pg_hba.conf entry')) {
    return { category: 'AUTH_FAILURE', retryable: false };
  }
  if (text.includes('could not translate host name') || text.includes('name resolution')) {
    return { category: 'DNS_FAILURE', retryable: true };
  }
  if (text.includes('timeout expired') || text.includes('timed out')) {
    return { category: 'CONNECTION_TIMEOUT', retryable: true };
  }
  if (text.includes('ssl') && (text.includes('required') || text.includes('error') || text.includes('off'))) {
    return { category: 'SSL_ERROR', retryable: false };
  }
  if (text.includes('connection refused')) {
    return { category: 'CONNECTION_REFUSED', retryable: true };
  }
  return { category: 'PG_EXECUTION_ERROR', retryable: false };
}

export function verifyGzipAndChecksum(gzPath) {
  const gzBytes = fs.readFileSync(gzPath);
  if (!gzBytes || gzBytes.length === 0) {
    throw new Error('Backup archive is empty.');
  }
  const decompressed = zlib.gunzipSync(gzBytes);
  if (!decompressed || decompressed.length === 0) {
    throw new Error('Decompressed SQL backup is empty.');
  }
  const sha256 = crypto.createHash('sha256').update(gzBytes).digest('hex');
  return { sizeBytes: gzBytes.length, decompressedBytes: decompressed.length, sha256 };
}

function pgEnv() {
  return {
    ...process.env,
    PGCONNECT_TIMEOUT: process.env.PGCONNECT_TIMEOUT || '10',
  };
}

function probeDbConnectivity(dbUrl, label) {
  try {
    execFileSync('psql', [dbUrl, '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-c', 'SELECT 1;'], {
      stdio: 'pipe',
      env: pgEnv(),
      timeout: 15000,
    });
  } catch (err) {
    const { category, retryable } = classifyPgError(err);
    throw new Error(`${label} connectivity check failed (${category}, retryable=${retryable}).`);
  }
}

function queryRowCounts(dbUrl) {
  const sql = `
    SELECT json_build_object(
      'tableCount', (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'public'),
      'users', (SELECT COUNT(*) FROM "User"),
      'stores', (SELECT COUNT(*) FROM "Store"),
      'products', (SELECT COUNT(*) FROM "Product"),
      'orders', (SELECT COUNT(*) FROM "Order"),
      'ledgerTransactions', (SELECT COUNT(*) FROM "LedgerTransaction"),
      'outboxEvents', (SELECT COUNT(*) FROM "OutboxEvent")
    )::text;
  `;
  const raw = execFileSync('psql', [dbUrl, '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-c', sql], {
    encoding: 'utf8',
    env: pgEnv(),
  }).trim();
  return JSON.parse(raw);
}

export function isSameDatabaseTarget(urlA, urlB) {
  if (!urlA || !urlB) return false;
  if (urlA === urlB) return true;
  try {
    const a = new URL(urlA);
    const b = new URL(urlB);
    return (
      a.hostname.toLowerCase() === b.hostname.toLowerCase() &&
      (a.port || '5432') === (b.port || '5432') &&
      a.pathname.replace(/\/+$/, '') === b.pathname.replace(/\/+$/, '')
    );
  } catch {
    return false;
  }
}

async function main() {
  const hasSourceEnv = process.env.SOURCE_DATABASE_URL !== undefined;
  const sourceEnvName = hasSourceEnv ? 'SOURCE_DATABASE_URL' : 'DATABASE_URL';
  const sourceUrl = hasSourceEnv ? process.env.SOURCE_DATABASE_URL : process.env.DATABASE_URL;
  const restoreUrl = process.env.RESTORE_TEST_DATABASE_URL;

  if (!sourceUrl || !restoreUrl) {
    console.error('Both SOURCE_DATABASE_URL (or DATABASE_URL) and RESTORE_TEST_DATABASE_URL are required.');
    process.exit(1);
  }

  for (const [label, candidate] of [
    [sourceEnvName, sourceUrl],
    ['RESTORE_TEST_DATABASE_URL', restoreUrl],
  ]) {
    const preflight = await validateDatabaseUrlPreflight(candidate, label);
    const d = preflight.diagnostics;
    console.log(
      `Preflight [${d.envVar}]: urlParsed=${d.urlParsed}, hostnamePresent=${d.hostnamePresent}, portPresent=${d.portPresent}, hostnameValid=${d.hostnameValid}, dnsResolved=${d.dnsResolved}`
    );
    if (!preflight.ok) {
      console.error(
        `❌ Database preflight failed for ${d.envVar} (${d.failureCategory}, retryable=${d.retryable}): ${preflight.reason}`
      );
      process.exit(1);
    }
  }

  if (
    isSameDatabaseTarget(sourceUrl, restoreUrl) ||
    (process.env.PROD_DATABASE_URL && isSameDatabaseTarget(process.env.PROD_DATABASE_URL, restoreUrl))
  ) {
    console.error('Refusing to restore into the source database. RESTORE_TEST_DATABASE_URL must be separate.');
    process.exit(1);
  }

  const expectedPgMajor = process.env.EXPECTED_PG_MAJOR || '16';
  const pgCheck = verifyPgToolsAvailable(expectedPgMajor);
  if (!pgCheck.ok) {
    console.error(`❌ ${pgCheck.reason}`);
    process.exit(1);
  }

  console.log('0. Verifying database connectivity before pg_dump...');
  probeDbConnectivity(sourceUrl, sourceEnvName);
  probeDbConnectivity(restoreUrl, 'RESTORE_TEST_DATABASE_URL');

  const outDir = process.env.BACKUP_DIR || path.join(process.cwd(), 'backups');
  fs.mkdirSync(outDir, { recursive: true });
  const gzPath = buildBackupFilePath(outDir);
  const shaPath = `${gzPath}.sha256`;
  const rawSqlPath = gzPath.replace(/\.gz$/, '');

  try {
    console.log(`1. Dumping source database to ${gzPath}...`);
    const dumpSql = execFileSync(
      'pg_dump',
      ['--clean', '--if-exists', '--no-owner', '--no-privileges', sourceUrl],
      { maxBuffer: 128 * 1024 * 1024, env: pgEnv() }
    );
    if (!dumpSql || dumpSql.length === 0) {
      throw new Error('pg_dump produced an empty SQL dump.');
    }
    fs.writeFileSync(rawSqlPath, dumpSql);
    const compressed = zlib.gzipSync(dumpSql);
    if (!compressed || compressed.length === 0) {
      throw new Error('gzip compression produced an empty backup archive.');
    }
    fs.writeFileSync(gzPath, compressed);

    const integrity = verifyGzipAndChecksum(gzPath);
    fs.writeFileSync(shaPath, `${integrity.sha256}  ${path.basename(gzPath)}\n`, 'utf8');
    console.log(
      `   Archive verified: ${integrity.sizeBytes} bytes compressed (${integrity.decompressedBytes} bytes SQL), sha256=${integrity.sha256}`
    );

    console.log('2. Restoring backup into isolated test database...');
    execFileSync('psql', [restoreUrl, '-v', 'ON_ERROR_STOP=1', '-f', rawSqlPath], {
      stdio: 'inherit',
      env: pgEnv(),
    });

    console.log('3. Comparing source vs restored table row counts...');
    const sourceCounts = queryRowCounts(sourceUrl);
    const restoredCounts = queryRowCounts(restoreUrl);
    console.log('Source counts:', sourceCounts);
    console.log('Restored counts:', restoredCounts);

    if (!restoredCounts.tableCount || Number(restoredCounts.tableCount) < 1) {
      throw new Error('Restored database has zero public tables.');
    }

    for (const key of ['tableCount', 'users', 'stores', 'products', 'orders', 'ledgerTransactions', 'outboxEvents']) {
      if (sourceCounts[key] !== restoredCounts[key]) {
        throw new Error(`Row count mismatch after restore for ${key}: ${sourceCounts[key]} vs ${restoredCounts[key]}`);
      }
    }

    console.log('✅ Backup created, compressed, checksummed, restored into test DB, and verified successfully.');
  } finally {
    fs.rmSync(rawSqlPath, { force: true });
  }
}

const isCli =
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
if (isCli) {
  main().catch((err) => {
    console.error('❌ Backup/restore verification failed:', err.message);
    process.exit(1);
  });
}
