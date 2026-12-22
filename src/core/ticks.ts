/** Round tick values covering a range, and the decimals needed to print them. `counted` things have no halves. */
export function ticks(lo: number, hi: number, target: number, counted = false): { major: number[]; minor: number[]; decimals: number; step: number } {
  const span = hi - lo;
  if (!(span > 0)) return { major: [lo], minor: [], decimals: 0, step: 1 };
  const raw = Math.max(span / Math.max(1, target), counted ? 1 : 0);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const m = [1, 2, 2.5, 5, 10].find((k) => k * mag >= raw * 0.999 && !(counted && (k * mag) % 1)) ?? 10;
  const step = m * mag;
  const decimals = Math.max(0, -Math.floor(Math.log10(step) + 1e-9) + (m === 2.5 ? 1 : 0));
  const sub = counted && step < 10 ? step : m === 2 ? 4 : 5;
  const major: number[] = [];
  const minor: number[] = [];
  const small = step / sub;
  const eps = span * 1e-9;
  for (let k = Math.ceil((lo - eps) / small); k * small <= hi + eps; k++) {
    (k % sub === 0 ? major : minor).push(Number((k * small).toPrecision(12)));
  }
  return { major, minor, decimals, step };
}

export function logTicks(lo: number, hi: number): { major: number[]; minor: number[] } {
  const major: number[] = [];
  const minor: number[] = [];
  for (let d = Math.floor(Math.log10(lo)); d <= Math.ceil(Math.log10(hi)); d++) {
    for (let k = 1; k < 10; k++) {
      const v = k * 10 ** d;
      if (v >= lo * 0.9999 && v <= hi * 1.0001) (k === 1 ? major : minor).push(v);
    }
  }
  return { major, minor };
}
