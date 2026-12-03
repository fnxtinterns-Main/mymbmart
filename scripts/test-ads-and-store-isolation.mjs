import assert from 'node:assert/strict';
import { computeAdExpiry } from '../src/lib/adStore.ts';
import { doesProductBelongToStore } from '../src/lib/selectedStore.ts';

// 1. Ad expiry calculation (days, months, years, min clamp)
const base = new Date('2026-01-15T10:00:00.000Z');
assert.equal(
  computeAdExpiry(base, 1, 'days').toISOString(),
  '2026-01-16T10:00:00.000Z',
  '1 day expiry should add 1 day'
);
assert.equal(
  computeAdExpiry(base, 2, 'months').toISOString(),
  '2026-03-15T10:00:00.000Z',
  '2 months expiry should add 2 months'
);
assert.equal(
  computeAdExpiry(base, 1, 'years').toISOString(),
  '2027-01-15T10:00:00.000Z',
  '1 year expiry should add 1 year'
);
assert.equal(
  computeAdExpiry(base, 0, 'days').toISOString(),
  '2026-01-16T10:00:00.000Z',
  '0 duration should clamp to 1 day'
);

// 2. Store-product isolation for same-name stores
assert.equal(
  doesProductBelongToStore('sasta mart [MBM-SHP-826001-87]', 'MBM-SHP-826001-14', 'sasta mart'),
  false,
  'New sasta mart must not match products tagged to old sasta mart'
);
assert.equal(
  doesProductBelongToStore('sasta mart [MBM-SHP-826001-14]', 'MBM-SHP-826001-14', 'sasta mart'),
  true,
  'Store must match products tagged with its own shopId'
);
assert.equal(
  doesProductBelongToStore('sasta mart', 'MBM-SHP-826001-14', 'sasta mart'),
  true,
  'Untagged legacy product should match by store name'
);
assert.equal(
  doesProductBelongToStore('', 'MBM-SHP-826001-14', 'sasta mart'),
  false,
  'Empty producerName must not match a selected store'
);

console.log('PASS: ad expiry and store isolation assertions passed (8/8).');
