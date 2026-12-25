import type { Rect } from "./micrograph";
import type { Particle } from "./particles";
import type { Curve } from "./profile";

/*
 * Heights from an atomic force microscope: taking off the tilt of the sample and the jumps between scan lines, and
 * measuring roughness, steps and particles. Places are in pixels and heights in the unit of the picture.
 */

export interface Levelling {
  /** What is taken off the whole picture: nothing, a tilted plane, or a surface that is bent as well. */
  surface: "none" | "plane" | "bow" | "wave";
  /**
   * What is done to each scan line: nothing, moved to fit the one before, or a level, a slope or a bow taken off that is
   * fitted to the flat part of the line.
   */
  lines: "none" | "match" | "level" | "slope" | "bow";
  /** Parts that are known to be flat. Without them, the most common height tells what the ground is. */
  flat?: Rect[];
}

export const AS_RECORDED: Levelling = { surface: "none", lines: "none" };

export interface Levelled {
  data: Float32Array<ArrayBuffer>;
  /** The slope that was taken off, in heights per pixel, along x and down y. */
  tilt: [number, number];
  /** The share of the picture that counts as ground, from 0 to 1, and how much its heights vary there. */
  ground: number;
  spread: number;
  /** How far the scan lines jump from one to the next, and the noise from pixel to pixel. */
  jumps: number;
  noise: number;
}

const DEGREE = { none: 0, plane: 1, bow: 2, wave: 3 } as const;

/** The value in the middle of a list. It puts the list in order. */
function middle(v: Float32Array | Float64Array): number {
  const n = v.length;
  if (!n) return 0;
  v.sort();
  return n % 2 ? v[n >> 1] : (v[n / 2 - 1] + v[n / 2]) / 2;
}

/**
 * The most common height: the middle of the shortest stretch that holds three tenths of all values, and the standard
 * deviation that a bell curve with such a stretch has. Particles, holes and higher layers don't move it.
 */
export function mainLevel(values: ArrayLike<number>): { at: number; spread: number } {
  const v = Float64Array.from(values).sort();
  const n = v.length;
  if (n < 4) return { at: n ? v[n >> 1] : 0, spread: 0 };
  const k = Math.max(2, Math.round(0.3 * n));
  let [best, from] = [Infinity, 0];
  for (let i = 0; i + k <= n; i++) if (v[i + k - 1] - v[i] < best) [best, from] = [v[i + k - 1] - v[i], i];
  // three tenths of a bell curve lie within 0.385 standard deviations of its middle
  const least = 0.004 * (v[Math.floor(0.95 * (n - 1))] - v[Math.floor(0.05 * (n - 1))]);
  return { at: v[from + (k >> 1)], spread: Math.max(best / 0.7706, least) };
}

/** Solve a small set of linear equations in place. */
function solve(a: number[][], b: number[]): number[] {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(a[r][i]) > Math.abs(a[p][i])) p = r;
    [a[i], a[p], b[i], b[p]] = [a[p], a[i], b[p], b[i]];
    if (Math.abs(a[i][i]) < 1e-12) continue;
    for (let r = i + 1; r < n; r++) {
      const f = a[r][i] / a[i][i];
      for (let c = i; c < n; c++) a[r][c] -= f * a[i][c];
      b[r] -= f * b[i];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = b[i];
    for (let c = i + 1; c < n; c++) s -= a[i][c] * x[c];
    x[i] = Math.abs(a[i][i]) < 1e-12 ? 0 : s / a[i][i];
  }
  return x;
}

/** The powers of x and y in a surface of some degree: 1, x, y, and then x², xy, y² and so on. */
const powers = (degree: number): [number, number][] => Array.from({ length: degree + 1 }, (_, d) => Array.from({ length: d + 1 }, (_, j): [number, number] => [d - j, j])).flat();

/** Least squares through points that have `terms` numbers each. */
function fitted(terms: Float64Array[], z: ArrayLike<number>, use: Uint8Array): number[] {
  const m = terms.length;
  const a = Array.from({ length: m }, () => new Array<number>(m).fill(0));
  const b = new Array<number>(m).fill(0);
  for (let i = 0; i < z.length; i++) {
    if (!use[i]) continue;
    for (let r = 0; r < m; r++) {
      const t = terms[r][i];
      b[r] += t * z[i];
      for (let c = r; c < m; c++) a[r][c] += t * terms[c][i];
    }
  }
  for (let r = 0; r < m; r++) for (let c = 0; c < r; c++) a[r][c] = a[c][r];
  return solve(a, b);
}

/** Rows and columns inside a rectangle that may reach over the edge. */
export function whole(rect: Rect | undefined, width: number, height: number): Rect {
  if (!rect) return { x: 0, y: 0, width, height };
  const [x, y] = [Math.max(0, Math.round(rect.x)), Math.max(0, Math.round(rect.y))];
  return { x: Math.min(x, width - 1), y: Math.min(y, height - 1), width: Math.max(1, Math.min(width, Math.round(rect.x + rect.width)) - Math.min(x, width - 1)), height: Math.max(1, Math.min(height, Math.round(rect.y + rect.height)) - Math.min(y, height - 1)) };
}

