/**
 * Product photos on tiles (lib/productPhoto.ts).
 * Run: npm test (in frontends/mobile)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { photoUrl } from './productPhoto.ts';

test('uses the first https photo and ignores other schemes', () => {
  assert.equal(photoUrl(['http://x/a.jpg', ' https://cdn.example/b.png ', 'https://cdn.example/c.png']), 'https://cdn.example/b.png');
  assert.equal(photoUrl(['file:///sdcard/a.jpg', 'data:image/png;base64,AAAA', 'javascript:alert(1)']), undefined);
});

test('no photos means the drawn pack is used', () => {
  assert.equal(photoUrl(undefined), undefined);
  assert.equal(photoUrl([]), undefined);
});
