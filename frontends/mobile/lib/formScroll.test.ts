/**
 * Scrolling the focused field above the keyboard (lib/formScroll.ts).
 * Run: npm test (in frontends/mobile)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { revealOffset } from './formScroll';

test('sign-in: the password field under the keyboard scrolls up with room for the button', () => {
  // Viewport shrank to 430 above the keyboard; password field at 480–530 in the content.
  assert.equal(revealOffset({ fieldTop: 480, fieldHeight: 50, scrollY: 0, viewport: 430 }), 480 + 50 + 96 - 430);
});

test('a field already in view with room below stays put', () => {
  assert.equal(revealOffset({ fieldTop: 100, fieldHeight: 50, scrollY: 0, viewport: 430 }), null);
});

test('a field above the view comes back to the top', () => {
  assert.equal(revealOffset({ fieldTop: 40, fieldHeight: 50, scrollY: 300, viewport: 430 }), 24);
});

test('a tall field never scrolls its own top out of view', () => {
  // Notes box 400 high in a 300 viewport: show its top, not the room under it.
  assert.equal(revealOffset({ fieldTop: 500, fieldHeight: 400, scrollY: 0, viewport: 300 }), 484);
});

test('no layout yet: do nothing', () => {
  assert.equal(revealOffset({ fieldTop: 500, fieldHeight: 50, scrollY: 0, viewport: 0 }), null);
});
