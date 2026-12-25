import type { Kind, Recorded, Spectrum } from "./types";

/*
 * Runs of a thermal analyser: which parts of them were heated and cooled at an even rate, and which were held. A curve
 * against temperature is made for each such part, and it keeps the times of its readings, because the heat of a peak is
 * an area over time.
 */

/** Heat flow, mass, the rate at which mass is lost, and the temperature of the oven against time. */
export const isThermal = (kind: Kind): boolean => kind === "dsc" || kind === "tga" || kind === "dtg" || kind === "temp";

/** A part of a run in which the temperature went one way. */
export interface Ramp {
  /** Its first and last reading. */
  from: number;
  to: number;
  down: boolean;
  /** In °C/min, without a sign. Missing where the file has no times. */
  rate?: number;
  /** The rate stayed the same. It doesn't where an oven is left to cool. */
  even: boolean;
}

export interface Hold {
  from: number;
  to: number;
  /** In °C. */
  at: number;
}

export interface Programme {
  ramps: Ramp[];
  holds: Hold[];
}

/** Slower than this, in °C/min, a temperature is held. */
const HELD = 0.08;
/** Less than this much heating, in °C, or this share of all there was, is only an oven that settles. */
const LEAST = 3;
const SHARE = 0.03;
/** At its ends, a ramp that is slower than this share of its usual rate is starting or stopping. */
const FULL = 0.7;

/** Heat capacities in J/(g K), from those of metals to a few times that of water, since a baseline has an offset too. */
const CP = [0.4, 15];

const middle = (v: number[]): number => [...v].sort((a, b) => a - b)[v.length >> 1];

/** The parts of a run. Times are in seconds. */
export function programmeOf(t: ArrayLike<number>, T: ArrayLike<number>): Programme {
  const n = Math.min(t.length, T.length);
  const long = t[n - 1] - t[0];
  if (n < 10 || !(long > 0)) return { ramps: [], holds: [] };
  let [lo, hi] = [Infinity, -Infinity];
  for (let i = 0; i < n; i++) [lo, hi] = [Math.min(lo, T[i]), Math.max(hi, T[i])];
  const least = Math.max(LEAST, SHARE * (hi - lo));
  // means over some seconds, whose changes say how fast it went
  const wide = Math.max(Math.min(20, Math.max(5, long / 300)), (3 * long) / (n - 1));
  const bins: { from: number; to: number; t: number; T: number }[] = [];
  for (let i = 0; i < n; ) {
    let [k, a, b] = [i, 0, 0];
    for (; k < n && (t[k] - t[i] < wide || k === i); k++) [a, b] = [a + t[k], b + T[k]];
    bins.push({ from: i, to: k - 1, t: a / (k - i), T: b / (k - i) });
    i = k;
  }
  if (bins.length < 3) return { ramps: [], holds: [] };
  const rate = bins.map((_, k) => {
    const [a, b] = [bins[Math.max(0, k - 1)], bins[Math.min(bins.length - 1, k + 1)]];
    return (60 * (b.T - a.T)) / (b.t - a.t);
  });
  const usual = [...rate.keys()].sort((a, b) => Math.abs(rate[a]) - Math.abs(rate[b]));
  const all = rate.reduce((sum, r) => sum + Math.abs(r), 0);
  let [main, sum] = [0, 0];
  for (const k of usual) if ((sum += Math.abs(rate[k])) >= all / 2) {
    main = Math.abs(rate[k]);
    break;
  }
  const still = Math.max(HELD, Math.min(0.05 * main, 1));
  const way = rate.map((r) => (Math.abs(r) < still ? 0 : Math.sign(r)));
  const ramps: Ramp[] = [];
  for (let a = 0; a < bins.length; ) {
    let b = a;
    // one bin that disagrees is a wobble
    while (b + 1 < bins.length && (way[b + 1] === way[a] || (way[a] !== 0 && way[b + 2] === way[a]))) b++;
    if (way[a] !== 0 && Math.abs(bins[b].T - bins[a].T) >= least) {
      const own = rate.slice(a, b + 1).map(Math.abs);
      const usual = middle(own);
      const [low, high] = [0.2, 0.8].map((q) => [...own].sort((x, y) => x - y)[Math.floor(q * (own.length - 1))]);
      const even = high - low < 0.3 * usual;
      let [p, q] = [a, b];
      if (even) {
        while (p < q && Math.abs(rate[p]) < FULL * usual) p++;
        while (q > p && Math.abs(rate[q]) < FULL * usual) q--;
      }
      // the bins at its ends lie partly in it
      ramps.push({ from: p > a || a > 0 ? bins[p].from : 0, to: q < b || b < bins.length - 1 ? bins[q].to : n - 1, down: way[a] < 0, rate: usual, even });
    }
    a = b + 1;
  }
  // a sample that melts stays behind the oven for a moment, and then catches up. After a hold, it wouldn't
  for (let i = 1; i < ramps.length; i++) {
    const [a, b] = [ramps[i - 1], ramps[i]];
    const [gap, rates] = [t[b.from] - t[a.to], [a.rate!, b.rate!]];
    const there = T[a.to] + ((a.down ? -1 : 1) * middle(rates) * gap) / 60;
    if (a.down !== b.down || !a.even || !b.even || Math.max(...rates) > 1.15 * Math.min(...rates) || Math.abs(there - T[b.from]) > Math.max(1.5, 0.25 * Math.abs(T[b.from] - T[a.to]))) continue;
    ramps.splice(i - 1, 2, { ...a, to: b.to, rate: b.to - b.from > a.to - a.from ? b.rate : a.rate });
    i--;
  }
  const holds: Hold[] = [];
  const add = (from: number, to: number) => {
    if (to > from && t[to] - t[from] > 30) holds.push({ from, to, at: T[(from + to) >> 1] });
  };
  let last = 0;
  for (const r of ramps) {
    add(last, r.from - 1);
    last = r.to + 1;
  }
  add(last, n - 1);
  return { ramps, holds };
}

