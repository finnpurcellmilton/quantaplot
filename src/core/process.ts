import type { Kind, Spectrum, XUnit } from "./types";
import { convertX, COPPER, isAngle, isHeat, isInfrared, isPhoton, isTime, jacobian } from "./units";

export interface Points {
  x: Float64Array;
  y: Float64Array;
  /** What a table has beside each reading: its error and its name. They stay in step with `x` and `y`. */
  errors?: Float64Array;
  called?: string[];
}

/** The errors and the names of readings that are all still there. */
const kept = ({ errors, called }: Pick<Points, "errors" | "called">): Pick<Points, "errors" | "called"> => ({ ...(errors && { errors }), ...(called && { called }) });

/** Some of these readings in this order, with what stands beside them. */
export const pick = ({ x, y, errors, called }: Points, at: number[]): Points => ({ x: Float64Array.from(at, (i) => x[i]), y: Float64Array.from(at, (i) => y[i]), ...(errors && { errors: Float64Array.from(at, (i) => errors[i]) }), ...(called && { called: at.map((i) => called[i]) }) });
const times = (v: Float64Array, by: number) => (by === 1 ? v : v.map((q) => q * by));
/** The same readings in other units: positions times one number, and heights with their errors times another. */
export const rescaled = (p: Points, across: number, up: number): Points => ({ ...kept(p), x: times(p.x, across), y: times(p.y, up), ...(p.errors && { errors: times(p.errors, Math.abs(up)) }) });
const between = (p: Points, a: number, b: number): Points => ({ x: p.x.subarray(a, b), y: p.y.subarray(a, b), ...kept({ errors: p.errors?.subarray(a, b), called: p.called?.slice(a, b) }) });

/** The wavelength behind the angles of a pattern, in Å. */
const waveOf = (s: Pick<Spectrum, "radiation">): number => s.radiation?.first ?? COPPER;

/**
 * A diffraction pattern on another axis. Angles depend on the X-rays, so one made with other X-rays than the rest of the
 * figure is moved to where the same planes would show with these. What they couldn't reach is left out.
 */
function angles(s: Points & Pick<Spectrum, "xUnit" | "radiation">, unit: XUnit, wavelength: number): Points {
  const own = waveOf(s);
  if (s.xUnit === unit && (unit === "q" || own === wavelength)) return { x: s.x, y: s.y, ...kept(s) };
  const x = s.x.map((v) => convertX(convertX(v, s.xUnit, "q", own), "q", unit, wavelength));
  const end = x.findIndex((v) => !Number.isFinite(v));
  const all = { x, y: s.y, ...kept(s) };
  return end < 0 ? all : between(all, 0, end);
}

/**
 * A trace in the units of the plot. Emission is a density (counts per nm), so its height
 * changes with the unit; absorbance at a wavelength is the same number whatever the axis.
 * `wavelength` is that of the X-rays that angles are given for.
 */
export function toUnit(s: Points & Pick<Spectrum, "xUnit" | "kind" | "radiation">, unit: XUnit, scaleEmission = true, wavelength = waveOf(s)): Points {
  if (isAngle(s.xUnit) && isAngle(unit)) return angles(s, unit, wavelength);
  if (s.xUnit !== unit && ((isTime(s.xUnit) && isTime(unit)) || (isHeat(s.xUnit) && isHeat(unit)))) return { x: s.x.map((v) => convertX(v, s.xUnit, unit)), y: s.y, ...kept(s) };
  if (s.xUnit === unit || !isPhoton(s.xUnit) || !isPhoton(unit)) return { x: s.x, y: s.y, ...kept(s) };
  const at: number[] = [];
  for (let i = 0; i < s.x.length; i++) if (s.x[i] > 0) at.push(i);
  if ((s.xUnit === "nm") !== (unit === "nm")) at.reverse();
  const own = pick(s, at);
  const x = own.x.map((v) => convertX(v, s.xUnit, unit));
  if (!scaleEmission || s.kind !== "emission") return { ...own, x };
  const by = own.x.map((v) => jacobian(v, s.xUnit, unit));
  return { ...own, x, y: own.y.map((v, i) => v * by[i]), ...(own.errors && { errors: own.errors.map((v, i) => v * by[i]) }) };
}