const factorial = (n: number): number => (n < 2 ? 1 : n * factorial(n - 1));

/** The surface that the ground follows, as factors of `powers(degree)` with x and y running from −1 to 1. */
function groundOf(data: Float32Array, width: number, height: number, degree: number, flat?: Rect[]): { factors: number[]; share: number; spread: number } {
  const [sx, sy] = [2 / Math.max(1, width - 1), 2 / Math.max(1, height - 1)];
  const xs: number[] = [];
  const ys: number[] = [];
  for (const r of flat?.length ? flat.map((f) => whole(f, width, height)) : [whole(undefined, width, height)]) {
    const step = Math.max(1, Math.sqrt((r.width * r.height * (flat?.length || 1)) / 20_000));
    // rows are shifted against each other, so that no column is left out
    for (let j = 0, row = 0; Math.floor(j) < r.height; j += step, row++) for (let i = (row * 0.618 * step) % step; Math.floor(i) < r.width; i += step) {
      xs.push(r.x + Math.floor(i));
      ys.push(r.y + Math.floor(j));
    }
  }
  const n = xs.length;
  const z = Float64Array.from(xs, (x, i) => data[ys[i] * width + x]);
  const shapes = powers(degree);
  const terms = shapes.map(([p, q]) => Float64Array.from(xs, (x, i) => (x * sx - 1) ** p * (ys[i] * sy - 1) ** q));
  let factors = new Array<number>(terms.length).fill(0);
  // to begin with: how much places some way apart usually differ. Most of them lie on the same layer, so the most common
  // difference is that of the ground. Differences of differences give the bends, and those are found first
  if (!flat?.length) for (let d = degree; d > 0; d--) {
    const known = shapes.map(([p, q], k) => (p + q > d ? k : -1)).filter((k) => k >= 0);
    const at = (x: number, y: number) => {
      let v = 0;
      // the mean of a few pixels, against the noise
      for (let b = 0; b < 2; b++) for (let a = 0; a < 2; a++) v += data[Math.min(y + b, height - 1) * width + Math.min(x + a, width - 1)] / 4;
      for (const k of known) v -= factors[k] * ((x + 0.5) * sx - 1) ** shapes[k][0] * ((y + 0.5) * sy - 1) ** shapes[k][1];
      return v;
    };
    const [lx, ly] = [width, height].map((m) => Math.max(1, Math.round(m / (d === 1 ? 10 : 8))));
    shapes.forEach(([p, q], k) => {
      if (p + q !== d) return;
      const seen: number[] = [];
      for (let i = 0; i < n; i++) {
        if (xs[i] + p * lx >= width || ys[i] + q * ly >= height) continue;
        let v = 0;
        for (let a = 0; a <= p; a++) for (let b = 0; b <= q; b++) v += ((p - a + q - b) % 2 ? -1 : 1) * (choose(p, a) * choose(q, b)) * at(xs[i] + a * lx, ys[i] + b * ly);
        seen.push(v);
      }
      factors[k] = mainLevel(seen).at / (factorial(p) * factorial(q) * (lx * sx) ** p * (ly * sy) ** q);
    });
  }
  const use = new Uint8Array(n).fill(1);
  let [share, spread] = [1, 0];
  for (let round = 0; round < 24; round++) {
    const r = z.map((v, i) => v - terms.reduce((s, t, k) => s + factors[k] * t[i], 0));
    const level = mainLevel(r);
    if (flat?.length) {
      // the parts were pointed out, so only what is far off is passed over, such as a speck of dust
      const around = middle(Float64Array.from(r));
      const wide = 1.4826 * middle(Float64Array.from(r, (v) => Math.abs(v - around)));
      for (let i = 0; i < n; i++) use[i] = Math.abs(r[i] - around) <= 4 * wide || !(wide > 0) ? 1 : 0;
      spread = wide;
    } else {
      // the stretch is wider than the ground when other layers cover much of it, so this stays close
      for (let i = 0; i < n; i++) use[i] = Math.abs(r[i] - level.at) <= 2 * level.spread ? 1 : 0;
      spread = level.spread;
    }
    share = use.reduce((a, b) => a + b, 0) / n;
    const next = fitted(terms, z, use);
    const moved = Math.max(...next.map((f, k) => Math.abs(f - factors[k])));
    factors = next;
    if (moved < 2e-3 * (spread || 1e-12)) break;
  }
  return { factors, share, spread };
}

const choose = (n: number, k: number): number => factorial(n) / factorial(k) / factorial(n - k);

