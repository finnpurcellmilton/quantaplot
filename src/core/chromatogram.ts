import { noise, smooth } from "./fit";
import { maxima, summit } from "./peak";
import type { Points } from "./process";

/*
 * Peaks of a chromatogram: where each begins and ends, the straight line under it, and its area. A peak begins and ends
 * where the trace is level. Peaks that run into each other share one line, and are parted at the lowest point between them.
 */

/**
 * How peaks that run into each other are parted: straight down to the line under all of them, or each on a line of its
 * own. `suit` goes straight down too, except for small peaks on the tail of a large one, which get their own line.
 */
export type Parting = "suit" | "drop" | "valley";

export interface Integration {
  parting: Parting;
  /** Peaks lower than this share of the tallest are left out, in %. */
  least: number;
  /** Look for peaks only here, in minutes. */
  range?: [number, number];
  /** Limits set by hand. They take the place of any peak whose top lies between them. */
  hand?: [number, number][];
}

export interface RunPeak {
  /** The retention time: where the curve through the top readings is highest. */
  t: number;
  /** Where the area begins and ends, and what is under it there. */
  from: number;
  to: number;
  base: [number, number];
  /** Above the line. */
  height: number;
  /** In the unit of the trace, times seconds. */
  area: number;
  /** Width at half of the height, in minutes. Missing where a neighbour is in the way, as are those that follow from it. */
  half?: number;
  /** Where it crosses a twentieth of its height, for the symmetry factor. */
  low?: [number, number];
  /** Another peak begins where this one is cut off. */
  joined: [boolean, boolean];
  hand?: boolean;
  /** When peaks come out that point down and touch this one. */
  beside?: number[];
  /** One end lies in a dip of the trace, so that the area depends on what one takes that for. */
  tip?: boolean;
  /** Several equal readings at the top: the detector had reached its limit. */
  flat: boolean;
}

/** What is known of a trace before any peak is measured. */
interface Ready {
  /** The readings, but with deep dips filled up. */
  p: Points;
  /** Those dips: the first, the last and the deepest reading of each, and how deep it is. */
  filled: { a: number; b: number; at: number; deep: number }[];
  /** The smoothed trace. */
  s: Float64Array;
  /** Width at half height of the narrow peaks, in minutes. */
  wide: number;
  /** How far the smoothed trace swings where there is no peak, from the lowest to the highest. */
  swing: number;
  /** Scatter of single readings that is left after smoothing. */
  left: number;
  /** The baseline goes up and down in even waves, so that it says little of what it does a few widths further on. */
  waves: boolean;
  /** Where the detector was at its limit: the first and the last reading of each such stretch. */
  cuts: [number, number][];
  /** Tops that stand out, by their places in the list of readings, and how far. */
  tops: { i: number; prominence: number; wide: number }[];
}

const at = (x: Float64Array, v: number): number => {
  let [lo, hi] = [0, x.length];
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (x[mid] < v) lo = mid + 1;
    else hi = mid;
  }
  return lo;
};
const part = <T>(sorted: ArrayLike<T>, share: number): T => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(share * (sorted.length - 1))))];

/** How wide a top is halfway down to its higher valley. */
function widthAt(x: Float64Array, y: Float64Array, i: number, prominence: number): number {
  const level = y[i] - prominence / 2;
  let [a, b] = [i, i];
  while (a > 0 && y[a] > level) a--;
  while (b < y.length - 1 && y[b] > level) b++;
  return x[b] - x[a];
}

/** From the lowest to the highest reading between two places, once a straight line between the means of both halves is taken off. */
function swingIn(x: Float64Array, y: Float64Array, a: number, b: number): number {
  const mid = (a + b) >> 1;
  let [u, v, p, q] = [0, 0, 0, 0];
  for (let i = a; i < mid; i++) [u, p] = [u + y[i], p + x[i]];
  for (let i = mid; i < b; i++) [v, q] = [v + y[i], q + x[i]];
  [u, p, v, q] = [u / (mid - a), p / (mid - a), v / (b - mid), q / (b - mid)];
  const slope = q > p ? (v - u) / (q - p) : 0;
  let [lo, hi] = [Infinity, -Infinity];
  for (let i = a; i < b; i++) {
    const w = y[i] - slope * (x[i] - p);
    [lo, hi] = [Math.min(lo, w), Math.max(hi, w)];
  }
  return hi - lo;
}

/** Where the middle reading of a stretch lies between the lowest (0) and the highest (1), once a drift is taken off that runs through the lower readings of both halves. */
function middleIn(x: Float64Array, y: Float64Array, a: number, b: number): number {
  const mid = (a + b) >> 1;
  const low = (from: number, to: number) => part(y.slice(from, to).sort(), 0.25);
  const slope = (low(mid, b) - low(a, mid)) / (x[(mid + b) >> 1] - x[(a + mid) >> 1]);
  const flat = y.slice(a, b).map((v, i) => v - slope * (x[a + i] - x[a])).sort();
  return (part(flat, 0.5) - flat[0]) / (flat[flat.length - 1] - flat[0]);
}

/** So many of its widths before its top and behind it, a peak is over. */
const OVER = { before: 1.5, after: 2 };
/** The quietest fifth of a run is its baseline where this share of it is clear of peaks. */
const ROOM = 0.4;
/** Noise and waves go down as far as they go up, so the middle reading lies near a half. Peaks only go up, and it lies near the bottom. */
const EVEN = 0.4;
/**
 * Slow waves of the baseline swing so many times further than the scatter that is left. Over a width or two they swing by less
 * than this share of it, which noise doesn't, and they do so by the same amount everywhere but for this factor, which a
 * baseline that wanders doesn't.
 */
