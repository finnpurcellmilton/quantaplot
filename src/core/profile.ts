import { Fourier, powerOfTwo, transform } from "./fft";
import { blur, resampled, type Micrograph } from "./micrograph";

/* Brightness along a line across a picture, and at each distance from the middle of a diffraction pattern. */

type Picture = Pick<Micrograph, "data" | "width" | "height">;

export interface Curve {
  /** In pixels of the picture. */
  at: number[];
  value: number[];
}

/** The brightness from one point to another, averaged over a strip `wide` pixels across. */
export function lineProfile(m: Picture, a: [number, number], b: [number, number], wide = 1): Curve {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.max(2, Math.round(length) + 1);
  const [ux, uy] = length > 0 ? [(b[0] - a[0]) / length, (b[1] - a[1]) / length] : [1, 0];
  const across = Math.max(1, Math.round(wide));
  const out: Curve = { at: [], value: [] };
  for (let k = 0; k < n; k++) {
    const t = (k / (n - 1)) * length;
    let [sum, count] = [0, 0];
    for (let j = 0; j < across; j++) {
      const s = j - (across - 1) / 2;
      // points name places, so the middle of the first pixel is at ½
      const [x, y] = [a[0] + ux * t - uy * s - 0.5, a[1] + uy * t + ux * s - 0.5];
      if (x < -0.5 || y < -0.5 || x > m.width - 0.5 || y > m.height - 0.5) continue;
      sum += between(m, x, y);
      count++;
    }
    if (!count) continue;
    out.at.push(t);
    out.value.push(sum / count);
  }
  return out;
}

function between(m: Picture, x: number, y: number): number {
  const i = Math.min(Math.max(Math.floor(x), 0), Math.max(m.width - 2, 0));
  const j = Math.min(Math.max(Math.floor(y), 0), Math.max(m.height - 2, 0));
  const [s, t] = [Math.min(Math.max(x - i, 0), 1), Math.min(Math.max(y - j, 0), 1)];
  const o = j * m.width + i;
  const [dx, dy] = [m.width > 1 ? 1 : 0, m.height > 1 ? m.width : 0];
  return (m.data[o] * (1 - s) + m.data[o + dx] * s) * (1 - t) + (m.data[o + dy] * (1 - s) + m.data[o + dy + dx] * s) * t;
}

export interface Period {
  /** Distance from fringe to fringe, in the unit of `at`. */
  d: number;
  /** Its standard error, as far as the noise goes. */
  se: number;
  /** How many fringes the line crosses. */
  fringes: number;
  /** The share of the variation that the fringes explain, from 0 to 1. */
  clear: number;
}

/** The spacing of regular fringes along a line, or null when there are none. */
export function periodOf(c: Curve): Period | null {
  const n = c.at.length;
  if (n < 12) return null;
  const step = (c.at[n - 1] - c.at[0]) / (n - 1);
  // slow changes are taken off with a parabola, and the ends fade out
  const y = withoutParabola(c.value);
  const fade = Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / n));
  const N = powerOfTwo(8 * n);
  const [re, im] = [new Float64Array(N), new Float64Array(N)];
  for (let i = 0; i < n; i++) re[i] = y[i] * fade[i];
  new Fourier(N).run(re, im);
  const power = (k: number) => Math.hypot(re[k], im[k]);
  // at least three fringes, and at least two and a half pixels from one to the next
  const [from, to] = [Math.ceil((3 * N) / n), Math.min(N / 2 - 1, Math.floor(N / 2.5))];
  let [best, top] = [0, 0];
  for (let k = from; k <= to; k++) if (power(k) > top && power(k) >= power(k - 1) && power(k) >= power(k + 1)) [best, top] = [k, power(k)];
  // in noise the strongest of many is about three times the usual one
  const some = Float64Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => power(from + i)).sort();
  if (!best || top < 3.6 * some[some.length >> 1]) return null;
  const [p, q, r] = [power(best - 1), top, power(best + 1)];
  let f = (best + (p - r) / (2 * (p - 2 * q + r) || Infinity)) / (N * step);
  // sharper: the frequency whose wave leaves the least behind
  const left = (freq: number) => residual(y, c.at, freq);
  let width = 0.25 / (n * step);
  for (let round = 0; round < 30; round++) {
    const [a, b, d] = [left(f - width), left(f), left(f + width)];
    if (b.rest <= a.rest && b.rest <= d.rest) width /= 2;
    else f += a.rest < d.rest ? -width : width;
  }
  const { rest, wave, total } = left(f);
  const clear = total > 0 ? 1 - rest / total : 0;
  // the least error that noise of this size allows (the Cramér–Rao bound)
  const noise = rest / Math.max(n - 6, 1);
  const T = n * step;
  const seF = Math.sqrt((24 * noise) / Math.max(wave * wave * n, 1e-30)) / (2 * Math.PI * T);
  return { d: 1 / f, se: seF / (f * f), fringes: T * f, clear };
}