/** Linear interpolation; NaN outside the data. */
export function valueAt(p: Points, x: number): number {
  const n = p.x.length;
  if (n === 0 || x < p.x[0] || x > p.x[n - 1]) return NaN;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (p.x[mid] <= x) lo = mid;
    else hi = mid;
  }
  if (hi === lo || p.x[hi] === p.x[lo]) return p.y[lo];
  return p.y[lo] + ((p.y[hi] - p.y[lo]) * (x - p.x[lo])) / (p.x[hi] - p.x[lo]);
}

/** Do two curves have all their readings at the same places, as the columns of a table do? */
export const inStep = (a: Points, b: Points): boolean => a.x.length === b.x.length && a.x.every((v, i) => v === b.x[i]);

/** The readings of a curve at those of another. Where a table has two rows at one place, each reading goes with its own row. */
export const valuesAt = (p: Points, at: Points): Float64Array => (inStep(p, at) ? p.y : at.x.map((v) => valueAt(p, v)));

/** Trapezium-rule area between two x values. */
export function area(p: Points, range?: [number, number]): number {
  const [lo, hi] = range ?? [-Infinity, Infinity];
  let sum = 0;
  for (let i = 1; i < p.x.length; i++) {
    const a = Math.max(p.x[i - 1], lo);
    const b = Math.min(p.x[i], hi);
    const mean = b > a ? (valueAt(p, a) + valueAt(p, b)) / 2 : NaN;
    if (Number.isFinite(mean)) sum += mean * (b - a);
  }
  return sum;
}

/** To "band" goes by the first band of an absorption spectrum, and by the highest value for all else. */
export type Normalise = "none" | "max" | "band" | "area" | "at";

/** Kinds whose signal can be negative are scaled by their largest absolute value. */
export const SIGNED: ReadonlySet<Kind> = new Set(["cd", "g", "cv", "iv", "dsc", "dtg"]);

/**
 * The number to divide by, or null when the trace cannot be normalised that way (nothing in
 * range, or a zero or negative reference that would flip the trace upside down).
 */
export function normaliser(p: Points, kind: Kind, mode: Normalise, range?: [number, number], at?: number): number | null {
  if (mode === "none") return 1;
  if (mode === "at") {
    const v = at === undefined ? NaN : valueAt(p, at);
    return Number.isFinite(v) && v > 0 ? v : null;
  }
  if (mode === "area") {
    const a = area(p, range);
    return a > 0 ? a : null;
  }
  const [lo, hi] = range ?? [-Infinity, Infinity];
  let best = 0;
  for (let i = 0; i < p.x.length; i++) {
    if (p.x[i] < lo || p.x[i] > hi || !Number.isFinite(p.y[i])) continue;
    best = Math.max(best, SIGNED.has(kind) ? Math.abs(p.y[i]) : p.y[i]);
  }
  return best > 0 ? best : null;
}

/** The same for all traces of a figure, by what curve each belongs to. The sweeps of one curve are divided by the largest number of them all, or a voltammogram would be torn where it turns. */
export const forCurves = (by: (number | null)[], curve: (string | undefined)[]): (number | null)[] =>
  by.map((v, i) => (curve[i] === undefined ? v : Math.max(...by.filter((_, k) => curve[k] === curve[i]).map((w) => w ?? 0)) || null));

export function divide(p: Points, by: number): Points {
  return by === 1 ? p : { ...p, y: p.y.map((v) => v / by), ...(p.errors && { errors: p.errors.map((v) => v / Math.abs(by)) }) };
}

/** The top of a band up to this absorbance can be believed, if the band comes down on its other side. */
const BRIGHT = 2.5;
/** No instrument gives an absorbance as high as this. Traces that go there often hold something else, such as an absorption coefficient. */
const NEVER = 20;

/** From one reading to the next, the slope of a band grows by no more than this. */
const EVEN = 4;

/** So many readings on each side show whether a trace runs evenly there. */
export const BESIDE = 8;

/**
 * How much the trace jumps just before reading `i`, if it runs evenly on both sides. Spectrophotometers do that where they
 * change the detector, the lamp or the grating. No band does: it takes several readings, or comes down again at once.
 */
