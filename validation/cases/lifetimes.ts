import { averagesOf } from "../../src/core/decay";
import { lifetime } from "../../src/core/lifetime";
import type { Spectrum } from "../../src/core/types";
import { random } from "../../src/example";
import { between, covered, errors, percent, times, type Row } from "../check";

export const title = "Lifetimes";
export const about = "Photons counted one by one, as in time-correlated single photon counting, after a pulse of 0.4 ns. The decay is worked out channel by channel here, without the program's own formulas.";

const [N, STEP] = [1200, 0.1];

function measured(parts: [tau: number, height: number][], top: number, next: () => number): [Spectrum, Spectrum] {
  const count = (mean: number): number => {
    if (mean > 60) return Math.max(0, Math.round(mean + Math.sqrt(mean) * Math.sqrt(-2 * Math.log(next())) * Math.cos(2 * Math.PI * next())));
    let [k, p] = [0, next()];
    for (const stop = Math.exp(-mean); p > stop; k++) p *= next();
    return k;
  };
  const pulse = Float64Array.from({ length: N }, (_, i) => Math.exp(-0.5 * ((i - 80) / 1.7) ** 2));
  const light = new Float64Array(N);
  for (const [tau, height] of parts) for (let j = 60; j < 100; j++) for (let i = j; i < N; i++) light[i] += height * pulse[j] * (i === j ? 0.5 : 1) * Math.exp((-(i - j) * STEP) / tau);
  const high = light.reduce((a, b) => Math.max(a, b));
  const x = Float64Array.from({ length: N }, (_, i) => i * STEP);
  const of = (name: string, kind: Spectrum["kind"], y: Float64Array): Spectrum => ({ name, source: "", kind, x, y, xUnit: "ns", yUnit: "counts", warnings: [] });
  return [of("Decay", "decay", light.map((v) => count((top * v) / high + 5))), of("Response", "irf", pulse.map((v) => count(20000 * v)))];
}

export function run(): Row[] {
  const next = random(401);
  const pick = between(next);
  const [single, average, short]: number[][] = [[], [], []];
  const [one, two]: boolean[][] = [[], []];
  let [right, all] = [0, 0];
  times(60, (k) => {
    const both = k % 2 === 1;
    const parts: [number, number][] = both ? [[pick(2, 4), pick(0.4, 0.6)], [pick(12, 20), pick(0.4, 0.6)]] : [[pick(3, 20), 1]];
    const [decay, prompt] = measured(parts, 10000, next);
    const r = lifetime({ decay, prompt, background: "free" });
    if (typeof r === "string") throw new Error(r);
    all++;
    if (r.enough === parts.length) right++;
    const f = r.fits[parts.length - 1]!;
    const taus = f.components.map((c) => c).sort((a, b) => a.tau - b.tau);
    parts.forEach(([tau], i) => {
      (both ? short : single).push(percent(taus[i].tau, tau));
      one.push(Math.abs(taus[i].tau - tau) < taus[i].tauError);
      two.push(Math.abs(taus[i].tau - tau) < 2 * taus[i].tauError);
    });
    const sum = parts.reduce((s, [, h]) => s + h, 0);
    average.push(percent(averagesOf(f).byAmplitude, parts.reduce((s, [t, h]) => s + t * h, 0) / sum));
  });
  return [
    { what: "How many lifetimes there are", cases: "60 decays with 10,000 counts at the top, half with one lifetime and half with two", result: `Right in ${right} of ${all}`, limit: "at least 57", ok: right >= 57 },
    errors("One lifetime", "30 of them", single, "%", 0.2, 0.8),
    errors("Two lifetimes, each", "the other 30", short, "%", 0.8, 6),
    errors("The amplitude average", "all 60", average, "%", 0.25, 1.5),
    covered("One error bar", "all 60", one, 0.68, 0.55, 0.82),
    covered("Two error bars", "all 60", two, 0.95, 0.88, 1),
  ];
}
