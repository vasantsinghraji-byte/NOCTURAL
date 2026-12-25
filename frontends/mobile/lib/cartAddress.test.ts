/** Filling the checkout address from saved addresses (lib/cartAddress.ts). Run: npm test */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addressLine, pickCartAddress } from './cartAddress';

const home = { _id: 'h', label: 'Home', street: '12 Ashok Marg', landmark: 'Near temple', pincode: '302001', coordinates: { lat: 26.9124, lng: 75.7873 }, isDefault: true };
const work = { _id: 'w', label: 'Work', street: 'Tower B, Malviya Nagar', pincode: '302017', coordinates: { lat: 26.8549, lng: 75.8243 } };
const noPin = { _id: 'x', label: 'Old', street: 'Somewhere', coordinates: { lat: 26.9, lng: 75.8 } };

test('no GPS fix: the default saved address', () => {
  assert.equal(pickCartAddress([work, home], null)?._id, 'h');
});

test('at home: home; at work: work (not the default)', () => {
  assert.equal(pickCartAddress([home, work], { lat: 26.913, lng: 75.788 })?._id, 'h');
  assert.equal(pickCartAddress([home, work], { lat: 26.855, lng: 75.8245 })?._id, 'w');
});

test('somewhere else entirely: nothing filled in', () => {
  assert.equal(pickCartAddress([home, work], { lat: 24.88, lng: 74.62 }), null);
});

test('addresses without a pincode or map point are never used', () => {
  assert.equal(pickCartAddress([noPin], null), null);
  assert.equal(pickCartAddress([], null), null);
  assert.equal(pickCartAddress(undefined, null), null);
});

test('one line for the form', () => {
  assert.equal(addressLine(home), '12 Ashok Marg, Near temple');
  assert.equal(addressLine(work), 'Tower B, Malviya Nagar');
});
