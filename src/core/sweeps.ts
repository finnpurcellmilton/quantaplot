import { tidy, type Spectrum } from "./types";

/*
 * Curves that run back: a voltammogram goes to a potential and returns, and so does the field of a hysteresis loop. Every
 * trace of this program has its positions in order, so such a curve becomes one trace for each way that it goes. They
 * share a colour and a name in the key, and together look like the curve that was recorded.
 */

/** One way of a curve, in the order in which positions rise. */
export interface Sweep {
  x: Float64Array;
  y: Float64Array;
  /** It was recorded from its highest position to its lowest. */
  down: boolean;
  /** Which time round it belongs to, for a voltammogram. */
  cycle?: number;
  /** Which of the readings these are, as they were recorded, and what a table has beside them. */
  rows?: number[];
  errors?: Float64Array;
  called?: string[];
}

/** One way as places in the list of readings that count, from the first to the last. */
interface Part {
  from: number;
  to: number;
  down: boolean;
}

/** A curve has turned when it is this share of its whole width back from where it was furthest. Less is only scatter. */
const TURNED = 0.02;
const FEWEST = 5;
/** Points in no order at all, such as those of a calibration, turn round all the time. */
const MOST = 200;

/** The places of the readings that count, and the ways among them, or null for a curve that only goes one way. */
function partsIn(xs: ArrayLike<number>, ys: ArrayLike<number>): { at: number[]; parts: Part[]; least: number } | null {
  const at: number[] = [];
  for (let i = 0; i < Math.min(xs.length, ys.length); i++) if (Number.isFinite(xs[i]) && Number.isFinite(ys[i])) at.push(i);
  if (at.length < 2 * FEWEST) return null;
  let [lo, hi] = [Infinity, -Infinity];
  for (const i of at) [lo, hi] = [Math.min(lo, xs[i]), Math.max(hi, xs[i])];
  const least = TURNED * (hi - lo);
  if (!(least > 0)) return null;
  /** Each part from its first to its last place in the list. The place where a curve turns belongs to both ways. */
  const parts: Part[] = [];
  let [from, far, way] = [0, 0, 0];
  for (let k = 1; k < at.length; k++) {
    const [now, best] = [xs[at[k]], xs[at[far]]];
    if (!way) {
      if (Math.abs(now - xs[at[from]]) > least) [way, far] = [Math.sign(now - xs[at[from]]), k];
      continue;
    }
    if ((now - best) * way >= 0) far = k;
    else if ((best - now) * way > least) {
      parts.push({ from, to: far, down: way < 0 });
      [from, far, way] = [far, k, -way];
    }
  }
  if (way) parts.push({ from, to: at.length - 1, down: way < 0 });
  // one step from the end of a scan to the beginning of the next isn't a way of its own
  const real = parts.flatMap((p, i) => {
    if (p.to - p.from === 1 && i && i < parts.length - 1) return [];
    const after = (q: typeof p | undefined) => q !== undefined && q.to - q.from === 1;
    return [{ ...p, from: after(parts[i - 1]) ? parts[i - 1].to : p.from }];
  });
  // a few readings before the first turn, or after the last, are no way of their own and are left out
  while (real.length > 2 && real[0].to - real[0].from + 1 < FEWEST) real.shift();
  while (real.length > 2 && real[real.length - 1].to - real[real.length - 1].from + 1 < FEWEST) real.pop();
  return real.length < 2 || real.some((p) => p.to - p.from + 1 < FEWEST) ? null : { at, parts: real, least };
}

function wayOf(xs: ArrayLike<number>, ys: ArrayLike<number>, at: number[], { from, to, down }: Part): Sweep {
  const own = at.slice(from, to + 1);
  // readings scatter a little, also in where they were taken
  own.sort((p, q) => xs[p] - xs[q] || (down ? q - p : p - q));
  return { x: Float64Array.from(own, (i) => xs[i]), y: Float64Array.from(own, (i) => ys[i]), down, rows: own };
}

/** The ways that a curve goes, one after the other, or null for one that only goes one way. */
export function sweepsIn(xs: ArrayLike<number>, ys: ArrayLike<number>): Sweep[] | null {
  const found = partsIn(xs, ys);
  return found && found.parts.length <= MOST ? found.parts.map((p) => wayOf(xs, ys, found.at, p)) : null;
}

/** More cycles than this can't be told apart on a figure. */
const CYCLES = 100;

/**
 * The ways of a voltammogram with the cycles they belong to. A cycle ends where the potential comes back to where the
 * scan began, going the same way, so a way that goes past that place is cut in two. Of very many cycles, some are taken
 * that lie evenly between the first and the last.
 */
