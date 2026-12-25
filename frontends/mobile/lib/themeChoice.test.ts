import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseThemePref } from './themeChoice';

test('a saved light or dark choice is kept', () => {
  assert.equal(parseThemePref('light'), 'light');
  assert.equal(parseThemePref('dark'), 'dark');
});

test('anything else follows the phone', () => {
  for (const raw of [null, undefined, '', 'DARK', 'blue']) assert.equal(parseThemePref(raw), 'system');
});
