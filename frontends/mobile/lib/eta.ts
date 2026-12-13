/**
 * Delivery time as people say it. Past QUICK_LIMIT minutes the customer is
 * outside the area Nabz serves quickly ("860 minutes" is not a delivery
 * promise), so it reads as not available here instead of a number.
 */
export const QUICK_LIMIT = 120;

/** "32 minutes", "1 h 15 min", or null when it's too far for quick delivery. */
export function etaLong(min: number | null | undefined): string | null {
  if (min === null || min === undefined || !Number.isFinite(min)) return '30 minutes';
  const m = Math.max(1, Math.round(min));
  if (m > QUICK_LIMIT) return null;
  if (m < 60) return `${m} minutes`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${h} h ${rest} min` : `${h} h`;
}

/** Short badge: "32 min", "1 h 15 min", or "Far". */
export function etaShort(min: number | null | undefined): string {
  const long = etaLong(min);
  if (long === null) return 'Far';
  return long.replace(' minutes', ' min');
}
