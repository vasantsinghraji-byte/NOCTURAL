/**
 * When a bottom sheet dragged down by its handle should close (lib/motion.tsx
 * useSheetDrag): pulled past a third of its height (at most 140 px, so tall sheets
 * don't need a long pull), or flicked down. A short or upward pull springs back.
 */
export function shouldCloseSheet(dy: number, vy: number, sheetHeight: number): boolean {
  if (dy <= 0) return false;
  const distance = Math.min(140, Math.max(60, sheetHeight * 0.3));
  return dy > distance || (vy > 1.1 && dy > 24);
}