function withoutParabola(v: number[]): Float64Array {
  const n = v.length;
  const t = Float64Array.from({ length: n }, (_, i) => (2 * i) / (n - 1) - 1);
  // orthogonal steps: constant, slope, bend
  const out = Float64Array.from(v);
  const basis = [() => 1, (x: number) => x, (x: number) => x * x - meanSquare(t)];
  for (const f of basis) {
    let [a, b] = [0, 0];
    for (let i = 0; i < n; i++) {
      a += out[i] * f(t[i]);
      b += f(t[i]) ** 2;
    }
    for (let i = 0; i < n; i++) out[i] -= (a / b) * f(t[i]);
  }
  return out;
}

const meanSquare = (t: Float64Array): number => t.reduce((s, x) => s + x * x, 0) / t.length;

function residual(y: Float64Array, at: number[], f: number): { rest: number; wave: number; total: number } {
  let [cc, ss, cs, yc, ys, yy] = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < y.length; i++) {
    const [c, s] = [Math.cos(2 * Math.PI * f * at[i]), Math.sin(2 * Math.PI * f * at[i])];
    cc += c * c;
    ss += s * s;
    cs += c * s;
    yc += y[i] * c;
    ys += y[i] * s;
    yy += y[i] * y[i];
  }
  const det = cc * ss - cs * cs || 1e-30;
  const [a, b] = [(yc * ss - ys * cs) / det, (ys * cc - yc * cs) / det];
  return { rest: Math.max(0, yy - a * yc - b * ys), wave: Math.hypot(a, b), total: yy };
}

const WAYS = 24;

/**
 * The mean brightness at each distance from a point, in steps of a pixel. With `shaded`, directions that are much
 * darker than the bright ones at that distance are left out: something stands in the way there, such as a beam stop.
 */
export function radialMean(m: Picture, cx: number, cy: number, reach = Infinity, shaded = false): Curve {
  const far = Math.min(reach, Math.hypot(Math.max(cx, m.width - cx), Math.max(cy, m.height - cy)));
  const n = Math.max(1, Math.floor(far));
  const ways = shaded ? WAYS : 1;
  const [sums, counts] = [new Float64Array((n + 2) * ways), new Float64Array((n + 2) * ways)];
  for (let y = Math.max(0, Math.floor(cy - far)); y < Math.min(m.height, cy + far); y++) for (let x = Math.max(0, Math.floor(cx - far)); x < Math.min(m.width, cx + far); x++) {
    const r = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
    const k = Math.floor(r);
    if (k > n) continue;
    // shared between the two nearest steps
    const t = r - k;
    const v = m.data[y * m.width + x];
    const o = shaded ? (n + 2) * Math.min(WAYS - 1, Math.floor((Math.atan2(y + 0.5 - cy, x + 0.5 - cx) / (2 * Math.PI) + 0.5) * WAYS)) : 0;
    sums[o + k] += v * (1 - t);
    counts[o + k] += 1 - t;
    sums[o + k + 1] += v * t;
    counts[o + k + 1] += t;
  }
  const [sum, count] = [new Float64Array(n + 2), new Float64Array(n + 2)];
  for (let k = 0; k <= n + 1; k++) {
    const there = Array.from({ length: ways }, (_, i) => i * (n + 2) + k).filter((o) => counts[o] > 0);
    const means = there.map((o) => sums[o] / counts[o]);
    // close to the middle there are too few pixels in each direction to compare them
    const least = shaded && k > 8 ? 0.6 * [...means].sort((a, b) => a - b)[Math.floor(0.75 * means.length)] : -Infinity;
    there.forEach((o, i) => {
      if (means[i] < least) return;
      sum[k] += sums[o];
      count[k] += counts[o];
    });
  }
  const out: Curve = { at: [], value: [] };
  // where only corners are left, a few pixels speak for the whole circle
  for (let k = 0; k <= n; k++) if (count[k] > 0.12 * 2 * Math.PI * Math.max(k, 0.5)) {
    out.at.push(k);
    out.value.push(sum[k] / count[k]);
  }
  return out;
}

