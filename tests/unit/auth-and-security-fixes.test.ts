import test from 'node:test';
import assert from 'node:assert/strict';

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:3000';

test('GET /api/user/profile returns 401 when unauthenticated', async () => {
  const res = await fetch(`${BASE_URL}/api/user/profile`);
  assert.equal(res.status, 401);
});

test('POST /api/checkout/place-order ignores spoofed userId in unsigned mbm_user_data cookie', async () => {
  const spoofedCookie = encodeURIComponent(JSON.stringify({ id: 'usr-victim-999', name: 'Victim' }));
  const res = await fetch(`${BASE_URL}/api/checkout/place-order`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      cookie: `mbm_user_data=${spoofedCookie}`,
    },
    body: JSON.stringify({
      items: [{ productId: 'prd-1', quantity: 1 }],
      deliveryAddress: 'Test Street, Ranchi',
      pincode: '834001',
    }),
  });

  if (res.status === 200) {
    const data = await res.json();
    assert.notEqual(data.order?.userId, 'usr-victim-999');
  } else {
    assert.ok([400, 401, 404, 500].includes(res.status));
  }
});

test('POST /api/auth/otp SEND + VERIFY binds email session and rejects bad OTP', async () => {
  const sendRes = await fetch(`${BASE_URL}/api/auth/otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'noreply-test@mymbmart.com', action: 'SEND' }),
  });
  assert.equal(sendRes.status, 200);
  const sendData = await sendRes.json();
  assert.equal(sendData.success, true);

  const badVerify = await fetch(`${BASE_URL}/api/auth/otp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      identifier: 'noreply-test@mymbmart.com',
      action: 'VERIFY',
      otp: '000000',
    }),
  });
  assert.equal(badVerify.status, 400);
});

test('POST /api/rider/verify-delivery rejects unauthenticated requests in production', async () => {
  const res = await fetch(`${BASE_URL}/api/rider/verify-delivery`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orderId: 'ord-nonexistent', deliveryOtp: '0000' }),
  });
  assert.equal(res.status, 401);
});

test('POST /api/admin/login rate limits repeated failed attempts with 429', async () => {
  const email = `brute-${Date.now()}@example.com`;
  let lastStatus = 0;
  for (let i = 0; i < 6; i++) {
    const res = await fetch(`${BASE_URL}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, passcode: 'wrong-passcode' }),
    });
    lastStatus = res.status;
  }
  assert.equal(lastStatus, 429);
});

test('DELETE /api/products rejects unauthenticated requests with 401', async () => {
  const res = await fetch(`${BASE_URL}/api/products?id=nonexistent`, {
    method: 'DELETE',
  });
  assert.equal(res.status, 401);
});

test('POST /api/stores/block and /api/stores/reviews reject unauthenticated requests with 401', async () => {
  const blockRes = await fetch(`${BASE_URL}/api/stores/block`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ shopId: 'shop-1', userId: 'victim', reason: 'test' }),
  });
  assert.equal(blockRes.status, 401);

  const reviewRes = await fetch(`${BASE_URL}/api/stores/reviews`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ shopId: 'shop-1', userId: 'victim', rating: 5, comment: 'test' }),
  });
  assert.equal(reviewRes.status, 401);
});
