/**
 * Keeps the medicine carts when Android closes the app (lib/cart.tsx saves them,
 * encrypted on the phone). One cart per pharmacy, so switching stores never
 * loses one. Only for the same account, and each store's cart only for a day:
 * another person signing in on the phone never sees them, and an old basket
 * isn't sprung on anyone. Anything that doesn't look right is dropped.
 */

export const CART_KEY = 'nabz.cart.v1'; // key kept from the one-cart version; the saved value says v: 2
export const CART_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const MAX_STORES = 5;
const MAX_LINES = 50;
const MAX_QTY = 20;
const ID = /^[a-f0-9]{24}$/;

type Lines = Record<string, number>;
/** Each store's lines and when they last changed. */
export type StoreCarts = Record<string, { cart: Lines; at: number }>;

/** Who the carts belong to (signed out = nobody, nothing is saved). */
export const cartOwner = (session: { kind: string; email: string } | null | undefined): string | null =>
  session && session.kind === 'patient' && session.email ? `patient:${session.email.trim().toLowerCase()}` : null;

/**
 * Set one store's lines. An empty cart removes that store. Past MAX_STORES the
 * store changed longest ago goes (never the one being set).
 */
export function putStoreCart(carts: StoreCarts, storeId: string, lines: Lines, now: number): StoreCarts {
  const next = { ...carts };
  if (!Object.keys(lines).length) {
    if (!(storeId in next)) return carts;
    delete next[storeId];
    return next;
  }
  next[storeId] = { cart: lines, at: now };
  const others = Object.keys(next).filter((id) => id !== storeId).sort((a, b) => next[a].at - next[b].at);
  while (others.length >= MAX_STORES) delete next[others.shift() as string];
  return next;
}

/** Units per store, for the store chips and the note about other carts. */
export function storeCounts(carts: StoreCarts): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, c] of Object.entries(carts)) out[id] = Object.values(c.cart).reduce((a, b) => a + b, 0);
  return out;
}

/** Text to save, or null when there is nothing worth keeping. */
export function encodeCarts(owner: string | null, active: string | null, carts: StoreCarts): string | null {
  if (!owner || !Object.keys(carts).length) return null;
  return JSON.stringify({ v: 2, owner, active: active && carts[active] ? active : null, carts });
}

function cleanLines(raw: unknown): Lines {
  const cart: Lines = {};
  const entries = Object.entries((raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>).slice(0, MAX_LINES);
  for (const [id, qty] of entries) {
    if (ID.test(id) && typeof qty === 'number' && Number.isInteger(qty) && qty >= 1) cart[id] = Math.min(MAX_QTY, qty);
  }
  return cart;
}

/**
 * The saved carts, if they belong to this account; each store's cart only if
 * recent and well formed. Reads the old one-cart format too.
 */
export function decodeCarts(raw: string | null | undefined, owner: string | null, now: number): { active: string | null; carts: StoreCarts } | null {
  if (!raw || !owner) return null;
  let v: any;
  try { v = JSON.parse(raw); } catch { return null; }
  if (!v || typeof v !== 'object' || v.owner !== owner) return null;
  const entries: Array<[unknown, any]> = v.v === 2
    ? Object.entries(v.carts && typeof v.carts === 'object' ? v.carts : {})
    : [[v.storeId, { cart: v.cart, at: v.at }]]; // the one-cart format
  const carts: StoreCarts = {};
  for (const [id, entry] of entries.slice(0, MAX_STORES)) {
    if (typeof id !== 'string' || !ID.test(id) || !entry) continue;
    const at = entry.at;
    if (typeof at !== 'number' || now - at > CART_MAX_AGE_MS || at > now + 60 * 1000) continue;
    const cart = cleanLines(entry.cart);
    if (Object.keys(cart).length) carts[id] = { cart, at };
  }
  if (!Object.keys(carts).length) return null;
  const wanted = v.v === 2 ? v.active : v.storeId;
  return { active: typeof wanted === 'string' && carts[wanted] ? wanted : null, carts };
}

/** Drop lines the store no longer lists (they can't be ordered or shown). */
export function keepListed(cart: Record<string, number>, listedIds: Iterable<string>): Record<string, number> {
  const listed = new Set(listedIds);
  const next: Record<string, number> = {};
  for (const [id, qty] of Object.entries(cart)) if (listed.has(id)) next[id] = qty;
  return Object.keys(next).length === Object.keys(cart).length ? cart : next;
}

export interface CartChange { id: string; from: number; to: number }

/**
 * Fit the cart to what the store can sell now: sold-out or unlisted lines go,
 * quantities above the stock come down. Returns the same cart object when nothing changed.
 */
export function fitToStock(cart: Record<string, number>, rows: Array<{ id: string; inStock: boolean; maxQty?: number }>): { cart: Record<string, number>; changes: CartChange[] } {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const next: Record<string, number> = {};
  const changes: CartChange[] = [];
  for (const [id, qty] of Object.entries(cart)) {
    const row = byId.get(id);
    const allowed = !row || !row.inStock ? 0 : Math.min(qty, row.maxQty ?? qty);
    if (allowed > 0) next[id] = allowed;
    if (allowed !== qty) changes.push({ id, from: qty, to: allowed });
  }
  return { cart: changes.length ? next : cart, changes };
}

/** The server said some lines can't be filled (OUT_OF_STOCK details): set them to what is left. */
export function applyShortfall(cart: Record<string, number>, short: Array<{ medicineId: string; available: number }>): { cart: Record<string, number>; changes: CartChange[] } {
  const next = { ...cart };
  const changes: CartChange[] = [];
  for (const s of short) {
    const from = next[s.medicineId] || 0;
    const to = Math.max(0, Math.min(from, Math.floor(s.available)));
    if (to === from) continue;
    if (to > 0) next[s.medicineId] = to; else delete next[s.medicineId];
    changes.push({ id: s.medicineId, from, to });
  }
  return { cart: changes.length ? next : cart, changes };
}