/**
 * The middle of a diffraction pattern. The pattern looks the same when it is turned by 180° around its middle, so the
 * picture is laid over its turned self in every position, and the best one tells. The glow around the beam says where to
 * look, because the shadow of a beam stop has a middle of its own. A sharper look at the rings follows.
 */
export function centreOf(m: Picture): { at: [number, number]; by: "turned" | "glow" } {
  const longest = Math.max(m.width, m.height);
  const scale = Math.min(1, 512 / longest);
  const [w, h] = [Math.round(m.width * scale), Math.round(m.height * scale)];
  const small = resampled(m, { x: 0, y: 0, width: m.width, height: m.height }, w, h);
  // rings and spots, without the glow around the beam and without its glare
  const wide = blur(small, w, h, 8);
  const fine = blur(small, w, h, 0.8);
  const detail = fine.map((v, i) => v - wide[i]);
  const usual = Float32Array.from(detail, Math.abs).sort()[Math.floor(0.9 * detail.length)] || 1;
  const n = 1024;
  const values = new Float32Array(n * n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) values[y * n + x] = Math.max(-1, Math.min(3, detail[y * w + x] / usual));
  const { re, im } = transform(values, n);
  // the square of the transform is the transform of the picture laid over its turned self
  for (let i = 0; i < re.length; i++) [re[i], im[i]] = [re[i] * re[i] - im[i] * im[i], 2 * re[i] * im[i]];
  const over = back(re, im, n);
  const glow = glowCentre(small, w, h);
  const reach = 0.05 * Math.max(w, h);
  const off = (i: number) => (glow ? Math.hypot(((i % n) + 1) / 2 - glow[0], (Math.floor(i / n) + 1) / 2 - glow[1]) : 0);
  let [best, at] = [-Infinity, 0];
  const near: number[] = [];
  for (let i = 0; i < over.length; i++) {
    if (glow && off(i) > reach) continue;
    if (glow) near.push(over[i]);
    if (over[i] > best) [best, at] = [over[i], i];
  }
  if (glow) {
    // with only a few faint spots, no position stands out, and the glow says more
    const mean = near.reduce((a, b) => a + b, 0) / near.length;
    const spread = Math.sqrt(near.reduce((a, b) => a + (b - mean) ** 2, 0) / near.length);
    if (off(at) > 0.9 * reach || best < mean + 5 * spread) return { at: [glow[0] / scale, glow[1] / scale], by: "glow" };
  }
  const rough: [number, number] = [((at % n) + 1) / 2 / scale, (Math.floor(at / n) + 1) / 2 / scale];
  return { at: sharpest(m, rough), by: "turned" };
}

