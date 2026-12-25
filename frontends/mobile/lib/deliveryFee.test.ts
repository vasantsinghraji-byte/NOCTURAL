/**
 * The "Includes … fee" note under the delivery fee (shared/src/deliveryFee.ts).
 * Run: npm test (in frontends/mobile)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deliveryFeeExtras } from '../../shared/src/deliveryFee.ts';

const quote = (deliveryFee: number, surgeAmount: number, nightSurcharge: number, waiver: 'MEMBER' | 'FREE_ABOVE' | null = null) => ({
  deliveryFee,
  breakdown: { base: 25, distanceKm: 2, chargedKm: 3, distanceCharge: 0, surgeMultiplier: 1, surgeAmount, nightSurcharge, freeDeliveryAbove: 299, amountToFreeDelivery: 0, waiver }
});

test('free delivery (Nabz Plus) shows no "Includes" note, even at night', () => {
  assert.deepEqual(deliveryFeeExtras(quote(0, 0, 20, 'MEMBER')), []);
  assert.deepEqual(deliveryFeeExtras(quote(0, 5, 20, 'MEMBER')), []);
});

test('a paid fee lists the busy-hours and late-night parts it includes', () => {
  assert.deepEqual(deliveryFeeExtras(quote(45, 0, 20)), [{ label: 'late-night fee', amount: 20 }]);
  assert.deepEqual(deliveryFeeExtras(quote(52, 7, 20)), [{ label: 'busy-hours fee', amount: 7 }, { label: 'late-night fee', amount: 20 }]);
  // Free above ₹299 but at night: only the night part is charged, and said so.
  assert.deepEqual(deliveryFeeExtras(quote(20, 0, 20, 'FREE_ABOVE')), [{ label: 'late-night fee', amount: 20 }]);
});

test('no quote yet, or a plain fee: no note', () => {
  assert.deepEqual(deliveryFeeExtras(undefined), []);
  assert.deepEqual(deliveryFeeExtras(quote(25, 0, 0)), []);
});
