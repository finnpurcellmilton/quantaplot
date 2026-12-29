import type { Micrograph, Rect } from "./micrograph";

/* Fourier transforms, and the regular distances that they show in a picture. */

/** The transform of complex numbers whose count is a power of two, in place. */
export class Fourier {
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;
  private readonly order: Uint32Array;
  constructor(readonly n: number) {
    this.cos = Float64Array.from({ length: n / 2 }, (_, k) => Math.cos((2 * Math.PI * k) / n));
    this.sin = Float64Array.from({ length: n / 2 }, (_, k) => Math.sin((2 * Math.PI * k) / n));
    const bits = Math.log2(n);
    this.order = Uint32Array.from({ length: n }, (_, i) => {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      return r;
    });
  }
  run(re: Float64Array, im: Float64Array): void {
    const { n, cos, sin, order } = this;
    for (let i = 0; i < n; i++) {
      const j = order[i];
      if (j > i) {
        const [a, b] = [re[i], im[i]];
        re[i] = re[j];
        im[i] = im[j];
        re[j] = a;
        im[j] = b;
      }
    }
    for (let half = 1; half < n; half *= 2) {
      const step = n / (2 * half);
      for (let from = 0; from < n; from += 2 * half) {
        for (let k = 0, t = 0; k < half; k++, t += step) {
          const [p, q] = [from + k, from + k + half];
          const [c, s] = [cos[t], sin[t]];
          const x = re[q] * c + im[q] * s;
          const y = im[q] * c - re[q] * s;
          re[q] = re[p] - x;
          im[q] = im[p] - y;
          re[p] += x;
          im[p] += y;
        }
      }
    }
  }
}

export const powerOfTwo = (n: number): number => 2 ** Math.ceil(Math.log2(Math.max(n, 2)));

/** The transform of real values in a square, in place: rows and then columns. */
export function transform(re: Float32Array, n: number): { re: Float32Array; im: Float32Array } {
  const f = new Fourier(n);
  const im = new Float32Array(n * n);
  const [a, b] = [new Float64Array(n), new Float64Array(n)];
  // two rows of real numbers fit in one transform of complex ones
  for (let y = 0; y < n; y += 2) {
    const [o, p] = [y * n, (y + 1) * n];
    for (let x = 0; x < n; x++) {
      a[x] = re[o + x];
      b[x] = re[p + x];
    }
    f.run(a, b);
    for (let x = 0; x < n; x++) {
      const m = (n - x) % n;
      re[o + x] = (a[x] + a[m]) / 2;
      im[o + x] = (b[x] - b[m]) / 2;
      re[p + x] = (b[x] + b[m]) / 2;
      im[p + x] = (a[m] - a[x]) / 2;
    }
  }
  // the transform of real values is the same on both sides of the middle, so half of the columns are enough
  for (let x = 0; x <= n / 2; x++) {
    for (let y = 0; y < n; y++) {
      a[y] = re[y * n + x];
      b[y] = im[y * n + x];
    }
    f.run(a, b);
    const m = n - x;
    for (let y = 0; y < n; y++) {
      re[y * n + x] = a[y];
      im[y * n + x] = b[y];
      if (m === n || m === x) continue;
      const o = ((n - y) % n) * n + m;
      re[o] = a[y];
      im[o] = -b[y];
    }
  }
  return { re, im };
}

export interface Pattern {
  /** Pixels along a side. */
  n: number;
  /** Strength, with the middle at n/2, n/2. */
  data: Float32Array;
  width: number;
  height: number;
  /** Side of a pixel in 1/nm. */
  pixel: number;
  /** The finest step that the part of the picture allows, in 1/nm: one over its side. */
  step: number;
}

/** At most this many pixels along a side are transformed. */
export const LARGEST = 2048;

/**
 * The Fourier transform of a square part of a picture. The part fades out towards its edges (a Hann window), without which
 * the edges would draw a cross through the middle.
 */
