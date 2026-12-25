/**
 * The saved-medicines list (hearts), as pure functions so it can be tested
 * with node --test: newest first, no duplicates, capped.
 */
export const WISHLIST_MAX = 100;

export function toggleSaved(list: string[], id: string): string[] {
  return list.includes(id) ? list.filter((x) => x !== id) : [id, ...list].slice(0, WISHLIST_MAX);
}

export function decodeSaved(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.length > 0))].slice(0, WISHLIST_MAX) : [];
  } catch {
    return [];
  }
}

/**
 * Signing in: hearts tapped on this phone come first, then the account's list,
 * without duplicates and capped (ids not in the catalogue are dropped by the API).
 */
export function mergeSaved(local: string[], account: string[]): string[] {
  return [...new Set([...local, ...account])].slice(0, WISHLIST_MAX);
}