export function cyclesIn(xs: ArrayLike<number>, ys: ArrayLike<number>): { sweeps: Sweep[]; of: number } | null {
  const found = partsIn(xs, ys);
  if (!found) return null;
  const { at, parts, least } = found;
  const [start, first] = [xs[at[parts[0].from]], parts[0].down];
  const out: (Part & { cycle: number })[] = [];
  let cycle = 1;
  for (const [i, p] of parts.entries()) {
    if (i < 2 || p.down !== first) {
      out.push({ ...p, cycle });
      continue;
    }
    let k = p.from;
    while (k <= p.to && (first ? xs[at[k]] > start : xs[at[k]] < start)) k++;
    const [before, after] = [k - p.from + 1 >= FEWEST && Math.abs(start - xs[at[p.from]]) > least, p.to - k + 1 >= FEWEST && Math.abs(xs[at[p.to]] - start) > least];
    if (!after) out.push({ ...p, cycle });
    else if (!before) out.push({ ...p, cycle: ++cycle });
    else out.push({ ...p, to: k, cycle }, { ...p, from: k, cycle: ++cycle });
  }
  const step = Math.max(1, (cycle - 1) / (CYCLES - 1));
  const kept = new Set(Array.from({ length: Math.min(cycle, CYCLES) }, (_, i) => Math.round(1 + i * step)));
  return { sweeps: out.filter((p) => kept.has(p.cycle)).map((p) => ({ ...wayOf(xs, ys, at, p), cycle: p.cycle })), of: cycle };
}

/** How fast the positions change, in their unit for each one of time: the middle one of all ways. */
export function rateIn(times: ArrayLike<number>, xs: ArrayLike<number>): number | null {
  const found = partsIn(xs, times);
  const at = found?.at ?? Array.from({ length: Math.min(times.length, xs.length) }, (_, i) => i).filter((i) => Number.isFinite(times[i]) && Number.isFinite(xs[i]));
  if (at.length < 2) return null;
  const rates = (found?.parts ?? [{ from: 0, to: at.length - 1, down: false }]).flatMap(({ from, to }) => {
    // the first and last readings of a way can be off
    const [a, b] = [at[Math.round(from + 0.1 * (to - from))], at[Math.round(to - 0.1 * (to - from))]];
    return times[b] > times[a] && xs[a] !== xs[b] ? [Math.abs((xs[b] - xs[a]) / (times[b] - times[a]))] : [];
  });
  return rates.length ? rates.sort((a, b) => a - b)[rates.length >> 1] : null;
}

/** A curve that runs back as traces for each of its ways, repeated scans as traces of their own, and any other as it is. */
export function sweepsApart(s: Spectrum): Spectrum[] {
  const { sweeps, errors: _, called: __, ...rest } = s;
  if (!sweeps) return [s];
  const own = ({ x, y, errors, called }: Sweep) => ({ x, y, ...(errors && { errors }), ...(called && { called }) });
  // scans that all run the same way are no loop. Each can be measured and coloured by itself.
  const scans = s.kind !== "cv" && s.kind !== "iv" && s.kind !== "iso" && sweeps.length > 1 && sweeps.every((w) => w.down === sweeps[0].down && w.cycle === undefined);
  if (scans) return sweeps.map((w, i) => ({ ...rest, ...own(w), name: `${s.name} (scan ${i + 1})`, warnings: i ? [] : s.warnings }));
  const there = sweeps.length === 2 && sweeps[0].down !== sweeps[1].down;
  const several = new Set(sweeps.map((w) => w.cycle)).size > 1;
  const word = (i: number): string => {
    if (s.kind === "iso" && (there || sweeps.length === 1)) return sweeps[i].down ? "desorption" : "adsorption";
    if (there) return i ? "back" : "forward";
    if (!several) return `sweep ${i + 1}`;
    const { cycle } = sweeps[i];
    return `cycle ${cycle}, sweep ${i - sweeps.findIndex((w) => w.cycle === cycle) + 1}`;
  };
  return sweeps.map((w, i) => ({ ...rest, ...own(w), name: `${s.name} (${word(i)})`, loop: s.name, down: w.down, ...(w.cycle !== undefined && { cycle: w.cycle }) }));
}

/** One of these for each curve: a trace that stands alone, or the first way of one that runs back. */
export const firstWays = <T extends { loop?: string }>(list: T[]): T[] => list.filter((t, i) => t.loop === undefined || list.findIndex((o) => o.loop === t.loop) === i);

/** The readings of one way of a curve again, from another curve that was recorded alike: the same way of the same cycle, or of the last one. */
export function sameWay(of: { down?: boolean; cycle?: number }, ways: (Pick<Sweep, "x" | "y"> & { down?: boolean; cycle?: number })[]): { x: Float64Array; y: Float64Array } | null {
  const alike = ways.length === 1 || of.down === undefined ? ways : ways.filter((w) => w.down === of.down);
  if (!alike.length) return null;
  const cycle = alike.some((w) => w.cycle === of.cycle) ? of.cycle : alike[alike.length - 1].cycle;
  // a way that was cut where its cycle ends is put together again
  const parts = alike.filter((w) => w.cycle === cycle).sort((a, b) => a.x[0] - b.x[0]);
  return tidy(parts.flatMap((w) => Array.from(w.x)), parts.flatMap((w) => Array.from(w.y)));
}

/** The name of the whole curve. */
export const curveName = (name: string): string => name.replace(/ \((forward|back|adsorption|desorption|(cycle \d+, )?sweep \d+)\)$/, "");