function takeOff(data: Float32Array, width: number, height: number, degree: number, factors: number[]): void {
  const p = powers(degree);
  const [sx, sy] = [2 / Math.max(1, width - 1), 2 / Math.max(1, height - 1)];
  for (let y = 0; y < height; y++) {
    const v = y * sy - 1;
    // along a row, the surface is a polynomial in x
    const row = new Array<number>(degree + 1).fill(0);
    p.forEach(([a, b], k) => (row[a] += factors[k] * v ** b));
    for (let x = 0, o = y * width; x < width; x++) {
      const u = x * sx - 1;
      let s = 0;
      for (let k = degree; k >= 0; k--) s = s * u + row[k];
      data[o + x] -= s;
    }
  }
}

/** How much each line lies above the one before, by the middle of all differences. */
function stepsBetween(data: Float32Array, width: number, height: number): Float64Array {
  const out = new Float64Array(height);
  const d = new Float32Array(width);
  for (let y = 1; y < height; y++) {
    for (let x = 0, o = y * width; x < width; x++) d[x] = data[o + x] - data[o + x - width];
    out[y] = middle(d);
  }
  return out;
}

/** How far lines jump, how far they could seem to jump by chance, and the noise from one pixel to the next. */
function jumpsIn(data: Float32Array, width: number, height: number): { jumps: number; noise: number; chance: number } {
  if (height < 8) return { jumps: 0, noise: 0, chance: 0 };
  const steps = stepsBetween(data, width, height);
  const some: number[] = [];
  const jump = Math.max(1, Math.floor((width * height) / 100_000));
  for (let i = width; i < data.length; i += jump % 2 ? jump : jump + 1) some.push(Math.abs(data[i] - data[i - width] - steps[Math.floor(i / width)]));
  const across = 1.4826 * middle(Float64Array.from(some));
  const usual = middle(steps.slice(1));
  return { jumps: 1.4826 * middle(steps.slice(1).map((v) => Math.abs(v - usual))), noise: across / Math.SQRT2, chance: (1.2533 * across) / Math.sqrt(width / 6) };
}

/** Take off what each line was moved, sloped or bent by, going by the ground that it crosses. */
function straighten(data: Float32Array, width: number, height: number, degree: number, flat?: Rect[]): void {
  const inFlat = flat?.length ? new Uint8Array(width * height) : null;
  if (inFlat) for (const f of flat!) {
    const r = whole(f, width, height);
    for (let y = r.y; y < r.y + r.height; y++) inFlat.fill(1, y * width + r.x, y * width + r.x + r.width);
  }
  const some = Float32Array.from({ length: Math.min(data.length, 60_000) }, (_, i) => data[Math.floor((i * data.length) / Math.min(data.length, 60_000))]);
  const { at } = mainLevel(some);
  // how much the ground varies within a line, which the jumps from line to line don't widen
  const spreads = Float64Array.from({ length: Math.min(height, 80) }, (_, k) => {
    const y = Math.floor(((k + 0.5) * height) / Math.min(height, 80));
    return mainLevel(data.subarray(y * width, (y + 1) * width)).spread;
  });
  const spread = middle(spreads);
  // close enough that a layer above, which may cover most of a line, doesn't pull it up
  const near = 2 * spread;
  const enough = Math.max(6, 0.06 * width);
  // the line that has the most ground comes first, and from there the ground is followed up and down
  let [start, most] = [0, -1];
  for (let y = 0; y < height; y++) {
    let n = 0;
    for (let x = 0, o = y * width; x < width; x++) if (inFlat ? inFlat[o + x] : Math.abs(data[o + x] - at) < near) n++;
    if (n > most) [start, most] = [y, n];
  }
  const u = Float64Array.from({ length: width }, (_, x) => (2 * x) / Math.max(1, width - 1) - 1);
  const terms = Array.from({ length: degree + 1 }, (_, p) => u.map((v) => v ** p));
  const found: (number[] | null)[] = new Array(height).fill(null);
  const follow = (from: number, to: number, step: number, level: number): number => {
    for (let y = from; y !== to; y += step) {
      const row = data.subarray(y * width, (y + 1) * width);
      const use = new Uint8Array(width);
      let factors = [level, ...new Array<number>(degree).fill(0)];
      let n = 0;
      for (let round = 0; round < 4; round++) {
        n = 0;
        for (let x = 0; x < width; x++) {
          let s = 0;
          for (let k = degree; k >= 0; k--) s = s * u[x] + factors[k];
          use[x] = (inFlat ? inFlat[y * width + x] : 1) && Math.abs(row[x] - s) < near ? 1 : 0;
          n += use[x];
        }
        if (n < enough) break;
        // a slope needs ground on both sides of the line, or it would be a guess
        const [first, last] = [use.indexOf(1), use.lastIndexOf(1)];
        const d = last - first > 0.6 * width ? degree : 0;
        const f = fitted(terms.slice(0, d + 1), row, use);
        factors = [...f, ...new Array<number>(degree - d).fill(0)];
      }
      if (n < enough) continue;
      found[y] = factors;
      level = factors[0];
    }
    return level;
  };
  const level = follow(start, start + 1, 1, at);
  follow(start + 1, height, 1, level);
  follow(start - 1, -1, -1, level);
  // a line without any ground gets what lies between those of its neighbours
  const known = found.flatMap((f, y) => (f ? [y] : []));
  if (!known.length) return;
  for (let y = 0, k = 0; y < height; y++) {
    while (k < known.length - 1 && known[k + 1] <= y) k++;
    const [a, b] = [known[k], known[Math.min(k + 1, known.length - 1)]];
    const t = b > a ? Math.min(1, Math.max(0, (y - a) / (b - a))) : 0;
    const f = found[y] ?? found[a]!.map((v, i) => v * (1 - t) + found[b]![i] * t);
    for (let x = 0, o = y * width; x < width; x++) {
      let s = 0;
      for (let q = degree; q >= 0; q--) s = s * u[x] + f[q];
      data[o + x] -= s;
    }
  }
}

