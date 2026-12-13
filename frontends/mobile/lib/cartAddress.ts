import type { SavedAddress } from '@medrush/shared';

/**
 * Which saved address to fill in at checkout, so the customer doesn't type it
 * again. Without a GPS fix: the default (or first) saved address. With one:
 * only a saved address within NEAR_KM of where the phone is, so someone at
 * work isn't sent "Home" by mistake. Null: leave the fields for them.
 */
export const NEAR_KM = 1.5;

type Point = { lat: number; lng: number };

const hasPoint = (a: SavedAddress) => Number.isFinite(Number(a.coordinates?.lat)) && Number.isFinite(Number(a.coordinates?.lng));

export function km(a: Point, b: Point): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

/** Saved addresses the cart can deliver to: a street, a 6-digit pincode and a map point. */
export const deliverableAddresses = (saved?: SavedAddress[]) =>
  (saved || []).filter((a) => (a.street || '').trim() && /^\d{6}$/.test(a.pincode || '') && hasPoint(a));

export function pickCartAddress(saved: SavedAddress[] | undefined, gps: Point | null): SavedAddress | null {
  const usable = deliverableAddresses(saved);
  if (!usable.length) return null;
  if (!gps) return usable.find((a) => a.isDefault) || usable[0];
  const near = usable
    .map((a) => ({ a, d: km(gps, { lat: Number(a.coordinates!.lat), lng: Number(a.coordinates!.lng) }) }))
    .filter((x) => x.d <= NEAR_KM)
    .sort((x, y) => x.d - y.d || Number(!!y.a.isDefault) - Number(!!x.a.isDefault));
  return near.length ? near[0].a : null;
}

/** "House 12, Ashok Marg, Landmark" as one line for the form. */
export const addressLine = (a: SavedAddress) => [a.street, a.landmark].filter((x) => x && x.trim()).join(', ');
