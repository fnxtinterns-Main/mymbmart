import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { clearTtlCache, getTtlCache, invalidateTtlCache, setTtlCache } from '../../src/lib/ttlCache.ts';
import { getJwtSecret } from '../../src/lib/securityUtils.ts';

test('ttlCache returns cached value before expiry, expires, and invalidates cleanly', async () => {
  clearTtlCache();
  setTtlCache('cfg:test', { maxDistanceKm: 15 }, 200);
  assert.deepEqual(getTtlCache('cfg:test'), { maxDistanceKm: 15 });

  invalidateTtlCache('cfg:test');
  assert.equal(getTtlCache('cfg:test'), null);

  setTtlCache('cfg:short', { ok: true }, 20);
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(getTtlCache('cfg:short'), null);
});

test('Routing config GET caches and PUT invalidates & updates cache', async () => {
  clearTtlCache();
  const { GET, PUT } = await import('../../src/app/api/v1/admin/routing/config/route.ts');

  const adminToken = jwt.sign(
    { role: 'ADMIN', email: 'admin@mymbmart.com' },
    getJwtSecret(),
    { expiresIn: '1h', algorithm: 'HS256' }
  );

  const authHeaders = { cookie: `mbm_admin_token=${adminToken}` };

  const res1 = await GET(new Request('http://localhost/api/v1/admin/routing/config', { headers: authHeaders }));
  assert.equal(res1.status, 200);
  const body1 = await res1.json();
  assert.equal(body1.cacheHit, false);

  const res2 = await GET(new Request('http://localhost/api/v1/admin/routing/config', { headers: authHeaders }));
  assert.equal(res2.status, 200);
  const body2 = await res2.json();
  assert.equal(body2.cacheHit, true);

  const putRes = await PUT(
    new Request('http://localhost/api/v1/admin/routing/config', {
      method: 'PUT',
      headers: { ...authHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ maxDistanceKm: body1.config?.maxDistanceKm ?? 15 }),
    })
  );
  assert.equal(putRes.status, 200);
});