const WAVES = { scatter: 10, near: 1 / 3, alike: 1.6 };

/**
 * How far the smoothed trace swings where there is no peak: in the quietest fifth of all stretches that are six peaks long.
 * In a run that is full of peaks this fifth holds peaks as well, and their height would pass for the swing. Only stretches
 * between the peaks count there, short ones if need be, and it is nothing where there are none.
 */
function swingOf(p: Points, s: Float64Array, wide: number, left: number, seen: { i: number; wide: number }[], filled: Ready["filled"]): Pick<Ready, "swing" | "waves"> {
  const n = s.length;
  const size = (peaks: number, w = wide) => Math.max(8, Math.min(n, Math.round((peaks * w * (n - 1)) / (p.x[n - 1] - p.x[0]))));
  /** Stretches of so many readings, each half over the one before it, with the quietest first. */
  const stretches = (long: number) => {
    const all: { a: number; b: number; swing: number }[] = [];
    for (let a = 0; a + long <= n; a += long >> 1) all.push({ a, b: a + long, swing: swingIn(p.x, s, a, a + long) });
    return all.filter((q) => q.swing > 0 && !filled.some((d) => d.a < q.b && d.b > q.a)).sort((q, r) => q.swing - r.swing);
  };
  const all = stretches(size(6));
  if (!all.length) return { swing: 0, waves: false };
  const usual = part(all, 0.2).swing;
  const taken = new Uint8Array(n);
  for (const t of seen) taken.fill(1, at(p.x, p.x[t.i] - OVER.before * t.wide), at(p.x, p.x[t.i] + OVER.after * t.wide) + 1);
  const clear = (list: typeof all) => list.filter((q) => !taken.subarray(q.a, q.b).includes(1));
  /** Whether there are slow waves in these stretches. */
  const waving = (list: typeof all): boolean => {
    const own = part(list, 0.5).swing;
    if (own < WAVES.scatter * left || part(list, 0.8).swing > WAVES.alike * part(list, 0.2).swing) return false;
    const inside = new Uint8Array(n);
    for (const q of list) inside.fill(1, q.a, q.b);
    return part(stretches(size(1.5)).filter((q) => !inside.subarray(q.a, q.b).includes(0)), 0.5)?.swing < WAVES.near * own;
  };
  const free = clear(all);
  if (free.length >= ROOM * all.length) return { swing: usual, waves: free.length > 3 && waving(free) };

  // what looks like peaks all through can be waves of the baseline too
  const broad = part(seen.map((t) => t.wide).sort((a, b) => a - b), 0.8);
  const long = stretches(Math.max(size(6), size(6, broad)));
  const quiet = long.slice(0, Math.max(1, Math.round(long.length / 4)));
  const even = quiet.filter((q) => middleIn(p.x, s, q.a, q.b) > EVEN);
  if (even.length && 2 * even.length >= quiet.length) return { swing: Math.min(usual, part(even, 0.5).swing), waves: waving(even) };
  for (const peaks of [6, 3, 1.5, 0.75]) {
    const between = clear(stretches(size(peaks)));
    if (between.length > 1) return { swing: Math.min(usual, part(between, 0.5).swing), waves: false };
  }
  return { swing: 0, waves: false };
}

/** A smoothed value, kept between the lowest and highest of the readings around it. */
function within(y: Float64Array, i: number, v: number): number {
  let [lo, hi] = [Infinity, -Infinity];
  for (let k = Math.max(0, i - 3); k <= Math.min(y.length - 1, i + 3); k++) [lo, hi] = [Math.min(lo, y[k]), Math.max(hi, y[k])];
  return Math.min(Math.max(v, lo), hi);
}

/** How far below the highest reading of all a top that was cut off can lie, as a share of it. */
const CLIP = 0.002;

/** Whether hardly anything stands out above the middle reading, but much goes down from it. */
function hangs(y: Float64Array): boolean {
  const sorted = y.slice().sort();
  const [lo, mid, hi] = [0, 0.5, 1].map((share) => part(sorted, share));
  return hi - mid < Math.max(6 * noise(y), CLIP * (hi - lo)) && mid - lo > 5 * (hi - mid);
}

/** Stretches in which the highest reading hardly changes, while the peak around them is not much wider. */
function cutTops(p: Points, lo: number, hi: number): [number, number][] {
  const { x, y } = p;
  const level = hi - CLIP * (hi - lo);
  const found: [number, number][] = [];
  if (hangs(y)) return found;
  for (let i = 0; i < y.length; i++) {
    if (!(y[i] >= level)) continue;
    let k = i;
    while (k < y.length - 1 && y[k + 1] >= level) k++;
    const last = found[found.length - 1];
    // a glitch in between is no valley
    if (last && i - last[1] < Math.max(4, 0.2 * (k - last[0]))) last[1] = k;
    else found.push([i, k]);
    i = k;
  }
  return found.filter(([a, b]) => {
    if (b - a < 5) return false;
    let [u, v] = [a, b];
    while (u > 0 && y[u] - lo > (hi - lo) / 2) u--;
    while (v < y.length - 1 && y[v] - lo > (hi - lo) / 2) v++;
    return x[b] - x[a] > 0.25 * (x[v] - x[u]);
  });
}

/** The trace as it is, the one in which peaks are looked for, and what points down. */
interface Known {
  plain: Ready;
  r: Ready;
  downs: RunPeak[];
}

const known = new WeakMap<Float64Array, Known | null>();
/** More rounds than this hardly change anything. */
const ROUNDS = 4;

/**
 * Peaks beside a deep dip would begin at its tip, and those that are small beside its depth would pass for ripple. So deep dips
 * are filled up to the level beside them first. Where that is becomes clearer once the peaks there are known, hence the rounds.
 */
