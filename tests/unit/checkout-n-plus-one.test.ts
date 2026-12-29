import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('place-order batches product and storeInventory lookups instead of N+1 per-item queries', () => {
  const source = fs.readFileSync(path.resolve('src/app/api/checkout/place-order/route.ts'), 'utf8');
  assert.equal(source.includes('tx.product.findUnique'), false);
  assert.equal(source.includes('tx.storeInventory.findFirst'), false);
  assert.equal(source.includes('tx.product.findMany'), true);
  assert.equal(source.includes('tx.product.createMany'), true);
  assert.equal(source.includes('tx.storeInventory.findMany'), true);
});