function jumpAt({ x, y }: Points, i: number): number | undefined {
  if (i < BESIDE || i + BESIDE > x.length) return undefined;
  const gap = x[i] - x[i - 1];
  if (gap > (1.5 * (x[i + BESIDE - 1] - x[i])) / (BESIDE - 1)) return undefined;
  /** The line through the readings of one side: its height in the gap, and how far they scatter about it. Written out, because this is asked for every reading. */
  const side = (from: number) => {
    let [u, v, uu, uv, vv] = [0, 0, 0, 0, 0];
    for (let k = from; k < from + BESIDE; k++) {
      const across = (x[k] - x[i]) / gap + 0.5;
      const up = y[k] - y[i];
      u += across / BESIDE;
      v += up / BESIDE;
      uu += across * across;
      uv += across * up;
      vv += up * up;
    }
    const slope = (uv - BESIDE * u * v) / (uu - BESIDE * u * u);
    return { level: v - slope * u, off: Math.sqrt(Math.max(0, vv - BESIDE * v * v - slope * (uv - BESIDE * u * v)) / (BESIDE - 2)) };
  };
  const [a, b] = [side(i - BESIDE), side(i)];
  const by = b.level - a.level;
  return Math.abs(by) > 8 * Math.max(a.off, b.off) ? by : undefined;
}

/** A place where a trace jumps from one reading to the next. */
export interface Step {
  /** The first reading behind it. */
  i: number;
  /** In nm. */
  at: number;
  /** How much higher the trace goes on. */
  by: number;
}

const STEPPED: ReadonlySet<Kind> = new Set(["absorption", "transmittance", "reflectance"]);

/** The steps in a UV-visible or near-infrared trace that are 1% of its height or more. */
export function stepsIn(s: Pick<Spectrum, "x" | "y" | "xUnit" | "kind">): Step[] {
  if (!STEPPED.has(s.kind) || !isPhoton(s.xUnit) || isInfrared(s)) return [];
  const sorted = Float64Array.from(s.y).sort();
  const n = sorted.length;
  const least = 0.01 * (sorted[Math.ceil(0.98 * n) - 1] - sorted[Math.floor(0.02 * n)]);
  const out: Step[] = [];
  for (let i = BESIDE; i + BESIDE <= n; i++) {
    if (!(Math.abs(s.y[i] - s.y[i - 1]) > 0.7 * least)) continue;
    const by = jumpAt(s, i);
    if (by !== undefined && Math.abs(by) > least) out.push({ i, at: convertX((s.x[i] + s.x[i - 1]) / 2, s.xUnit, "nm"), by });
  }
  return out;
}

/**
 * The trace with its steps closed, because one would pass for a peak, a shoulder or an edge. The part around `keep` stays as
 * it was recorded, and what lies behind a step from there is moved. Unless it is given, that is the part at short wavelengths.
 */
export function withoutSteps<T extends Pick<Spectrum, "x" | "y" | "xUnit" | "kind">>(s: T, keep = s.xUnit === "nm" ? -Infinity : Infinity, steps = stepsIn(s)): T {
  if (!steps.length) return s;
  const moved = (y: number, k: number) => steps.reduce((v, { i, by }) => (keep < s.x[i] ? (k >= i ? v - by : v) : k < i ? v + by : v), y);
  return { ...s, y: s.y.map(moved) };
}

/**
 * Beyond this many nm, light that was gone comes back at shorter wavelengths, because solvents absorb there in narrow bands.
 * Below it, a jump is where the light ends, however even the readings behind it look.
 */
const NEAR_INFRARED = 700;
/** Light is there again where the readings run evenly over so many nm, or over at least so many readings and 10 nm up to the end of the trace. */
const BACK = { nm: 100, readings: 12 };

/** Where the readings of an absorption trace can't be real, in nm: below `from`, and in `holes`, from the first such reading to the last. */
export interface Dark {
  from?: number;
  holes: [number, number][];
}

/** Which readings `usable` left out: "below 290 nm", or "below 284 to 290 nm" for several spectra. */
export const partsOut = ({ from, holes }: { from?: number | number[]; holes: [number, number][] }): string =>
  [...holes.map(([a, b]) => `from ${a.toFixed(0)} to ${b.toFixed(0)} nm`), ...(from === undefined ? [] : [`below ${[from].flat().map((v) => v.toFixed(0)).join(" to ")} nm`])].join(" and ");

/**
 * The part of an absorption trace that can be real. Where the solvent or sample lets no light through,
 * instruments write values such as 10 or -5, or jump. Going from long wavelength to short, everything
 * from the first such reading on is left out. `from` is the wavelength it was cut at.
 *
 * In the near infrared only the patch without light is left out, and light has to come back behind it. These `holes` are
 * given in nm. A step is no reason to leave anything out there.
 */
