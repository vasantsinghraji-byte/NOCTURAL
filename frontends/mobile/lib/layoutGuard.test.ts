/**
 * Layout rules from the 23 Dec QA report that live in screen code, checked in
 * the source (like keyboardGuard.test.ts). Run: npm test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');
const files = (dir: string): string[] => readdirSync(join(root, dir)).flatMap((n) => {
  const rel = join(dir, n);
  return statSync(join(root, rel)).isDirectory() ? files(rel) : /\.tsx$/.test(n) ? [rel] : [];
});

test('U01: the offline bar sits in the layout around the navigator, never floating over screens', () => {
  const layout = read('app/_layout.tsx');
  assert.match(layout, /<OfflineArea>\s*<KeyboardAvoidingView[^>]*>\s*<Stack/);
  const banner = read('lib/OfflineBanner.tsx');
  assert.doesNotMatch(banner, /position:\s*'absolute'/);
  assert.match(banner, /SafeAreaInsetsContext\.Provider value=\{below\}/);
});

test('U03: white status-bar icons only on screens with a dark brand background', () => {
  // Screens whose top is the brand colour or gradient (dark in both themes).
  const allowed = new Set(['app/welcome.tsx', 'app/(partner)/staff.tsx', 'lib/BrandHeader.tsx'].map((f) => join(f)));
  const light = [...files('app'), ...files('lib')].filter((f) => /<StatusBar style="light"/.test(read(f)));
  assert.deepEqual(light.filter((f) => !allowed.has(f)), []);
});

test('U04: show-password and forgot-password have 48 dp real touch areas', () => {
  assert.match(read('lib/fields.tsx'), /eye: \{ minWidth: 48, minHeight: 48/);
  assert.match(read('app/login.tsx'), /inlineLinkHit: \{ minHeight: 48/);
});

test('D302: the cart sheet never grows past the screen; its list shrinks and scrolls', () => {
  assert.match(read('lib/marketUI.tsx'), /maxHeight: height - insets\.top - 8/);
  assert.match(read('app/(tabs)/pharmacy.tsx'), /<ScrollView style=\{\{ maxHeight: 520, flexShrink: 1 \}\}/);
});

test('U05: the two partner availability switches say what each controls', () => {
  assert.match(read('app/(partner)/staff.tsx'), /Visit-me-now requests/);
  assert.match(read('lib/ShopOverview.tsx'), /Scheduled bookings/);
  assert.match(read('lib/ShopOverview.tsx'), /Separate from Go online/);
});
