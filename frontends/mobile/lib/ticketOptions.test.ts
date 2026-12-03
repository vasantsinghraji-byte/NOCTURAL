/** Help options on a medicine order (lib/ticketOptions.ts). Run: npm test (in frontends/mobile) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { categoriesFor, needsItems, needsPhoto } from './ticketOptions';

test('before delivery: where is it, payment, other; rider problems only once a rider is assigned', () => {
  assert.deepEqual(categoriesFor('PREPARING', false), ['WHERE_IS_ORDER', 'PAYMENT_REFUND', 'OTHER']);
  assert.deepEqual(categoriesFor('READY_FOR_PICKUP', true), ['WHERE_IS_ORDER', 'RIDER_PROBLEM', 'PAYMENT_REFUND', 'OTHER']);
});

test('item problems only once the order reaches the customer', () => {
  assert.ok(!categoriesFor('PREPARING', true).includes('MISSING_ITEM'));
  assert.ok(categoriesFor('DELIVERED', true).includes('DAMAGED_ITEM'));
  assert.ok(!categoriesFor('DELIVERED', true).includes('WHERE_IS_ORDER'));
  assert.ok(categoriesFor('OUT_FOR_DELIVERY', true).includes('WHERE_IS_ORDER'));
});

test('a cancelled order: only payment or other', () => {
  assert.deepEqual(categoriesFor('CANCELLED', true), ['PAYMENT_REFUND', 'OTHER']);
  assert.deepEqual(categoriesFor('REJECTED', false), ['PAYMENT_REFUND', 'OTHER']);
});

test('photos for wrong or damaged items; items for every item problem', () => {
  assert.equal(needsPhoto('DAMAGED_ITEM'), true);
  assert.equal(needsPhoto('MISSING_ITEM'), false);
  assert.equal(needsItems('MISSING_ITEM'), true);
  assert.equal(needsItems('PAYMENT_REFUND'), false);
});
