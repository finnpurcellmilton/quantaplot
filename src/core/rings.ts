import { blur } from "./micrograph";

/* Finding roundish particles one by one, by the closed line around each along which the picture gets lighter outwards.
   Unlike a level that parts light from dark, this copes with particles that touch or overlap, and with the grain of a film.
   Dark particles are high values here, and lengths are in pixels of the working copy. */

export interface Ring {
  x: number;
  y: number;
  /** From the middle to the line, in directions that are evenly spread around the circle. */
  r: number[];
  /** Diameter of the circle with the same area. */
  d: number;
  /** How steep the picture is along the line: the middle value of all directions. */
  edge: number;
  /** The share of directions with a clear edge, and the longest stretch without one, as a share of the whole line. */
  whole: number;
  gap: number;
  /** How dark it is just outside: 0 is as light as the lightest places nearby, 1 as dark as the inside. */
  outside: number;
}

/** Directions. */
const A = 48;
const TURN = 2 * Math.PI;
const COS = Array.from({ length: A }, (_, a) => Math.cos((TURN * a) / A));
const SIN = Array.from({ length: A }, (_, a) => Math.sin((TURN * a) / A));

/** A share of the numbers lies under this one. */
const quantile = (v: ArrayLike<number>, share: number): number => Float64Array.from(v).sort()[Math.floor(share * (v.length - 1))] ?? 0;

/**
 * The slow waves of a line around a middle. Those with up to `most` turns are kept whole, and those with up to `half` turns
 * less and less, down to half.
 */
export function calmer(r: number[], most: number, half = 0): number[] {
  const out = new Array<number>(A).fill(0);
  for (let k = 0; k <= Math.max(most, 2 * half); k++) {
    let [a, b] = [0, 0];
    for (let i = 0; i < A; i++) {
      a += r[i] * COS[(k * i) % A];
      b += r[i] * SIN[(k * i) % A];
    }
    const share = ((k ? 2 : 1) / A) * (k <= most ? 1 : 1 / (1 + (k / half) ** 6));
    for (let i = 0; i < A; i++) out[i] += share * (a * COS[(k * i) % A] + b * SIN[(k * i) % A]);
  }
  return out;
}

/** The points of a ring, `by` times as far from its middle. */
export const pointsOf = (q: Ring, by = 1): number[] => q.r.flatMap((r, a) => [q.x + by * r * COS[a], q.y + by * r * SIN[a]]);

interface Spot {
  x: number;
  y: number;
  /** The size at which it stands out most, and how much it does. */
  d: number;
  clear: number;
}

/** Places that are darker than what is around them, and lighter ones, at sizes from 0.4 to 2.2 times d. */
function spots(v: Float32Array, w: number, h: number, d: number): { dark: Spot[]; light: Spot[] } {
  const RATIO = 2 ** 0.25;
  const [dark, light]: Spot[][] = [[], []];
  const layer = (size: number) => blur(v, w, h, (size * RATIO ** -0.5) / Math.sqrt(8));
  const around = [-1, 1, -w, w, -w - 1, -w + 1, w - 1, w + 1];
  let size = 0.4 * d;
  let a = layer(size);
  while (size <= 2.2 * d) {
    const b = layer(size * RATIO);
    for (let i = 0; i < a.length; i++) a[i] -= b[i];
    for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
      const i = y * w + x;
      const t = a[i];
      let top = true;
      if (t > 0) for (let k = 0; top && k < 8; k++) top = t > a[i + around[k]];
      else for (let k = 0; top && k < 8; k++) top = t < a[i + around[k]];
      if (top) (t > 0 ? dark : light).push({ x: x + 0.5, y: y + 0.5, d: size, clear: Math.abs(t) });
    }
    a = b;
    size *= RATIO;
  }
  return { dark: distinct(dark, w, h, d), light: distinct(light, w, h, d) };
}

