import { noise, smooth } from "./fit";
import { valueAt, type Points } from "./process";
import { timesAt } from "./thermal";
import type { Trace } from "./trace";
import { KELVIN } from "./units";

/*
 * What the curve of a thermobalance shows: the steps in which a sample loses mass, or gains some, and how fast it does.
 * Heights are in % of the mass at the beginning.
 */

/** A TGA curve in the units of the calculations. */
export interface Weighing extends Points {
  /** In \u00b0C, always rising. */
  x: Float64Array;
}

type Mass = Pick<Trace, "x" | "y" | "xUnit" | "clock" | "raw">;
export const weighingOf = (t: Mass): Weighing => ({ x: t.xUnit === "K" ? t.x.map((v) => v - KELVIN) : t.x, y: t.y });

/** Points of the even grid that the slope is worked out on. */
const GRID = 2500;

/**
 * How fast the mass falls, in % for each \u00b0C, or for each minute where the file has times. It is the slope of parabolas over
 * `wide` \u00b0C.
 */
export function rateCurve(t: Mass, wide: number, by: "C" | "min" = "C"): Points {
  const w = weighingOf(t);
  const g = gridded(w);
  const s = smooth(g, Math.max(wide / 2, 2.5 * g.h));
  const times = by === "min" ? timesAt(t, t.xUnit === "K" ? g.x.map((v) => v + KELVIN) : g.x) : null;
  // \u00b0C in a minute at each place, over a stretch as long as that of the parabola
  const reach = Math.max(2, Math.round(wide / 2 / g.h));
  const pace = (i: number): number => {
    if (!times) return 1;
    const [a, b] = [Math.max(0, i - reach), Math.min(g.x.length - 1, i + reach)];
    return Math.abs((60 * (g.x[b] - g.x[a])) / (times[b] - times[a]));
  };
  return { x: t.xUnit === "K" ? g.x.map((v) => v + KELVIN) : g.x, y: s.slope.map((v, i) => -v * pace(i)) };
}

function gridded({ x, y }: Points): Points & { h: number } {
  const n = Math.min(GRID, x.length);
  const h = (x[x.length - 1] - x[0]) / (n - 1);
  const [sum, count] = [new Float64Array(n), new Float64Array(n)];
  for (let i = 0; i < x.length; i++) {
    const k = Math.round((x[i] - x[0]) / h);
    sum[k] += y[i];
    count[k]++;
  }
  const at = Float64Array.from({ length: n }, (_, k) => x[0] + k * h);
  return { x: at, y: sum.map((s, k) => (count[k] ? s / count[k] : valueAt({ x, y }, Math.min(at[k], x[x.length - 1])))), h };
}

/** The width in \u00b0C over which the slope is taken: as little as the noise allows. */
export function widthFor(w: Weighing): number {
  const g = gridded(w);
  const range = g.x[g.x.length - 1] - g.x[0];
  let half = Math.max(3 * g.h, range / 400);
  while (roughness(g, half) > 0.004 && half < range / 40) half *= 1.2;
  return Number((2 * half).toPrecision(2));
}
/** What noise makes of a slope that is taken over so many \u00b0C to both sides. Neighbours can be alike, so this is twice what theory says. */
const roughness = (g: Points & { h: number }, half: number): number => (2 * noise(g.y, 3) * Math.sqrt(12 / ((2 * half) / g.h) ** 3)) / g.h;

/** Where a step begins and ends. */
export interface Stage {
  from: number;
  to: number;
}

/** Two losses count as two when the rate falls to less than this share of the smaller one between them. */
const PART = 0.9;
/** A step is over when the rate is below this, in % for each \u00b0C, or below this share of its highest. */
const LEVEL = 0.004;
const SHARE = 0.01;
/** A gain within so many \u00b0C of the start isn't one. */
const STARTS = 25;

