/** Large-text layout rules (lib/textScale.ts). Run: npm test */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gridColumns, isLargeText, nameLines, tileMaxWidth } from './textScale';

test('the 360 dp test phone (report U06): 3 columns at normal text, fewer as text grows', () => {
  assert.equal(gridColumns(1.0, 360), 3);
  assert.equal(gridColumns(1.3, 360), 2);
  assert.equal(gridColumns(1.5, 360), 2);
  assert.equal(gridColumns(2.0, 360), 1);
});

test('wider phones keep more columns for longer', () => {
  assert.equal(gridColumns(1.0, 411), 3);
  assert.equal(gridColumns(1.8, 411), 2);
  assert.equal(gridColumns(2.0, 411), 1);
  assert.equal(gridColumns(2.0, 480), 2); // the 480 dp emulator
});

test('odd inputs fall back safely', () => {
  assert.equal(gridColumns(0, 360), 3); // unknown scale = normal
  assert.equal(gridColumns(0.85, 360), 3); // smaller text never adds a 4th column
  assert.equal(gridColumns(1, 200), 1);
});

test('names are only limited in a 3-column grid; tiles fill their share of the row', () => {
  assert.equal(nameLines(3), 3);
  assert.equal(nameLines(2), undefined);
  assert.equal(nameLines(1), undefined);
  assert.deepEqual([3, 2, 1].map(tileMaxWidth), ['32.4%', '49%', '100%']);
});

test('large text starts at 130%', () => {
  assert.equal(isLargeText(1.29), false);
  assert.equal(isLargeText(1.3), true);
  assert.equal(isLargeText(0), false);
});
