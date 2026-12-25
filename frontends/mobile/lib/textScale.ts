/**
 * Layout rules for the phone's text size (Android Settings → Font size).
 * Medicine identity (name, strength, pack) must stay readable at large text,
 * so the grid drops columns instead of cutting names.
 */

/** Text size from which rows stack and names are never cut. */
export const LARGE_TEXT = 1.3;
/** Narrowest tile that fits a name, price and Add at normal text (dp). */
const MIN_TILE_DP = 104;

/** Medicine grid columns for this window width (dp) and text size. */
export function gridColumns(fontScale: number, windowWidth: number, sidePadding = 24, gap = 8): 1 | 2 | 3 {
  const minTile = MIN_TILE_DP * Math.max(1, fontScale || 1);
  const usable = windowWidth - sidePadding;
  for (const n of [3, 2] as const) if ((usable - gap * (n - 1)) / n >= minTile) return n;
  return 1;
}

/** Lines a medicine name may take: a little room in a 3-column grid, otherwise never cut. */
export function nameLines(columns: number): number | undefined {
  return columns >= 3 ? 3 : undefined;
}

/** Tile width cap for the grid (FlatList columns share a row). */
export function tileMaxWidth(columns: number): '32.4%' | '49%' | '100%' {
  return columns >= 3 ? '32.4%' : columns === 2 ? '49%' : '100%';
}

export const isLargeText = (fontScale: number) => (fontScale || 1) >= LARGE_TEXT;