/** The steps in which the mass changes by `least` % or more. */
export function stagesIn(w: Weighing, least = 1, wide = widthFor(w)): Stage[] {
  const g = gridded(w);
  const n = g.x.length;
  if (n < 30) return [];
  const half = Math.max(wide / 2, 2.5 * g.h);
  const s = smooth(g, half);
  // a balance also sways slowly, which shows in the slope itself
  const rough = Math.max(roughness(g, half), noise(s.slope, Math.max(1, Math.round((1.5 * half) / g.h))));
  const calm = smooth(g, 2.5 * half).slope;
  const out: Stage[] = [];
  for (const way of [-1, 1] as const) {
    const r = s.slope.map((v) => way * v);
    const highest = r.reduce((a, b) => Math.max(a, b), 0);
    // stretches in which it goes this way, parted at the lowest points between two tops
    for (let i = 0; i < n; i++) {
      if (!(r[i] > LEVEL)) continue;
      let k = i;
      while (k + 1 < n && r[k + 1] > LEVEL) k++;
      const cuts = [i];
      let [top, low] = [i, i];
      for (let j = i; j <= k; j++) {
        if (low > top && r[j] > r[low] / PART && r[j] - r[low] > Math.max(0.02 * highest, 5 * rough) && r[low] < PART * r[top]) {
          // this rise is a new step once it has taken some mass with it
          let next = j;
          while (next < k && r[next + 1] >= r[next]) next++;
          cuts.push(low);
          [top, low] = [next, next];
          j = next;
        } else if (r[j] > r[top]) [top, low] = [j, j];
        else if (r[j] < r[low]) low = j;
      }
      cuts.push(k);
      // what seems to be gained as the oven starts is the gas that it lifts the pan with
      out.push(...merged(cuts.filter((at, q) => {
        if (!q || q === cuts.length - 1) return true;
        // a real dip is still there when the slope is taken over a longer stretch
        const most = (a: number, b: number) => calm.subarray(a, b + 1).reduce((x, y) => Math.max(x, way * y), 0);
        return way * calm[at] < 0.96 * Math.min(most(cuts[q - 1], at), most(at, cuts[q + 1]));
      }), r).filter((q) => way < 0 || q.from - g.x[0] > STARTS));
      i = k;
    }
  }
  return out.sort((a, b) => a.from - b.from);

  /** Parts that are too small for a step of their own go to the neighbour from which the dip is smaller. */
  function merged(cuts: number[], r: Float64Array): Stage[] {
    const change = (a: number, b: number) => Math.abs(s.y[b] - s.y[a]);
    const inner = [...cuts];
    for (;;) {
      const small = inner.slice(1).findIndex((b, i) => change(inner[i], b) < least);
      if (small < 0 || inner.length < 3) break;
      const [left, right] = [small > 0 ? r[inner[small]] : -1, small < inner.length - 2 ? r[inner[small + 1]] : -1];
      inner.splice(left > right ? small : small + 1, 1);
    }
    return inner.slice(1).flatMap((end, i): Stage[] => {
      let [a, b] = [inner[i], end];
      if (change(a, b) < least) return [];
      const most = r.subarray(a, b + 1).reduce((x, y) => Math.max(x, y), 0);
      // a slow drift before and after a step isn't part of it, but what runs into the next step is parted at the lowest rate
      if (i === 0) while (a < b && r[a] < SHARE * most) a++;
      if (i === inner.length - 2) while (b > a && r[b] < SHARE * most) b--;
      return [{ from: g.x[a], to: g.x[b] }];
    });
  }
}

export interface Loss {
  from: number;
  to: number;
  /** The mass at both ends, in %. */
  before: number;
  after: number;
  /** In % of the mass at the beginning. Below zero for a gain. */
  loss: number;
  /** Where the tangent at the steepest point meets the levels before and after. */
  onset?: number;
  end?: number;
  /** Where half of it is gone. */
  middle: number;
  /** Where it is fastest, and how fast, in % for each \u00b0C. */
  fastest: number;
  rate: number;
  /** The rate where the curve begins or ends, as a share of the fastest, if the step reaches up to there and is still going on. */
  begun?: number;
  running?: number;
}

