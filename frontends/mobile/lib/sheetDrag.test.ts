/** Bottom sheets close by dragging them down. Run: npm test (in frontends/mobile) */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { shouldCloseSheet } from './sheetDrag';

const root = path.join(__dirname, '..');
const sources = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name);
  if (e.isDirectory()) return sources(p);
  return /\.tsx$/.test(e.name) ? [p] : [];
});

test('every slide-up sheet can be dragged down to close', () => {
  const bad: string[] = [];
  for (const file of [...sources(path.join(root, 'app')), ...sources(path.join(root, 'lib'))]) {
    const src = fs.readFileSync(file, 'utf8');
    for (const m of src.matchAll(/<Modal[^>]*animationType="slide"[\s\S]*?<\/Modal>/g)) {
      if (!/<SheetHandle\b/.test(m[0])) bad.push(`${path.relative(root, file)}:${src.slice(0, m.index).split('\n').length}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('a long pull closes the sheet; a short one springs back', () => {
  assert.equal(shouldCloseSheet(150, 0.2, 800), true); // tall sheet: 140 px is enough
  assert.equal(shouldCloseSheet(100, 0.2, 800), false);
  assert.equal(shouldCloseSheet(100, 0.2, 300), true); // short sheet: a third of 300
  assert.equal(shouldCloseSheet(50, 0.2, 100), false); // never less than 60 px
});

test('a quick flick down closes it even when short', () => {
  assert.equal(shouldCloseSheet(30, 1.5, 800), true);
  assert.equal(shouldCloseSheet(10, 2, 800), false); // a tap that jittered isn't a flick
});

test('pulling up never closes it', () => {
  assert.equal(shouldCloseSheet(-200, -3, 800), false);
  assert.equal(shouldCloseSheet(0, 5, 800), false);
});
