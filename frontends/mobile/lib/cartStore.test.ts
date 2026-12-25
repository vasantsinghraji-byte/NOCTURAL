/**
 * Saved carts (lib/cartStore.ts): one per pharmacy, same account only, a day at
 * most per store, junk dropped. Run: npm test (in frontends/mobile)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CART_MAX_AGE_MS, MAX_STORES, applyShortfall, cartOwner, decodeCarts, encodeCarts, fitToStock, keepListed, putStoreCart, storeCounts, type StoreCarts } from './cartStore.ts';

const STORE = 'a'.repeat(24);
const STORE2 = 'e'.repeat(24);
const MED = 'b'.repeat(24);
const MED2 = 'c'.repeat(24);
const me = cartOwner({ kind: 'patient', email: 'Savitri@Example.com ' });
const now = 1_800_000_000_000;
const storeId = (i: number) => i.toString(16).padStart(24, '0');

test('switching pharmacy keeps the first cart (report P201)', () => {
  let carts: StoreCarts = {};
  carts = putStoreCart(carts, STORE, { [MED]: 1 }, now); // Crocin at store 1
  carts = putStoreCart(carts, STORE2, {}, now + 1); // open store 2, add nothing
  assert.deepEqual(carts[STORE].cart, { [MED]: 1 });
  carts = putStoreCart(carts, STORE2, { [MED2]: 2 }, now + 2); // add at store 2
  assert.deepEqual(storeCounts(carts), { [STORE]: 1, [STORE2]: 2 });
});

test('an emptied cart (order placed) removes only that store', () => {
  let carts = putStoreCart(putStoreCart({}, STORE, { [MED]: 1 }, now), STORE2, { [MED2]: 1 }, now);
  carts = putStoreCart(carts, STORE2, {}, now + 1);
  assert.deepEqual(Object.keys(carts), [STORE]);
  assert.equal(putStoreCart(carts, STORE2, {}, now + 2), carts); // nothing to remove: same object
});

test(`at most ${MAX_STORES} stores: the one changed longest ago goes, never the one being set`, () => {
  let carts: StoreCarts = {};
  for (let i = 1; i <= MAX_STORES; i++) carts = putStoreCart(carts, storeId(i), { [MED]: 1 }, now + i);
  carts = putStoreCart(carts, storeId(1), { [MED]: 2 }, now + 10); // store 1 touched again
  carts = putStoreCart(carts, storeId(99), { [MED]: 1 }, now + 11);
  assert.equal(Object.keys(carts).length, MAX_STORES);
  assert.ok(carts[storeId(1)] && carts[storeId(99)]);
  assert.equal(carts[storeId(2)], undefined); // oldest untouched one
});

test('saved carts come back for the same account, with the open store', () => {
  const carts = putStoreCart(putStoreCart({}, STORE, { [MED]: 2 }, now), STORE2, { [MED2]: 1 }, now);
  const raw = encodeCarts(me, STORE2, carts);
  assert.deepEqual(decodeCarts(raw, cartOwner({ kind: 'patient', email: 'savitri@example.com' }), now + 1000), { active: STORE2, carts });
});

test('another account on the same phone never sees them, and signed-out users save nothing', () => {
  const raw = encodeCarts(me, STORE, putStoreCart({}, STORE, { [MED]: 2 }, now));
  assert.equal(decodeCarts(raw, cartOwner({ kind: 'patient', email: 'someone@else.com' }), now), null);
  assert.equal(decodeCarts(raw, null, now), null);
  assert.equal(cartOwner({ kind: 'pharmacy', email: 'store@x.com' }), null);
  assert.equal(encodeCarts(null, STORE, putStoreCart({}, STORE, { [MED]: 1 }, now)), null);
  assert.equal(encodeCarts(me, STORE, {}), null);
});

test('each store expires on its own after a day', () => {
  const carts = putStoreCart(putStoreCart({}, STORE, { [MED]: 1 }, now), STORE2, { [MED]: 1 }, now + CART_MAX_AGE_MS / 2);
  const back = decodeCarts(encodeCarts(me, STORE, carts), me, now + CART_MAX_AGE_MS + 1);
  assert.deepEqual(Object.keys(back?.carts || {}), [STORE2]);
  assert.equal(back?.active, null); // the open store's cart expired
});

test('the old one-cart save is read', () => {
  const raw = JSON.stringify({ owner: me, storeId: STORE, at: now, cart: { [MED]: 2 } });
  assert.deepEqual(decodeCarts(raw, me, now + 1000), { active: STORE, carts: { [STORE]: { cart: { [MED]: 2 }, at: now } } });
});

test('damaged or odd data is dropped line by line, quantities capped', () => {
  const raw = JSON.stringify({ v: 2, owner: me, active: STORE, carts: {
    [STORE]: { at: now, cart: { [MED]: 99, bad: 1, [MED2]: 0, ['d'.repeat(24)]: 1.5 } },
    '../x': { at: now, cart: { [MED]: 1 } },
    [STORE2]: { at: now + 10 * 60 * 1000, cart: { [MED]: 1 } } // from the future
  } });
  assert.deepEqual(decodeCarts(raw, me, now), { active: STORE, carts: { [STORE]: { cart: { [MED]: 20 }, at: now } } });
  assert.equal(decodeCarts('not json', me, now), null);
});

test('lines the store no longer lists are dropped; an unchanged cart is the same object', () => {
  const cart = { [MED]: 1, [MED2]: 2 };
  assert.deepEqual(keepListed(cart, [MED]), { [MED]: 1 });
  assert.equal(keepListed(cart, [MED, MED2]), cart);
});


test('the cart fits what the store can sell: sold-out lines go, extra units come down', () => {
  const cart = { [MED]: 3, [MED2]: 2, ['d'.repeat(24)]: 1 };
  const out = fitToStock(cart, [{ id: MED, inStock: true, maxQty: 1 }, { id: MED2, inStock: false }]);
  assert.deepEqual(out.cart, { [MED]: 1 });
  assert.deepEqual(out.changes, [{ id: MED, from: 3, to: 1 }, { id: MED2, from: 2, to: 0 }, { id: 'd'.repeat(24), from: 1, to: 0 }]);
  const same = { [MED]: 1 };
  assert.equal(fitToStock(same, [{ id: MED, inStock: true, maxQty: 5 }]).cart, same);
});

test('a checkout that lost the race sets those lines to what is left', () => {
  const out = applyShortfall({ [MED]: 1, [MED2]: 5 }, [{ medicineId: MED, available: 0 }, { medicineId: MED2, available: 3 }]);
  assert.deepEqual(out.cart, { [MED2]: 3 });
  assert.deepEqual(out.changes, [{ id: MED, from: 1, to: 0 }, { id: MED2, from: 5, to: 3 }]);
});
