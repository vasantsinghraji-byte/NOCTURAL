const test = require('node:test');
const assert = require('node:assert/strict');
const { androidVersionCode, MAX_VERSION_CODE } = require('./versionCode');

test('local builds without NABZ_VERSION_CODE get 1', () => {
  assert.equal(androidVersionCode({}), 1);
  assert.equal(androidVersionCode({ NABZ_VERSION_CODE: '' }), 1);
});

test('the given code is used as it is (same commit → same code)', () => {
  assert.equal(androidVersionCode({ NABZ_VERSION_CODE: '2481' }), 2481);
  assert.equal(androidVersionCode({ NABZ_VERSION_CODE: String(MAX_VERSION_CODE) }), MAX_VERSION_CODE);
});

test('anything Google Play would refuse stops the build', () => {
  for (const bad of ['0', '-3', '12.5', 'abc', '1e3', String(MAX_VERSION_CODE + 1), '99999999999999999999']) {
    assert.throws(() => androidVersionCode({ NABZ_VERSION_CODE: bad }), /NABZ_VERSION_CODE/, bad);
  }
});
