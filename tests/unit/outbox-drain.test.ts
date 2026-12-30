import test from 'node:test';
import assert from 'node:assert/strict';
import * as drainRoute from '../../src/app/api/internal/outbox/drain/route.ts';
import { handleOutboxDrain, verifyBearerSecret } from '../../src/lib/outboxDrain.ts';

function makeRequest(method: string, auth?: string, url = 'https://mymbmart.com/api/internal/outbox/drain') {
  const headers = new Headers();
  if (auth !== undefined) headers.set('authorization', auth);
  return new Request(url, { method, headers });
}

test('verifyBearerSecret validates matching tokens and rejects unequal lengths safely', () => {
  assert.equal(verifyBearerSecret('Bearer super-secret-token-123', 'super-secret-token-123'), true);
  assert.equal(verifyBearerSecret('bearer super-secret-token-123', 'super-secret-token-123'), true);
  assert.equal(verifyBearerSecret('Bearer short', 'super-secret-token-123'), false);
  assert.equal(verifyBearerSecret('Bearer super-secret-token-123-extra', 'super-secret-token-123'), false);
  assert.equal(verifyBearerSecret('Basic dXNlcjpwYXNz', 'super-secret-token-123'), false);
  assert.equal(verifyBearerSecret(null, 'super-secret-token-123'), false);
  assert.equal(verifyBearerSecret('Bearer super-secret-token-123', undefined), false);
});

test('POST /api/internal/outbox/drain returns 503 when OUTBOX_CRON_SECRET is missing', async () => {
  const prev = process.env.OUTBOX_CRON_SECRET;
  delete process.env.OUTBOX_CRON_SECRET;
  try {
    const res = await handleOutboxDrain(makeRequest('POST', 'Bearer anything'), async () => {
      throw new Error('Should not run worker when secret is missing');
    });
    assert.equal(res.status, 503);
    assert.match(res.headers.get('cache-control') || '', /no-store/);
    const body = await res.json();
    assert.equal(body.ok, false);
  } finally {
    if (prev !== undefined) process.env.OUTBOX_CRON_SECRET = prev;
  }
});

test('POST /api/internal/outbox/drain returns 401 for invalid credentials and never leaks secret', async () => {
  const prev = process.env.OUTBOX_CRON_SECRET;
  process.env.OUTBOX_CRON_SECRET = 'top-secret-cron-value-999';
  try {
    const res = await handleOutboxDrain(makeRequest('POST', 'Bearer wrong-token'), async () => {
      throw new Error('Should not run worker when unauthorized');
    });
    assert.equal(res.status, 401);
    const text = await res.text();
    assert.doesNotMatch(text, /top-secret-cron-value-999/);
    assert.equal(JSON.parse(text).ok, false);
  } finally {
    if (prev === undefined) delete process.env.OUTBOX_CRON_SECRET;
    else process.env.OUTBOX_CRON_SECRET = prev;
  }
});

test('Route exports POST only (GET is rejected by Next.js App Router with 405)', () => {
  assert.equal(typeof (drainRoute as any).POST, 'function');
  assert.equal((drainRoute as any).GET, undefined);
});

test('POST /api/internal/outbox/drain processes batch cleanly, handles empty queue, caps limit at 25, and hides sensitive data', async () => {
  const prev = process.env.OUTBOX_CRON_SECRET;
  process.env.OUTBOX_CRON_SECRET = 'valid-cron-secret-32chars-min!!';
  try {
    let observedLimit = 0;
    const resOk = await handleOutboxDrain(
      makeRequest('POST', 'Bearer valid-cron-secret-32chars-min!!', 'https://mymbmart.com/api/internal/outbox/drain?limit=999'),
      async (limit) => {
        observedLimit = limit;
        return { claimed: 25, succeeded: 25, failed: 0 };
      }
    );
    assert.equal(resOk.status, 200);
    assert.equal(observedLimit, 25);
    assert.match(resOk.headers.get('cache-control') || '', /no-store/);
    const okBody = await resOk.json();
    assert.deepEqual(Object.keys(okBody).sort(), ['claimed', 'failed', 'ok', 'processedAt', 'succeeded']);
    assert.equal(okBody.ok, true);
    assert.equal(okBody.claimed, 25);
    assert.equal(okBody.succeeded, 25);
    assert.equal(okBody.failed, 0);

    // Empty queue
    const resEmpty = await handleOutboxDrain(
      makeRequest('POST', 'Bearer valid-cron-secret-32chars-min!!'),
      async () => ({ claimed: 0, succeeded: 0, failed: 0 })
    );
    assert.equal(resEmpty.status, 200);
    const emptyBody = await resEmpty.json();
    assert.equal(emptyBody.claimed, 0);
  } finally {
    if (prev === undefined) delete process.env.OUTBOX_CRON_SECRET;
    else process.env.OUTBOX_CRON_SECRET = prev;
  }
});

test('POST /api/internal/outbox/drain handles worker failure and concurrent calls safely', async () => {
  const prev = process.env.OUTBOX_CRON_SECRET;
  process.env.OUTBOX_CRON_SECRET = 'valid-cron-secret-32chars-min!!';
  try {
    const resErr = await handleOutboxDrain(
      makeRequest('POST', 'Bearer valid-cron-secret-32chars-min!!'),
      async () => {
        throw new Error('Simulated DB lock timeout');
      }
    );
    assert.equal(resErr.status, 500);
    const errText = await resErr.text();
    assert.doesNotMatch(errText, /Simulated DB lock timeout|valid-cron-secret/);
    assert.equal(JSON.parse(errText).ok, false);

    // Concurrent calls both succeed cleanly without leaking state
    let callCount = 0;
    const [c1, c2] = await Promise.all([
      handleOutboxDrain(makeRequest('POST', 'Bearer valid-cron-secret-32chars-min!!'), async () => {
        callCount++;
        return { claimed: callCount === 1 ? 10 : 0, succeeded: callCount === 1 ? 10 : 0, failed: 0 };
      }),
      handleOutboxDrain(makeRequest('POST', 'Bearer valid-cron-secret-32chars-min!!'), async () => {
        callCount++;
        return { claimed: callCount === 1 ? 10 : 0, succeeded: callCount === 1 ? 10 : 0, failed: 0 };
      }),
    ]);
    assert.equal(c1.status, 200);
    assert.equal(c2.status, 200);
    assert.equal(callCount, 2);
  } finally {
    if (prev === undefined) delete process.env.OUTBOX_CRON_SECRET;
    else process.env.OUTBOX_CRON_SECRET = prev;
  }
});
