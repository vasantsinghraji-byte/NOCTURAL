/** A product photo only from an https address (no local files, data: or other schemes). */
export function photoUrl(images?: string[]): string | undefined {
  const u = images?.find((x) => typeof x === 'string' && /^https:\/\//i.test(x.trim()));
  return u ? u.trim() : undefined;
}