/** The heights without the tilt of the sample and the jumps of the scan, with the ground at zero. */
export function levelled(raw: ArrayLike<number>, width: number, height: number, how: Levelling): Levelled {
  const data = Float32Array.from(raw);
  const flat = how.flat?.length ? how.flat : undefined;
  const degree = DEGREE[how.surface];
  const { jumps, noise, chance } = jumpsIn(data, width, height);
  if (how.surface === "none" && how.lines === "none") return { data, tilt: [0, 0], ground: 1, spread: 0, jumps, noise };
  const lines = how.lines !== "none" && height > 1;
  if (lines) {
    const steps = stepsBetween(data, width, height);
    for (let y = 1, sum = 0; y < height; y++) {
      sum += steps[y];
      for (let x = 0, o = y * width; x < width; x++) data[o + x] -= sum;
    }
  }
  // small errors of the steps add up to a slow drift, so matched lines are levelled as a plane at least
  const most = Math.max(degree, lines ? 1 : 0);
  let g = groundOf(data, width, height, most, flat);
  takeOff(data, width, height, most, g.factors);
  if (lines && how.lines !== "match") straighten(data, width, height, { none: 0, match: 0, level: 0, slope: 1, bow: 2 }[how.lines], flat);
  if (lines) {
    g = groundOf(data, width, height, 0, flat);
    takeOff(data, width, height, 0, g.factors);
  }
  return { data, tilt: tiltOf(raw, data, width, height), ground: g.share, spread: g.spread, jumps: jumps > 3 * chance && jumps > 0.12 * g.spread ? jumps : 0, noise };
}

/**
 * What else would level a picture whose tilt is off already: its lines, a bend, or both. Null when that is enough. It
 * goes by how much narrower the heights of the ground get.
 */
export function advised(raw: ArrayLike<number>, width: number, height: number): Levelling | null {
  // a few hundred places along each line are enough
  const by = Math.max(1, Math.floor(width / 200));
  const w = Math.floor(width / by);
  const thin = new Float32Array(w * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < w; x++) for (let k = 0; k < by; k++) thin[y * w + x] += raw[y * width + x * by + k] / by;
  const ways: Levelling[] = [{ surface: "plane", lines: "none" }, { surface: "plane", lines: "level" }, { surface: "bow", lines: "none" }, { surface: "bow", lines: "level" }];
  const spreads = ways.map((how) => levelled(thin, w, height, how).spread);
  const best = Math.min(...spreads);
  const k = spreads.findIndex((s) => s <= 1.35 * best);
  return k > 0 ? ways[k] : null;
}

/** The tilted plane in what was taken off. */
function tiltOf(raw: ArrayLike<number>, data: Float32Array, width: number, height: number): [number, number] {
  let [sx, sy, xx, yy] = [0, 0, 0, 0];
  const [a, b] = [Math.max(1, Math.floor(width / 60)), Math.max(1, Math.floor(height / 60))];
  // places in pairs around the middle, so that the two directions and the mean don't mix
  for (let y = 0; y < height; y += b) for (let x = 0; x < width; x += a) for (const [i, j] of [[x, y], [width - 1 - x, height - 1 - y], [width - 1 - x, y], [x, height - 1 - y]]) {
    const v = raw[j * width + i] - data[j * width + i];
    const [u, w] = [i - (width - 1) / 2, j - (height - 1) / 2];
    sx += u * v;
    sy += w * v;
    xx += u * u;
    yy += w * w;
  }
  return [xx ? sx / xx : 0, yy ? sy / yy : 0];
}

/* ---------- roughness ---------- */

/** The heights of an area in numbers, as ISO 25178 names them. */
export interface Roughness {
  /** Pixels in the area. */
  n: number;
  mean: number;
  /** Mean distance from the mean height, and its root mean square. */
  Sa: number;
  Sq: number;
  /** The highest point over the mean, the lowest under it, and the two together. */
  Sp: number;
  Sv: number;
  Sz: number;
  /** Skewness: above zero with peaks, below with holes. */
  Ssk: number;
  /** Kurtosis: 3 for heights that follow a bell curve, and more with a few far ones. */
  Sku: number;
  /** How much larger the surface is than the area below it, in percent. Left out without a scale. */
  Sdr?: number;
}

