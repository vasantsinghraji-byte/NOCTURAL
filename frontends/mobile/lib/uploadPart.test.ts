import assert from 'node:assert/strict';
import test from 'node:test';
import { uploadPart } from './uploadPart';

const bytes = new Uint8Array([0xff, 0xd8, 0xff]);
const read = async (uri: string) => { assert.equal(uri, 'file:///cache/rx.jpg'); return bytes; };

test('the part has no uri (Expo fetch rejects that shape) and reads the file bytes', async () => {
  const p = uploadPart({ uri: 'file:///cache/rx.jpg', name: 'rx.jpg', type: 'image/jpeg' }, read);
  assert.equal('uri' in p, false);
  assert.equal(p.name, 'rx.jpg');
  assert.equal(p.type, 'image/jpeg');
  assert.deepEqual(await p.bytes(), bytes);
});

test('it matches the branch Expo fetch sends: an object with bytes(), a string name and type', () => {
  const p = uploadPart({ uri: 'file:///cache/rx.jpg', name: 'rx.jpg', type: 'image/jpeg' }, read) as object;
  assert.equal(typeof p === 'object' && 'bytes' in p, true);
  assert.equal(typeof (p as any).name, 'string');
  assert.equal(typeof (p as any).type, 'string');
});

test('missing name and type fall back; unsafe characters in names are replaced', () => {
  assert.equal(uploadPart({ uri: 'file:///a' }, read, 'photo.jpg').name, 'photo.jpg');
  assert.equal(uploadPart({ uri: 'file:///a' }, read).type, 'application/octet-stream');
  assert.equal(uploadPart({ uri: 'file:///a', name: 'my "rx"/1.pdf' }, read).name, 'my_rx_1.pdf');
});

test('no file chosen is a clear error', () => {
  assert.throws(() => uploadPart({ uri: '' }, read), /No file was chosen/);
});

test('no upload call in the app passes the old { uri } object', async () => {
  const { readdirSync, readFileSync, statSync } = await import('node:fs');
  const { join } = await import('node:path');
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const n of readdirSync(dir)) {
      const p = join(dir, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.tsx?$/.test(n) && !n.includes('.test.') && n !== 'uploadPart.ts') files.push(p);
    }
  };
  walk(join(__dirname, '..', 'app'));
  walk(__dirname);
  const bad = /api\.(upload\w*|createPartnerPost)\([^)]*\{\s*uri\b|\bfile:\s*\{\s*uri\b/;
  const offenders = files.filter((f) => bad.test(readFileSync(f, 'utf8')));
  assert.deepEqual(offenders, []);
});
