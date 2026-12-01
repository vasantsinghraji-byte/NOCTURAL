/**
 * The keyboard must never cover the field being typed in.
 * Android 16+ (target SDK 36) draws every app edge to edge, so the system stops
 * shrinking the window for the keyboard (adjustResize). On the sign-in screen the
 * keyboard then hid the password field and the Sign in button. So:
 *   - the root layout pads every screen by the keyboard height on Android
 *   - a Modal is its own window (the root padding doesn't reach it): every Modal
 *     with a text field, or that renders other screens' content, pads itself
 * Run: npm test (in frontends/mobile)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(__dirname, '..');
const sources = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name);
  if (e.isDirectory()) return sources(p);
  return /\.tsx$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [p] : [];
});

test('the root layout pads every screen for the keyboard on Android', () => {
  const layout = fs.readFileSync(path.join(root, 'app', '_layout.tsx'), 'utf8');
  assert.match(layout, /<KeyboardAvoidingView style=\{\{ flex: 1 \}\} behavior=\{Platform\.OS === 'android' \? 'padding' : undefined\}>\s*<Stack/);
});

test('form screens scroll the focused field above the keyboard', () => {
  // Screen (17 screens: addresses, store settings…) and the forms with fields low down.
  for (const f of ['lib/marketUI.tsx', 'app/login.tsx', 'app/partner-apply.tsx', 'app/book.tsx', 'app/care/book.tsx']) {
    assert.match(fs.readFileSync(path.join(root, f), 'utf8'), /<FormScrollView\b/, f);
  }
});

test('every Modal with a text field pads itself for the keyboard', () => {
  const bad: string[] = [];
  for (const file of [...sources(path.join(root, 'app')), ...sources(path.join(root, 'lib'))]) {
    const src = fs.readFileSync(file, 'utf8');
    for (const m of src.matchAll(/<Modal[\s>][\s\S]*?<\/Modal>/g)) {
      const block = m[0];
      const hasInput = /<TextInput\b|\{children\}/.test(block);
      if (hasInput && !/<KeyboardAvoidingView behavior="padding"/.test(block)) {
        const line = src.slice(0, m.index).split('\n').length;
        bad.push(`${path.relative(root, file)}:${line}`);
      }
    }
  }
  assert.deepEqual(bad, []);
});