/** One particle shows at several sizes: the clearest of them counts. */
function distinct(all: Spot[], w: number, h: number, d: number): Spot[] {
  const kept: Spot[] = [];
  const cell = 0.7 * d;
  const across = Math.ceil(w / cell);
  const cells: Spot[][] = Array.from({ length: across * Math.ceil(h / cell) }, () => []);
  for (const p of all.sort((a, b) => b.clear - a.clear)) {
    const [i, j] = [Math.floor(p.x / cell), Math.floor(p.y / cell)];
    let free = true;
    for (let y = Math.max(0, j - 1); free && y <= j + 1; y++) for (let x = Math.max(0, i - 1); free && x <= Math.min(across - 1, i + 1); x++) {
      for (const q of cells[y * across + x] ?? []) {
        const near = 0.3 * Math.max(Math.min(p.d, q.d), 0.6 * d);
        if (Math.hypot(p.x - q.x, p.y - q.y) <= near && Math.abs(Math.log(p.d / q.d)) <= 0.8) free = false;
      }
    }
    if (!free) continue;
    kept.push(p);
    cells[j * across + i].push(p);
    if (kept.length === 60000) break;
  }
  return kept;
}

/**
 * Rings around all dark spots of about the size d, and around the light ones as if those were dark. Many of them overlap, and
 * some are around nothing much.
 */
export function rings(v: Float32Array, w: number, h: number, d: number): { dark: Ring[]; light: Ring[] } {
  const smooth = blur(v, w, h, 0.1 * d);
  const { dark, light } = spots(v, w, h, d);
  return { dark: ringsAround(dark, smooth, w, h, d), light: ringsAround(light, smooth.map((t) => -t), w, h, d) };
}

