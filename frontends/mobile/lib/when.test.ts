/** Times with their day (lib/when.ts). Run: npm test (in frontends/mobile) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtWhen } from './when';

// 13 Dec 2026, 11:27 pm in India = 17:57 UTC.
const NOW = Date.parse('2026-12-13T17:57:00Z');

test('today: just the time', () => {
  assert.equal(fmtWhen('2026-12-13T18:12:00Z', NOW), '11:42 pm');
});

test('a 24-hour deadline set at 11:27 pm says tomorrow (the bug seen on the phone)', () => {
  assert.equal(fmtWhen('2026-12-14T17:57:00Z', NOW), 'tomorrow, 11:27 pm');
});

test('past midnight India time counts as tomorrow, even if UTC is still today', () => {
  assert.equal(fmtWhen('2026-12-13T18:45:00Z', NOW), 'tomorrow, 12:15 am');
});

test('further away: the date', () => {
  assert.equal(fmtWhen('2026-12-16T04:30:00Z', NOW), '16 Dec, 10:00 am');
});

test('nonsense in, nothing out', () => {
  assert.equal(fmtWhen('not a date', NOW), '');
});
