import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WISHLIST_MAX, decodeSaved, toggleSaved } from './wishlistList';

test('a heart adds a medicine to the front, a second tap removes it', () => {
  assert.deepEqual(toggleSaved(['a'], 'b'), ['b', 'a']);
  assert.deepEqual(toggleSaved(['b', 'a'], 'b'), ['a']);
});

test('the list stays capped', () => {
  const full = Array.from({ length: WISHLIST_MAX }, (_, i) => `m${i}`);
  const next = toggleSaved(full, 'new');
  assert.equal(next.length, WISHLIST_MAX);
  assert.equal(next[0], 'new');
});

test('a damaged saved list reads as empty or cleaned', () => {
  assert.deepEqual(decodeSaved(null), []);
  assert.deepEqual(decodeSaved('not json'), []);
  assert.deepEqual(decodeSaved('{"a":1}'), []);
  assert.deepEqual(decodeSaved('["a","a",3,"","b"]'), ['a', 'b']);
});