/** With `pixel`, in the unit of the heights, the area of the surface itself is worked out too. */
export function roughness(data: ArrayLike<number>, width: number, height: number, rect?: Rect, pixel?: number): Roughness {
  const r = whole(rect, width, height);
  const n = r.width * r.height;
  let sum = 0;
  let [low, high] = [Infinity, -Infinity];
  for (let y = r.y; y < r.y + r.height; y++) for (let x = r.x, o = y * width; x < r.x + r.width; x++) {
    const v = data[o + x];
    sum += v;
    if (v < low) low = v;
    if (v > high) high = v;
  }
  const mean = sum / n;
  let [abs, two, three, four] = [0, 0, 0, 0];
  for (let y = r.y; y < r.y + r.height; y++) for (let x = r.x, o = y * width; x < r.x + r.width; x++) {
    const d = data[o + x] - mean;
    const q = d * d;
    abs += Math.abs(d);
    two += q;
    three += q * d;
    four += q * q;
  }
  const Sq = Math.sqrt(two / n);
  const out: Roughness = { n, mean, Sa: abs / n, Sq, Sp: high - mean, Sv: mean - low, Sz: high - low, Ssk: Sq > 0 ? three / n / Sq ** 3 : 0, Sku: Sq > 0 ? four / n / Sq ** 4 : 0 };
  if (!pixel || r.width < 2 || r.height < 2) return out;
  // each square between four pixels is cut into two triangles, one way and the other
  const p2 = pixel * pixel;
  let area = 0;
  for (let y = r.y; y < r.y + r.height - 1; y++) for (let x = r.x, o = y * width; x < r.x + r.width - 1; x++) {
    const [a, b, c, d] = [data[o + x], data[o + x + 1], data[o + x + width], data[o + x + width + 1]];
    area += Math.sqrt(p2 + (b - a) ** 2 + (c - a) ** 2) + Math.sqrt(p2 + (d - c) ** 2 + (d - b) ** 2) + Math.sqrt(p2 + (b - a) ** 2 + (d - b) ** 2) + Math.sqrt(p2 + (d - c) ** 2 + (c - a) ** 2);
  }
  return { ...out, Sdr: 100 * (area / 4 / pixel / ((r.width - 1) * (r.height - 1)) - 1) };
}

/** How often each height occurs, in percent of the area for each unit of height, and the levels that stand out. */
export interface Heights {
  at: Float64Array;
  share: Float64Array;
  levels: { at: number; /** Percent of the area that belongs to it. */ area: number }[];
}

export function heightsOf(data: ArrayLike<number>, width: number, height: number, rect?: Rect): Heights {
  const r = whole(rect, width, height);
  const v = new Float32Array(r.width * r.height);
  for (let y = 0; y < r.height; y++) for (let x = 0; x < r.width; x++) v[y * r.width + x] = data[(r.y + y) * width + r.x + x];
  const sorted = Float32Array.from(v).sort();
  const share = (p: number) => sorted[Math.round(p * (sorted.length - 1))];
  const [lo, hi] = [share(0.001), share(0.999)];
  if (!(hi > lo)) return { at: new Float64Array(), share: new Float64Array(), levels: [] };
  const pad = 0.06 * (hi - lo);
  // narrow levels far apart need fine steps, but there have to be enough pixels in each
  const count = Math.round(Math.min(600, Math.max(60, 3 * Math.sqrt(v.length))));
  const [from, step] = [lo - pad, (hi - lo + 2 * pad) / count];
  const bins = new Float64Array(count);
  for (const h of v) {
    const k = Math.floor((h - from) / step);
    if (k >= 0 && k < count) bins[k]++;
  }
  const at = bins.map((_, i) => from + (i + 0.5) * step);
  const soft = softened(bins, 1.6);
  const whole100 = 100 / v.length;
  return { at, share: soft.map((n) => (n * whole100) / step), levels: levelsIn(bins, at, v.length) };
}

function softened(v: Float64Array, sigma: number): Float64Array {
  const reach = Math.ceil(3.5 * sigma);
  const w = Array.from({ length: 2 * reach + 1 }, (_, i) => Math.exp(-((i - reach) ** 2) / (2 * sigma * sigma)));
  const sum = w.reduce((a, b) => a + b, 0);
  return v.map((_, i) => {
    let s = 0;
    for (let j = -reach; j <= reach; j++) s += (w[j + reach] / sum) * (v[Math.min(Math.max(i + j, 0), v.length - 1)] ?? 0);
    return s;
  });
}

