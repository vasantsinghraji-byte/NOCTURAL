import { test } from 'node:test';
import assert from 'node:assert/strict';
import { statusTone, statusWords } from './statusTone';

test('statusTone groups visit and order statuses', () => {
  assert.equal(statusTone('EN_ROUTE'), 'live');
  assert.equal(statusTone('OUT_FOR_DELIVERY'), 'live');
  assert.equal(statusTone('COMPLETED'), 'done');
  assert.equal(statusTone('DELIVERED'), 'done');
  assert.equal(statusTone('CANCELLED'), 'stopped');
  assert.equal(statusTone('REJECTED'), 'stopped');
  assert.equal(statusTone('REQUESTED'), 'waiting');
  assert.equal(statusTone(undefined), 'waiting');
  assert.equal(statusTone('something_new'), 'waiting');
});

test('statusWords turns a code into words', () => {
  assert.equal(statusWords('OUT_FOR_DELIVERY'), 'Out for delivery');
  assert.equal(statusWords('ACCEPTED'), 'Accepted');
  assert.equal(statusWords(''), '');
});
