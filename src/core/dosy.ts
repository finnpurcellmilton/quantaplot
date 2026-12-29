import { baseline, clear, findPhase, frequencyOf, phased, quiet, transformed, type Complex } from "./nmr";
import type { Sheet, Turn } from "./plane";
import { SOLVENT } from "./shifts";

/*
 * Diffusion measured by NMR. Two pulses of a field gradient mark where molecules are and look again after a while. The
 * further they moved, the weaker their signals are, and the more so the stronger the gradient is. The heights follow
 *
 *   I = I0 exp(-D (\u03b3 g \u03b4)\u00b2 \u0394')
 *
 * where \u0394' is the time between the pulses less a small part of the pulses themselves, which depends on their shape and on
 * how they are arranged (D. Sinnaeve, Concepts Magn. Reson. A 2012, 40, 39).
 */

export type Shape = "rectangle" | "sine";
/** One pulse on each side, or two of opposite sign with a turn of the spins between them. */
export type Way = "single" | "bipolar";

export interface DosyHow {
  broaden: number;
  /** Left out, the program finds it in the strongest spectrum. */
  phase?: Turn;
  flat: boolean;
  /** Added to every shift, in ppm. */
  moved: number;
  by?: string;
  /** The gradients are this much stronger than the file says, after a calibration with a known coefficient. */
  strength?: number;
  /** What was used for that, as in "HDO at 4.70 ppm, D = 19.0 \u00d7 10^{\u221210} m^{2}/s". */
  scaledBy?: string;
}

export interface Dosy {
  nucleus: string;
  mhz: number;
  solvent?: string;
  /** In kelvin. */
  temperature?: number;
  /** Row after row, one for each strength of the gradient. */
  fid: { re: Float32Array; im: Float32Array; points: number; width: number; centre: number; delay: number };
  /** The strength for each row, as the mean over the pulse, in T/m. */
  gradients: number[];
  /**
   * What of the gradients the file doesn't say: how strong the probe makes them, or the steps in which they rose as well.
   * Usual values stand in for it.
   */
  guessed?: "strength" | "steps";
  /** The file doesn't say these either, and nobody has typed them yet. */
  unknown?: ("pulse" | "wait")[];
  /** Both pulses of a pair together, the time from one to the other side, and the gap in a pair; in seconds. */
  pulse: number;
  wait: number;
  gap: number;
  way: Way;
  shape: Shape;
  /** By how much the two pulses of a pair differ, as in the sequence Oneshot. */
  lean?: number;
  how: DosyHow;
}

/** Of the hydrogen nucleus, in rad/s/T (CODATA 2022). */
const GAMMA = 2.6752218708e8;
export const gammaOf = (nucleus: string): number => frequencyOf(nucleus, GAMMA);

/** The time during which molecules move, in seconds, less what the pulses themselves take. */
export function timeOf(d: Pick<Dosy, "pulse" | "wait" | "gap" | "way" | "shape" | "lean">): number {
  const a = (d.lean ?? 0) ** 2;
  if (d.way === "single") return d.wait - d.pulse * (d.shape === "sine" ? 1 / 4 : 1 / 3);
  return d.wait - (d.shape === "sine" ? (d.pulse * (5 - 3 * a)) / 16 : (d.pulse * (2 - a)) / 6) - (d.gap * (1 - a)) / 2;
}

/** (\u03b3 g \u03b4)\u00b2 \u0394' for each row, in s/m\u00b2. */
export const factorsOf = (d: Dosy): number[] => {
  const time = timeOf(d);
  return d.gradients.map((g) => (gammaOf(d.nucleus) * g * (d.how.strength ?? 1) * d.pulse) ** 2 * time);
};

export interface Rows {
  x: Float64Array;
  /** The spectrum of each row. */
  y: Float64Array[];
  phase: Turn;
  /** The scatter of the points without a signal, over all rows. */
  noise: number;
}

/** More points than this make no spectrum of a mixture clearer. */
const MOST = 32768;

const kept = new WeakMap<Float32Array, { broaden: number; spectra: Complex[]; auto?: Turn; key?: string; rows?: Rows }>();