/** Peaks among the heights that have a valley of at least a quarter of their height on either side. */
function levelsIn(bins: Float64Array, at: Float64Array, total: number): Heights["levels"] {
  const v = softened(bins, 2.5);
  const n = v.length;
  const top = v.reduce((a, b) => Math.max(a, b), 0);
  const peaks: { i: number }[] = [];
  for (let i = 1; i < n - 1; i++) {
    if (v[i] < 0.02 * top || v[i] <= v[i - 1] || v[i] < v[i + 1]) continue;
    const valley = (step: number) => {
      let low = i;
      for (let j = i + step; j >= 0 && j < n && v[j] <= v[i]; j += step) if (v[j] < v[low]) low = j;
      return low;
    };
    const [left, right] = [valley(-1), valley(1)];
    // so few pixels in a step may be chance
    const drop = v[i] - Math.max(v[left], v[right]);
    if (drop > 0.25 * v[i] && drop > 4 * Math.sqrt(v[i] / 8)) peaks.push({ i });
  }
  // the border between two levels is the lowest place between them
  const lowest = (from: number, to: number) => {
    let low = from;
    for (let j = from; j <= to; j++) if (v[j] < v[low]) low = j;
    return low;
  };
  const borders = peaks.slice(1).map((p, k) => lowest(peaks[k].i, p.i));
  return peaks
    .map(({ i }, k) => {
      const [left, right] = [k ? borders[k - 1] + 1 : 0, k < borders.length ? borders[k] : n - 1];
      // where the peak has half its height: its middle says more than its highest point
      const half = v[i] / 2;
      let [sum, weight] = [0, 0];
      for (const step of [-1, 1]) for (let j = step < 0 ? i : i + 1; j >= left && j <= right && v[j] > half; j += step) {
        sum += (v[j] - half) * at[j];
        weight += v[j] - half;
      }
      return { at: weight ? sum / weight : at[i], area: (100 * bins.slice(left, right + 1).reduce((a, b) => a + b, 0)) / total };
    })
    .filter((l) => l.area > 1);
}

/* ---------- steps along a line ---------- */

/** A step between two levels, or a raised or sunken part between two edges, along a line. */
export interface Step {
  /** From the ground to the other level: negative for a hole or a step down. */
  height: number;
  /** Its standard error, as far as the scatter of the two levels tells. */
  se: number;
  /** Where the edges are, in the unit of `at`. */
  edges: number[];
  /** The slope of the ground that was allowed for, in heights for each unit of `at`. */
  slope: number;
  /** The readings that the levels were taken from, and the straight lines through them. */
  ground: number[];
  top: number[];
  /** The ground at the start of the line. */
  base: number;
}

/**
 * The height of a step: two parallel lines through the readings on either side of the edges, as ISO 5436-1 does it for
 * grooves. Readings near an edge are left out, because the tip rounds it off. Null when there is no clear step. A slope
 * and a step can stand in for each other, so where the picture is `level` already, a slope has to be clear to count.
 */
export function stepOf(c: Curve, level = false): Step | null {
  const n = c.at.length;
  if (n < 16) return null;
  // the search for the edges tries all of them, so it works on a few hundred places
  const every = Math.max(1, Math.floor(n / 240));
  const x: number[] = [];
  const y: number[] = [];
  for (let i = 0; i + every <= n; i += every) {
    let [a, b] = [0, 0];
    for (let j = 0; j < every; j++) [a, b] = [a + c.at[i + j], b + c.value[i + j]];
    x.push(a / every);
    y.push(b / every);
  }
  const m = x.length;
  const best = edgesIn(x, y, m);
  if (!best) return null;
  const edges = best.edges.map((k) => (x[k - 1] + x[k]) / 2);
  const length = c.at[n - 1] - c.at[0];
  const inside = (t: number) => (edges.length === 1 ? t > edges[0] : t > edges[0] && t < edges[1]);
  // readings close to an edge belong to neither level
  let margin = edges.map(() => 0.02 * length);
  let out: Step | null = null;
  for (let round = 0; round < 5; round++) {
    const far = (t: number) => edges.every((e, k) => Math.abs(t - e) > margin[k]);
    const [ground, top]: [number[], number[]] = [[], []];
    for (let i = 0; i < n; i++) if (far(c.at[i])) (inside(c.at[i]) ? top : ground).push(i);
    if (ground.length < 4 || top.length < 3) break;
    const use = [...ground, ...top];
    const t0 = c.at[0];
    const terms = [use.map(() => 1), use.map((_, k) => (k < ground.length ? 0 : 1)), use.map((i) => c.at[i] - t0)].map((v) => Float64Array.from(v));
    const along = (some: Float64Array[]) => {
      const [base, up, slope = 0] = fitted(some, use.map((i) => c.value[i]), new Uint8Array(use.length).fill(1));
      const f = [base, slope, up];
      const off = (i: number, high: boolean) => c.value[i] - f[0] - f[1] * (c.at[i] - t0) - (high ? f[2] : 0);
      const [low, high] = [ground.map((i) => off(i, false)), top.map((i) => off(i, true))];
      return { f, off, low, high, rest: [...low, ...high].reduce((s, v) => s + v * v, 0) };
    };
    const [even, sloped] = [along(terms.slice(0, 2)), along(terms)];
    const free = use.length / Math.max(waves(sloped.low), waves(sloped.high));
    const tilted = !level || (even.rest - sloped.rest) * free > 16 * sloped.rest;
    const { f, off, low, high } = tilted ? sloped : even;
    out = { height: f[2], se: errorOf(low, high) * (tilted ? sharedWith(terms[2], ground.length) : 1), edges, slope: f[1], ground, top, base: f[0] };
    // where the readings have come within a tenth of either level
    const settled = edges.map((e) => {
      let reach = 0;
      for (let i = 0; i < n; i++) {
        const d = c.at[i] - e;
        if (Math.abs(d) > 0.25 * length) continue;
        const nearest = edges.every((o) => Math.abs(c.at[i] - o) >= Math.abs(d));
        if (nearest && Math.abs(off(i, inside(c.at[i]))) > Math.max(0.1 * Math.abs(f[2]), 3 * scatter(ground, top, off))) reach = Math.max(reach, Math.abs(d));
      }
      return reach;
    });
    const wide = edges.length === 2 ? edges[1] - edges[0] : Infinity;
    const next = settled.map((s) => Math.min(Math.max(1.3 * s, 0.02 * length), 0.3 * wide, 0.2 * length));
    if (next.every((v, k) => Math.abs(v - margin[k]) < 0.002 * length)) break;
    margin = next;
  }
  if (!out) return null;
  const all = [...out.ground.map((i) => c.value[i] - out!.base - out!.slope * (c.at[i] - c.at[0])), ...out.top.map((i) => c.value[i] - out!.base - out!.slope * (c.at[i] - c.at[0]) - out!.height)];
  const rest = Math.sqrt(all.reduce((s, v) => s + v * v, 0) / all.length);
  return Math.abs(out.height) > 2.5 * rest && Math.abs(out.height) > 4 * out.se ? out : null;
}

