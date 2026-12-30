import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  buildBackupFilePath,
  isPlaceholderHostname,
  isSameDatabaseTarget,
  validateDatabaseUrlPreflight,
} from '../../scripts/verify-backup-restore.mjs';

const require = createRequire(import.meta.url);
const yaml = require('js-yaml');

test('CI, backup, and monitor workflows are valid YAML with verified rollback, restore, and alert steps', () => {
  const ciDoc = yaml.load(fs.readFileSync(path.resolve('.github/workflows/ci.yml'), 'utf8')) as any;
  const backupDoc = yaml.load(
    fs.readFileSync(path.resolve('.github/workflows/backup-and-restore-test.yml'), 'utf8')
  ) as any;
  const monitorDoc = yaml.load(
    fs.readFileSync(path.resolve('.github/workflows/monitor.yml'), 'utf8')
  ) as any;
  const liveTestDoc = yaml.load(
    fs.readFileSync(path.resolve('.github/workflows/discord-live-test.yml'), 'utf8')
  ) as any;
  const hourlyDoc = yaml.load(
    fs.readFileSync(path.resolve('.github/workflows/health-report.yml'), 'utf8')
  ) as any;

  assert.ok(liveTestDoc?.on?.workflow_dispatch !== undefined);
  assert.equal(liveTestDoc?.on?.push, undefined);
  assert.equal(liveTestDoc?.on?.schedule, undefined);
  const liveTestStr = JSON.stringify(liveTestDoc);
  assert.match(liveTestStr, /ALERT_WEBHOOK_URL/);
  assert.match(liveTestStr, /DISCORD_SERVER_ALERT_WEBHOOK/);
  assert.match(liveTestStr, /DISCORD_DEPLOYMENT_WEBHOOK/);
  assert.match(liveTestStr, /DISCORD_HEALTH_REPORT_WEBHOOK/);
  assert.match(liveTestStr, /\[TEST \/ STAGING\] General Monitoring Connection/);
  assert.match(liveTestStr, /\[TEST \/ STAGING\] Critical Server Alert/);
  assert.match(liveTestStr, /\[TEST \/ STAGING\] Automatic Rollback/);

  assert.ok(ciDoc?.jobs?.['deploy-production']);
  const prodSteps = JSON.stringify(ciDoc.jobs['deploy-production'].steps);
  assert.match(prodSteps, /Rolling back to/);
  assert.match(prodSteps, /Rollback health check succeeded/);
  assert.match(prodSteps, /DISCORD_DEPLOYMENT_WEBHOOK/);
  assert.match(prodSteps, /discord-notify\.mjs deployment/);
  assert.match(prodSteps, /"continue-on-error":true/);

  assert.equal(backupDoc?.on?.schedule?.[0]?.cron, '0 2 * * *');
  assert.equal(backupDoc?.on?.push, undefined);
  assert.equal(backupDoc?.jobs?.['backup-and-restore-verify']?.['runs-on'], 'ubuntu-24.04');
  assert.ok(backupDoc?.jobs?.['backup-and-restore-verify']);
  const backupSteps = JSON.stringify(backupDoc.jobs['backup-and-restore-verify'].steps);
  assert.match(backupSteps, /pg_dump --version/);
  assert.match(backupSteps, /Expected PostgreSQL 16\.x/);
  assert.match(backupSteps, /verify-backup-restore\.mjs/);
  assert.match(backupSteps, /upload-artifact@v4/);
  assert.match(backupSteps, /aws s3 ls/);
  assert.match(backupSteps, /DISCORD_HEALTH_REPORT_WEBHOOK/);
  assert.match(backupSteps, /discord-notify\.mjs daily-health/);
  assert.match(backupSteps, /"continue-on-error":true/);

  assert.equal(hourlyDoc?.on?.schedule?.[0]?.cron, '0 * * * *');
  assert.equal(hourlyDoc?.on?.push, undefined);
  const hourlySteps = JSON.stringify(hourlyDoc?.jobs?.['hourly-health-report']?.steps);
  assert.match(hourlySteps, /DISCORD_HEALTH_REPORT_WEBHOOK/);
  assert.match(hourlySteps, /discord-notify\.mjs hourly-health/);
  assert.doesNotMatch(hourlySteps, /verify-backup-restore\.mjs|pg_dump|psql/);
  assert.match(hourlySteps, /"continue-on-error":true/);

  assert.deepEqual(monitorDoc?.on?.push?.branches, ['main']);
  assert.ok(monitorDoc?.on?.schedule?.[0]?.cron);
  const monitorSteps = JSON.stringify(monitorDoc.jobs['uptime-and-health'].steps);
  assert.match(monitorSteps, /ci-smoke-check\.mjs/);
  assert.match(monitorSteps, /DISCORD_SERVER_ALERT_WEBHOOK/);
  assert.match(monitorSteps, /discord-notify\.mjs server-alert/);
  assert.match(monitorSteps, /ALERT_WEBHOOK_URL/);
  assert.match(monitorSteps, /discord-notify\.mjs general-monitor/);
  assert.match(monitorSteps, /"continue-on-error":true/);
});