/** From the signals to the spectra, all with the phase and the parts without signals of the strongest. */
export function developDosy(d: Dosy): Rows {
  const { fid, how } = d;
  const count = Math.min(d.gradients.length, Math.floor(fid.re.length / fid.points));
  let had = kept.get(fid.re);
  if (had?.broaden !== how.broaden) {
    const used = Math.min(fid.points, MOST);
    const fill = used * 2 <= MOST ? 1 : 0;
    const spectra = Array.from({ length: count }, (_, r) => transformed({ re: Float64Array.from(fid.re.subarray(r * fid.points, r * fid.points + used)), im: Float64Array.from(fid.im.subarray(r * fid.points, r * fid.points + used)), width: fid.width, centre: fid.centre, delay: fid.delay }, how.broaden, fill));
    had = { broaden: how.broaden, spectra };
    kept.set(fid.re, had);
  }
  const key = JSON.stringify([how.phase, how.flat, how.moved, d.gradients, d.mhz, d.nucleus]);
  if (had.key === key && had.rows) return had.rows;
  const weakest = d.gradients.slice(0, count).reduce((best, g, i, all) => (Math.abs(g) < Math.abs(all[best]) ? i : best), 0);
  const strongest = had.spectra[weakest];
  had.auto ??= findPhase(strongest, fid.width, d.nucleus);
  const phase = how.phase ?? had.auto;
  const n = strongest.re.length;
  const free = how.flat ? clear(strongest, fid.width, Math.max(3, (0.5 * fid.width) / n)) : null;
  const y = had.spectra.map((s) => {
    const own = phased(s, phase.zero, phase.first, 0);
    if (!free) return own;
    const under = baseline(own, free, 3);
    return own.map((v, k) => v - under[k]);
  });
  const step = fid.width / (d.mhz || 1) / n;
  const x = Float64Array.from({ length: n }, (_, k) => fid.centre + how.moved + (k - n / 2) * step);
  const noises = y.map(quiet).sort((a, b) => a - b);
  const rows = { x, y, phase, noise: noises[noises.length >> 1] };
  Object.assign(had, { key, rows });
  return rows;
}

/* ---------- from heights to a coefficient ---------- */

export interface Species {
  /** In m\u00b2/s. */
  D: number;
  /** One standard deviation. */
  error: number;
  /** Its height without a gradient. */
  height: number;
}

export interface Decay {
  species: Species[];
  /** With two kinds: how much of the height without a gradient is that of the slow one, with one standard deviation. */
  slow?: { share: number; error: number };
  /** The fitted height for each row. */
  fitted: number[];
  /** The scatter around the curve as a share of the height without a gradient. */
  scatter: number;
}

