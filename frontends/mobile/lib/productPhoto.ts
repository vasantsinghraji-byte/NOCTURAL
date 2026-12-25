/** Our own catalogue photos are stored as API paths (see the admin Medicines panel). */
const OWN_PHOTO = /^\/api\/v1\/pharmacy\/medicine-photos\/[a-f0-9]{24}\/[A-Za-z0-9_-]+$/i;

/**
 * The product photo to show: the first https address, or one of our own
 * medicine-photo paths resolved against the API's https origin. Never local
 * files, data: or other schemes.
 */
export function photoUrl(images?: string[], apiOrigin?: string): string | undefined {
  const origin = /^https:\/\//i.test(apiOrigin || '') ? apiOrigin!.replace(/\/+$/, '') : undefined;
  for (const raw of images || []) {
    if (typeof raw !== 'string') continue;
    const x = raw.trim();
    if (/^https:\/\//i.test(x)) return x;
    if (origin && OWN_PHOTO.test(x)) return `${origin}${x}`;
  }
  return undefined;
}
