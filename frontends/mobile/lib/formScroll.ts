/**
 * Where a form's scroll view should scroll so the field being typed in is in
 * view with some room under it (the next field or the submit button), or null
 * when it already is. All values in layout units, relative to the scroll content.
 * Used by lib/FormScrollView.tsx once the keyboard is up.
 */
export function revealOffset({ fieldTop, fieldHeight, scrollY, viewport, below = 96 }: {
  fieldTop: number; fieldHeight: number; scrollY: number; viewport: number; below?: number;
}): number | null {
  if (!(viewport > 0)) return null;
  if (fieldTop < scrollY) return Math.max(0, fieldTop - 16); // above the view: bring it to the top
  const need = fieldTop + fieldHeight + below;
  if (need <= scrollY + viewport) return null;
  // Never scroll the field itself off the top, even when the room below doesn't fit.
  return Math.max(0, Math.min(need - viewport, fieldTop - 16));
}
