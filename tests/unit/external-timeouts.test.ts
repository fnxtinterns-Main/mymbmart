import test from 'node:test';
import assert from 'node:assert/strict';

test('redisCommand retries read-only GET once on 503 and attaches AbortSignal timeout', async () => {
  const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
  const prevToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  const prevFetch = globalThis.fetch;

  process.env.UPSTASH_REDIS_REST_URL = 'http://127.0.0.1:59998';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'test-token';

  let calls = 0;
  let sawSignal = false;
  globalThis.fetch = (async (_url: any, init?: RequestInit) => {
    calls += 1;
    if (init?.signal) sawSignal = true;
    if (calls === 1) {
      return new Response('unavailable', { status: 503 });
    }
    return new Response(JSON.stringify({ result: 'cached-value' }), { status: 200 });
  }) as typeof fetch;

  try {
    const { redisCommand } = await import('../../src/lib/redis.ts');
    const val = await redisCommand('get', 'sample-key');
    assert.equal(val, 'cached-value');
    assert.equal(calls, 2);
    assert.equal(sawSignal, true);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevUrl !== undefined) process.env.UPSTASH_REDIS_REST_URL = prevUrl;
    else delete process.env.UPSTASH_REDIS_REST_URL;
    if (prevToken !== undefined) process.env.UPSTASH_REDIS_REST_TOKEN = prevToken;
    else delete process.env.UPSTASH_REDIS_REST_TOKEN;
  }
});

test('redisCommand never retries mutating INCR on 503', async () => {
  const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
  const prevToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  const prevFetch = globalThis.fetch;

  process.env.UPSTASH_REDIS_REST_URL = 'http://127.0.0.1:59998';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'test-token';

  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    return new Response('unavailable', { status: 503 });
  }) as typeof fetch;

  try {
    const { redisCommand } = await import('../../src/lib/redis.ts');
    const val = await redisCommand('incr', 'rate-limit:test');
    assert.equal(val, null);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevUrl !== undefined) process.env.UPSTASH_REDIS_REST_URL = prevUrl;
    else delete process.env.UPSTASH_REDIS_REST_URL;
    if (prevToken !== undefined) process.env.UPSTASH_REDIS_REST_TOKEN = prevToken;
    else delete process.env.UPSTASH_REDIS_REST_TOKEN;
  }
});