/** Where the brightness rises to from most sides, or null when it doesn't rise to one place. */
function glowCentre(v: Float32Array, w: number, h: number): [number, number] | null {
  const k = Math.max(w, h) / 96;
  const [W, H] = [Math.round(w / k), Math.round(h / k)];
  const small = resampled({ data: v, width: w, height: h }, { x: 0, y: 0, width: w, height: h }, W, H);
  const low = Float32Array.from(small).sort()[Math.floor(0.02 * small.length)];
  const soft = blur(small, W, H, 1.6).map((q) => Math.log(Math.max(q - low, 0) + 1 + 0.02 * Math.abs(low)));
  const slopes: [x: number, y: number, gx: number, gy: number][] = [];
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const [gx, gy] = [soft[y * W + x + 1] - soft[y * W + x - 1], soft[(y + 1) * W + x] - soft[(y - 1) * W + x]];
    const g = Math.hypot(gx, gy);
    if (g > 0.02) slopes.push([x + 0.5, y + 0.5, gx / g, gy / g]);
  }
  if (slopes.length < 0.15 * W * H) return null;
  // the share of slopes that point at a place to within about ten degrees
  const score = (cx: number, cy: number, every: number) => {
    let [sum, count] = [0, 0];
    for (let i = 0; i < slopes.length; i += every) {
      const [x, y, gx, gy] = slopes[i];
      const [dx, dy] = [cx - x, cy - y];
      const d = Math.hypot(dx, dy);
      if (d < 3) continue;
      count++;
      const along = (dx * gx + dy * gy) / d;
      if (along > 0.9) sum += Math.exp((along - 1) * 60);
    }
    return count ? sum / count : 0;
  };
  let [cx, cy, top] = [W / 2, H / 2, 0];
  for (let y = 2; y < H; y += 4) for (let x = 2; x < W; x += 4) {
    const s = score(x, y, 5);
    if (s > top) [cx, cy, top] = [x, y, s];
  }
  top = score(cx, cy, 1);
  for (let step = 2; step >= 0.25; step /= 2) for (let moved = true; moved; ) {
    moved = false;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const s = score(cx + dx * step, cy + dy * step, 1);
      if (s > top) [cx, cy, top, moved] = [cx + dx * step, cy + dy * step, s, true];
    }
  }
  return top > 0.22 ? [cx * k, cy * k] : null;
}

/** The real part of the transform backwards, in place. */
function back(re: Float32Array, im: Float32Array, n: number): Float32Array {
  const f = new Fourier(n);
  const [a, b] = [new Float64Array(n), new Float64Array(n)];
  const lines = (stride: number, next: number) => {
    for (let k = 0; k < n; k++) {
      const o = k * next;
      // conjugate, forwards, conjugate
      for (let i = 0; i < n; i++) {
        a[i] = re[o + i * stride];
        b[i] = -im[o + i * stride];
      }
      f.run(a, b);
      for (let i = 0; i < n; i++) {
        re[o + i * stride] = a[i];
        im[o + i * stride] = -b[i];
      }
    }
  };
  lines(1, n);
  lines(n, 1);
  return re;
}

/** The point near `from` around which the rings of the radial mean are sharpest. */
export function sharpest(m: Picture, from: [number, number]): [number, number] {
  const longest = Math.max(m.width, m.height);
  const scale = Math.min(1, 700 / longest);
  const [w, h] = [Math.round(m.width * scale), Math.round(m.height * scale)];
  const data = blur(resampled(m, { x: 0, y: 0, width: m.width, height: m.height }, w, h), w, h, 0.7);
  const small = { data, width: w, height: h };
  const score = (x: number, y: number): number => {
    const { at, value } = radialMean(small, x, y, 0.55 * Math.max(w, h));
    let sum = 0;
    // near the beam the brightness falls so steeply that it would outweigh the rings
    for (let k = 3; k < at.length - 3; k++) if (at[k] > 0.04 * w) sum += ((value[k] - (value[k - 3] + value[k + 3]) / 2) / (Math.abs(value[k]) + 1)) ** 2;
    return sum;
  };
  let [x, y] = [from[0] * scale, from[1] * scale];
  let top = score(x, y);
  for (let step = 2; step > 0.05; step /= 2) {
    for (let moved = true, n = 0; moved && n < 12; n++) {
      moved = false;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const s = score(x + dx * step, y + dy * step);
        if (s > top) {
          [top, x, y, moved] = [s, x + dx * step, y + dy * step, true];
        }
      }
    }
  }
  return [x / scale, y / scale];
}

