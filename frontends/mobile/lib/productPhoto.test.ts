/**
 * Product photos on tiles (lib/productPhoto.ts).
 * Run: npm test (in frontends/mobile)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { photoUrl } from './productPhoto.ts';

const OWN = '/api/v1/pharmacy/medicine-photos/6b2e3c4028deb27b3e18fac6/bWVkaWNpbmUtcGhvdG9z';

test('uses the first https photo and ignores other schemes', () => {
  assert.equal(photoUrl(['http://x/a.jpg', ' https://cdn.example/b.png ', 'https://cdn.example/c.png']), 'https://cdn.example/b.png');
  assert.equal(photoUrl(['file:///sdcard/a.jpg', 'data:image/png;base64,AAAA', 'javascript:alert(1)']), undefined);
});

test('no photos means the placeholder is used', () => {
  assert.equal(photoUrl(undefined), undefined);
  assert.equal(photoUrl([]), undefined);
});

test('our uploaded photo paths resolve against the https API origin', () => {
  assert.equal(photoUrl([OWN], 'https://api.example/'), `https://api.example${OWN}`);
  assert.equal(photoUrl([OWN, 'https://cdn.example/b.png'], 'https://api.example'), `https://api.example${OWN}`);
});

test('other paths, or a non-https origin, are never used', () => {
  assert.equal(photoUrl([OWN], 'http://192.168.1.5:5000'), undefined);
  assert.equal(photoUrl([OWN]), undefined);
  assert.equal(photoUrl(['/api/v1/uploads/file?key=prescriptions/x.jpg'], 'https://api.example'), undefined);
  assert.equal(photoUrl([`${OWN}/../../x`], 'https://api.example'), undefined);
});
