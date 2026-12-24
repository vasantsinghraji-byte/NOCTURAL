/** The colour halfway between two #rrggbb colours. */
export function mixHex(a: string, b: string): string {
  const p = (h: string) => { const x = h.replace('#', ''); return [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16)); };
  const [x, y] = [p(a), p(b)];
  if ([...x, ...y].some((n) => Number.isNaN(n))) return a;
  return '#' + x.map((v, i) => Math.round((v + y[i]) / 2).toString(16).padStart(2, '0')).join('');
}