function study(p: Points): Known | null {
  const had = known.get(p.y);
  if (had !== undefined) return had;
  const plain = prepare(p);
  let r = plain;
  let seen: ReturnType<typeof dips> | undefined;
  for (let k = 0; r && k < ROUNDS; k++) {
    seen = dips(p, r, !k);
    const deep = deepOnes(plain!, r, seen.found);
    if (deep.length === r.filled.length && deep.every(({ a, b }, i) => a === r!.filled[i].a && b === r!.filled[i].b)) break;
    [r, seen] = [prepare(fill(plain!, deep), deep, noise(p.y)), undefined];
  }
  const made = plain && r && { plain, r, downs: (seen && !seen.raised ? seen : dips(p, r)).found };
  known.set(p.y, made);
  return made;
}

export const ready = (p: Points): Ready | null => study(p)?.r ?? null;

/**
 * A dip is deep from this share of the height of the tallest peak on. One that is wider than so many of the peaks is a
 * baseline. It reaches so many of its widths to either side at most, and what runs into it but has less than this share of its
 * depth belongs to its way back.
 */
const DIP = { deep: 0.3, wide: 3, reach: 3, share: 0.1 };

/** The dips that are deep, with others that run into them, and where they begin and end. */
function deepOnes({ s }: Ready, r: Ready, downs: RunPeak[]): Ready["filled"] {
  const { x } = r.p;
  const highest = s.reduce((a, b) => Math.max(a, b), -Infinity);
  /** The width at half of the depth, also where ripple parts the dip. */
  const width = (d: RunPeak): number => {
    let [a, b] = [at(x, d.t), at(x, d.t)];
    const level = s[a] + d.height / 2;
    while (a > 0 && s[a] < level) a--;
    while (b < s.length - 1 && s[b] < level) b++;
    return x[b] - x[a];
  };
  const deep = (d: RunPeak): boolean => {
    const next = r.tops.findIndex((t) => x[t.i] > d.t);
    const beside = [r.tops[next < 0 ? r.tops.length - 1 : next - 1], r.tops[next]];
    // one that was filled stays so, unless it turns out to be far less deep
    const least = DIP.deep * (r.filled.some((f) => x[f.a] <= d.t && x[f.b] >= d.t) ? 0.5 : 1);
    return d.height > least * (highest + Math.max(...d.base)) && width(d) < DIP.wide * Math.max(r.wide, ...beside.map((t) => t?.wide ?? 0));
  };
  const out: Ready["filled"] = [];
  for (let k = 0; k < downs.length; ) {
    let m = k + 1;
    while (m < downs.length && (downs[m].joined[0] || downs[m].from - downs[m - 1].to < width(downs[m - 1]))) m++;
    const all = downs.slice(k, m);
    const most = all.reduce((d, q) => (q.height > d.height ? q : d));
    if (all.some(deep)) {
      const own = all.filter((d) => d.height > DIP.share * most.height);
      const [first, last] = [own[0], own[own.length - 1]];
      const next = all.find((d) => d.from > last.t);
      out.push({ a: at(x, Math.max(first.from, first.t - DIP.reach * width(first))), b: at(x, Math.min(last.to, last.t + DIP.reach * width(last), next?.from ?? Infinity)), at: at(x, most.t), deep: most.height });
    }
    k = m;
  }
  return out;
}

/** The trace with these dips filled up to a line between their ends. */
function fill({ p, s }: Ready, deep: Ready["filled"]): Points {
  const y = Float64Array.from(p.y);
  for (const { a, b } of deep) for (let i = a; i <= b; i++) y[i] = Math.max(y[i], s[a] + ((s[b] - s[a]) * (p.x[i] - p.x[a])) / (p.x[b] - p.x[a] || 1));
  return { x: p.x, y };
}

function prepare(p: Points, filled: Ready["filled"] = [], sigma = noise(p.y)): Ready | null {
  const n = p.x.length;
  if (n < 10) return null;
  const long = p.x[n - 1] - p.x[0];
  const step = long / (n - 1);
  let [lo, hi] = [Infinity, -Infinity];
  for (const v of p.y) [lo, hi] = [Math.min(lo, v), Math.max(hi, v)];
  if (!(hi > lo)) return null;

  // first with hardly any smoothing, to see how narrow the peaks are
  const first = smooth(p, 2.5 * step).y;
  const seen = maxima(first).filter((m) => m.prominence > Math.max(12 * sigma, 0.01 * (hi - lo))).map((m) => ({ ...m, wide: widthAt(p.x, first, m.i, m.prominence) }));
  const tallest = Math.max(0, ...seen.map((m) => m.prominence));
  const widths = seen.filter((m) => m.prominence > 0.03 * tallest && m.wide > 3 * step).map((m) => m.wide).sort((a, b) => a - b);
  const wide = Math.min(long / 10, widths.length ? part(widths, 0.2) : long / 50);
  const half = Math.max(2.5 * step, 0.3 * wide);
  // a curve through the readings beside a steep edge overshoots
  const s = (half > 2.6 * step ? smooth(p, half).y : first).map((v, i) => within(p.y, i, v));
  const left = sigma * Math.min(1, Math.sqrt((2.25 * step) / (2 * half)));
  const cuts = cutTops(p, lo, hi);
  for (const [a, b] of cuts) s.fill(hi, a, b + 1);

  const { swing, waves } = swingOf(p, s, wide, left, seen, filled);
  // the level at the ends of a dip is known to about a thousandth of its depth, and a peak there has to stand out from that
  const unknown = (x: number, wide: number) => filled.reduce((sum, d) => sum + (x > p.x[d.a] - wide && x < p.x[d.b] + wide ? LEVEL * d.deep : 0), 0);
  const tops = maxima(s)
    .filter((m) => m.prominence > Math.max(2 * swing, 8 * left, 1e-4 * (hi - lo)))
    .map((m) => ({ ...m, wide: widthAt(p.x, s, m.i, m.prominence) }))
    .filter((m) => m.prominence > 2.5 * unknown(p.x[m.i], m.wide));
  return { p, filled, s, wide, swing, waves, left, cuts, tops };
}