export function usable<T extends Points & Pick<Spectrum, "xUnit" | "kind"> & { prep?: { times?: number } }>(s: T): { trace: T; from?: number; holes: [number, number][] } {
  if (s.kind !== "absorption" || !isPhoton(s.xUnit) || isInfrared(s)) return { trace: s, holes: [] };
  // a reading of 0.8 that was multiplied by 10 for a dilution is still a good one
  const by = Math.max(1, Math.abs(s.prep?.times ?? 1));
  const n = s.x.length;
  if (s.y.reduce((k, v) => k + (v > NEVER * by ? 1 : 0), 0) > 0.05 * n) return { trace: s, holes: [] };
  const red = s.xUnit === "nm" ? n - 1 : 0;
  const step = red ? -1 : 1;
  const change = (i: number) => Math.abs(s.y[i] - s.y[i - step]);
  /**
   * Narrow, strong bands rise as fast as the wall of a solvent does. But they rise evenly, one reading after another, and
   * come down again in the same way. Returns how many readings on that is, or 0 if this isn't such a band.
   */
  const band = (from: number, k: number): number => {
    if (k < 2 || !(s.y[from] > s.y[from - step] && s.y[from - step] > s.y[from - 2 * step])) return 0;
    let [top, low, wide] = [0, 0, 0];
    for (let i = from, on = 0; k + on < n; i += step, on++) {
      const v = s.y[i];
      if (!(v < BRIGHT * by) || (change(i) > 0.1 * by && change(i) > EVEN * change(i - step))) return 0;
      // a step down before the top, or up after it, can only be small
      if (v > top) {
        if (low < 0.95 * top) return 0;
        top = v;
        low = v;
      } else if (v > low + 0.05 * top) return low < 0.7 * top && wide > 3 ? on : 0;
      low = Math.min(low, v);
      if (v < 0.3 * top) return wide > 3 ? on : 0;
      if (v > 0.5 * top) wide++;
    }
    return 0;
  };
  const nm = (i: number) => convertX(s.x[i], s.xUnit, "nm");
  /**
   * Where an even stretch begins, going from reading `i` one way. It begins at an absorbance under 1. Blocked light can
   * read as an even -0.05, so behind a dark patch some readings have to be above zero.
   */
  const evenFrom = (i: number, way: number): number | undefined => {
    let [start, above] = [i, i - way];
    const lights = () => way !== step || (above - start) * way >= 0;
    for (let j = i; j >= 0 && j < n; j += way) {
      const v = s.y[j];
      if (v > 0) above = j;
      const bright = v > -0.25 * by && v < BRIGHT * by;
      const jumps = j !== start && Math.abs(v - s.y[j - way]) > Math.max(0.02 * by, 0.05 * v);
      if (!bright || jumps || (j === start && v >= by)) start = bright && v < by ? j : j + way;
      else if (Math.abs(nm(j) - nm(start)) >= BACK.nm && Math.abs(j - start) >= BACK.readings && lights()) return start;
    }
    const last = way > 0 ? n - 1 : 0;
    return (last - start) * way >= BACK.readings && Math.abs(nm(last) - nm(start)) >= 10 && lights() ? start : undefined;
  };
  /** The patches without light, from the first to the last reading. */
  const dark: [number, number][] = [];
  const lit = (a: number, b: number): { trace: T; holes: [number, number][] } => {
    const good = (i: number) => !dark.some(([p, q]) => i >= p && i <= q);
    const own = dark.length ? pick(s, Array.from({ length: b - a }, (_, k) => a + k).filter(good)) : between(s, a, b);
    return { trace: { ...s, ...own }, holes: dark.map(([p, q]) => (red ? [nm(p), nm(q)] : [nm(q), nm(p)])) };
  };
  let [lo, hi] = [Infinity, -Infinity];
  /** Up to this reading, steep changes were found to belong to a band. */
  let past = 0;
  for (let i = red, k = 0; k < n; i += step, k++) {
    const v = s.y[i];
    const steep = k > past && change(i) > 0.1 * by && change(i) > 0.3 * Math.max(hi - lo, change(i) / 2);
    const on = steep ? band(i, k) : 0;
    if (on) past = k + on;
    const impossible = v > 5 * by || v < -0.25 * by;
    const far = nm(i) > NEAR_INFRARED;
    if (impossible || (steep && !on && !(far && v < BRIGHT * by && jumpAt(s, red ? i + 1 : i) !== undefined))) {
      // the few readings beside a jump are usually already wrong
      const [a, b] = red ? [i + 4, n] : [0, i - 3];
      const again = far ? evenFrom(i, step) : undefined;
      if (again !== undefined) {
        const before = k ? evenFrom(i - step, -step) : undefined;
        const ends = [before === undefined ? red : before - 2 * step, again + 2 * step].map((j) => Math.min(n - 1, Math.max(0, j)));
        dark.push(red ? [ends[1], ends[0]] : [ends[0], ends[1]]);
        [i, k] = [again, Math.abs(again - red)];
        past = k;
        continue;
      }
      if (b - a < 7) break;
      return { ...lit(a, b), from: nm(red ? a : b - 1) };
    }
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  return dark.length ? lit(0, n) : { trace: s, holes: [] };
}

/** Light comes through again where so many readings in a row, over 10 nm or more, are even and lower than 1. */
const AGAIN = 12;
const walls = new WeakMap<Float64Array, { unit: XUnit; dark: Dark }>();

/**
 * The parts of an absorption trace that can't set the scale of a figure. They are what `usable` leaves out, unless light comes through
 * again below its cut: then that was a strong band, or a jump between two detectors.
 */
export function darkIn(s: Pick<Spectrum, "x" | "y" | "xUnit" | "kind"> & { prep?: { times?: number } }): Dark {
  if (s.kind !== "absorption") return { holes: [] };
  const known = walls.get(s.y);
  if (known?.unit === s.xUnit) return known.dark;
  const { from, holes } = usable(s);
  const dark: Dark = from === undefined ? { holes } : { holes: [] };
  walls.set(s.y, { unit: s.xUnit, dark });
  if (from === undefined) return dark;
  const by = Math.max(1, Math.abs(s.prep?.times ?? 1));
  const p = toUnit(s, "nm", false);
  const even = (i: number) => p.y[i] > 0 && p.y[i] < by && Math.abs(p.y[i] - p.y[i - 1]) < 0.02 * by;
  for (let end = p.x.length; ; ) {
    const part = usable({ ...s, xUnit: "nm", x: p.x.subarray(0, end), y: p.y.subarray(0, end) });
    dark.holes.push(...part.holes);
    dark.from = part.from;
    if (part.from === undefined) break;
    let start = end - 1;
    while (start >= 0 && p.x[start] >= part.from) start--;
    let i = start;
    for (; i > 0 && (start - i < AGAIN || p.x[start] - p.x[i] < 10); i--) if (!even(i)) start = i - 1;
    if (i <= 0) break;
    end = start + 1;
  }
  return dark;
}

/** The same trace, blank outside of these parts. */
export const blankOutside = (p: Points, parts: [number, number][]): Points => ({ ...kept(p), x: p.x, y: p.y.map((v, i) => (parts.some(([a, b]) => p.x[i] >= a && p.x[i] <= b) ? v : NaN)) });

/**
 * How far apart to move traces so that none touches the next, with the first on top. The same step for all,
 * because uneven steps would suggest differences that aren't there. `within` holds the values of each trace that
 * count, when noise runs beyond them.
 */
export function stackStep(list: Points[], range: [number, number] = [-Infinity, Infinity], within?: [number, number][]): number {
  let step = 0;
  let tall = 0;
  const kept = (k: number, v: number) => (within ? Math.min(Math.max(v, within[k][0]), within[k][1]) : v);
  list.forEach((p, k) => {
    let [lo, hi] = [Infinity, -Infinity];
    for (let i = 0; i < p.x.length; i++) {
      if (p.x[i] < range[0] || p.x[i] > range[1] || !Number.isFinite(p.y[i])) continue;
      const v = kept(k, p.y[i]);
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
      const under = k + 1 < list.length ? valueAt(list[k + 1], p.x[i]) : NaN;
      if (Number.isFinite(under)) step = Math.max(step, kept(k + 1, under) - v);
    }
    if (hi > lo) tall = Math.max(tall, hi - lo);
  });
  // traces that are almost the same would otherwise lie nearly on top of each other
  return Math.max(step + 0.08 * tall, 0.3 * tall);
}
