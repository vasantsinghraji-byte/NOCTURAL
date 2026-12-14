/**
 * A moment as people say it, in India time: "11:27 pm" today, "tomorrow,
 * 11:27 pm", or "15 Dec, 11:27 pm". A bare time for tomorrow read as "now"
 * (a request made at 11:27 pm "replied by 11:27 pm"), so the day is added
 * whenever it isn't today.
 */
const IST_MS = 330 * 60000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_MS = 86400000;

const istDayNumber = (ms: number) => Math.floor((ms + IST_MS) / DAY_MS);

function clock(ms: number) {
  const x = new Date(ms + IST_MS);
  const h = x.getUTCHours();
  return `${((h + 11) % 12) + 1}:${String(x.getUTCMinutes()).padStart(2, '0')} ${h >= 12 ? 'pm' : 'am'}`;
}

export function fmtWhen(iso: string, now: number = Date.now()): string {
  const ms = new Date(iso).getTime();
  if (!Number.isFinite(ms)) return '';
  const days = istDayNumber(ms) - istDayNumber(now);
  if (days === 0) return clock(ms);
  if (days === 1) return `tomorrow, ${clock(ms)}`;
  const x = new Date(ms + IST_MS);
  return `${x.getUTCDate()} ${MONTHS[x.getUTCMonth()]}, ${clock(ms)}`;
}