function ringsAround(places: Spot[], s: Float32Array, w: number, h: number, d: number): Ring[] {
  const read = (x: number, y: number): number => {
    const px = Math.min(Math.max(x - 0.5, 0), w - 1.001);
    const py = Math.min(Math.max(y - 0.5, 0), h - 1.001);
    const i = Math.floor(px);
    const j = Math.floor(py);
    const a = px - i;
    const b = py - j;
    const o = j * w + i;
    return (s[o] * (1 - a) + s[o + 1] * a) * (1 - b) + (s[o + w] * (1 - a) + s[o + w + 1] * a) * b;
  };
  // the lightest tenth around each place, where no particle is
  const cell = Math.max(2, Math.round(d / 3));
  const [gw, gh] = [Math.ceil(w / cell), Math.ceil(h / cell)];
  const few = Float32Array.from({ length: gw * gh }, (_, i) => read(((i % gw) + 0.5) * cell, (Math.floor(i / gw) + 0.5) * cell));
  const near = Math.round((1.5 * d) / cell);
  const ground = few.map((_, i) => {
    const [x, y] = [i % gw, Math.floor(i / gw)];
    const seen: number[] = [];
    for (let j = Math.max(0, y - near); j <= Math.min(gh - 1, y + near); j++) for (let k = Math.max(0, x - near); k <= Math.min(gw - 1, x + near); k++) if ((j - y) ** 2 + (k - x) ** 2 <= near * near) seen.push(few[j * gw + k]);
    return quantile(seen, 0.1);
  });

  // this runs many thousand times, so it makes no lists of its own
  const R = 25;
  const from = 5;
  const gain = new Float64Array(A * R);
  const line = new Float64Array(R + 1);
  const sum = new Float64Array(2 * A * R);
  const back = new Int8Array(2 * A * R);
  const around = (x: number, y: number, about: number): Ring | null => {
    const step = about / 26;
    let most = 0;
    for (let a = 0; a < A; a++) {
      for (let r = 0; r <= R; r++) line[r] = read(x + r * step * COS[a], y + r * step * SIN[a]);
      // stepping into the next particle on the way out speaks against a line further out
      let lost = 0;
      for (let r = 1; r < R; r++) {
        const g = line[r - 1] - line[r + 1];
        if (g < 0 && r > 6) lost -= g;
        gain[a * R + r] = g - 0.5 * lost;
        if (g > most) most = g;
      }
    }
    if (!(most > 0)) return null;
    // the line with the largest sum of steps, twice around: the second time it closes by itself
    const bend = 0.12 * most;
    for (let r = from; r < R; r++) sum[r] = gain[r];
    for (let a = 1; a < 2 * A; a++) {
      const [now, before, here] = [a * R, (a - 1) * R, (a % A) * R];
      for (let r = from; r < R; r++) {
        let top = sum[before + r];
        let by = 0;
        if (r > from && sum[before + r - 1] - bend > top) {
          top = sum[before + r - 1] - bend;
          by = -1;
        }
        if (r < R - 1 && sum[before + r + 1] - bend > top) {
          top = sum[before + r + 1] - bend;
          by = 1;
        }
        sum[now + r] = top + gain[here + r];
        back[now + r] = by;
      }
    }
    const last = (2 * A - 1) * R;
    let r = from;
    for (let k = from; k < R; k++) if (sum[last + k] > sum[last + r]) r = k;
    // the stretch in the middle is far from both ends
    const at = new Array<number>(A);
    for (let a = 2 * A - 1; a >= A / 2; a--) {
      if (a < A + A / 2) at[a % A] = r;
      r += back[a * R + r];
    }
    const g = at.map((k, a) => gain[a * R + k]);
    const fine = at.map((k, a) => {
      // the steepest place lies between two steps
      const [p, q, t] = [gain[a * R + k - 1], gain[a * R + k], k + 1 < R ? gain[a * R + k + 1] : 0];
      const hump = p - 2 * q + t;
      return step * (k + (hump < 0 ? Math.min(Math.max((p - t) / (2 * hump), -0.5), 0.5) : 0));
    });
    const round = calmer(fine, 2, 6);
    const middle = quantile(g, 0.5);
    let [weak, run, gap] = [0, 0, 0];
    for (let a = 0; a < 2 * A; a++) {
      const none = g[a % A] < 0.3 * middle;
      run = none ? run + 1 : 0;
      gap = Math.max(gap, Math.min(run, A));
      if (none && a < A) weak++;
    }
    const low = ground[Math.min(gh - 1, Math.floor(y / cell)) * gw + Math.min(gw - 1, Math.floor(x / cell))];
    const beside = (by: number) => round.map((q, a) => read(x + by * q * COS[a], y + by * q * SIN[a]));
    return {
      x,
      y,
      r: round,
      d: 2 * Math.sqrt(round.reduce((t, q) => t + q * q, 0) / A),
      edge: middle / step,
      whole: 1 - weak / A,
      gap: gap / A,
      outside: (quantile(beside(1.35), 0.4) - low) / Math.max(1e-9, quantile(beside(0.6), 0.5) - low),
    };
  };

  return places.flatMap((p) => {
    let q = around(p.x, p.y, p.d);
    // once or twice more from the middle of its area, as the spot may lie off it
    for (let k = 0; q && k < 2; k++) {
      let [area, x, y] = [0, 0, 0];
      for (let a = 0; a < A; a++) {
        const [b, s, t] = [(a + 1) % A, q.r[a], q.r[(a + 1) % A]];
        const c = s * t * (COS[a] * SIN[b] - COS[b] * SIN[a]);
        area += 3 * c;
        x += c * (s * COS[a] + t * COS[b]);
        y += c * (s * SIN[a] + t * SIN[b]);
      }
      if (k && Math.hypot(x, y) < 0.03 * q.d * area) break;
      q = around(q.x + x / area, q.y + y / area, 1.05 * q.d);
    }
    return q ? [q] : [];
  });
}

/** The share of the smaller one that lies in the other, taking both as circles. */
export function lap(a: Ring, b: Ring): number {
  const [r, s] = a.d < b.d ? [a.d / 2, b.d / 2] : [b.d / 2, a.d / 2];
  const [dx, dy] = [Math.abs(a.x - b.x), Math.abs(a.y - b.y)];
  if (dx >= r + s || dy >= r + s) return 0;
  const c = Math.hypot(dx, dy);
  if (c >= r + s) return 0;
  if (c <= s - r) return 1;
  const [p, q] = [(c * c + r * r - s * s) / (2 * c * r), (c * c + s * s - r * r) / (2 * c * s)];
  return (r * r * Math.acos(p) + s * s * Math.acos(q) - 0.5 * Math.sqrt((r + s - c) * (c + r - s) * (c - r + s) * (c + r + s))) / (Math.PI * r * r);
}
