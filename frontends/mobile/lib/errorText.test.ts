/** What a screen shows for an error (lib/errorText.ts, shared/src/connection.ts). Run: npm test */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { errorText, GENERIC_TEXT, OFFLINE_TEXT, isNetworkFailure } from './errorText';
import { ApiError } from '../../shared/src/api.ts';

// Wordings seen on phones and browsers (the first is the 23 Dec report, Expo SDK 58).
const offline = [
  'fetch failed: java.net.UnknownHostException: Unable to resolve host "tiuh3tvxsa.ap-south-1.awsapprunner.com": No address associated with hostname',
  'Network request failed',
  'Failed to fetch',
  'NetworkError when attempting to fetch resource.',
  'Load failed',
  'java.net.ConnectException: Failed to connect to /10.0.2.2:5000',
  'java.net.SocketTimeoutException: timeout',
  'Request timed out',
  'The Internet connection appears to be offline.'
];

test('every network wording becomes the same plain sentence', () => {
  for (const m of offline) {
    assert.equal(isNetworkFailure(new TypeError(m)), true, m);
    assert.equal(errorText(new Error(m)), OFFLINE_TEXT, m);
  }
});

test('an answer from the server is not a network failure, and its message is kept', () => {
  const e = new ApiError(409, 'This slot was just taken. Pick another time.');
  assert.equal(isNetworkFailure(e), false);
  assert.equal(errorText(e), 'This slot was just taken. Pick another time.');
  // even if the server's message mentions a timeout
  assert.equal(isNetworkFailure(new ApiError(504, 'Gateway timeout')), false);
});

test('technical text never reaches the screen', () => {
  for (const m of [
    'java.lang.IllegalStateException: closed',
    "undefined is not an object (evaluating 'x.items')",
    "Cannot read properties of undefined (reading 'map')",
    'x.map is not a function',
    'JSON Parse error: Unexpected token <',
    'Request to https://tiuh3tvxsa.ap-south-1.awsapprunner.com/api/v1/x failed',
    'Unsupported FormDataPart implementation at convertFormDataAsync (convertFormData.ts:77)'
  ]) assert.equal(errorText(new Error(m)), GENERIC_TEXT, m);
});

test('a cancelled request is not "offline"; empty errors get the generic sentence', () => {
  const abort = new Error('Aborted'); abort.name = 'AbortError';
  assert.equal(isNetworkFailure(abort), false);
  assert.equal(errorText(null), GENERIC_TEXT);
  assert.equal(errorText(new Error('  ')), GENERIC_TEXT);
});

test('ordinary messages written for people are kept', () => {
  assert.equal(errorText(new Error('Choose a file under 10 MB.')), 'Choose a file under 10 MB.');
});