export function patternOf(m: Pick<Micrograph, "data" | "width" | "height" | "pixel">, r: Rect): Pattern {
  const side = Math.min(Math.round(r.width), LARGEST, m.width, m.height);
  const n = powerOfTwo(side);
  const x0 = Math.min(Math.max(Math.round(r.x), 0), m.width - side);
  const y0 = Math.min(Math.max(Math.round(r.y), 0), m.height - side);
  let mean = 0;
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) mean += m.data[(y0 + y) * m.width + x0 + x];
  mean /= side * side;
  const fade = Float64Array.from({ length: side }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / side));
  const values = new Float32Array(n * n);
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) values[y * n + x] = (m.data[(y0 + y) * m.width + x0 + x] - mean) * fade[x] * fade[y];
  const { re, im } = transform(values, n);
  const data = new Float32Array(n * n);
  const h = n / 2;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) data[((y + h) % n) * n + ((x + h) % n)] = Math.hypot(re[y * n + x], im[y * n + x]);
  const px = m.pixel ?? 1;
  return { n, data, width: n, height: n, pixel: 1 / (n * px), step: 1 / (side * px) };
}

export interface Spot {
  /** From the middle, in 1/nm; up is positive. */
  kx: number;
  ky: number;
  /** The distance in the picture that it stands for, in nm. */
  d: number;
  /** Direction in degrees, from 0 to 180. */
  angle: number;
  /** How far it stands out: its strength over the usual strength at that distance from the middle. */
  ratio: number;
}

/** The middle value of the strength at each distance from the middle, in pixels. */
export function usual(p: Pattern): Float32Array {
  const h = p.n / 2;
  const rings: number[][] = Array.from({ length: h }, () => []);
  // half of the pattern is enough, as the other half is the same
  const skip = p.n > 1024 ? 2 : 1;
  for (let y = 0; y <= h; y++) for (let x = y % skip; x < p.n; x += skip) {
    const r = Math.round(Math.hypot(x - h, y - h));
    if (r < h) rings[r].push(p.data[y * p.n + x]);
  }
  return Float32Array.from(rings, (v) => (v.length ? Float32Array.from(v).sort()[v.length >> 1] : 0));
}

/** The place of a maximum between pixels, from a bell curve through it and its neighbours. */
export function settle(data: ArrayLike<number>, n: number, x: number, y: number): [number, number] {
  const l = (v: number) => Math.log(Math.max(v, 1e-30));
  const at = (dx: number, dy: number) => l(data[(y + dy) * n + x + dx]);
  const part = (a: number, b: number, c: number) => {
    const bend = a - 2 * b + c;
    return bend < 0 ? Math.min(Math.max((a - c) / (2 * bend), -0.5), 0.5) : 0;
  };
  return [x + part(at(-1, 0), at(0, 0), at(1, 0)), y + part(at(0, -1), at(0, 0), at(0, 1))];
}

export function spotAt(p: Pattern, x: number, y: number, ratio = 0): Spot {
  const h = p.n / 2;
  const [kx, ky] = [(x - h) * p.pixel, (h - y) * p.pixel];
  const angle = (Math.atan2(ky, kx) * 180) / Math.PI;
  return { kx, ky, d: 1 / Math.hypot(kx, ky), angle: ((angle % 180) + 180) % 180, ratio };
}

const middle = (v: number[]): number => v.sort((a, b) => a - b)[v.length >> 1] ?? 0;

/** The share of pictures without order that show a spot by chance: about one or two in a hundred. */
const CHANCE = 0.01;

/**
 * How many times the usual strength no place reaches by chance. In a picture without order the strength at one distance from
 * the middle varies by a known law (Rayleigh's): a share of 2^(-t^2) of all places is above t times the usual one. So the
 * more places a pattern has, the stronger the strongest of them.
 */
const beyondChance = (p: Pattern): number => Math.max(4.6, Math.sqrt(Math.log2(((Math.PI / 2) * ((p.n / 2) * (p.pixel / p.step)) ** 2) / CHANCE)));