/** The same for a table without times, where only turning round can be seen. */
export function turnsIn(T: ArrayLike<number>): Programme {
  const n = T.length;
  let [lo, hi] = [Infinity, -Infinity];
  for (let i = 0; i < n; i++) [lo, hi] = [Math.min(lo, T[i]), Math.max(hi, T[i])];
  const least = Math.max(LEAST, SHARE * (hi - lo));
  const ramps: Ramp[] = [];
  let [from, far, way] = [0, 0, 0];
  for (let i = 1; i < n; i++) {
    if (!way) {
      if (Math.abs(T[i] - T[from]) > least) [way, far] = [Math.sign(T[i] - T[from]), i];
    } else if ((T[i] - T[far]) * way >= 0) far = i;
    else if ((T[far] - T[i]) * way > least) {
      ramps.push({ from, to: far, down: way < 0, even: true });
      [from, far, way] = [far, i, -way];
    }
  }
  if (way) ramps.push({ from, to: far, down: way < 0, even: true });
  return { ramps, holds: [] };
}

/**
 * Temperatures that only ever rise, for a curve against them: one that falls back for a moment, or is held, stays where
 * it was. The readings of a cooling run are turned round. Each place has the reading that it came from.
 */
export function rising(T: ArrayLike<number>, from: number, to: number, down: boolean): { x: Float64Array; at: Int32Array } {
  const n = to - from + 1;
  const x = new Float64Array(n);
  const at = new Int32Array(n);
  const way = down ? -1 : 1;
  let far = -Infinity;
  for (let k = 0; k < n; k++) {
    const v = way * T[from + k];
    far = v > far ? v : far + 1e-7;
    const place = down ? n - 1 - k : k;
    [x[place], at[place]] = [way * far, from + k];
  }
  return { x, at };
}

const ORDER = ["1st", "2nd", "3rd"];
const nth = (n: number): string => ORDER[n - 1] ?? `${n}th`;

/** "1st heating", "cooling" and "2nd heating", or nothing for one alone. */
export function stageNames(ramps: Pick<Ramp, "down">[]): string[] {
  if (ramps.length < 2) return ramps.map(() => "");
  const of = (down: boolean) => ramps.filter((r) => r.down === down);
  return ramps.map((r) => `${of(r.down).length > 1 ? `${nth(of(r.down).indexOf(r) + 1)} ` : ""}${r.down ? "cooling" : "heating"}`);
}

/**
 * Which way heat that is set free points in these readings, from the heat that warming takes up. It pulls the curve to the
 * other side: a heated sample lies on it, and a cooled one on the opposite side. It is certain only where the same
 * temperatures were gone through both ways, because a calorimeter takes a while to settle after a hold. For readings in
 * W/g, what warming takes up can be compared with the heat capacities that there are. Null where nothing tells.
 */
