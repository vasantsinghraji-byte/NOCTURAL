/** How much the customer saves against MRP on these cart lines (never negative per line), in whole rupees. */
export function mrpSavings(lines: Array<{ mrp?: number; sellingPrice: number; qty: number }>): number {
  const total = lines.reduce((sum, l) => {
    const per = typeof l.mrp === 'number' && l.mrp > l.sellingPrice ? l.mrp - l.sellingPrice : 0;
    return sum + per * Math.max(0, l.qty);
  }, 0);
  return Math.round(total);
}
