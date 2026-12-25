import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mixHex } from './color';

test('mixHex gives the colour halfway between two', () => {
  assert.equal(mixHex('#000000', '#ffffff'), '#808080');
  assert.equal(mixHex('#ff4d7e', '#a80d47'), '#d42d63');
  assert.equal(mixHex('#12b5a5', '#12b5a5'), '#12b5a5');
});

test('mixHex falls back to the first colour when one is not #rrggbb', () => {
  assert.equal(mixHex('#e5175e', 'rgba(0,0,0,0.5)'), '#e5175e');
});