/** A peak ends where the trace falls by less than this share of its height over the width of the peak. */
const LEVEL = 0.001;

/** On a baseline that drifts, a trace is never level. So far from its top, in widths, and so low, as a share of its height, a peak can end there as well. */
const FAR = 2;
const LOW = 0.05;
/** The trace has to fall there no faster than it goes on to do further out, but for this share. The front of a peak is steeper, and only ends where the drift is plain. */
const DRIFT = { back: 0.4, front: 0.5 };
/** Over so many widths further out. */
const ONWARD = 3;
/** A tail comes back to the level from before its peak, and drift doesn't. This share of the height is as good as that level. */
const BACK = 0.01;

/**
 * Where a peak ends on one side: where the trace is level, where it only drifts on, or at the lowest point before the next
 * peak. “Across” is the level of the trace on the other side of the peak.
 */
function foot(r: Ready, top: Ready["tops"][number], way: 1 | -1, stop: number, across = Infinity): number {
  const { s, p } = r;
  const { i, prominence, wide } = top;
  const tolerance = Math.max(0.5 * r.swing, 3 * r.left, LEVEL * prominence);
  /** The place one width further on, and the lowest point on the way there. */
  const onward = (from: number): { to: number; low: number } => {
    let to = from;
    while (to !== stop && Math.abs(p.x[to] - p.x[from]) < wide) to += way;
    let low = Infinity;
    for (let q = from; q !== to + way; q += way) low = Math.min(low, s[q]);
    return { to, low };
  };
  /** How far the trace falls over each width from here on. */
  const drift = (from: number, low: number): number => {
    let [at, had, falls] = [from, low, 0];
    for (let k = 0; k < ONWARD && at !== stop; k++) {
      const next = onward(at);
      if (Math.abs(p.x[next.to] - p.x[at]) < 0.9 * wide) break;
      falls++;
      [at, had] = [next.to, Math.min(had, next.low)];
    }
    return falls ? (low - had) / falls : 0;
  };
  let j = i;
  // past the steep part first, so that a flat top doesn't count
  while (j !== stop && s[j] > s[i] - prominence / 2) j += way;
  for (; j !== stop; j += way) {
    const { to, low } = onward(j);
    const fall = s[j] - low;
    if (fall < tolerance) return j;
    if (Math.abs(p.x[j] - p.x[i]) < FAR * wide || fall > LOW * prominence || s[j] > across + Math.max(tolerance, BACK * prominence)) continue;
    if (fall - drift(to, low) < Math.max(tolerance, (way > 0 ? DRIFT.back : DRIFT.front) * fall)) return j;
  }
  return j;
}

/** The lowest point between two places. */
function lowest(s: Float64Array, a: number, b: number): number {
  let best = a;
  for (let i = a; i <= b; i++) if (s[i] < s[best]) best = i;
  return best;
}

interface Limits {
  a: number;
  b: number;
  base: [number, number];
  joined: [boolean, boolean];
  /** Small peaks on the tail of this one, whose areas are not its own. */
  riders?: Limits[];
  /** One end depends on what one takes a dip for. */
  tip?: boolean;
  /** The level at the other end of what stands beside a filled dip. */
  level?: number;
}

/** The ends of a peak are lost, and its area is too small, once the noise that is left, or the swing of the baseline, is this share of its height. */
const WEAK = { noise: 0.001, swing: 0.02 };
/** So many widths from its top a clear peak is over, but for less than a hundredth, with room for a tail behind it. */
const CLEAN = { front: 1.4, back: 2.5 };
/** The baseline beside a weak peak is the mean over so many widths. */
const BESIDE = 1.5;

/** A stretch of baseline: from u to v, with its middle and its mean. */
interface Level {
  u: number;
  v: number;
  x: number;
  y: number;
}

/** Further from its top than this many widths, a peak without a tail is over, so that what is left there is a tail. */
const TAIL = 2.5;
/** And only a peak this many times lower counts as standing on it. A larger one that overlaps would lose too much to a line of its own. */
const RIDER = 10;

/** Peaks that come out one after the other have similar widths. Beside one that stands clear, a top so many times wider is a bend of the baseline. */
const UNLIKE = 2.5;

/** What a dip leaves under the foot of a peak is no matter up to this share of its height. */
const DOUBT = 0.1;

/** Where a line from the start of a small peak touches the tail behind it. */
function touching(r: Ready, a: number, top: number, end: number): number {
  let [best, least] = [end, Infinity];
  for (let i = top + 1; i <= end; i++) {
    const slope = (r.s[i] - r.s[a]) / (r.p.x[i] - r.p.x[a]);
    if (slope < least) [best, least] = [i, slope];
  }
  return best;
}

