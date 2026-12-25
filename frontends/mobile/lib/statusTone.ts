/**
 * The colour family of a booking or order status, for its chip:
 * live (someone is on it now), waiting (booked, not started), done, stopped
 * (cancelled, rejected, failed). Unknown codes count as waiting.
 */
export type StatusTone = 'live' | 'waiting' | 'done' | 'stopped';

const LIVE = new Set(['EN_ROUTE', 'IN_PROGRESS', 'ACCEPTED', 'PREPARING', 'READY_FOR_PICKUP', 'OUT_FOR_DELIVERY', 'PICKED_UP']);
const DONE = new Set(['COMPLETED', 'DELIVERED']);
const STOPPED = new Set(['CANCELLED', 'REJECTED', 'FAILED', 'EXPIRED', 'NO_SHOW']);

export function statusTone(status?: string): StatusTone {
  const s = (status || '').toUpperCase();
  if (LIVE.has(s)) return 'live';
  if (DONE.has(s)) return 'done';
  if (STOPPED.has(s)) return 'stopped';
  return 'waiting';
}

/** "OUT_FOR_DELIVERY" → "Out for delivery". */
export const statusWords = (status?: string) => {
  const w = (status || '').replace(/_/g, ' ').toLowerCase();
  return w.charAt(0).toUpperCase() + w.slice(1);
};
