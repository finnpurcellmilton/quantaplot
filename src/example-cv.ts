import { cyclesIn } from "./core/sweeps";
import { tidy, type Spectrum } from "./core/types";

/*
 * Voltammograms from the diffusion equation: Fick's second law in front of a flat electrode, with the rate of the electron
 * transfer after Butler and Volmer. Both forms of the molecule diffuse equally fast, so one of them says it all.
 */

const F = 96485.33212;
const RT = 8.314462618 * 298.15;

export interface Cell {
  /** The half-wave potential, in V. */
  half: number;
  /** In cm\u00b2/s, mol/cm\u00b3 and cm\u00b2. */
  D: number;
  c: number;
  area: number;
  /** Scan rate in V/s. */
  rate: number;
  /** Where the potential goes, in V. */
  turns: number[];
  /** The rate constant of the electron transfer, in cm/s. */
  k?: number;
  /** Electrons in each step. */
  n?: number;
  /** The capacitance of the electrode, in F. */
  capacitance?: number;
  /** Resistance of the solution that isn't compensated, in \u03a9. */
  resistance?: number;
  /** Nothing of the product comes back once it reacts on, with this rate constant in 1/s. */
  decay?: number;
  /** It is there in its oxidised form, which can only be reduced at first. */
  oxidised?: boolean;
  /** One reading for each so many V. */
  step?: number;
}

/** Potentials in V and currents in A in the order of recording; what is oxidised gives a positive current. */
export function voltammogram(o: Cell): { e: number[]; i: number[] } {
  const { half, D, c, area, rate, turns, k = 10, n = 1, capacitance = 0, resistance = 0, decay = 0, oxidised = false, step = 0.002 } = o;
  const SUB = 8;
  const dt = step / rate / SUB;
  const total = turns.slice(1).reduce((s, v, j) => s + Math.abs(v - turns[j]), 0) / rate;
  // the grid is fine at the electrode and wide far from it
  const [first, grow] = [0.08 * Math.sqrt(D * dt), 1.12];
  const h: number[] = [];
  for (let reach = 0, d = first; reach < 6 * Math.sqrt(D * total); d *= grow) {
    h.push(d);
    reach += d;
  }
  const m = h.length + 1;
  const start = oxidised ? 0 : c;
  /** What there is of the reduced form, and of the oxidised one, which can react on. */
  let red: Float64Array = new Float64Array(m).fill(start);
  let ox: Float64Array = new Float64Array(m).fill(c - start);
  const f = (n * F) / RT;
  const solve = (before: Float64Array, loss: number, a0: number, b0: number, d0: number): Float64Array => {
    const [cp, dp] = [new Float64Array(m), new Float64Array(m)];
    cp[0] = b0 / a0;
    dp[0] = d0 / a0;
    for (let j = 1; j < m - 1; j++) {
      const w = (h[j - 1] + h[j]) / 2;
      const [l, r] = [(D * dt) / (w * h[j - 1]), (D * dt) / (w * h[j])];
      const b = 1 + l + r + loss * dt + l * cp[j - 1];
      cp[j] = -r / b;
      dp[j] = (before[j] + l * dp[j - 1]) / b;
    }
    const out = new Float64Array(m);
    out[m - 1] = before[m - 1];
    for (let j = m - 2; j >= 0; j--) out[j] = dp[j] - cp[j] * out[j + 1];
    return out;
  };
  const [es, is]: [number[], number[]] = [[], []];
  let [now, e] = [0, turns[0]];
  for (let t = 1; t < turns.length; t++) {
    const way = Math.sign(turns[t] - turns[t - 1]);
    const count = Math.round(Math.abs(turns[t] - turns[t - 1]) / step);
    for (let q = 1; q <= count; q++) {
      for (let s = 1; s <= SUB; s++) {
        e = turns[t - 1] + way * step * (q - 1 + s / SUB);
        const g = D / h[0];
        // what is beside the electrode follows from what is at it, by a sweep through the grid from far away
        const [ra, rb] = inward(red, 0);
        const [oa, ob] = inward(ox, decay);
        /** Both forms at the electrode, and the current, when the solution takes its share of the potential. */
        const given = (current: number): [number, number, number] => {
          const v = f * (e - current * resistance - half);
          const [kf, kb] = [k * Math.exp(0.5 * v), k * Math.exp(-0.5 * v)];
          // what diffuses to the electrode reacts there: g(ra + rb r0 - r0) = kf r0 - kb o0 = -g(oa + ob o0 - o0)
          const [A, B, C2, D2] = [g * (rb - 1) - kf, kb, kf, g * (ob - 1) - kb];
          const det = A * D2 - B * C2;
          const [r0, o0] = [(-g * ra * D2 + B * g * oa) / det, (-A * g * oa + C2 * g * ra) / det];
          return [r0, o0, n * F * area * (kf * r0 - kb * o0) + way * capacitance * rate];
        };
        let [r0, o0, i] = given(now);
        if (resistance) {
          // the more current, the less potential is left to drive it, so there is one that fits
          let [lo, hi] = [Math.min(now, i), Math.max(now, i)];
          for (let q2 = 0; q2 < 40; q2++) {
            const mid = (lo + hi) / 2;
            [r0, o0, i] = given(mid);
            if (i > mid) lo = mid;
            else hi = mid;
          }
        }
        red = solve(red, 0, 1, 0, r0);
        ox = solve(ox, decay, 1, 0, o0);
        now = i;
      }
      es.push(e);
      is.push(now);
    }
  }
  return { e: es, i: is };

  /** The value beside the electrode as a + b times the value at it. */
  function inward(before: Float64Array, loss: number): [number, number] {
    let [a, b] = [before[m - 1], 0];
    for (let j = m - 2; j >= 1; j--) {
      const w = (h[j - 1] + h[j]) / 2;
      const [l, r] = [(D * dt) / (w * h[j - 1]), (D * dt) / (w * h[j])];
      // c_j (1 + l + r + loss dt - r b) = before_j + l c_{j-1} + r a
      const q = 1 + l + r + loss * dt - r * b;
      [a, b] = [(before[j] + r * a) / q, l / q];
    }
    return [a, b];
  }
}

/** One molecule, such as ferrocene, at several scan rates. */
export function exampleCv(): Spectrum[] {
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const gauss = () => Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());
  return [0.05, 0.1, 0.2, 0.4].map((rate) => {
    const { e, i } = voltammogram({ half: 0.41, D: 2.4e-5, c: 1e-6, area: 0.0707, rate, turns: [0, 0.8, 0], capacitance: 1.2e-6, k: 0.8 });
    const y = i.map((v) => v + 1.2e-7 * gauss());
    return {
      ...tidy(e, y), name: `${1000 * rate} mV/s`, source: "Voltammetry example", kind: "cv", xUnit: "V", yUnit: "A", warnings: [],
      sweeps: cyclesIn(e, y)!.sweeps, recorded: { scan: `${1000 * rate} mV/s`, area: "0.0707 cm\u00b2", reference: "Ag/Ag^{+}", simulated: true },
    };
  });
}