/** Where every top that stands out begins and ends, and the lines under them. With `all`, clear tops stay in the list also where a line that starts in a deep dip is far below them. */
function limits(r: Ready, parting: Parting, all = false): (Limits & { i: number })[] {
  const once = limitsOf(r, r.tops, parting);
  // a dip of less than a hundredth between two tops is the ripple on one top, once the line under them is known
  const tops = r.tops.filter((t, k) => {
    const beside = (q: number) => {
      const [u, v] = [once[k], once[q]];
      if (!u || !v || !(q < k ? u.joined[0] : u.joined[1])) return false;
      const line = (l: Limits, i: number) => l.base[0] + ((l.base[1] - l.base[0]) * (r.p.x[i] - r.p.x[l.a])) / (r.p.x[l.b] - r.p.x[l.a] || 1);
      const dip = q < k ? u.a : u.b;
      const high = r.s[t.i] - line(u, t.i);
      const other = r.s[r.tops[q].i] - line(v, r.tops[q].i);
      return (other > high || (other === high && q < k)) && r.s[dip] - line(u, dip) > 0.99 * high && !(all && r.s[t.i] - r.s[dip] > 0.01 * high);
    };
    return !(beside(k - 1) || beside(k + 1));
  });
  return tops.length === r.tops.length ? once : limitsOf(r, tops, parting);
}

function limitsOf(r: Ready, tops: Ready["tops"], parting: Parting): (Limits & { i: number })[] {
  const { s, p } = r;
  const n = s.length;
  /** Is one of these two the bend of a baseline that drifts, and no peak like the other? */
  const unlike = (q: number, line: (i: number) => number): boolean => {
    const [slim, broad] = tops[q].wide < tops[q + 1].wide ? [tops[q], tops[q + 1]] : [tops[q + 1], tops[q]];
    return broad.wide > UNLIKE * slim.wide && slim.prominence > 0.5 * (s[slim.i] - line(slim.i));
  };
  const valley = tops.slice(1).map((t, k) => lowest(s, tops[k].i, t.i));
  /** How far a peak can reach to one side: to the lowest point before the next one, or to a filled dip. */
  const room = (k: number, way: 1 | -1): number => {
    const [i, q] = [tops[k].i, way > 0 ? k : k - 1];
    const far = valley[q] ?? (way > 0 ? n - 1 : 0);
    return r.filled.reduce((end, d) => {
      if (way * (d.at - i) <= 0) return end;
      const edge = way > 0 ? (d.a >= i ? d.a : d.at) : d.b <= i ? d.b : d.at;
      return way > 0 ? Math.min(end, edge) : Math.max(end, edge);
    }, far);
  };
  const ends = (k: number, across: [number?, number?] = []) => [foot(r, tops[k], -1, room(k, -1), across[1]), foot(r, tops[k], 1, room(k, 1), across[0])];
  const feet = tops.map((_, k) => {
    const [a, b] = ends(k);
    return ends(k, [s[a], s[b]]);
  });
  // a hump much wider than the peaks is part of the baseline
  const weak = (q: number) => !r.waves && tops[q].wide < 3 * r.wide && (r.left > WEAK.noise * tops[q].prominence || r.swing > WEAK.swing * tops[q].prominence);
  /** Where the baseline beside a weak peak can be read: behind the place where a clear peak would end, and before the next peak. */
  const beside = (q: number, way: 1 | -1): Level | undefined => {
    if (!weak(q)) return undefined;
    const next = tops[q + way];
    const reach = (k: number, w: 1 | -1) => p.x[tops[k].i] + w * (w < 0 ? CLEAN.front : CLEAN.back) * tops[k].wide;
    const past = (u: number, v: number) => (way > 0 ? Math.min(u, v) : Math.max(u, v));
    const other = next && p.x[feet[q + way][way > 0 ? 0 : 1]];
    const room = next ? (weak(q + way) ? past(other, reach(q + way, way > 0 ? -1 : 1)) : other) : p.x[way > 0 ? n - 1 : 0];
    const far = past(room, reach(q, way) + way * BESIDE * tops[q].wide);
    const near = past(reach(q, way), far - way * 0.5 * BESIDE * tops[q].wide);
    if (way * (near - p.x[feet[q][way > 0 ? 1 : 0]]) <= 0) return undefined;
    const [u, v] = [at(p.x, Math.min(near, far)), at(p.x, Math.max(near, far))];
    if (v - u < 3) return undefined;
    let sum = 0;
    for (let i = u; i <= v; i++) sum += p.y[i];
    return { u, v, x: (p.x[u] + p.x[v]) / 2, y: sum / (v - u + 1) };
  };
  /** The ends of what stands between two feet, and the line under it. Beside weak peaks this is the baseline there, if it is level or drifts evenly. */
  const levelled = (k: number, m: number): Omit<Limits, "joined"> => {
    const had = { a: feet[k][0], b: feet[m][1], base: [s[feet[k][0]], s[feet[m][1]]] as [number, number] };
    const [before, after] = [beside(k, -1), beside(m, 1)];
    const loose = Math.max(0.5 * r.swing, 3 * r.left);
    for (const [u, v] of [[before, after], [before, undefined], [undefined, after]]) {
      if (!u && !v) continue;
      const [x0, y0, x1, y1] = [u?.x ?? p.x[had.a], u?.y ?? had.base[0], v?.x ?? p.x[had.b], v?.y ?? had.base[1]];
      const above = (i: number) => s[i] - y0 - ((y1 - y0) * (p.x[i] - x0)) / (x1 - x0);
      const level = (q?: Level) => !q || s.subarray(q.u, q.v + 1).every((_, i) => Math.abs(above(q.u + i)) < 2 * loose);
      if (!level(u) || !level(v) || [had.a, had.b].some((i) => above(i) < -loose || above(i) > 2 * loose)) continue;
      const [a, b] = [u ? u.v : had.a, v ? v.u : had.b];
      const now = { a, b, base: [s[a] - above(a), s[b] - above(b)] as [number, number] };
      // more than that isn't what the noise hides of a peak
      const share = areaOver(p, now) / areaOver(p, had);
      if (share > 0.75 && share < 1.35) return now;
    }
    return had;
  };
  /** Where the trace comes down from a top to this level, on the way to that end. */
  const down = (top: number, end: number, level: number): number => {
    let i = top;
    while (i !== end && s[i] > level) i += Math.sign(end - top);
    return i === top ? end : i;
  };
  const out: (Limits & { i: number })[] = [];
  for (let k = 0; k < tops.length; ) {
    let m = k;
    while (m < tops.length - 1 && p.x[feet[m + 1][0]] - p.x[feet[m][1]] < Math.max(tops[m].wide, tops[m + 1].wide) && !r.filled.some((d) => d.at > tops[m].i && d.at < tops[m + 1].i)) m++;
    const group = levelled(k, m);
    /** The level of the line at the ends of the group, and at the valleys in it. */
    const high = (i: number) => (i === group.a ? group.base[0] : i === group.b ? group.base[1] : s[i]);
    const near = (q: number) => Math.max(0.5 * r.swing, 3 * r.left, 0.01 * Math.min(tops[q].prominence, tops[q + 1].prominence));
    // behind a deep dip the baseline comes back slowly, and a valley no higher than where it has come back to lies on it
    const [behind, ahead] = [r.filled.some((d) => group.a >= d.a && p.x[group.a] - p.x[d.b] < tops[k].wide), r.filled.some((d) => group.b <= d.b && p.x[d.a] - p.x[group.b] < tops[m].wide)];
    const back = Math.max(ahead ? group.base[0] : -Infinity, behind ? group.base[1] : -Infinity);
    // where the line under a group would run over the trace, the group is two
    const split = (from: number, to: number, a: number, b: number): void => {
      // the trace beside a filled dip says little of the baseline, so the level at the other end holds
      const [here, there] = [behind && a === group.a, ahead && b === group.b];
      const level = here === there ? undefined : high(here ? b : a);
      const [first, last] = [level ?? high(a), level ?? high(b)];
      const line = (i: number) => first + ((last - first) * (p.x[i] - p.x[a])) / (p.x[b] - p.x[a] || 1);
      let [worst, by] = [-1, Infinity];
      for (let q = from; q < to; q++) {
        const over = s[valley[q]] - Math.max(line(valley[q]), back);
        if ((parting === "valley" || over < near(q)) && over < by) [worst, by] = [q, over];
      }
      for (let q = from; q < to && worst < 0; q++) if (unlike(q, line)) worst = q;
      if (worst >= 0) {
        split(from, worst, a, valley[worst]);
        return split(worst + 1, to, valley[worst], b);
      }
      const [start, end] = level === undefined ? [a, b] : [down(tops[from].i, a, level), down(tops[to].i, b, level)];
      const around = (q: number): [number, number] => [q === from ? start : valley[q - 1], q === to ? end : valley[q]];
      /** Whether a peak depends on what one takes the dip beside it for: its foot is cut off, or something of the dip lies under it. */
      const unsure = (q: number): boolean => {
        const [edge, i] = [here ? a : b, tops[q].i];
        if (level === undefined || q !== (here ? from : to)) return false;
        return Math.abs(high(edge) - level) > DOUBT * (s[i] - level) || Math.abs(p.x[i] - p.x[here ? start : end]) < tops[q].wide;
      };
      const riders = new Map<number, number>();
      if (parting === "suit") for (const [q, on] of ridersIn(from, to, line)) riders.set(q, on);
      const own = new Map<number, Limits & { i: number }>();
      for (let q = from; q <= to; q++) {
        const [u, v] = around(q);
        const joined: [boolean, boolean] = [q > from, q < to];
        if (riders.has(q)) {
          const after = riders.get(q)! < q;
          const w = after ? touching(r, u, tops[q].i, v) : v;
          own.set(q, { i: tops[q].i, a: u, b: w, base: [high(u), high(w)], joined });
        } else own.set(q, { i: tops[q].i, a: u, b: v, base: [line(u), line(v)], joined, tip: unsure(q), level });
      }
      for (const [q, on] of riders) {
        const parent = own.get(on)!;
        parent.b = Math.max(parent.b, around(q)[1]);
        parent.base[1] = line(parent.b);
        (parent.riders ??= []).push(own.get(q)!);
      }
      for (let q = from; q <= to; q++) out.push(own.get(q)!);
    };
    /** The small peaks behind a large one, on its tail, each with the peak that it stands on. */
    const ridersIn = (from: number, to: number, line: (i: number) => number): [number, number][] => {
      const found: [number, number][] = [];
      const above = (q: number) => s[tops[q].i] - line(tops[q].i);
      for (let on = from; on < to; ) {
        let q = on + 1;
        while (q <= to && RIDER * above(q) < above(on) && p.x[valley[q - 1]] - p.x[tops[on].i] > TAIL * tops[on].wide) found.push([q++, on]);
        on = q;
      }
      return found;
    };
    split(k, m, group.a, group.b);
    k = m + 1;
  }
  return out;
}

