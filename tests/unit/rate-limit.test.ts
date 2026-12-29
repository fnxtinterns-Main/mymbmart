import test from 'node:test';
import assert from 'node:assert/strict';
import { checkRateLimit, getClientIp, isRateLimited, resetRateLimit } from '../../src/lib/rateLimit.ts';

test('checkRateLimit allows normal requests and blocks excessive requests in memory fallback', async () => {
  const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
  const prevToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;

  try {
    const id = `unit-ip-${Date.now()}`;
    const r1 = await checkRateLimit({ prefix: 'unit-test', identifier: id, maxRequests: 3, windowSeconds: 60 });
    const r2 = await checkRateLimit({ prefix: 'unit-test', identifier: id, maxRequests: 3, windowSeconds: 60 });
    const r3 = await checkRateLimit({ prefix: 'unit-test', identifier: id, maxRequests: 3, windowSeconds: 60 });
    const r4 = await checkRateLimit({ prefix: 'unit-test', identifier: id, maxRequests: 3, windowSeconds: 60 });

    assert.equal(r1.source, 'memory');
    assert.equal(r1.allowed, true);
    assert.equal(r1.remaining, 2);
    assert.equal(r2.allowed, true);
    assert.equal(r3.allowed, true);
    assert.equal(r3.remaining, 0);
    assert.equal(r4.allowed, false);
    assert.ok(r4.retryAfterSeconds >= 1);

    // Different user/IP remains unaffected
    const other = await checkRateLimit({ prefix: 'unit-test', identifier: `${id}-other`, maxRequests: 3, windowSeconds: 60 });
    assert.equal(other.allowed, true);
    assert.equal(other.remaining, 2);

    // isRateLimited + resetRateLimit lifecycle
    const locked = await isRateLimited({ prefix: 'unit-test', identifier: id, maxRequests: 3, windowSeconds: 60 });
    assert.equal(locked.allowed, false);
    await resetRateLimit('unit-test', id);
    const unlocked = await isRateLimited({ prefix: 'unit-test', identifier: id, maxRequests: 3, windowSeconds: 60 });
    assert.equal(unlocked.allowed, true);
  } finally {
    if (prevUrl !== undefined) process.env.UPSTASH_REDIS_REST_URL = prevUrl;
    if (prevToken !== undefined) process.env.UPSTASH_REDIS_REST_TOKEN = prevToken;
  }
});

test('checkRateLimit falls back to memory seamlessly when Redis is unreachable', async () => {
  const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
  const prevToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  process.env.UPSTASH_REDIS_REST_URL = 'http://127.0.0.1:59999';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'invalid-token';

  try {
    const id = `redis-down-${Date.now()}`;
    const r1 = await checkRateLimit({ prefix: 'unit-redis-down', identifier: id, maxRequests: 2, windowSeconds: 60 });
    const r2 = await checkRateLimit({ prefix: 'unit-redis-down', identifier: id, maxRequests: 2, windowSeconds: 60 });
    const r3 = await checkRateLimit({ prefix: 'unit-redis-down', identifier: id, maxRequests: 2, windowSeconds: 60 });

    assert.equal(r1.source, 'memory');
    assert.equal(r1.allowed, true);
    assert.equal(r2.allowed, true);
    assert.equal(r3.allowed, false);
  } finally {
    if (prevUrl !== undefined) process.env.UPSTASH_REDIS_REST_URL = prevUrl;
    else delete process.env.UPSTASH_REDIS_REST_URL;
    if (prevToken !== undefined) process.env.UPSTASH_REDIS_REST_TOKEN = prevToken;
    else delete process.env.UPSTASH_REDIS_REST_TOKEN;
  }
});

test('getClientIp extracts first x-forwarded-for IP safely', () => {
  const req = new Request('http://localhost/api/products', {
    headers: { 'x-forwarded-for': '203.0.113.10, 10.0.0.1' },
  });
  assert.equal(getClientIp(req), '203.0.113.10');
});
