import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { calculateSplitPayment, maskPII, verifyWebhookSignature } from '../../src/lib/securityUtils.ts';

test('should cap wallet redemption at 40% of totalPayable when balance exceeds cap', () => {
  const res = calculateSplitPayment(1000, 800, 5000);
  assert.equal(res.walletDeducted, 400);
  assert.equal(res.gatewayPayable, 600);
  assert.equal(res.isSplitPayment, true);
});

test('should not allow wallet redemption above available userWalletBalance', () => {
  const res = calculateSplitPayment(1000, 400, 150);
  assert.equal(res.walletDeducted, 150);
  assert.equal(res.gatewayPayable, 850);
});

test('should mask 10-digit Indian phone numbers and emails without corrupting order IDs', () => {
  const masked = maskPII('Order ORD-123456789012 for 9874561230 (rahul@gmail.com)');
  assert.match(masked, /98XXXX1230/);
  assert.match(masked, /r\*\*\*l@gmail\.com/);
  assert.match(masked, /ORD-123456789012/);
});

test('should verify valid HMAC-SHA256 webhook signature and reject forged signatures', () => {
  const payload = JSON.stringify({ event: 'payment.captured', orderNumber: 'MBM-1' });
  const secret = 'test-secret';
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex');

  assert.equal(verifyWebhookSignature(payload, sig, secret), true);
  assert.equal(verifyWebhookSignature(payload, '0'.repeat(64), secret), false);
});