/** A step is still going on at the end of a curve if the rate there is above this share of its fastest, and was already going on at the start above the second. */
const [RUNNING, BEGUN] = [0.05, 0.25];

const level = ({ x, y }: Points, at: number, within: number): number => {
  let [n, sum] = [0, 0];
  for (let i = 0; i < x.length; i++) if (Math.abs(x[i] - at) <= within) [n, sum] = [n + 1, sum + y[i]];
  return n > 2 ? sum / n : valueAt({ x, y }, Math.min(Math.max(at, x[0]), x[x.length - 1]));
};

export function lossOf(w: Weighing, from: number, to: number, wide = widthFor(w)): Loss | null {
  const g = gridded(w);
  const near = Math.min((to - from) / 50, 1);
  const [before, after] = [level(w, from, near), level(w, to, near)];
  const loss = before - after;
  const inside = [...g.x.keys()].filter((i) => g.x[i] >= from && g.x[i] <= to);
  if (inside.length < 5 || !Number.isFinite(loss) || loss === 0) return null;
  const s = smooth(g, Math.max(wide / 2, 2.5 * g.h));
  const way = Math.sign(loss);
  const best = inside.reduce((m, i) => (-way * s.slope[i] > -way * s.slope[m] ? i : m), inside[0]);
  const slope = s.slope[best];
  const half = inside.find((i) => way * (s.y[i] - (before + after) / 2) <= 0);
  if (half === undefined || !(-way * slope > 0)) return null;
  const meets = (v: number) => g.x[best] + (v - s.y[best]) / slope;
  const back = half > 0 ? half - 1 : half;
  const middle = s.y[half] === s.y[back] ? g.x[half] : g.x[back] + (((before + after) / 2 - s.y[back]) * (g.x[half] - g.x[back])) / (s.y[half] - s.y[back]);
  const last = g.x.length - 1;
  const [begun, running] = [s.slope[0] / slope, s.slope[last] / slope];
  const [open, cut] = [from - g.x[0] < wide && begun > BEGUN, g.x[last] - to < wide && running > RUNNING];
  return { from, to, before, after, loss, onset: open ? undefined : meets(before), end: cut ? undefined : meets(after), middle, fastest: g.x[best], rate: -slope, ...(open && { begun: Math.min(begun, 1) }), ...(cut && { running: Math.min(running, 1) }) };
}

/** The mass at a temperature, from the readings beside it. */
export const massAt = (w: Weighing, at: number, wide = widthFor(w)): number => level(w, at, wide / 2);

/** So many \u00b0C below a mass are no wobble any more. */
const STAYS = 10;

/** Where the mass has first fallen by so many % of what it was at `start`, to stay there for a while. What it gains again later, as with oxygen, changes nothing. */
export function lostAt(w: Weighing, share: number, start = w.x[0], wide = widthFor(w)): number | null {
  const s = smooth(gridded(w), wide / 2);
  const g = gridded(w);
  const first = g.x.findIndex((v) => v >= start);
  if (first < 0) return null;
  const whole = massAt(w, start, wide);
  // a second heating can begin with nothing left on the pan
  if (!(whole > 0)) return null;
  const goal = whole * (1 - share / 100);
  const n = g.x.length;
  for (let i = first; i < n; i++) {
    if (!(s.y[i] <= goal)) continue;
    let j = i;
    while (j < n - 1 && s.y[j] <= goal && g.x[j] - g.x[i] < Math.max(STAYS, wide)) j++;
    if (s.y[j] <= goal) return i === first ? g.x[i] : g.x[i - 1] + ((goal - s.y[i - 1]) * (g.x[i] - g.x[i - 1])) / (s.y[i] - s.y[i - 1]);
    i = j;
  }
  return null;
}