/** The area between the readings and a straight line under them, times minutes. */
function areaOver(p: Points, { a, b, base }: Omit<Limits, "joined">): number {
  let area = 0;
  for (let i = a + 1; i <= b; i++) area += ((p.y[i] + p.y[i - 1]) / 2) * (p.x[i] - p.x[i - 1]);
  return area - ((base[0] + base[1]) / 2) * (p.x[b] - p.x[a]);
}

/** Measure what stands on a line between two places. */
export function measureRun({ p, s, cuts }: Ready, l: Limits, hand = false): RunPeak | null {
  const { a, b, base } = l;
  const [from, to] = [p.x[a], p.x[b]];
  if (!(to > from)) return null;
  const under = (x: number) => base[0] + ((base[1] - base[0]) * (x - from)) / (to - from);
  let area = areaOver(p, l);
  let top = -1;
  const end = l.riders?.length ? Math.min(...l.riders.map((q) => q.a)) : b;
  for (let i = a; i <= b; i++) {
    if (i <= end && (top < 0 || s[i] - under(p.x[i]) > s[top] - under(p.x[top]))) top = i;
  }
  for (const q of l.riders ?? []) area -= areaOver(p, q);
  const high = s[top] - under(p.x[top]);
  if (!(high > 0) || !(area > 0)) return null;
  let [u, v] = [top, top];
  while (u > a && s[u - 1] - under(p.x[u - 1]) > 0.85 * high) u--;
  while (v < end && s[v + 1] - under(p.x[v + 1]) > 0.85 * high) v++;
  while (v - u < 4 && (u > a || v < end)) [u, v] = [Math.max(a, u - 1), Math.min(end, v + 1)];
  const [xs, ys] = [p.x.subarray(u, v + 1), p.y.slice(u, v + 1).map((y, i) => y - under(p.x[u + i]))];
  const fit = xs.length > 2 ? summit(xs, ys) : null;
  const height = fit?.y ?? high;
  /** Where the curve crosses a share of the height, going out from the top. */
  const cross = (share: number, way: 1 | -1): number | undefined => {
    const level = share * height;
    const last = way > 0 ? end : a;
    let k = top;
    while (k !== last && s[k] - under(p.x[k]) > level) k += way;
    const [y1, y0] = [s[k] - under(p.x[k]), s[k - way] - under(p.x[k - way])];
    if (y1 > level || k === top) return undefined;
    return p.x[k - way] + ((p.x[k] - p.x[k - way]) * (y0 - level)) / (y0 - y1);
  };
  const pair = (share: number): [number, number] | undefined => {
    const [x, y] = [cross(share, -1), cross(share, 1)];
    return x === undefined || y === undefined ? undefined : [x, y];
  };
  const middle = pair(0.5);
  let [most, run, flat, last] = [-Infinity, 0, 0, 0];
  for (let i = u; i <= v; i++) most = Math.max(most, p.y[i]);
  for (let i = u; i <= v; i++) {
    run = p.y[i] === most ? run + 1 : 0;
    if (run > flat) [flat, last] = [run, i];
  }
  const cut = cuts.find((c) => top >= c[0] && top <= c[1]) ?? (flat > 4 ? [last - flat + 1, last] : undefined);
  // cut off, so that the middle is the best guess, and the shape says nothing of the column
  const t = cut ? (p.x[cut[0]] + p.x[cut[1]]) / 2 : (fit?.x ?? p.x[top]);
  return { t, from, to, base, height: cut ? high : height, area: 60 * area, half: middle && middle[1] - middle[0], low: cut ? undefined : pair(0.05), joined: l.joined, flat: Boolean(cut), ...(hand && { hand }), ...(l.tip && { tip: true }) };
}

