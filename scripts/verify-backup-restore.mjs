import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

/**
 * Verifies a PostgreSQL backup by dumping SOURCE_DATABASE_URL via pg_dump,
 * restoring into RESTORE_TEST_DATABASE_URL via psql, and comparing row counts
 * across core tables (User, Store, Product, Order).
 */
export function buildBackupFilePath(outDir = 'backups', now = new Date()) {
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  return path.join(outDir, `mbm-backup-${stamp}.sql.gz`);
}

export function verifyPgToolsAvailable() {
  try {
    execFileSync('pg_dump', ['--version'], { stdio: 'ignore' });
    execFileSync('psql', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function queryRowCounts(dbUrl) {
  const sql = `
    SELECT json_build_object(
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
  const sourceUrl = process.env.SOURCE_DATABASE_URL || process.env.DATABASE_URL;
  const restoreUrl = process.env.RESTORE_TEST_DATABASE_URL;

  if (!sourceUrl || !restoreUrl) {
    console.error('Both SOURCE_DATABASE_URL (or DATABASE_URL) and RESTORE_TEST_DATABASE_URL are required.');
    process.exit(1);
  }

  if (
    isSameDatabaseTarget(sourceUrl, restoreUrl) ||
    (process.env.PROD_DATABASE_URL && isSameDatabaseTarget(process.env.PROD_DATABASE_URL, restoreUrl))
  ) {
    console.error('Refusing to restore into the source database. RESTORE_TEST_DATABASE_URL must be separate.');
    process.exit(1);
  }

  if (!verifyPgToolsAvailable()) {
    console.error('pg_dump and psql binaries are required on PATH to run backup & restore verification.');
    process.exit(1);
  }

  const outDir = process.env.BACKUP_DIR || path.join(process.cwd(), 'backups');
  fs.mkdirSync(outDir, { recursive: true });
  const gzPath = buildBackupFilePath(outDir);
  const rawSqlPath = gzPath.replace(/\.gz$/, '');

  try {
    console.log(`1. Dumping source database to ${gzPath}...`);
    const dumpSql = execFileSync(
      'pg_dump',
      ['--clean', '--if-exists', '--no-owner', '--no-privileges', sourceUrl],
      { maxBuffer: 128 * 1024 * 1024 }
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

    console.log('2. Restoring backup into isolated test database...');
    execFileSync('psql', [restoreUrl, '-v', 'ON_ERROR_STOP=1', '-f', rawSqlPath], {
      stdio: 'inherit',
    });

    console.log('3. Comparing source vs restored table row counts...');
    const sourceCounts = queryRowCounts(sourceUrl);
    const restoredCounts = queryRowCounts(restoreUrl);
    console.log('Source counts:', sourceCounts);
    console.log('Restored counts:', restoredCounts);

    for (const key of ['users', 'stores', 'products', 'orders', 'ledgerTransactions', 'outboxEvents']) {
      if (sourceCounts[key] !== restoredCounts[key]) {
        throw new Error(`Row count mismatch after restore for ${key}: ${sourceCounts[key]} vs ${restoredCounts[key]}`);
      }
    }

    console.log('✅ Backup created, compressed, restored into test DB, and verified successfully.');
  } finally {
    fs.rmSync(rawSqlPath, { force: true });
  }
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
if (isCli) {
  main().catch((err) => {
    console.error('❌ Backup/restore verification failed:', err.message);
    process.exit(1);
  });
}
