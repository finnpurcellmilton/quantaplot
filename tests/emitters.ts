export const STEP = 0.1;
export const N = 2000;

/** Rates of 400 emitters, each standing for the same share of the light at time zero. */
export function emitters(shape: "lognormal" | "gamma", tau: number, width: number): number[] {
  // the share of emitters below each rate, added up on a fine grid of ln k
  const grid = Array.from({ length: 20001 }, (_, i) => -12 + (i * 18) / 20000);
  const r2 = width ** 2;
  const dense = grid.map((u) => (shape === "lognormal" ? Math.exp(-0.5 * (u / width) ** 2) : Math.exp(u / r2 - Math.exp(u) / r2 + 1 / r2)));
  const all = dense.reduce((a, b) => a + b, 0);
  const out: number[] = [];
  let sum = 0;
  dense.forEach((v, i) => {
    sum += v / all;
    while (out.length < 400 && sum > (out.length + 0.5) / 400) out.push(Math.exp(grid[i]) / tau);
  });
  return out;
}

/** The light of many emitters after a pulse at channel 150, added up one emitter at a time, and the response to go with it. */
export function glow(rates: number[], width = 4, move = 0): { mean: Float64Array; pulse: Float64Array } {
  const at = (middle: number) => Float64Array.from({ length: N }, (_, i) => Math.exp(-0.5 * ((i - middle) / width) ** 2));
  const [own, pulse] = [at(150 + move), at(150)];
  const mean = new Float64Array(N);
  for (const k of rates) {
    const e = Math.exp(-k * STEP);
    let v = 0;
    for (let i = 0; i < N; i++) {
      v = e * (v + (i ? own[i - 1] / 2 : 0)) + own[i] / 2;
      mean[i] += v;
    }
  }
  const top = mean.reduce((a, b) => Math.max(a, b));
  return { mean: mean.map((v) => (20000 * v) / top + 4), pulse: pulse.map((v) => Math.round(20000 * v)) };
}