/** So many times the swing of the baseline, and the scatter that is left in it, a peak that points down has to be deep, and so many times deeper to be clear by itself. */
const DEEP = { swing: 4, scatter: 40, clear: 2.5 };
const leastDown = (r: Ready): number => Math.max(DEEP.swing * r.swing, DEEP.scatter * r.left);

/**
 * What points down in a trace. The peaks that point up are first cut off at the level that they stand on, or the valleys
 * between them would look the same. What stands between two deep dips ends at their tips, and says nothing of that level. It
 * is raised to the one beyond both, if asked for.
 */
function dips(p: Points, r: Ready, raise = false): { found: RunPeak[]; raised: boolean } {
  const { s } = r;
  const y = p.y.map((v) => -v);
  const all = (under: Ready | null, by: Ready | null) => (under ? limits(under, "suit") : []).flatMap((l) => measureRun(under!, l) ?? []).filter((q) => q.height > leastDown(by!));
  if (raise && hangs(p.y)) {
    const under = prepare({ x: p.x, y });
    return { found: all(under, under), raised: true };
  }
  const ups = limits(r, "suit", raise);
  const own = ups.map((l) => l.level ?? Math.max(...l.base));
  /** The highest level from a peak on to one side, up to the first stretch without peaks. */
  const beyond = (k: number, way: 1 | -1): number => {
    let high = own[k];
    for (let q = k; ups[q]; q += way) {
      high = Math.max(high, own[q]);
      const [a, b] = way > 0 ? [ups[q].b, ups[q + 1]?.a ?? s.length - 1] : [ups[q - 1]?.b ?? 0, ups[q].a];
      for (let i = a; i <= b; i++) high = Math.max(high, s[i]);
      if (b > a) break;
    }
    return high;
  };
  const highest = raise ? s.reduce((a, b) => Math.max(a, b), -Infinity) : 0;
  let raised = raise && ups.length > limits(r, "suit").length;
  ups.forEach(({ a, b }, k) => {
    let level = own[k];
    const other = raise ? Math.min(beyond(k, -1), beyond(k, 1)) : level;
    if (other - level > DIP.share * (highest - other)) [level, raised] = [other, true];
    for (let i = a; i <= b; i++) y[i] = Math.max(y[i], -level);
  });
  return { found: all(prepare({ x: p.x, y }), r), raised };
}

/** The peaks that point down. */
export function peaksDown(p: Points, clear = true): RunPeak[] {
  const all = study(p);
  return all ? all.downs.filter((q) => !clear || q.height > DEEP.clear * leastDown(all.r)) : [];
}

/**
 * A peak that runs into one that points down would end at the tip of that one, and count what lies above it. It ends where it
 * comes down to the level that the trace goes back to behind the other. Where that can't be told, only the doubt is noted.
 */