export function exoIn(y: ArrayLike<number>, T: ArrayLike<number>, { ramps, holds }: Programme, perGram = false): { way: "up" | "down"; sure: boolean } | null {
  const good = ramps.filter((r) => r.even);
  const mean = (from: number, to: number, a = -Infinity, b = Infinity): number => {
    const v: number[] = [];
    for (let i = from; i <= to; i++) if (T[i] >= a && T[i] <= b && Number.isFinite(y[i])) v.push(y[i]);
    return v.length > 4 ? middle(v) : NaN;
  };
  const ends = (r: Ramp): [number, number] => (r.down ? [T[r.to], T[r.from]] : [T[r.from], T[r.to]]);
  for (const up of good.filter((r) => !r.down)) {
    for (const down of good.filter((r) => r.down)) {
      const [a, b] = [Math.max(ends(up)[0], ends(down)[0]), Math.min(ends(up)[1], ends(down)[1])];
      const [u, v] = [mean(up.from, up.to, a, b), mean(down.from, down.to, a, b)];
      if (b - a > LEAST && Number.isFinite(u - v) && u !== v) return { way: u < v ? "up" : "down", sure: true };
    }
  }
  if (perGram) for (const r of good) {
    const cp = (60 * mean(r.from + ((r.to - r.from) >> 3), r.to)) / (r.rate ?? NaN);
    if (Math.abs(cp) > CP[0] && Math.abs(cp) < CP[1]) return { way: cp < 0 !== r.down ? "up" : "down", sure: true };
  }
  // or from where the temperature was held just before
  for (const r of good) {
    const before = holds.find((h) => Math.abs(h.to - r.from) < 3 && h.to - h.from > 20);
    if (!before) continue;
    const [u, v] = [mean(r.from + ((r.to - r.from) >> 3), r.from + ((r.to - r.from) >> 2)), mean(before.to - ((before.to - before.from) >> 2), before.to)];
    if (Number.isFinite(u - v) && u !== v) return { way: u < v !== r.down ? "up" : "down", sure: false };
  }
  return null;
}

/* ---------- what a trace says about how it was made ---------- */

type Heated = Pick<Spectrum, "x" | "clock"> & { raw?: { x: Float64Array }; recorded?: Pick<Recorded, "scan" | "mass"> };

/** When the sample was at each of these temperatures, in seconds, or null where the file has no times. */
export function timesAt(t: Heated, at: ArrayLike<number>): Float64Array | null {
  const x = t.raw?.x ?? t.x;
  const c = t.clock;
  if (!c || c.length !== x.length || c.length < 2) return null;
  const out = new Float64Array(at.length);
  let i = 1;
  for (let k = 0; k < at.length; k++) {
    if (k && at[k] < at[k - 1]) i = 1;
    while (i < x.length - 1 && x[i] < at[k]) i++;
    out[k] = c[i - 1] + ((c[i] - c[i - 1]) * (at[k] - x[i - 1])) / (x[i] - x[i - 1] || 1);
  }
  return out;
}

/** How fast the temperature changed, in °C/min and without a sign. */
export function rateOfRamp(t: Heated): number | undefined {
  const x = t.raw?.x ?? t.x;
  const c = t.clock;
  if (c && c.length === x.length && c.length > 2) {
    const [a, b] = [Math.round(0.05 * (x.length - 1)), Math.round(0.95 * (x.length - 1))];
    if (c[a] !== c[b]) return Math.abs((60 * (x[b] - x[a])) / (c[b] - c[a]));
  }
  const said = parseFloat(t.recorded?.scan ?? "");
  return said > 0 ? said : undefined;
}

/** "10 °C/min" from what the readings give, which is a little off a round number. */
export function rateText(rate: number): string {
  const tries = [1, 2].map((d) => Number(rate.toPrecision(d))).concat(Math.round(rate * 2) / 2);
  const near = tries.find((q) => q > 0 && Math.abs(q - rate) < 0.025 * rate);
  return `${near ?? Number(rate.toPrecision(3))} \u00b0C/min`;
}

/** The mass of the sample in mg: what the user typed, or what the file says. */
export function massOf(t: { prep?: { mass?: number }; recorded?: Pick<Recorded, "mass"> }): number | undefined {
  const said = t.prep?.mass ?? parseFloat(t.recorded?.mass ?? "");
  return said > 0 ? said : undefined;
}

/* ---------- axes ---------- */

/** "Heat flow (W g^{-1}), exo up" */
export function heatLabel(unit: string, exo: "up" | "down"): string {
  const said = { "W/g": " (W g^{\u22121})", mW: " (mW)", "\u03bcV": " (\u03bcV)" }[unit] ?? " (a.u.)";
  return `Heat flow${said}, exo ${exo}`;
}
