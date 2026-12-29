import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { getJwtSecret } from '../../src/lib/securityUtils.ts';

test('GET /api/user/export and DELETE /api/user/account reject unauthenticated callers with 401', async () => {
  const { GET: exportGet } = await import('../../src/app/api/user/export/route.ts');
  const { DELETE: deleteAccount } = await import('../../src/app/api/user/account/route.ts');

  const resExport = await exportGet(new Request('http://localhost/api/user/export'));
  assert.equal(resExport.status, 401);

  const resDelete = await deleteAccount(
    new Request('http://localhost/api/user/account', { method: 'DELETE' })
  );
  assert.equal(resDelete.status, 401);
});

test('Authenticated user can export JSON data and delete/anonymize their own account', async () => {
  const { GET: exportGet } = await import('../../src/app/api/user/export/route.ts');
  const { DELETE: deleteAccount } = await import('../../src/app/api/user/account/route.ts');
  const { prisma } = await import('../../src/lib/prisma.ts');

  const uniqueSuffix = Date.now().toString().slice(-8);
  const testPhone = `99${uniqueSuffix}`;
  const testEmail = `dpdp-test-${uniqueSuffix}@example.com`;

  const createdUser = await prisma.user.create({
    data: {
      memberId: `MBMTEST${uniqueSuffix}`,
      referralCode: `REFTEST${uniqueSuffix}`,
      name: 'DPDP Test Buyer',
      phone: testPhone,
      email: testEmail,
      passwordHash: 'secret-hash-must-not-export',
      role: 'CUSTOMER',
      addresses: {
        create: {
          fullAddress: 'Flat 404, Test Residency, Ranchi',
          pincode: '834001',
          latitude: 23.3441,
          longitude: 85.3096,
          isDefault: true,
        },
      },
    },
  });

  try {
    const token = jwt.sign(
      {
        userId: createdUser.id,
        memberId: createdUser.memberId,
        role: 'CUSTOMER',
        phone: testPhone,
        email: testEmail,
      },
      getJwtSecret(),
      { expiresIn: '1h', algorithm: 'HS256' }
    );

    const exportRes = await exportGet(
      new Request('http://localhost/api/user/export', {
        headers: { cookie: `mbm_session=${token}` },
      })
    );
    assert.equal(exportRes.status, 200);
    assert.match(exportRes.headers.get('content-disposition') || '', /mymbmart-data-export\.json/);
    const exported = await exportRes.json();
    assert.equal(exported.profile.email, testEmail);
    assert.equal(exported.profile.addresses.length, 1);
    assert.equal('passwordHash' in exported.profile, false);

    const delRes = await deleteAccount(
      new Request('http://localhost/api/user/account', {
        method: 'DELETE',
        headers: { cookie: `mbm_session=${token}` },
      })
    );
    assert.equal(delRes.status, 200);
    const delBody = await delRes.json();
    assert.equal(delBody.success, true);
    assert.equal(delBody.deletedUnusedAddresses, 1);

    const setCookieHeader = delRes.headers.get('set-cookie') || '';
    assert.match(setCookieHeader, /mbm_session=/);
    assert.match(setCookieHeader, /Max-Age=0/i);

    const afterUser = await prisma.user.findUnique({ where: { id: createdUser.id } });
    assert.equal(afterUser?.name, 'Deleted User');
    assert.equal(afterUser?.email, null);
    assert.equal(afterUser?.passwordHash, null);
    assert.equal(afterUser?.isActive, false);
    assert.match(afterUser?.phone || '', /^DEL-/);
  } finally {
    await prisma.address.deleteMany({ where: { userId: createdUser.id } }).catch(() => {});
    await prisma.user.delete({ where: { id: createdUser.id } }).catch(() => {});
  }
});