function besideOne(r: Ready, q: RunPeak, downs: RunPeak[]): RunPeak {
  const { s, p } = r;
  const wide = q.half ?? (q.to - q.from) / 3;
  const deep = downs.filter((d) => d.height > 0.02 * q.height);
  const tip = (end: number, joined: boolean) => (joined ? undefined : deep.find((d) => Math.abs(d.t - end) < 0.7 * wide));
  const [before, after] = [tip(q.from, q.joined[0]), tip(q.to, q.joined[1])];
  const tips = [before, after].flatMap((d) => d ?? []);
  // two dips at its sides look like one that holds the peak
  const within = deep.some((d) => d.from < q.from && d.to > q.to && (d.half ?? Infinity) < q.to - q.from + 2 * wide);
  if (!tips.length && !within) return q;
  const unsure = { ...q, tip: true };
  // a hump and a broad dip are the baseline, and a spike says nothing of it
  if (!tips.length || wide > 3 * r.wide || tips.some((d) => d.half === undefined || d.half > 1.2 * wide || d.half < 0.3 * wide)) return unsure;
  const [from, to] = [at(p.x, before?.from ?? q.from), at(p.x, after?.to ?? q.to)];
  const line = (i: number) => s[from] + ((s[to] - s[from]) * (p.x[i] - p.x[from])) / (p.x[to] - p.x[from] || 1);
  const top = at(p.x, q.t);
  let [a, b] = [top, top];
  while (a > from && s[a] > line(a)) a--;
  while (b < to && s[b] > line(b)) b++;
  const own = measureRun(r, { a, b, base: [line(a), line(b)], joined: q.joined });
  if (!own || Math.abs(own.t - q.t) > 0.1 * wide || own.area > q.area || own.area < 0.4 * q.area) return unsure;
  const touching = tips.filter((d) => (d === before ? own.from - d.to : d.from - own.to) < 0.1 * wide);
  return { ...own, ...(touching.length && { beside: touching.map((d) => d.t) }) };
}

/** The peaks of a chromatogram in the order in which they came out. */
export function runPeaks(p: Points, o: Integration): RunPeak[] {
  const seen = study(p);
  if (!seen) return [];
  const { plain, r, downs } = seen;
  const [lo, hi] = o.range ?? [-Infinity, Infinity];
  const byHand = (o.hand ?? []).flatMap(([from, to]): RunPeak[] => {
    const [a, b] = [Math.max(0, at(p.x, from)), Math.min(p.x.length - 1, at(p.x, to))];
    const q = b - a < 3 ? null : measureRun(plain, { a, b, base: [plain.s[a], plain.s[b]], joined: [false, false] }, true);
    return q ? [q] : [];
  });
  const found = limits(r, o.parting).flatMap((l) => measureRun(r, l) ?? []).map((q) => besideOne(r, q, downs));
  const all = found.filter((q) => q.t >= lo && q.t <= hi);
  // a solvent peak that was cut off says nothing of how large the others ought to be
  const whole = all.filter((q) => !q.flat);
  const top = Math.max(0, ...(whole.length ? whole : all).map((q) => q.height));
  return [...all.filter((q) => q.height >= (o.least / 100) * top && !byHand.some((h) => q.t > h.from && q.t < h.to)), ...byHand].sort((x, y) => x.t - y.t);
}

/** A stretch without peaks, and from the lowest to the highest reading in it. */
interface Calm {
  h: number;
  from: number;
  to: number;
}

/**
 * The noise beside a peak: from the lowest to the highest reading in the nearest stretch without peaks. The stretch is
 * twenty widths long where the run has that much, and at least five. Where a peak that points down makes up the noise in it,
 * the nearest stretch without one takes its place, and there is no noise to go by if there is none.
 */
export function quiet(p: Points): (q: RunPeak) => Calm | undefined {
  const r = ready(p);
  if (!r) return () => undefined;
  const ups = [...limits(r, "suit"), ...r.filled].map(({ a, b }) => [a, b]);
  const downs = peaksDown(p, false).filter((d) => d.half !== undefined);
  const between = (taken: number[][]): [number, number][] => {
    const gaps: [number, number][] = [];
    let from = 0;
    for (const [a, b] of [...taken.sort((a, b) => a[0] - b[0]), [p.x.length - 1, p.x.length - 1]]) {
      if (a - from > 10) gaps.push([from, a]);
      from = Math.max(from, b);
    }
    return gaps;
  };
  const nearest = (q: RunPeak, gaps: [number, number][]): Calm | undefined => {
    const half = q.half ?? r.wide;
    const away = ([a, b]: [number, number]) => Math.max(0, p.x[a] - q.to, q.from - p.x[b]);
    for (const long of [20, 10, 5]) {
      const near = gaps.filter(([a, b]) => p.x[b] - p.x[a] >= long * half).sort((a, b) => away(a) - away(b))[0];
      if (!near) continue;
      // the end of that stretch which is nearer to the peak
      const [a, b] = p.x[near[1]] <= q.from ? [Math.max(near[0], at(p.x, p.x[near[1]] - long * half)), near[1]] : [near[0], Math.min(near[1], at(p.x, p.x[near[0]] + long * half))];
      if (b - a > 10) return { h: swingIn(p.x, p.y, a, b), from: p.x[a], to: p.x[b] };
    }
    return undefined;
  };
  const gaps = between(ups);
  const clear = downs.length ? between([...ups, ...downs.map((d) => [at(p.x, d.from), at(p.x, d.to)])]) : gaps;
  return (q) => {
    const near = nearest(q, gaps);
    // a dip that is wide beside the stretch is the baseline
    if (!near || !downs.some((d) => d.height > near.h / 2 && d.half! < (near.to - near.from) / 3 && d.t + d.half! > near.from && d.t - d.half! < near.to)) return near;
    const other = nearest(q, clear);
    return other && other.h > near.h ? near : other;
  };
}
