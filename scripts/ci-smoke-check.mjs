import assert from 'node:assert/strict';

const BASE_URL = (process.env.SMOKE_BASE_URL || 'http://127.0.0.1:3001').replace(/\/$/, '');
const MAX_LATENCY_MS = Number(process.env.SMOKE_MAX_LATENCY_MS || 5000);
const MAX_ATTEMPTS = Number(process.env.SMOKE_RETRIES || 2);

async function probeOnce(path, validate) {
  const url = `${BASE_URL}${path}`;
  const start = Date.now();
  const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(MAX_LATENCY_MS) });
  const elapsed = Date.now() - start;
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  assert.ok(res.ok, `${path} returned HTTP ${res.status}`);
  assert.ok(elapsed <= MAX_LATENCY_MS, `${path} took ${elapsed}ms (> ${MAX_LATENCY_MS}ms SLA)`);
  if (validate) validate(json, res);
  console.log(`PASS ${path} (${res.status}, ${elapsed}ms)`);
}

async function probe(path, validate) {
  let lastErr;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      await probeOnce(path, validate);
      return;
    } catch (err) {
      lastErr = err;
      if (attempt < MAX_ATTEMPTS) {
        console.warn(`WARN ${path} attempt ${attempt} failed (${err.message}); retrying in 2s...`);
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
  }
  throw lastErr;
}

(async () => {
  await probe('/api/health', (data) => {
    assert.equal(data?.status, 'HEALTHY', `Expected HEALTHY, got ${data?.status}`);
    assert.notEqual(data?.checks?.database?.status, 'DOWN', 'Database check reported DOWN');
    assert.notEqual(data?.checks?.redis?.status, 'DOWN', 'Redis check reported DOWN');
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

  console.log(`ALL SMOKE CHECKS PASSED against ${BASE_URL}`);
})().catch((err) => {
  console.error('SMOKE CHECK FAILED:', err);
  process.exit(1);
});