test('verify-backup-restore.mjs builds timestamped .sql.gz paths and refuses restoring into source DB', () => {
  const p = buildBackupFilePath('backups', new Date('2026-12-28T02:00:00.000Z'));
  assert.match(p, /mbm-backup-2026-12-28T02-00-00-000Z\.sql\.gz$/);

  assert.equal(
    isSameDatabaseTarget(
      'postgresql://user:p1@db.example.com:5432/prod?sslmode=require',
      'postgresql://user:p2@db.example.com/prod'
    ),
    true
  );
  assert.equal(
    isSameDatabaseTarget(
      'postgresql://user:p1@db.example.com:5432/prod',
      'postgresql://user:p1@db.example.com:5432/restore_test'
    ),
    false
  );

  let failed = false;
  try {
    execFileSync('node', ['scripts/verify-backup-restore.mjs'], {
      env: {
        ...process.env,
        SOURCE_DATABASE_URL: 'postgresql://postgres:pass@127.0.0.1:5432/same_db',
        RESTORE_TEST_DATABASE_URL: 'postgresql://postgres:pass@127.0.0.1:5432/same_db',
      },
      stdio: 'pipe',
    });
  } catch (err: any) {
    failed = err.status === 1;
    assert.match(err.stderr.toString(), /Refusing to restore into the source database/);
  }
  assert.equal(failed, true);
});

test('verify-backup-restore.mjs preflight rejects placeholder hostnames, missing ports, and DNS failures without leaking secrets', async () => {
  for (const badHost of ['host', 'localhost', 'example.com', 'sub.example.com', 'placeholder']) {
    assert.equal(isPlaceholderHostname(badHost), true);
  }
  assert.equal(isPlaceholderHostname('127.0.0.1'), false);
  assert.equal(isPlaceholderHostname('13.205.112.255'), false);

  const placeholderRes = await validateDatabaseUrlPreflight(
    'postgresql://mbm_user:SecretPass123@host:5432/mymbmart',
    'SOURCE_DATABASE_URL',
    { lookupFn: async () => ({ address: '1.2.3.4', family: 4 }) }
  );
  assert.equal(placeholderRes.ok, false);
  assert.equal(placeholderRes.diagnostics.urlParsed, true);
  assert.equal(placeholderRes.diagnostics.hostnamePresent, true);
  assert.equal(placeholderRes.diagnostics.portPresent, true);
  assert.equal(placeholderRes.diagnostics.hostnameValid, false);
  assert.equal(placeholderRes.diagnostics.dnsResolved, false);
  assert.doesNotMatch(placeholderRes.reason || '', /SecretPass123|mbm_user/);

  const missingPortRes = await validateDatabaseUrlPreflight(
    'postgresql://mbm_user:SecretPass123@db.internal.prod/mymbmart',
    'SOURCE_DATABASE_URL',
    { lookupFn: async () => ({ address: '1.2.3.4', family: 4 }) }
  );
  assert.equal(missingPortRes.ok, false);
  assert.equal(missingPortRes.diagnostics.portPresent, false);

  const dnsFailRes = await validateDatabaseUrlPreflight(
    'postgresql://mbm_user:SecretPass123@db.internal.prod:5432/mymbmart',
    'SOURCE_DATABASE_URL',
    {
      lookupFn: async () => {
        throw new Error('ENOTFOUND');
      },
    }
  );
  assert.equal(dnsFailRes.ok, false);
  assert.equal(dnsFailRes.diagnostics.hostnameValid, true);
  assert.equal(dnsFailRes.diagnostics.dnsResolved, false);

  const validRes = await validateDatabaseUrlPreflight(
    'postgresql://mbm_user:SecretPass123@db.internal.prod:5432/mymbmart',
    'SOURCE_DATABASE_URL',
    { lookupFn: async () => ({ address: '13.205.112.255', family: 4 }) }
  );
  assert.equal(validRes.ok, true);
  assert.equal(validRes.diagnostics.dnsResolved, true);

  let cliFailed = false;
  try {
    execFileSync('node', ['scripts/verify-backup-restore.mjs'], {
      env: {
        ...process.env,
        SOURCE_DATABASE_URL: 'postgresql://mbm_user:SuperSecretPassword99@host:5432/mymbmart',
        RESTORE_TEST_DATABASE_URL: 'postgresql://postgres:pass@127.0.0.1:5432/restore_test',
      },
      stdio: 'pipe',
    });
  } catch (err: any) {
    cliFailed = err.status === 1;
    const combined = `${err.stdout?.toString() || ''}\n${err.stderr?.toString() || ''}`;
    assert.match(combined, /Preflight \[SOURCE_DATABASE_URL\]: urlParsed=true, hostnamePresent=true, portPresent=true, hostnameValid=false, dnsResolved=false/);
    assert.match(combined, /Database preflight failed for SOURCE_DATABASE_URL/);
    assert.doesNotMatch(combined, /SuperSecretPassword99|mbm_user/);
  }
  assert.equal(cliFailed, true);
});
