/**
 * "You save" on MRP in the cart (lib/savings.ts).
 * Run: npm test (in frontends/mobile)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mrpSavings } from './savings.ts';

test('adds up MRP minus price for each line times quantity', () => {
  assert.equal(mrpSavings([{ mrp: 32, sellingPrice: 27, qty: 8 }, { mrp: 165, sellingPrice: 149, qty: 1 }]), 56);
});

test('a price at or above MRP, or a missing MRP, saves nothing', () => {
  assert.equal(mrpSavings([{ mrp: 20, sellingPrice: 20, qty: 3 }, { mrp: 10, sellingPrice: 12, qty: 1 }, { sellingPrice: 50, qty: 2 }]), 0);
  assert.equal(mrpSavings([]), 0);
});