/** The spots that stand out, strongest first, one of each pair: at least `least` times as strong as is usual there. */
export function findSpots(p: Pattern, most = 12, least = beyondChance(p)): Spot[] {
  const { n, data } = p;
  const h = n / 2;
  const step = p.step / p.pixel;
  // rings of the support film and streaks are not spots, so a spot has to stand out from its surroundings too
  const wide = Math.max(4, Math.round(6 * step));
  const near = Math.max(1, Math.round(1.5 * step));
  // few places lie on a small circle, which leaves its middle value uncertain, so those of its neighbours count too
  const alone = usual(p);
  const base = alone.map((v, r) => {
    const few = alone.subarray(Math.max(0, r - Math.round(2 * step)), r + Math.round(2 * step) + 1);
    return Math.max(v, few.reduce((a, b) => a + b, 0) / few.length);
  });
  // close to the middle, large shapes in the picture are strong everywhere
  const inner = Math.max(5 * step, 6);
  const at = (x: number, y: number) => data[Math.min(n - 1, Math.max(0, Math.round(y))) * n + Math.min(n - 1, Math.max(0, Math.round(x)))];
  /**
   * How strong the pattern usually is right beside a place, along the line through the middle and along the circle. Noise
   * between the lines of a scan or a camera makes a streak through the middle, and a support film makes rings that aren't
   * quite round. Neither is a spot.
   */
  const beside = (x: number, y: number, r: number): number => {
    const [cos, sin] = [(x - h) / r, (y - h) / r];
    const [line, arc]: number[][] = [[], []];
    const reach = Math.max(20 * step, r / 2);
    for (let q = Math.max(inner, r - reach); q < Math.min(h - 1, r + reach); q++) if (Math.abs(q - r) > 2 * near) line.push(at(h + q * cos, h + q * sin) / (base[Math.round(q)] || Infinity));
    for (let s = 2 * near + 1; s <= Math.min(16 * step, 1.5 * r); s++) for (const turn of [-s / r, s / r]) for (const q of [r - step, r, r + step]) {
      arc.push(at(h + q * (cos * Math.cos(turn) - sin * Math.sin(turn)), h + q * (sin * Math.cos(turn) + cos * Math.sin(turn))));
    }
    return Math.max(middle(line) * base[Math.round(r)], middle(arc));
  };
  const found: { x: number; y: number; ratio: number }[] = [];
  for (let y = 1; y <= h; y++) {
    for (let x = 1; x < n - 1; x++) {
      if (y === h && x >= h) break;
      const v = data[y * n + x];
      const r = Math.hypot(x - h, y - h);
      if (r < inner || r >= h - 2) continue;
      const ratio = v / (base[Math.round(r)] || Infinity);
      if (ratio < least) continue;
      let top = true;
      for (let j = -near; j <= near && top; j++) for (let i = -near; i <= near; i++) if (data[(y + j) * n + x + i] > v) {
        top = false;
        break;
      }
      if (!top) continue;
      let [sum, count] = [0, 0];
      for (let j = -wide; j <= wide; j++) for (let i = -wide; i <= wide; i++) {
        if (Math.max(Math.abs(i), Math.abs(j)) <= 2 * near || y + j < 0 || y + j >= n || x + i < 0 || x + i >= n) continue;
        sum += data[(y + j) * n + x + i];
        count++;
      }
      if (v * count > 0.75 * least * sum && v >= least * beside(x, y, r)) found.push({ x, y, ratio });
    }
  }
  return found
    .sort((a, b) => b.ratio - a.ratio)
    .slice(0, most)
    .map((s) => spotAt(p, ...settle(data, n, s.x, s.y), s.ratio));
}

/** The strongest point near a place that somebody pointed at. */
export function spotNear(p: Pattern, x: number, y: number, reach: number): Spot | null {
  const { n, data } = p;
  let [best, at] = [-1, [0, 0] as [number, number]];
  for (let j = Math.max(1, Math.floor(y - reach)); j <= Math.min(n - 2, y + reach); j++) for (let i = Math.max(1, Math.floor(x - reach)); i <= Math.min(n - 2, x + reach); i++) {
    if (Math.hypot(i - n / 2, j - n / 2) < 3) continue;
    if (data[j * n + i] > best) [best, at] = [data[j * n + i], [i, j]];
  }
  if (best < 0) return null;
  const r = Math.round(Math.hypot(at[0] - n / 2, at[1] - n / 2));
  return spotAt(p, ...settle(data, n, ...at), best / (usual(p)[Math.min(r, n / 2 - 1)] || 1));
}

/** How far a distance can be off because the pattern is made of steps: half of one. */
export const doubt = (d: number, step: number): number => (d * d * step) / 2;