const scatter = (ground: number[], top: number[], off: (i: number, up: boolean) => number): number => Math.sqrt((ground.reduce((s, i) => s + off(i, false) ** 2, 0) + top.reduce((s, i) => s + off(i, true) ** 2, 0)) / (ground.length + top.length));

/** How much less certain the step gets because a slope is found together with it. */
function sharedWith(t: Float64Array, ground: number): number {
  const n = t.length;
  const [mean, up] = [t.reduce((a, b) => a + b, 0) / n, (n - ground) / n];
  let [tt, tu] = [0, 0];
  t.forEach((v, k) => {
    tt += (v - mean) ** 2;
    tu += (v - mean) * ((k < ground ? 0 : 1) - up);
  });
  const uu = n * up * (1 - up);
  return tt > 0 ? Math.sqrt(uu / Math.max(uu - (tu * tu) / tt, 0.02 * uu)) : 1;
}

/** How many readings in a row say the same, because they lie on one bump. */
function waves(v: number[]): number {
  const n = v.length;
  const square = v.reduce((s, q) => s + q * q, 0) / n;
  let sum = 1;
  for (let lag = 1; lag < n / 3 && square > 0; lag++) {
    let s = 0;
    for (let i = lag; i < n; i++) s += v[i] * v[i - lag];
    const r = s / (n - lag) / square;
    if (r <= 0.05) break;
    sum += 2 * r;
  }
  return sum;
}

/** The error of the difference of two means whose readings aren't independent of their neighbours. */
function errorOf(a: number[], b: number[]): number {
  const one = (v: number[]) => {
    const n = v.length;
    const square = v.reduce((s, q) => s + q * q, 0) / n;
    const sum = waves(v);
    // slow waves in the ground get partly fitted away together with the step, and what is left looks too calm
    return (square * Math.min(sum, n / 2)) / Math.max(n - 1, 1) / (1 - Math.min((4 * (sum - 1)) / n, 0.85));
  };
  return Math.sqrt(one(a) + one(b));
}

/** The one or two edges that leave the least behind when there is a level on either side of each. */
function edgesIn(x: number[], y: number[], m: number): { edges: number[] } | null {
  // sums from the start, so that any split costs the same small effort
  const run = (f: (i: number) => number) => {
    const s = new Float64Array(m + 1);
    for (let i = 0; i < m; i++) s[i + 1] = s[i] + f(i);
    return s;
  };
  const middleX = (x[0] + x[m - 1]) / 2;
  const span = (x[m - 1] - x[0]) / 2 || 1;
  const t = x.map((v) => (v - middleX) / span);
  const [T, Y, TT, TY] = [run((i) => t[i]), run((i) => y[i]), run((i) => t[i] * t[i]), run((i) => t[i] * y[i])];
  const YY = y.reduce((s, v) => s + v * v, 0);
  /** What is left of the squares with the readings from a to b on a level of their own. */
  const left = (a: number, b: number) => {
    const [n1, t1, y1] = [b - a, T[b] - T[a], Y[b] - Y[a]];
    const [n0, t0, y0] = [m - n1, T[m] - t1, Y[m] - y1];
    // the slope is shared, and each level takes the mean of what is left on its side
    const tt = TT[m] - (t0 * t0) / n0 - (t1 * t1) / n1;
    const ty = TY[m] - (t0 * y0) / n0 - (t1 * y1) / n1;
    const yy = YY - (y0 * y0) / n0 - (y1 * y1) / n1;
    return yy - (tt > 1e-9 ? (ty * ty) / tt : 0);
  };
  const least = Math.max(3, Math.round(0.06 * m));
  const flat = TT[m] - (T[m] * T[m]) / m;
  const line = YY - (Y[m] * Y[m]) / m - (TY[m] - (T[m] * Y[m]) / m) ** 2 / flat;
  let one = { rest: Infinity, edges: [0] };
  for (let k = least; k <= m - least; k++) {
    const rest = left(k, m);
    if (rest < one.rest) one = { rest, edges: [k] };
  }
  let two = { rest: Infinity, edges: [0, 0] };
  for (let a = least; a <= m - 2 * least; a++) for (let b = a + least; b <= m - least; b++) {
    const rest = left(a, b);
    if (rest < two.rest) two = { rest, edges: [a, b] };
  }
  // a second edge always fits a little better, so it has to earn its place
  const pick = two.rest < 0.6 * one.rest ? two : one;
  return pick.rest < 0.6 * line && Number.isFinite(pick.rest) ? { edges: pick.edges } : null;
}

