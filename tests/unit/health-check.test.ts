import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('Health route contains no hardcoded S3/MinIO or registeredShops=5 stubs', () => {
  const content = fs.readFileSync(path.resolve('src/app/api/health/route.ts'), 'utf8');
  assert.equal(content.includes('S3/MinIO'), false);
  assert.equal(content.includes('registeredShops: 5'), false);
});

test('GET /api/health reports UNCONFIGURED honestly when DATABASE_URL is absent', async () => {
  const { GET } = await import('../../src/app/api/health/route.ts');
  const prevDbUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    const res = await GET();
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.checks.database.status, 'UNCONFIGURED');
    assert.equal(data.checks.routingEngine.status, 'UNCONFIGURED');
    assert.equal(data.checks.stockLedger.status, 'UNCONFIGURED');
    assert.equal(data.checks.queueWorker.status, 'UNCONFIGURED');
    assert.equal(data.checks.objectStorage.service, 'PostgreSQL StoredFile');
    assert.equal(data.checks.objectStorage.externalObjectStorage, 'UNCONFIGURED');
  } finally {
    if (prevDbUrl !== undefined) {
      process.env.DATABASE_URL = prevDbUrl;
    }
  }
});