/** Solve a small set of linear equations with numbers on both sides, and give the inverse too. */
function inverse(a: number[][]): number[][] | null {
  const n = a.length;
  const m = a.map((row, i) => [...row, ...row.map((_, k) => (i === k ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let top = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[top][c])) top = r;
    if (!(Math.abs(m[top][c]) > 1e-300)) return null;
    [m[c], m[top]] = [m[top], m[c]];
    const by = m[c][c];
    for (let k = 0; k < 2 * n; k++) m[c][k] /= by;
    for (let r = 0; r < n; r++) if (r !== c) {
      const q = m[r][c];
      for (let k = 0; k < 2 * n; k++) m[r][k] -= q * m[c][k];
    }
  }
  return m.map((row) => row.slice(n));
}

function dot(u: number[], v: number[]): number {
  let sum = 0;
  for (let i = 0; i < u.length; i++) sum += u[i] * v[i];
  return sum;
}

/** The best heights for given coefficients, and what is left of the measured ones. */
function heightsFor(b: number[], y: number[], D: number[]): { heights: number[]; cost: number } {
  const p = D.map((d) => b.map((v) => Math.exp(-d * v)));
  const back = inverse(p.map((u) => p.map((v) => dot(u, v))));
  if (!back) return { heights: D.map(() => 0), cost: Infinity };
  const right = p.map((u) => dot(u, y));
  const heights = back.map((row) => dot(row, right));
  return { heights, cost: y.reduce((s, v, i) => s + (v - heights.reduce((t, h, k) => t + h * p[k][i], 0)) ** 2, 0) };
}

/** Fit one or two exponential decays to heights. Returns null where there is no decay to fit. */
export function fitDecay(b: number[], y: number[], count: 1 | 2 = 1): Decay | null {
  const n = b.length;
  if (n < 2 * count + 1 || !(Math.max(...y) > 0)) return null;
  const longest = Math.max(...b);
  // coefficients from those that hardly change anything to those that are gone after the first step
  const grid = Array.from({ length: 49 }, (_, i) => (0.003 / longest) * 10 ** (i / 9.5));
  const p = grid.map((d) => b.map((v) => Math.exp(-d * v)));
  const own = p.map((u) => dot(u, u));
  const seen = p.map((u) => dot(u, y));
  // the best ones explain most of the squares of the heights
  let [most, D] = [0, [] as number[]];
  for (let i = 0; i < grid.length; i++) {
    if (count === 1) {
      const gain = seen[i] ** 2 / own[i];
      if (seen[i] > 0 && gain > most) [most, D] = [gain, [grid[i]]];
    } else for (let j = i + 3; j < grid.length; j++) {
      const both = dot(p[i], p[j]);
      const det = own[i] * own[j] - both * both;
      const [h, k] = [(seen[i] * own[j] - seen[j] * both) / det, (seen[j] * own[i] - seen[i] * both) / det];
      const gain = h * seen[i] + k * seen[j];
      if (h > 0 && k > 0 && gain > most) [most, D] = [gain, [grid[i], grid[j]]];
    }
  }
  if (!D.length) return null;
  // Gauss and Newton take it from here, on the logarithms so that coefficients stay above zero
  let state = heightsFor(b, y, D);
  let cover: number[][] | null = null;
  for (let round = 0; round < 40; round++) {
    const h = state.heights;
    const slopes = [...D.map((d, k) => b.map((v) => -h[k] * v * d * Math.exp(-d * v))), ...D.map((d) => b.map((v) => Math.exp(-d * v)))];
    const off = y.map((v, i) => v - D.reduce((s, d, k) => s + h[k] * Math.exp(-d * b[i]), 0));
    cover = inverse(slopes.map((u) => slopes.map((v) => dot(u, v))));
    if (!cover) return null;
    const right = slopes.map((u) => dot(u, off));
    const by = cover.slice(0, count).map((row) => dot(row, right));
    let share = 1;
    let next = state;
    let to = D;
    for (; share > 1e-4; share /= 2) {
      to = D.map((d, k) => d * Math.exp(Math.min(Math.max(by[k] * share, -1), 1)));
      next = heightsFor(b, y, to);
      if (next.cost <= state.cost) break;
    }
    if (next.cost > state.cost) break;
    const done = Math.max(...by.map((v) => Math.abs(v * share))) < 1e-9;
    [D, state] = [to, next];
    if (done) break;
  }
  if (!cover || !D.every((d) => Number.isFinite(d) && d > 0) || !state.heights.every((h) => h > 0)) return null;
  const spread = state.cost / Math.max(1, n - 2 * count);
  const species = D.map((d, k) => ({ D: d, error: d * Math.sqrt(Math.max(0, cover![k][k] * spread)), height: state.heights[k] })).sort((p, q) => q.D - p.D);
  const fitted = b.map((v) => species.reduce((s, q) => s + q.height * Math.exp(-q.D * v), 0));
  const whole = species.reduce((s, q) => s + q.height, 0);
  const fit: Decay = { species, fitted, scatter: Math.sqrt(spread) / whole };
  if (count === 1) return fit;
  // the two heights are uncertain together: what one of them gains, the other one loses
  const [h, k] = state.heights;
  const both = k * k * cover[2][2] + h * h * cover[3][3] - 2 * h * k * cover[2][3];
  return { ...fit, slow: { share: species[1].height / whole, error: Math.sqrt(Math.max(0, both * spread)) / whole ** 2 } };
}

/**
 * What two kinds of molecules in a signal give, if they fit clearly better than the one that was fitted: by more than
 * noise explains (an F test at 1%, which noise passes in one of 200 signals), and where the points are more than 0.3% of
 * the height off the curve. Every decay is bent a little, because no gradient is quite the same all along the tube. HDO
 * alone was 0.13% off its curve in a real measurement, and two kinds would have fitted that five times better.
 */
export function twoKinds(b: number[], y: number[], one: Decay | null): Decay | undefined {
  const two = one && one.scatter > 0.003 ? fitDecay(b, y, 2) : null;
  if (!one || !two) return undefined;
  const free = y.length - 4;
  const left = (f: Decay, n: number) => (f.scatter * f.species.reduce((s, q) => s + q.height, 0)) ** 2 * n;
  return (left(two, free) / left(one, free + 2)) ** (free / 2) < 0.01 ? two : undefined;
}

/* ---------- signals ---------- */

export interface DosySignal {
  /** From here to there, in ppm. */
  from: number;
  to: number;
  /** Where it is highest. */
  at: number;
  /** Its area in each row. */
  areas: number[];
  decay: Decay | null;
}

/** The area of every row between two shifts. */
export function areasOf(r: Rows, from: number, to: number): number[] {
  const [a, b] = [from, to].map((v) => ((v - r.x[0]) / (r.x[r.x.length - 1] - r.x[0])) * (r.x.length - 1)).sort((p, q) => p - q);
  const [i, j] = [Math.max(0, Math.ceil(a)), Math.min(r.x.length - 1, Math.floor(b))];
  const step = (r.x[r.x.length - 1] - r.x[0]) / (r.x.length - 1);
  return r.y.map((y) => {
    let sum = 0;
    for (let k = i; k <= j; k++) sum += y[k];
    return sum * step;
  });
}

/** The strongest row: the one with the weakest gradient. */
export const firstRow = (d: Dosy, r: Rows): Float64Array => r.y[d.gradients.slice(0, r.y.length).reduce((best, g, i, all) => (Math.abs(g) < Math.abs(all[best]) ? i : best), 0)];

/**
 * The height by which signals are strong or faint: that of the tallest one that isn't of the solvent, as water can be
 * hundreds of times taller than all of the sample. What is left of a solvent that tall reaches far, which sets a limit.
 */
function tallest(d: Dosy, r: Rows, y: Float64Array): number {
  const known = d.nucleus === "1H" && d.solvent ? SOLVENT[d.solvent] : undefined;
  const places = known ? [...known.H.map((h) => h.at), known.water] : [];
  // the place of water moves with the temperature and what is dissolved in it
  const wide = known && known.H[0].at === known.water ? 0.25 : 0.06;
  const n = y.length;
  let [all, own] = [0, 0];
  for (let k = Math.round(n * 0.02); k < n * 0.98; k++) {
    if (y[k] > all) all = y[k];
    if (y[k] > own && !places.some((p) => Math.abs(r.x[k] - p) < wide)) own = y[k];
  }
  return Math.max(own, 0.2 * all);
}

/** Every stretch of the spectrum that stands clear of the noise, split where two signals meet in a deep valley. */
export function dosySignals(d: Dosy, r: Rows, least = 0.01): DosySignal[] {
  const y = firstRow(d, r);
  const n = y.length;
  const floor = Math.max(8 * r.noise, least * tallest(d, r, y));
  const b = factorsOf(d);
  const step = (r.x[n - 1] - r.x[0]) / (n - 1);
  // lines of one multiplet are at most this far apart, and a deep valley wider than that separates two signals
  const near = Math.round(12 / (d.mhz || 1) / step);
  const parts: [number, number][] = [];
  for (let k = 1; k < n - 1; k++) {
    if (y[k] < floor) continue;
    const last = parts[parts.length - 1];
    let [begin, end] = [k, k];
    while (begin > (last ? last[1] + 1 : 0) && y[begin - 1] >= floor * 0.5) begin--;
    while (end + 1 < n && y[end + 1] >= floor * 0.5) end++;
    if (last && begin - last[1] < near) last[1] = end;
    else parts.push([begin, end]);
    k = end;
  }
  return parts
    .filter(([i, j]) => j - i >= 2 && i > n * 0.01 && j < n * 0.99)
    .map(([i, j]) => {
      let at = i;
      for (let k = i; k <= j; k++) if (y[k] > y[at]) at = k;
      const [from, to] = [r.x[i], r.x[j]];
      const areas = areasOf(r, from, to);
      return { from, to, at: r.x[at], areas, decay: fitDecay(b.slice(0, areas.length), areas) };
    });
}

/* ---------- the map ---------- */

export interface DosyMap {
  sheet: Sheet;
  /** Each peak with its coefficient, from the strongest down. */
  peaks: { x: number; D: number; error: number; height: number }[];
  /** Shifts of peaks whose coefficient is too uncertain to draw them. */
  vague: number[];
}

/**
 * A map of shifts against coefficients. Every peak of the spectrum is drawn at its own coefficient, as a bell curve as
 * wide as that is uncertain, but not narrower than can be seen.
 */
export function dosyMap(d: Dosy, r: Rows, range?: [number, number], least = 0.01): DosyMap {
  const y = firstRow(d, r);
  const n = y.length;
  const b = factorsOf(d);
  const floor = Math.max(8 * r.noise, least * tallest(d, r, y));
  const peaks: { i: number; from: number; to: number; D: number; error: number; height: number }[] = [];
  const vague: number[] = [];
  let last = -1;
  for (let k = 1; k < n - 1; k++) {
    if (y[k] < floor || y[k] < y[k - 1] || y[k] <= y[k + 1]) continue;
    // a wiggle on the side of a line isn't a peak of its own
    let [from, to] = [k, k];
    while (from > 0 && y[from - 1] <= y[from] && y[from - 1] > floor * 0.2) from--;
    while (to < n - 1 && y[to + 1] <= y[to] && y[to + 1] > floor * 0.2) to++;
    if (y[k] - Math.max(y[from], y[to]) < Math.max(4 * r.noise, 0.05 * y[k]) && last >= 0 && k - peaks[last].i < 6) continue;
    // the core of the line, where a neighbour adds least
    let [p, q] = [k, k];
    while (p > from && y[p - 1] > 0.5 * y[k]) p--;
    while (q < to && y[q + 1] > 0.5 * y[k]) q++;
    const heights = r.y.map((row) => {
      let sum = 0;
      for (let i = p; i <= q; i++) sum += row[i];
      return sum / (q - p + 1);
    });
    const fit = fitDecay(b.slice(0, heights.length), heights);
    if (!fit) {
      vague.push(k);
      continue;
    }
    peaks.push({ i: k, from, to, D: fit.species[0].D, error: fit.species[0].error, height: y[k] });
    last = peaks.length - 1;
  }
  const good = peaks.filter((p) => p.error < 0.3 * p.D);
  vague.push(...peaks.filter((p) => !good.includes(p)).map((p) => p.i));
  const logs = good.map((p) => Math.log10(p.D)).sort((u, v) => u - v);
  const [lo, hi] = range ?? (logs.length ? [Math.floor((logs[0] - 0.35) * 4) / 4, Math.ceil((logs[logs.length - 1] + 0.35) * 4) / 4] : [-11, -8]);
  const nx = Math.min(4096, n);
  const by = n / nx;
  const ny = 512;
  const z = new Float32Array(nx * ny);
  const finest = Math.max(0.008, 0.009 * (hi - lo));
  for (const p of good) {
    const [middle, wide] = [Math.log10(p.D), Math.max(finest, p.error / p.D / Math.LN10)];
    const [j0, j1] = [Math.max(0, Math.floor(((middle - 4 * wide - lo) / (hi - lo)) * (ny - 1))), Math.min(ny - 1, Math.ceil(((middle + 4 * wide - lo) / (hi - lo)) * (ny - 1)))];
    for (let j = j0; j <= j1; j++) {
      const v = lo + (j * (hi - lo)) / (ny - 1);
      const g = Math.exp(-0.5 * ((v - middle) / wide) ** 2);
      for (let i = Math.floor(p.from / by); i <= Math.floor(p.to / by); i++) {
        let high = 0;
        for (let k = Math.max(p.from, Math.floor(i * by)); k <= Math.min(p.to, Math.floor((i + 1) * by) - 1); k++) high = Math.max(high, y[k]);
        const at = j * nx + i;
        z[at] = Math.max(z[at], high * g);
      }
    }
  }
  const step = (r.x[n - 1] - r.x[0]) / (n - 1);
  return { sheet: { z, nx, ny, x: [r.x[0] + (step * (by - 1)) / 2, r.x[0] + step * (by * nx - (by + 1) / 2)], y: [lo, hi] }, peaks: good.map((p) => ({ x: r.x[p.i], D: p.D, error: p.error, height: p.height })).sort((a, c) => c.height - a.height), vague: vague.sort((a, c) => c - a).map((i) => r.x[i]) };
}

/** Lines of one multiplet are nearer to each other than this, in Hz. */
const MULTIPLET = 8;

/**
 * Peaks with the same coefficient belong to one kind of molecule. Returns them from the fastest to the slowest. The
 * strong peaks say which kinds there are, so that a faint one with an uncertain coefficient doesn't become a kind. Lines
 * beside each other whose coefficients are much alike are most likely one multiplet, and count as one peak.
 */
export function kindsOf(peaks: DosyMap["peaks"], mhz = 0): { D: number; error: number; peaks: DosyMap["peaks"] }[] {
  type Group = { D: number; error: number; height: number; peaks: DosyMap["peaks"] };
  const signals: Group[] = [];
  for (const p of [...peaks].sort((a, b) => a.x - b.x)) {
    const last = signals[signals.length - 1];
    const beside = last && (p.x - last.peaks[last.peaks.length - 1].x) * mhz < MULTIPLET && mhz > 0;
    if (beside && Math.abs(last.D - p.D) < Math.max(0.1 * last.D, 3 * Math.hypot(last.error, p.error))) Object.assign(last, meanOf([...last.peaks, p]), { peaks: [...last.peaks, p], height: Math.max(last.height, p.height) });
    else signals.push({ ...p, peaks: [p] });
  }
  /** How certain the best of these peaks is. How far they are apart says something else: that others lie under some of them. */
  const surest = (s: Group) => Math.min(...s.peaks.map((p) => p.error));
  const groups: Group[] = [];
  for (const s of signals.sort((a, b) => b.height - a.height)) {
    const near = groups.reduce<Group | undefined>((a, g) => (a && Math.abs(a.D - s.D) <= Math.abs(g.D - s.D) ? a : g), undefined);
    if (near && Math.abs(near.D - s.D) < Math.max(0.04 * near.D, 3 * surest(s))) Object.assign(near, meanOf([...near.peaks, ...s.peaks]), { peaks: [...near.peaks, ...s.peaks] });
    else groups.push({ ...s });
  }
  // kinds whose peaks scatter over each other can't be told apart
  const out: Group[] = [];
  for (const g of groups.sort((a, b) => b.D - a.D)) {
    const last = out[out.length - 1];
    if (last && last.D - g.D < Math.max(last.error, g.error)) Object.assign(last, meanOf([...last.peaks, ...g.peaks]), { peaks: [...last.peaks, ...g.peaks] });
    else out.push(g);
  }
  return out.map(({ D, error, peaks: own }) => ({ D, error, peaks: own }));
}

/** The mean of coefficients, in which the certain ones count most. */
function meanOf(list: { D: number; error: number; height: number }[]): { D: number; error: number } {
  const w = list.map((p) => 1 / Math.max(p.error, 0.005 * p.D) ** 2);
  const total = w.reduce((a, b) => a + b, 0);
  const D = list.reduce((s, p, i) => s + w[i] * p.D, 0) / total;
  const spread = list.length > 1 ? Math.sqrt(list.reduce((s, p, i) => s + w[i] * (p.D - D) ** 2, 0) / total) : 0;
  return { D, error: Math.max(Math.sqrt(1 / total), spread) };
}

/* ---------- from a coefficient to a size ---------- */

const BOLTZMANN = 1.380649e-23;
const AVOGADRO = 6.02214076e23;

/**
 * Viscosities of solvents as a exp(b / T), in kg/m/s and K, with their molar masses in g/mol. From the supporting
 * information of R. Evans, G. Dal Poggetto, M. Nilsson, G. A. Morris, Anal. Chem. 2018, 90, 3987 (sections SI.4.1.1 to
 * SI.4.1.9; for CDCl3 table SI.5, where it is an estimate). That of D2O doesn't follow such a curve.
 */
const VISCOSITY: Record<string, { a: number; b: number; mass: number }> = {
  CDCl3: { a: 2.86e-5, b: 878, mass: 120.38 },
  "acetone-d6": { a: 1.782e-5, b: 866.334, mass: 64.12 },
  "DMSO-d6": { a: 6.324e-6, b: 1741.84, mass: 84.17 },
  C6D6: { a: 9.456e-6, b: 1256.41, mass: 84.15 },
  CD3CN: { a: 1.78e-5, b: 894.699, mass: 44.07 },
  CD3OD: { a: 8.623e-6, b: 1267.68, mass: 36.07 },
  "toluene-d8": { a: 1.504e-5, b: 1099.36, mass: 100.19 },
  "THF-d8": { a: 2.208e-5, b: 930.4, mass: 80.16 },
};

/** The usual solvent for proteins and particles in water: this much of its volume is H2O, and the rest D2O for the lock. */
export const LIGHT = 0.9;
/** How much of a solvent is H2O, for those that are water. */
const WATERS: Record<string, number> = { D2O: 0, "H2O/D2O": LIGHT };
const lightOf = (solvent: string | undefined): number | undefined => (solvent === undefined ? undefined : WATERS[solvent]);

/**
 * The viscosity of H2O in Pa s, between \u22128 and 150 \u00b0C (J. Kestin, M. Sokolov, W. A. Wakeham, J. Phys. Chem. Ref.
 * Data 1978, 7, 941). Their equation 15 is the better one from 0 to 40 \u00b0C, and equation 16 holds beyond. The
 * temperature is in K.
 */
export function ofWater(temperature: number): number {
  const [t, d] = [temperature - 273.15, 293.15 - temperature];
  const by = t >= 0 && t <= 40 ? 1.2364 - 1.37e-3 * d + 5.7e-6 * d * d : 1.2378 - 1.303e-3 * d + 3.06e-6 * d * d + 2.55e-8 * d ** 3;
  return 1.002e-3 * 10 ** ((d / (t + 96)) * by);
}

/**
 * How many times more viscous D2O is than H2O. Fitted to what IAPWS R17-20 gives at normal pressure (M. J. Assael and
 * others, J. Phys. Chem. Ref. Data 2021, 50, 033102), and within 0.2% of it from 5 to 100 \u00b0C.
 */
const heavier = (temperature: number): number => 1.106 + 6.16 / (temperature - 247.15);

/**
 * D of HDO in pure D2O, in m\u00b2/s, from 4 to 60 \u00b0C. L. G. Longsworth found 1.034, 1.902 and 3.027 \u00d7 10^{-9} at 5, 25 and
 * 45 \u00b0C (table I of R. Mills, J. Phys. Chem. 1973, 77, 685). This is a curve through them of the kind that is used for
 * H2O. There, one through the same three temperatures is within 0.7% of all that was measured up to 80 \u00b0C.
 */
export const ofHDO = (temperature: number): number | undefined => (temperature > 277 && temperature < 334 ? 1.6232e-8 * (temperature / 223.1 - 1) ** 1.968 : undefined);

/** In kg/m/s, which is Pa s. */
export function viscosityOf(solvent: string | undefined, temperature: number): number | undefined {
  const light = lightOf(solvent);
  // the two mix almost evenly
  if (light !== undefined) return temperature > 265 && temperature < 420 ? ofWater(temperature) * (light + (1 - light) * heavier(temperature)) : undefined;
  const v = solvent === undefined ? undefined : VISCOSITY[solvent];
  return v && v.a * Math.exp(v.b / temperature);
}

/** The molar mass of a solvent whose viscosity is known, in g/mol. */
export function massOf(solvent: string | undefined): number | undefined {
  const light = lightOf(solvent);
  if (light !== undefined) return light * 18.02 + (1 - light) * 20.03;
  return solvent === undefined ? undefined : VISCOSITY[solvent]?.mass;
}

/** The radius of a ball that moves as fast (Stokes and Einstein), in m. */
export const radiusOf = (D: number, temperature: number, viscosity: number): number => (BOLTZMANN * temperature) / (6 * Math.PI * viscosity * D);

/** The density that makes the next estimate right on average, in kg/m\u00b3 (from the same paper). */
const DENSITY = 627;

/** The coefficient that is expected for a molar mass in g/mol: the estimate of Stokes, Einstein, Gierer and Wirtz. */
export function expectedD(mass: number, temperature: number, viscosity: number, solventMass: number): number {
  const ratio = Math.cbrt(solventMass / mass);
  return (BOLTZMANN * temperature * (1.5 * ratio + 1 / (1 + ratio))) / (6 * Math.PI * viscosity * Math.cbrt((3 * mass * 1e-3) / (4 * Math.PI * DENSITY * AVOGADRO)));
}

/** The molar mass that a coefficient speaks for, in g/mol. It holds for small molecules without heavy atoms, within about 15% in D. */
export function massFor(D: number, temperature: number, viscosity: number, solventMass: number): number {
  let [lo, hi] = [1, 1e7];
  for (let i = 0; i < 80; i++) {
    const mid = Math.sqrt(lo * hi);
    if (expectedD(mid, temperature, viscosity, solventMass) > D) lo = mid;
    else hi = mid;
  }
  return Math.sqrt(lo * hi);
}

