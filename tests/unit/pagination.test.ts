import test from 'node:test';
import assert from 'node:assert/strict';
import { paginateSlice } from '../../src/lib/validation.ts';

test('paginateSlice enforces default limit, clamps maxLimit, and computes totalPages/hasMore', () => {
  const sample = Array.from({ length: 65 }, (_, i) => i + 1);

  const p1 = paginateSlice(sample, new URLSearchParams(), 25, 100);
  assert.equal(p1.items.length, 25);
  assert.deepEqual(p1.pagination, {
    page: 1,
    limit: 25,
    total: 65,
    totalPages: 3,
    hasMore: true,
  });

  const p3 = paginateSlice(sample, new URLSearchParams('page=3&limit=25'), 25, 100);
  assert.equal(p3.items.length, 15);
  assert.equal(p3.items[0], 51);
  assert.equal(p3.pagination.hasMore, false);

  const clamped = paginateSlice(sample, new URLSearchParams('limit=999'), 25, 50);
  assert.equal(clamped.pagination.limit, 50);
  assert.equal(clamped.items.length, 50);

  const badPage = paginateSlice(sample, new URLSearchParams('page=-5&limit=abc'), 25, 100);
  assert.equal(badPage.pagination.page, 1);
  assert.equal(badPage.pagination.limit, 25);
});