/** Peaks of a radial mean over what lies under them: the rings. Strongest first. */
export function ringPeaks(c: Curve, most = 10): { at: number; height: number }[] {
  const n = c.at.length;
  if (n < 20) return [];
  const y = blur(c.value, n, 1, 1.2);
  // where a beam stop hides the beam, its glow starts with an edge, which isn't a ring: it fades slowly on the way out
  let edge = 0;
  for (let i = 1; i < 0.15 * n; i++) if (y[i] > y[edge]) edge = i;
  if (y[edge + Math.round(0.05 * n)] > 0.4 * y[edge]) y.fill(y[edge], 0, edge);
  else edge = 0;
  // noise from one step to the next
  const jumps = Float64Array.from({ length: n - 2 }, (_, i) => Math.abs(c.value[i] - 2 * c.value[i + 1] + c.value[i + 2]) / 1.65).sort();
  const noise = jumps[n >> 1] || 0;
  // what lies under the rings: a line that follows the curve from below. The glow of the beam falls off about as fast as an
  // exponential does, which is straight on a logarithmic scale
  const low = y.reduce((a, b) => Math.min(a, b));
  const lift = Math.max(4 * noise, 1e-3 * (y.reduce((a, b) => Math.max(a, b)) - low)) - low || 1;
  const under = Float64Array.from(y, (v) => Math.log(v + lift));
  for (let reach = Math.max(6, Math.round(n / 14)); reach > 0; reach--) {
    const before = Float64Array.from(under);
    for (let i = reach; i < n - reach; i++) under[i] = Math.min(before[i], (before[i - reach] + before[i + reach]) / 2);
  }
  const net = y.map((v, i) => v + lift - Math.exp(under[i]));
  const out: { at: number; height: number }[] = [];
  const beam = Math.max(0.05 * n, edge + 3);
  // how far one has to go down on the way to a higher point: little for a ripple on a hump
  const drop = (i: number) => {
    const side = (step: number) => {
      let low = y[i];
      for (let j = i + step; j >= 0 && j < n && y[j] <= y[i]; j += step) low = Math.min(low, y[j]);
      return y[i] - low;
    };
    return Math.min(side(1), side(-1));
  };
  for (let i = 2; i < n - 2; i++) {
    if (i < beam || net[i] < net[i - 1] || net[i] <= net[i + 1] || net[i] < 4 * noise || net[i] < 0.004 * Math.abs(y[i])) continue;
    if (drop(i) < Math.max(4 * noise, 0.2 * net[i])) continue;
    const bend = net[i - 1] - 2 * net[i] + net[i + 1];
    // `at` can be in any unit, so the part of a step is turned into it
    out.push({ at: c.at[i] + (bend < 0 ? (net[i - 1] - net[i + 1]) / (2 * bend) : 0) * (c.at[i + 1] - c.at[i]), height: net[i] });
  }
  out.sort((a, b) => b.height - a.height);
  return out.filter((p) => p.height > 0.03 * out[0].height).slice(0, most);
}

/** The middle of the spot near a place in a recorded pattern: where its brightness over its surroundings balances. */
export function settledOn(m: Picture, x: number, y: number, reach: number): [number, number] | null {
  const r = Math.max(3, Math.round(reach));
  const [x0, y0] = [Math.max(0, Math.floor(x) - r), Math.max(0, Math.floor(y) - r)];
  const [x1, y1] = [Math.min(m.width - 1, Math.floor(x) + r), Math.min(m.height - 1, Math.floor(y) + r)];
  if (x1 - x0 < 2 || y1 - y0 < 2) return null;
  const [w, h] = [x1 - x0 + 1, y1 - y0 + 1];
  const part = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) part[j * w + i] = m.data[(y0 + j) * m.width + x0 + i];
  const soft = blur(part, w, h, Math.max(0.8, r / 6));
  let top = 0;
  for (let i = 1; i < soft.length; i++) if (soft[i] > soft[top]) top = i;
  const base = Float32Array.from(soft).sort()[Math.floor(soft.length * 0.3)];
  const half = base + (soft[top] - base) / 2;
  // spots can be flat on top where the camera was full, so go by the middle of what is brighter than half
  let [sx, sy, n] = [0, 0, 0];
  const [tx, ty] = [top % w, Math.floor(top / w)];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const v = soft[j * w + i] - half;
    if (v <= 0 || Math.hypot(i - tx, j - ty) > r) continue;
    sx += v * i;
    sy += v * j;
    n += v;
  }
  return n > 0 ? [x0 + sx / n + 0.5, y0 + sy / n + 0.5] : null;
}