/* ---------- particles ---------- */

/** What each of 5 × 5 pixels adds to the middle of the parabola that fits them best (Savitzky and Golay), times 175. */
const DOME = [-13, 2, 7, 2, -13, 2, 17, 22, 17, 2, 7, 22, 27, 22, 7, 2, 17, 22, 17, 2, -13, 2, 7, 2, -13];

/** How far each particle stands above the ground around it. */
export function particleHeights(data: ArrayLike<number>, width: number, height: number, particles: Particle[]): number[] {
  // which pixels belong to a particle, with a rim where the tip already touches it
  const taken = new Uint8Array(width * height);
  const boxes = particles.map((p) => {
    const rim = Math.max(1.5, 0.12 * p.size);
    return { p, rim, x0: Math.floor(p.x - p.long / 2 - rim), x1: Math.ceil(p.x + p.long / 2 + rim), y0: Math.floor(p.y - p.long / 2 - rim), y1: Math.ceil(p.y + p.long / 2 + rim) };
  });
  const each = (x0: number, y0: number, x1: number, y1: number, work: (i: number, x: number, y: number) => void) => {
    for (let y = Math.max(0, y0); y <= Math.min(height - 1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(width - 1, x1); x++) work(y * width + x, x + 0.5, y + 0.5);
  };
  // how far out the outline reaches in each direction, in steps of ten degrees
  const reach = particles.map((p) => {
    const far = new Float32Array(36);
    for (let i = 0; i < p.outline.length; i += 2) {
      const [dx, dy] = [p.outline[i] - p.x, p.outline[i + 1] - p.y];
      const k = Math.floor(((Math.atan2(dy, dx) / (2 * Math.PI) + 1) % 1) * 36) % 36;
      far[k] = Math.max(far[k], Math.hypot(dx, dy));
    }
    // an outline with few corners leaves directions out
    for (let k = 0; k < 36; k++) if (!far[k]) for (let j = 1; j < 36 && !far[k]; j++) far[k] = far[(k + j) % 36] || far[(k + 36 - j) % 36];
    return far;
  });
  const out = (k: number, x: number, y: number) => {
    const p = particles[k];
    const [dx, dy] = [x - p.x, y - p.y];
    return Math.hypot(dx, dy) - reach[k][Math.floor(((Math.atan2(dy, dx) / (2 * Math.PI) + 1) % 1) * 36) % 36];
  };
  boxes.forEach((b, k) => each(b.x0, b.y0, b.x1, b.y1, (i, x, y) => out(k, x, y) < b.rim && (taken[i] = 1)));
  return boxes.map(({ p, rim }, k) => {
    // the highest point, off a curved surface through 25 pixels where there are enough of them
    let top = -Infinity;
    const wide = p.size >= 12;
    each(Math.floor(p.x - p.long / 2), Math.floor(p.y - p.long / 2), Math.ceil(p.x + p.long / 2), Math.ceil(p.y + p.long / 2), (i, x, y) => {
      if (out(k, x, y) > 0) return;
      let v = data[i];
      if (wide && x > 2 && y > 2 && x < width - 2 && y < height - 2) {
        v = 0;
        for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) v += (data[i + b * width + a] * DOME[5 * (b + 2) + a + 2]) / 175;
      }
      if (v > top) top = v;
    });
    // the ground: a ring around it, wider when neighbours take most of it
    for (let far = Math.max(3, 0.35 * p.size); ; far *= 1.6) {
      const around: number[] = [];
      const r = p.long / 2 + rim + far;
      each(Math.floor(p.x - r), Math.floor(p.y - r), Math.ceil(p.x + r), Math.ceil(p.y + r), (i, x, y) => {
        if (!taken[i] && out(k, x, y) < rim + far) around.push(data[i]);
      });
      if (around.length >= 24 || far > 3 * p.size + 40) return top - (around.length ? middle(Float32Array.from(around)) : 0);
    }
  });
}
