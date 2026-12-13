/** Delivery time words (lib/eta.ts). Run: npm test (in frontends/mobile) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { etaLong, etaShort } from './eta';

test('near: minutes', () => {
  assert.equal(etaLong(32), '32 minutes');
  assert.equal(etaShort(32), '32 min');
});

test('over an hour: hours and minutes', () => {
  assert.equal(etaLong(75), '1 h 15 min');
  assert.equal(etaShort(120), '2 h');
});

test('far away (860 minutes on the phone): not a number', () => {
  assert.equal(etaLong(860), null);
  assert.equal(etaShort(860), 'Far');
});

test('unknown: the usual 30 minutes', () => {
  assert.equal(etaLong(null), '30 minutes');
  assert.equal(etaShort(undefined), '30 min');
});
