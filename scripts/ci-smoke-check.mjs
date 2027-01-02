import assert from 'node:assert/strict';

const BASE_URL = (process.env.SMOKE_BASE_URL || 'http://127.0.0.1:3001').replace(/\/$/, '');
const MAX_LATENCY_MS = Number(process.env.SMOKE_MAX_LATENCY_MS || 5000);
const MAX_ATTEMPTS = Number(process.env.SMOKE_RETRIES || 2);
const EXPECTED_GIT_SHA = process.env.EXPECTED_GIT_SHA?.trim() || '';

export function isRetryableHttpStatus(status) {
  return status === 429 || status >= 500;
}

async function probeOnce(path, validate, options = {}) {
  const { method = 'GET', allowStatuses = null } = options;
  const url = `${BASE_URL}${path}`;
  const start = Date.now();
  const res = await fetch(url, {
    method,
    cache: 'no-store',
    signal: AbortSignal.timeout(MAX_LATENCY_MS),
  });
  const elapsed = Date.now() - start;
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}

  const statusOk = Array.isArray(allowStatuses) ? allowStatuses.includes(res.status) : res.ok;
  if (!statusOk) {
    const err = new Error(`${method} ${path} returned HTTP ${res.status}`);
    err.retryable = isRetryableHttpStatus(res.status);
    throw err;
  }
  assert.ok(elapsed <= MAX_LATENCY_MS, `${method} ${path} took ${elapsed}ms (> ${MAX_LATENCY_MS}ms SLA)`);
  if (validate) validate(json, res);
  console.log(`PASS ${method} ${path} (${res.status}, ${elapsed}ms)`);
}

async function probe(path, validate, options = {}) {
  let lastErr;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      await probeOnce(path, validate, options);
      return;
    } catch (err) {
      lastErr = err;
      const retryable = err?.retryable !== false;
      if (retryable && attempt < MAX_ATTEMPTS) {
        console.warn(`WARN ${path} attempt ${attempt} failed (${err.message}); retrying in 2s...`);
        await new Promise((r) => setTimeout(r, 2000));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

async function runCli() {
  await probe('/api/health', (data) => {
    assert.equal(data?.status, 'HEALTHY', `Expected HEALTHY, got ${data?.status}`);
    assert.notEqual(data?.checks?.database?.status, 'DOWN', 'Database check reported DOWN');
    assert.notEqual(data?.checks?.redis?.status, 'DOWN', 'Redis check reported DOWN');
    if (EXPECTED_GIT_SHA && data?.commitSha && data.commitSha !== 'local') {
      assert.equal(
        data.commitSha,
        EXPECTED_GIT_SHA,
        `Outdated deployment detected: expected commit ${EXPECTED_GIT_SHA}, got ${data.commitSha}`
      );
    }
  });

  await probe('/api/products', (data) => {
    assert.equal(data?.success, true, '/api/products success must be true');
    assert.ok(Array.isArray(data?.products), '/api/products must return products array');
  });

  await probe('/api/advertisements', (data) => {
    assert.equal(data?.success, true, '/api/advertisements success must be true');
    assert.ok(Array.isArray(data?.ads), '/api/advertisements must return ads array');
  });

  await probe('/api/stores?pincode=834001&radiusKm=25', (data) => {
    assert.equal(data?.success, true, '/api/stores success must be true');
    assert.ok(Array.isArray(data?.stores), '/api/stores must return stores array');
  });

  // Verify critical internal route exists without processing any outbox events (401/503 = deployed, 404 = outdated build)
  await probe(
    '/api/internal/outbox/drain',
    null,
    { method: 'POST', allowStatuses: [401, 503] }
  );

  console.log(`ALL SMOKE CHECKS PASSED against ${BASE_URL}`);
}

const isCli =
  process.argv[1] &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop() || '');
if (isCli) {
  runCli().catch((err) => {
    console.error('SMOKE CHECK FAILED:', err.message || err);
    process.exit(1);
  });
}
