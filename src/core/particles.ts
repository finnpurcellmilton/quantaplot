import { blur, percentiles, resampled, type Micrograph, type Rect } from "./micrograph";
import { Places } from "./places";
import { calmer, lap, pointsOf, rings, type Ring } from "./rings";

/* Finding the particles in a picture and measuring them. All lengths in here are in pixels of the picture. */

export interface Particle {
  /** The middle of its area. */
  x: number;
  y: number;
  /** Pixels that it covers. */
  area: number;
  /** Diameter of the circle with the same area. */
  size: number;
  /** The longest and the shortest distance between two parallel lines that touch it on either side. */
  long: number;
  short: number;
  /** Its area over that of the circle with the same outline length: 1 for a circle. */
  round: number;
  /** Its area over that of the shape a rubber band around it would make: 1 without hollows. */
  full: number;
  /** x and y of the points around it, one after the other. */
  outline: number[];
  /** Added by somebody who pointed at it. */
  byHand?: boolean;
}

export interface Search {
  /** Darker than what is around them, as in bright field, or brighter, as in dark field and most SEM pictures. */
  dark: boolean;
  /** Diameters to keep, in pixels. */
  least?: number;
  most?: number;
  /** From −1, only what stands out clearly, to 1, faint ones too. */
  eager: number;
  /** Cut touching particles apart. */
  split: boolean;
  /** Leave out what is made of several particles that couldn't be told apart. */
  noClumps: boolean;
  /** Round particles get thinner towards their rims, flat ones don't. Without this, the picture has to tell. */
  shape?: "round" | "flat";
}

export const SEARCH: Search = { dark: true, eager: 0, split: true, noClumps: true };

/**
 * Something that was seen and isn't counted. It is cut off by the edge of the part that was searched, looks like several
 * particles in one or lacks a clear edge all around (clump), is smaller or larger than what was looked for, or is much
 * fainter than the others.
 */
export interface Left {
  x: number;
  y: number;
  size: number;
  why: "cut" | "clump" | "small" | "large" | "faint";
}

export interface Finding {
  particles: Particle[];
  left: Left[];
  /** The diameter that the search was set up for. */
  typical: number;
  /** What the mean edge looks like: see trueEdge. */
  edge: ReturnType<typeof trueEdge>;
  /** The noise that is left after smoothing, over the height of a particle. */
  grain: number;
  /** Outlined one by one, each along its strongest edge, and not by a level for the whole picture. */
  singly?: boolean;
  /** So many outlines of the level were ragged, and were drawn one by one instead. */
  mended?: number;
}

export const leftFor = (f: Pick<Finding, "left"> | undefined, ...why: Left["why"][]): number => (f?.left ?? []).filter((q) => why.includes(q.why)).length;
const leftAs = (why: Left["why"]) => ({ x, y, size }: Pick<Particle, "x" | "y" | "size">): Left => ({ x, y, size, why });

const FULL = 0.86;

function median(v: Float32Array): number {
  const seen = v.length > 50_000 ? Float32Array.from({ length: 50_000 }, (_, i) => v[Math.floor((i * v.length) / 50_000)]) : v;
  return Float32Array.from(seen).sort()[seen.length >> 1] ?? 0;
}

/** The part of the picture to work on, with dark particles turned into high values. */
function field(m: Pick<Micrograph, "data" | "width" | "height">, rect: Rect, scale: number, dark: boolean): { v: Float32Array; w: number; h: number } {
  const w = Math.max(8, Math.round(rect.width * scale));
  const h = Math.max(8, Math.round(rect.height * scale));
  const v = resampled(m, rect, w, h);
  if (dark) for (let i = 0; i < v.length; i++) v[i] = -v[i];
  return { v, w, h };
}

/**
 * How large most particles are. The picture is compared with round blobs of many sizes: a blob answers most strongly to the
 * one of its own size. Large ones count for more, as they are few and small ones may be parts of them. The grain of a film
 * and of a camera makes blobs too, but bright ones as strong as dark ones, and those are passed over.
 */
export const typicalSize = (m: Pick<Micrograph, "data" | "width" | "height">, rect: Rect, dark: boolean, least = 0, most = Infinity): number => guesses(m, rect, dark, least, most).usual;

interface Guess {
  usual: number;
  /** The size of the blob that stands out most. */
  clearest?: number;
  /** How strongly the clear ones stand out, and how many there are. */
  top: number;
  count: number;
}

/**
 * The usual size, also of particles that are less than a hundredth as wide as the picture. A small copy of the whole
 * doesn't show those. Their crowds and gaps look like a few large ones instead. So five windows are looked at more closely.
 * When nearly all of them hold many blobs of one size that stand out as much as anything in the whole, those are it.
 */
function guesses(m: Pick<Micrograph, "data" | "width" | "height">, rect: Rect, dark: boolean, least = 0, most = Infinity): Guess {
  const whole = guessed(m, rect, dark, least, most);
  const [w, h] = [rect.width / 4, rect.height / 4];
  if (Math.max(w, h) < 240) return whole;
  const near = [[1.5, 1.5], [0.5, 0.5], [2.5, 0.5], [0.5, 2.5], [2.5, 2.5]].map(([i, j]) => guessed(m, { x: Math.round(rect.x + i * w), y: Math.round(rect.y + j * h), width: Math.floor(w), height: Math.floor(h) }, dark, least, most));
  const usual = quantile(near.map((g) => g.usual), 0.5);
  const same = near.filter((g) => g.count >= 80 && g.top >= 0.75 * whole.top && Math.abs(Math.log(g.usual / usual)) < 0.4);
  return same.length >= 4 && usual < 0.4 * whole.usual ? { ...same[0], usual } : whole;
}

function guessed(m: Pick<Micrograph, "data" | "width" | "height">, rect: Rect, dark: boolean, least: number, most: number): Guess {
  const RATIO = 2 ** 0.25;
  let scale = Math.min(1, 480 / Math.max(rect.width, rect.height));
  let { v, w, h } = field(m, rect, scale, dark);
  const blobs: { x: number; y: number; d: number; strength: number }[] = [];
  let noise = 0;
  let beyondGrain = false;
  let size = Math.max(5, least * scale);
  // each halving of the picture serves for sizes up to twice as large
  while (size < Math.min(w, h) / 2.5 && size / scale <= most) {
    // a disc of diameter d answers most to a bell curve of width d/√8
    const layers = [0, 1, 2, 3, 4].map((k) => blur(v, w, h, (size * RATIO ** (k - 0.5)) / Math.sqrt(8)));
    for (let k = 0; k < 4; k++) {
      const d = size * RATIO ** k;
      if (d / scale > most) break;
      const a = layers[k].map((p, i) => p - layers[k + 1][i]);
      // noise answers too, at each size half as much as at half the size
      if (!noise) noise = (d / scale) * (median(a.map(Math.abs)) / 0.6745);
      const enough = (4.5 * noise) / (d / scale);
      const r = Math.max(1, Math.round(d / 4));
      const here: typeof blobs = [];
      const against: number[] = [];
      for (let y = r; y < h - r; y++) for (let x = r; x < w - r; x++) {
        const i = y * w + x;
        const t = a[i];
        if (t > 0 && t >= a[i - 1] && t > a[i + 1] && t >= a[i - w] && t > a[i + w]) here.push({ x: (x + 0.5) / scale, y: (y + 0.5) / scale, d: d / scale, strength: t });
        else if (t < 0 && t <= a[i - 1] && t < a[i + 1] && t <= a[i - w] && t < a[i + w]) against.push(-t);
      }
      // with few to compare, there is no telling
      beyondGrain ||= against.length <= 12 || quantile(here.map((b) => b.strength), 0.9) > 1.12 * quantile(against, 0.9);
      // a few particles don't lift the many, but each of them stands out
      const above = Math.max(enough, beyondGrain ? 0 : 1.5 * against.reduce((a, b) => Math.max(a, b), 0));
      for (const b of here) if (b.strength > above) blobs.push(b);
    }
    const [hw, hh] = [Math.max(1, w >> 1), Math.max(1, h >> 1)];
    v = resampled({ data: v, width: w, height: h }, { x: 0, y: 0, width: w, height: h }, hw, hh);
    [w, h] = [hw, hh];
    scale /= 2;
    size = (size * RATIO ** 4) / 2;
  }
  if (!blobs.length) return { usual: Math.max(least, Math.min(most, 0.05 * Math.max(rect.width, rect.height))), top: 0, count: 0 };
  // one particle answers to several sizes: the strongest answer counts
  const kept: typeof blobs = [];
  for (const b of blobs.sort((p, q) => q.strength - p.strength).slice(0, 4000)) if (kept.every((k) => Math.hypot(k.x - b.x, k.y - b.y) > 0.5 * Math.max(k.d, b.d))) kept.push(b);
  const top = kept[Math.min(kept.length - 1, Math.max(2, Math.floor(kept.length * 0.05)))]?.strength ?? kept[0].strength;
  const real = kept.filter((b) => b.strength > 0.35 * top);
  return { usual: halfway(real.map((b) => b.d), 1)!, clearest: kept[0].d, top, count: real.length };
}

/** The size at which half of all is reached, where each counts as much as its size to some power. */
function halfway(sizes: number[], power: number): number | undefined {
  const sorted = [...sizes].sort((a, b) => a - b);
  const half = sorted.reduce((n, d) => n + d ** power, 0) / 2;
  let sum = 0;
  return sorted.find((d) => (sum += d ** power) >= half) ?? sorted.at(-1);
}

/** The value that a share of the numbers lies under. */
const quantile = (v: number[], share: number): number => Float32Array.from(v).sort()[Math.floor(share * (v.length - 1))] ?? 0;

/** The brightness that the picture would have without particles, and how much it varies there. */
function backdrop(v: Float32Array, w: number, h: number, d: number, atMost: number): { base: Float32Array; noise: number } {
  // the background changes slowly, so a smaller copy is enough
  const k = Math.max(1, Math.round(d / 7));
  const [sw, sh] = [Math.ceil(w / k), Math.ceil(h / k)];
  const small = resampled({ data: v, width: w, height: h }, { x: 0, y: 0, width: w, height: h }, sw, sh);
  const size = Math.max(2, Math.round(d / k / 2));
  // noise: how much the quietest quarter of all small patches varies
  const spreads: number[] = [];
  for (let y = 0; y + size <= sh; y += size) for (let x = 0; x + size <= sw; x += size) {
    let [sum, squares] = [0, 0];
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const t = small[(y + j) * sw + x + i];
      sum += t;
      squares += t * t;
    }
    const n = size * size;
    spreads.push(Math.sqrt(Math.max(0, squares / n - (sum / n) ** 2) * (n / (n - 1))));
  }
  let noise = quantile(spreads, 0.25);
  // to begin with: what a tenth of the surroundings lies below, as even between crowded particles some background shows
  const reach = Math.max(2, Math.round((1.8 * d) / k));
  const step = Math.max(2, Math.round(d / k / 1.5));
  const [gw, gh] = [Math.ceil(sw / step), Math.ceil(sh / step)];
  const grid = new Float32Array(gw * gh);
  const skip = Math.max(1, Math.round(reach / 6));
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    const seen: number[] = [];
    for (let j = Math.max(0, y * step - reach); j <= Math.min(sh - 1, y * step + reach); j += skip) for (let i = Math.max(0, x * step - reach); i <= Math.min(sw - 1, x * step + reach); i += skip) seen.push(small[j * sw + i]);
    grid[y * gw + x] = quantile(seen, 0.1) + 0.8 * noise;
  }
  let base = resampled({ data: blur(grid, gw, gh, 1), width: gw, height: gh }, { x: 0, y: 0, width: sw / step, height: sh / step }, sw, sh);
  // then the mean of what lies as close to it as noise does, which moves it to the middle of the background
  const soft = Math.max(1, d / k);
  for (let round = 0; round < 6; round++) {
    // what lies on the empty side of the background is noise only, and noise is the same on both sides
    const under: number[] = [];
    for (let i = 0; i < small.length; i += 1 + (small.length >> 16)) if (small[i] < base[i]) under.push(base[i] - small[i]);
    noise = Math.max(noise, Math.min(atMost, quantile(under, 0.5) / 0.6745));
    const values = new Float32Array(small.length);
    const share = new Float32Array(small.length);
    for (let i = 0; i < small.length; i++) {
      share[i] = Math.abs(small[i] - base[i]) < 2.5 * noise ? 1 : 0;
      values[i] = share[i] * (small[i] - base[i]);
    }
    const [a, b] = [blur(values, sw, sh, soft), blur(share, sw, sh, soft)];
    base = base.map((x, i) => x + a[i] / (b[i] + 0.03));
  }
  return { base: resampled({ data: base, width: sw, height: sh }, { x: 0, y: 0, width: sw, height: sh }, w, h), noise };
}

/** Distance of every marked pixel from the nearest one that isn't marked (Felzenszwalb and Huttenlocher's method). */
export function distances(mask: Uint8Array, w: number, h: number): Float32Array {
  const far = 1e10;
  const out = new Float64Array(w * h);
  const n = Math.max(w, h) + 2;
  const [f, d, z] = [new Float64Array(n), new Float64Array(n), new Float64Array(n + 1)];
  const v = new Int32Array(n);
  const line = (length: number) => {
    let k = 0;
    v[0] = 0;
    z[0] = -far;
    z[1] = far;
    for (let q = 1; q < length; q++) {
      let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) {
        k--;
        s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = far;
    }
    k = 0;
    for (let q = 0; q < length; q++) {
      while (z[k + 1] < q) k++;
      d[q] = (q - v[k]) ** 2 + f[v[k]];
    }
  };
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = mask[y * w + x] ? 1e8 : 0;
    line(h);
    for (let y = 0; y < h; y++) out[y * w + x] = d[y];
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = out[y * w + x];
    line(w);
    for (let x = 0; x < w; x++) out[y * w + x] = d[x];
  }
  return Float32Array.from(out, Math.sqrt);
}

/** Give each connected group of marked pixels a number from 1. */
export function groups(mask: ArrayLike<number>, w: number, h: number): { of: Int32Array; count: number } {
  const of = new Int32Array(w * h);
  const stack = new Int32Array(w * h);
  let count = 0;
  for (let s = 0; s < of.length; s++) {
    if (!mask[s] || of[s]) continue;
    count++;
    let n = 0;
    stack[n++] = s;
    of[s] = count;
    while (n) {
      const i = stack[--n];
      const x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < of.length && mask[j] && !of[j]) {
        of[j] = count;
        stack[n++] = j;
      }
    }
  }
  return { of, count };
}

/** Mark the pixels that are shut in by marked ones. */
export function fillHoles(mask: Uint8Array, w: number, h: number, largest = Infinity): void {
  const { of, count } = groups(Uint8Array.from(mask, (v) => (v ? 0 : 1)), w, h);
  const open = new Uint8Array(count + 1);
  const size = new Int32Array(count + 1);
  for (let i = 0; i < of.length; i++) size[of[i]]++;
  for (let x = 0; x < w; x++) open[of[x]] = open[of[(h - 1) * w + x]] = 1;
  for (let y = 0; y < h; y++) open[of[y * w]] = open[of[y * w + w - 1]] = 1;
  for (let i = 0; i < of.length; i++) if (of[i] && !open[of[i]] && size[of[i]] <= largest) mask[i] = 1;
}

/**
 * Cut groups apart at their waists. The deepest points of the distance map are the middles of particles; going down from
 * there, two of them stay apart if the waist where they meet is clearly narrower than both.
 */
function cutWaists(mask: Uint8Array, w: number, h: number, waist: number): { of: Int32Array; count: number } {
  const depth = blur(distances(mask, w, h), w, h, 1);
  const order: number[] = [];
  for (let i = 0; i < mask.length; i++) if (mask[i]) order.push(i);
  const sorted = Int32Array.from(order).sort((a, b) => depth[b] - depth[a]);
  const of = new Int32Array(w * h);
  const parent = [0];
  const peak = [0];
  const root = (a: number): number => {
    while (parent[a] !== a) a = parent[a] = parent[parent[a]];
    return a;
  };
  for (const i of sorted) {
    const x = i % w;
    let mine = 0;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w, x > 0 ? i - w - 1 : -1, x < w - 1 ? i - w + 1 : -1, x > 0 ? i + w - 1 : -1, x < w - 1 ? i + w + 1 : -1]) {
      if (j < 0 || j >= of.length || !of[j]) continue;
      const other = root(of[j]);
      if (!mine || mine === other) {
        mine = other;
        continue;
      }
      const [a, b] = peak[mine] >= peak[other] ? [mine, other] : [other, mine];
      if (depth[i] > waist * peak[b]) {
        parent[b] = a;
        mine = a;
      } else mine = a;
    }
    if (!mine) {
      mine = parent.length;
      parent.push(mine);
      peak.push(depth[i]);
    }
    of[i] = mine;
  }
  const number = new Map<number, number>();
  for (let i = 0; i < of.length; i++) {
    if (!of[i]) continue;
    const r = root(of[i]);
    if (!number.has(r)) number.set(r, number.size + 1);
    of[i] = number.get(r)!;
  }
  return { of, count: number.size };
}

/** Let numbered regions grow by `steps` pixels, without running into each other. */
function grow(of: Int32Array, w: number, steps: number): Int32Array {
  const out = Int32Array.from(of);
  let edge: number[] = [];
  for (let i = 0; i < of.length; i++) if (of[i]) edge.push(i);
  for (let s = 0; s < steps; s++) {
    const next: number[] = [];
    for (const i of edge) {
      const x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < out.length && !out[j]) {
        out[j] = out[i];
        next.push(j);
      }
    }
    edge = next;
  }
  return out;
}

/**
 * Smooth the picture, take the background off, and find the level that parts particles from background. Noisy pictures are
 * smoothed more, until the particles stand well above what the noise leaves.
 */
function marked(v: Float32Array, w: number, h: number, d: number, eager: number, even: (base: number) => number): { smooth: Float32Array; base: Float32Array; at: number; least: number; noise: number } {
  let grain = 0;
  for (const part of [15, 10, 7, 5]) {
    const wide = Math.max(0.8, d / part);
    const smooth = blur(v, w, h, wide);
    if (!grain) {
      // from what a little more smoothing takes away: 0.222 of what is there, for noise without any pattern
      const more = blur(v, w, h, wide * 2 ** 0.25);
      grain = (wide * median(smooth.map((x, i) => Math.abs(x - more[i])))) / 0.6745 / 0.222;
    }
    // the bright gaps in a crowd of particles must not pass for noise
    const { base, noise } = backdrop(smooth, w, h, d, (1.5 * grain) / wide);
    for (let i = 0; i < smooth.length; i++) smooth[i] = (smooth[i] - base[i]) * even(base[i]);
    const left = noise * even(median(base));
    const least = (3 - eager) * left;
    let at = least;
    for (let round = 0; round < 12; round++) {
      let [above, m] = [0, 0];
      for (const x of smooth) if (x > at) {
        above += x;
        m++;
      }
      const next = m ? Math.max(least, (0.5 - 0.2 * eager) * (above / m)) : least;
      if (Math.abs(next - at) < 1e-3 * at) break;
      at = next;
    }
    if (at > 1.2 * least || part === 5) return { smooth, base, at, least: 1.4 * least, noise: left };
  }
  throw new Error("unreachable");
}

/**
 * Find the particles in the part `rect` of a picture. A level that parts light from dark finds all shapes and sizes, as long
 * as the particles lie apart. Where they crowd together, or the film is grainy, roundish ones are found one by one instead.
 */
export function findParticles(m: Pick<Micrograph, "data" | "width" | "height">, rect: Rect, search: Search): Finding {
  const { usual, clearest } = guesses(m, rect, search.dark, search.least, search.most);
  const found = findOf(usual, m, rect, search);
  // with only a few particles, uneven light can stand for more
  return found.particles.length || !clearest || clearest > 0.7 * usual ? found : findOf(clearest, m, rect, search);
}

function findOf(typical: number, m: Pick<Micrograph, "data" | "width" | "height">, rect: Rect, search: Search): Finding {
  const level = levelled(m, rect, search, typical);
  const byLevel = level.finding;
  const usual = (k: (p: Particle) => number) => median(Float32Array.from(byLevel.particles, k));
  // small ones have few pixels to stand out from noise, so they are taken one by one only where they cover much of the picture
  const covered = [...byLevel.particles, ...byLevel.left].reduce((n, p) => n + (Math.PI / 4) * p.size ** 2, 0) / (rect.width * rect.height);
  const least = covered > 0.4 ? 11 : 30;
  // lines around a middle can't follow rods
  const roundish = !byLevel.particles.length || (usual((p) => p.short / p.long) > 0.6 && usual((p) => p.round) > 0.84);
  if (!search.split || !search.noClumps || !roundish || Math.max(typical, byLevel.typical) < least) return byLevel;
  const singly = oneByOne(m, rect, search, typical);
  if (!singly) return byLevel;
  // where both see the same, the level is a little more exact, and it finds small ones among large ones
  const near = new Places<Particle>(0.25 * Math.max(1, ...singly.particles.map((q) => q.size)));
  for (const p of byLevel.particles) near.add(p.x, p.y, p);
  const same = singly.particles.filter((q) => near.near(q.x, q.y).some((p) => Math.abs(Math.log(p.size / q.size)) < 0.1 && Math.hypot(p.x - q.x, p.y - q.y) < 0.2 * q.size));
  // the same goes where it finds fewer, but all of them clean: the others are faint, and may be grain
  const few = byLevel.particles.length && leftFor(byLevel, "clump") <= 0.15 * byLevel.particles.length ? byLevel.particles.length : Infinity;
  return same.length >= 0.85 * Math.min(singly.particles.length, few) ? repaired(level, singly) : singly;
}

/** Where particles touch, the level can leave some with a piece of the next one, or take two for a clump. Those are taken from the others. */
function repaired({ finding: byLevel, odd, cut }: Sought, singly: Finding): Finding {
  const near = (p: Particle, q: Particle, by: number) => Math.hypot(p.x - q.x, p.y - q.y) < by * q.size;
  const ragged = (p: Particle, q: Particle) => {
    const worse = Math.max((q.full - p.full) / 0.04, (q.round - p.round) / 0.1);
    return worse > 1 || (worse > 0.3 && Math.abs(Math.log(p.size / q.size)) > 0.07);
  };
  const instead = new Map<Particle, Particle>();
  const free: Particle[] = [];
  for (const q of singly.particles) {
    const mates = byLevel.particles.filter((p) => near(p, q, 0.5));
    if (!mates.length) free.push(q);
    else if (mates.length === 1 && !instead.has(mates[0]) && ragged(mates[0], q)) instead.set(mates[0], q);
  }
  // one that the level missed counts only where it went wrong: elsewhere it may be grain
  const spoilt = [...instead.keys(), ...odd];
  const more = free.filter((q) => spoilt.some((p) => Math.hypot(p.x - q.x, p.y - q.y) < 0.6 * (p.size + q.size)) || cut.some((p) => p.size > 1.2 * q.size && holds(p, q.x, q.y)));
  if (!instead.size && !more.length) return byLevel;
  // a clump that was taken apart after all isn't left out any more, nor is a faint one that was found
  const apart = odd.filter((p) => more.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 0.5 * p.long));
  const left = byLevel.left.filter((l) => !apart.some((p) => p.x === l.x && p.y === l.y) && !more.some((q) => holds(q, l.x, l.y)));
  return { ...byLevel, left, mended: instead.size + more.length, particles: [...byLevel.particles.map((p) => instead.get(p) ?? p), ...more] };
}

interface Sought {
  finding: Finding;
  all: number[];
  /** Clumps that were left out, and what the edge of the picture cuts off. */
  odd: Particle[];
  cut: Particle[];
}

function levelled(m: Pick<Micrograph, "data" | "width" | "height">, rect: Rect, search: Search, start: number): Sought {
  let typical = start;
  let found = seek(m, rect, search, typical);
  for (let round = 0; round < 2; round++) {
    // the first guess may have been the grain of the film or a group of particles: go by what covers most of the area
    const next = halfway(found.all, 2);
    if (!next || Math.abs(Math.log(next / typical)) < 0.25) break;
    typical = next;
    found = seek(m, rect, search, typical);
  }
  return found;
}

function seek(m: Pick<Micrograph, "data" | "width" | "height">, rect: Rect, search: Search, typical: number): Sought {
  // particles about 24 pixels wide are fine enough to measure and coarse enough to be quick
  const longest = Math.max(rect.width, rect.height);
  const scale = Math.min(1, Math.max(24 / typical, 500 / longest), Math.max(1600, Math.min(3000, (10 * longest) / typical)) / longest);
  const { v, w, h } = field(m, rect, scale, search.dark);
  const d = typical * scale;
  // a dark particle takes away a share of the light that falls on it, so that it looks fainter where the picture is darker
  const [dim, light] = percentiles(m.data, [0.1, 90], { width: m.width, rect });
  const even = search.dark && dim > 0.05 * light ? (base: number) => light / Math.max(-base, 0.05 * light) : () => 1;
  const { smooth, base, at, least: plain, noise } = marked(v, w, h, d, search.eager, even);
  const mask = Uint8Array.from(smooth, (x) => (x > at ? 1 : 0));
  fillHoles(mask, w, h, 0.5 * d * d);
  const first = search.split ? cutWaists(mask, w, h, 0.84) : groups(mask, w, h);
  // now that the particles are known, the background is read again well away from them, where their blurred rims don't reach
  const rest = between(smooth, halfWay(smooth, first.of, first.count, w, h, d).of, w, h, d);
  for (let i = 0; i < smooth.length; i++) smooth[i] -= rest[i];
  const { of, height } = halfWay(smooth, first.of, first.count, w, h, d);
  const drawn = trace(of, first.count, w, h).map((s, i) => s && calmed(s, noise / height[i + 1]));
  // what barely rises above the noise is noise, and what is far fainter than the others is something else
  const usual = quantile(drawn.flatMap((s, i) => (s && s.particle.size > 0.5 * d ? [height[i + 1]] : [])), 0.5);
  const enough = Math.max(plain, (0.3 - 0.15 * search.eager) * usual);
  const real = drawn.map((s, i) => (s && height[i + 1] >= enough ? s : null));
  // the mean edge comes from whole particles without hollows
  const good = real.flatMap((s, i) => (s && !s.cut && s.particle.full > 0.9 && s.particle.size > 0.5 * d ? [{ particle: s.particle, g: i + 1, height: height[i + 1] }] : []));
  const slim = median(Float32Array.from(good, (s) => s.particle.short / s.particle.long));
  const near = median(Float32Array.from(good, (s) => s.particle.round));
  const grain = median(Float32Array.from(good, (s) => noise / s.height));
  // even the evened outlines lean towards the noise, which makes the edge look further out: circles can't
  const read = near > 0.9 && grain > 0.06 ? good.map((s) => ({ ...s, particle: { ...s.particle, outline: circle(s.particle) } })) : good;
  const flat = v.map((x, i) => (x - base[i]) * even(base[i]) - rest[i]);
  const edge = trueEdge(meanProfile(flat, of, read, w, h), slim < 0.65, typical / 2, 0.006 + 0.08 * grain, search.shape);
  // even when the shape is known, noise moves the edge; so much was seen in simulated pictures
  edge.doubt = Math.hypot(edge.doubt, (2.5 * grain) / d);
  const least = Math.max(search.least ?? 0.35 * typical, 4 / scale);
  const most = search.most ?? Infinity;
  const finding: Finding = { particles: [], left: [], typical, edge, grain };
  const [odd, cut]: Particle[][] = [[], []];
  const all: number[] = [];
  for (const [i, s] of drawn.entries()) {
    if (!s) continue;
    if (!real[i]) {
      // fainter than the others, but above the noise
      const p = inPicture(s.particle, rect, scale);
      if (!s.cut && height[i + 1] >= plain && p.size >= least && p.size <= most) finding.left.push(leftAs("faint")(p));
      continue;
    }
    if (s.particle.full > FULL) all.push(s.particle.size / scale);
    const by = (edge.ratio - 1) * inner(s.particle);
    const wider = measure(widen(s.points, by, (x, y) => {
      const g = x >= 0 && y >= 0 && x < w && y < h ? of[Math.floor(y) * w + Math.floor(x)] : 0;
      return !g || g === i + 1;
    }));
    if (!wider) continue;
    const p = inPicture(wider, rect, scale);
    // the outline of a tight heap goes in between its particles (0.992 at most in simulated ones), and a single large one is round. What is neither may be either
    const solid = p.full > 0.995 && p.round > 0.97;
    if (p.size < least || p.size > most) finding.left.push(leftAs(p.size < least ? "small" : "large")(p));
    else if (s.cut) {
      finding.left.push(leftAs("cut")(p));
      cut.push(p);
    } else if (search.noClumps && (p.full < FULL || (!search.most && p.size > 2.5 * typical && !solid))) {
      finding.left.push(leftAs(p.full > 0.995 ? "large" : "clump")(p));
      odd.push(p);
    }
    else finding.particles.push(p);
  }
  for (const q of below(smooth, of, w, h, d, plain)) {
    const p = { x: rect.x + q.x / scale, y: rect.y + q.y / scale, size: q.size / scale };
    if (p.size >= least && p.size <= most) finding.left.push(leftAs("faint")(p));
  }
  return { finding, all, odd, cut };
}

/**
 * Round spots that rise above the noise, but not to the level that parts particles from background. One level for a whole
 * picture is set by the many or the tall, and misses what is much thinner or lower.
 */
function below(v: Float32Array, of: Int32Array, w: number, h: number, d: number, noise: number): { x: number; y: number; size: number }[] {
  // around a particle its own blurred rim shows
  const taken = grow(of, w, Math.max(2, Math.round(d / 5)));
  const group = groups(Uint8Array.from(v, (t, i) => (!taken[i] && t > 0.6 * noise ? 1 : 0)), w, h);
  const top = new Int32Array(group.count + 1).fill(-1);
  for (let i = 0; i < v.length; i++) {
    const g = group.of[i];
    if (g && (top[g] < 0 || v[i] > v[top[g]])) top[g] = i;
  }
  // half of the height of each, or the lowest level looked at, says how large it is
  const sums = Array.from(top, () => [0, 0, 0, 0, 0, 0]);
  const cut = new Uint8Array(top.length);
  for (let i = 0; i < v.length; i++) {
    const g = group.of[i];
    if (!g || v[i] < 0.5 * v[top[g]]) continue;
    const [x, y] = [(i % w) + 0.5, Math.floor(i / w) + 0.5];
    if (x < 1 || y < 1 || x > w - 1 || y > h - 1) cut[g] = 1;
    [1, x, y, x * x, x * y, y * y].forEach((t, k) => (sums[g][k] += t));
  }
  const besides = (i: number) => [i - 1, i + 1, i - w, i + w].some((j) => taken[j]);
  return sums.flatMap(([n, sx, sy, sxx, sxy, syy], g) => {
    if (!g || n < 6 || cut[g] || v[top[g]] < noise || besides(top[g])) return [];
    const [x, y] = [sx / n, sy / n];
    const [a, b, c] = [sxx / n - x * x + 1 / 12, sxy / n - x * y, syy / n - y * y + 1 / 12];
    // the area of the ellipse that spreads as much: more than there is for what is ragged or bent
    const [spread, both] = [Math.sqrt(Math.max(0, a * c - b * b)), Math.hypot(a - c, 2 * b)];
    const slim = Math.sqrt(Math.max(0, (a + c - both) / (a + c + both)));
    return n / (4 * Math.PI * spread) > 0.88 && slim > 0.45 ? [{ x, y, size: Math.sqrt((4 * n) / Math.PI) }] : [];
  });
}

/** Find roundish particles one by one: of all closed lines around dark spots, those with the strongest edges. */
function oneByOne(m: Pick<Micrograph, "data" | "width" | "height">, rect: Rect, search: Search, start: number): Finding | null {
  let typical = start;
  let found = pick(m, rect, search, typical);
  for (let round = 0; round < 2; round++) {
    const next = halfway(found.particles.map((p) => p.size), 2);
    if (!next || Math.abs(Math.log(next / typical)) < 0.2) break;
    // what is far smaller than the blobs that stood out is grain
    if (next < 0.5 * start) return null;
    typical = next;
    found = pick(m, rect, search, typical);
  }
  const least = search.least ?? 0;
  const most = search.most ?? Infinity;
  const particles = found.particles.filter((p) => p.size >= least && p.size <= most);
  const others = found.particles.filter((p) => p.size < least || p.size > most).map((p) => leftAs(p.size < least ? "small" : "large")(p));
  return { ...found, particles, left: [...found.left, ...others] };
}

/** A line around a particle as it is, without evening it out any more. */
function drawnBy(q: Ring, by = 1): Particle {
  const { byHand: _, ...p } = measure(pointsOf(q, by), true)!;
  return p;
}

interface Candidate {
  q: Ring;
  p: Particle;
  score: number;
}

/** The clearest rings that don't overlap, the best first. */
function clearest(found: Ring[], d: number): Candidate[] {
  const all = found
    .filter((q) => q.d > 0.35 * d && q.d < 2.6 * d)
    .map((q): Candidate => {
      const p = drawnBy(q);
      // around half a particle or two of them, the line has a hollow
      const hollow = Math.max(0, 0.985 - p.full);
      const odd = Math.max(0, Math.abs(Math.log(q.d / (INSIDE * d))) - 0.35);
      return { q, p, score: q.edge * q.d * q.whole * Math.exp(-12 * hollow - odd ** 2) };
    })
    .sort((a, b) => b.score - a.score);
  const kept: Candidate[] = [];
  // rings that overlap are at most the largest width apart
  const near = new Places<Candidate>(2.6 * d);
  for (const c of all) if (!near.near(c.q.x, c.q.y).some((k) => lap(c.q, k.q) > 0.2)) {
    kept.push(c);
    near.add(c.q.x, c.q.y, c);
  }
  return kept;
}

/** The line runs a little inside the edge. */
const INSIDE = 0.93;

/** Without an edge on one side, with a hollow, or inside something as dark, it can't be measured. */
const clean = ({ q, p }: Candidate): boolean => q.gap <= 0.2 && q.whole >= 0.75 && p.full >= 0.95 && p.short / p.long >= 0.5 && q.outside <= 0.5;

/**
 * How clear a ring has to be so that it isn't grain, which makes as many light rings as dark ones: the lowest score from
 * which on there are at most a share of light ones for each dark one. Between crowded particles there are light rings too.
 */
function clearOfGrain(dark: number[], light: number[], share: number): number {
  const [a, b] = [dark, light].map((l) => Float64Array.from(l).sort().reverse());
  let least = Infinity;
  for (let i = 0, j = 0; i < a.length; i++) {
    while (j < b.length && b[j] >= a[i]) j++;
    if (j <= share * (i + 1)) least = a[i];
  }
  return least;
}

function pick(m: Pick<Micrograph, "data" | "width" | "height">, rect: Rect, search: Search, typical: number): Finding {
  const longest = Math.max(rect.width, rect.height);
  const { v, w, h } = field(m, rect, Math.min(1, 26 / typical, 1800 / longest), search.dark);
  const scale = w / rect.width;
  const d = typical * scale;
  const around = rings(v, w, h, d);
  const kept = clearest(around.dark, d);
  const usual = quantile(kept.flatMap((c) => (c.q.whole > 0.9 && c.q.d > 0.6 * d ? [c.score] : [])), 0.75);
  const enough = (0.35 - 0.15 * search.eager) * usual;
  // small ones are thinner, so less is asked of them
  const share = (c: Candidate) => c.score / Math.min(1, c.q.d / (INSIDE * d));
  const whole = ({ q }: Candidate) => q.x - q.d / 2 >= 1 && q.y - q.d / 2 >= 1 && q.x + q.d / 2 <= w - 1 && q.y + q.d / 2 <= h - 1;
  const real = kept.filter((c) => share(c) >= enough);
  const light = clearest(around.light, d).filter((c) => share(c) >= enough && whole(c) && clean(c));
  const good: Candidate[] = [];
  const odd: Candidate[] = [];
  // the smaller, the more easily grain passes for one
  for (const [from, to, most] of [[0, 0.5, 0.25], [0.5, 0.7, 0.25], [0.7, Infinity, 0.5]]) {
    const sized = (c: Candidate) => whole(c) && c.q.d >= from * INSIDE * d && c.q.d < to * INSIDE * d;
    const here = real.filter(sized);
    const least = clearOfGrain(here.filter(clean).map(share), light.filter(sized).map(share), most * 2 ** search.eager);
    for (const c of here) if (share(c) >= least) {
      if (clean(c)) good.push(c);
      else odd.push(c);
    }
  }
  const edge = trueEdge(ringProfile(v, w, h, good.map((c) => c.q), kept.map((c) => c.q)), false, d / 2, 0.012, search.shape);
  const particles = good.map((c) => inPicture(drawnBy(c.q, edge.ratio), rect, scale));
  const placed = (c: Candidate) => inPicture(c.p, rect, scale);
  const left = [...real.filter((c) => !whole(c)).map((c) => leftAs("cut")(placed(c))), ...odd.map((c) => leftAs("clump")(placed(c)))];
  return { particles, left, typical, edge, grain: 0, singly: true };
}

/** The mean of the clearest particles from the inside to the outside, as far as no other one is near. */
function ringProfile(v: Float32Array, w: number, h: number, good: Ring[], all: Ring[]): Profile {
  const N = 34;
  const FAR = 1.7;
  const [sum, n] = [new Float64Array(N), new Float64Array(N)];
  const read = (x: number, y: number): number => {
    const [i, j] = [Math.floor(x - 0.5), Math.floor(y - 0.5)];
    const [a, b, o] = [x - 0.5 - i, y - 0.5 - j, j * w + i];
    return (v[o] * (1 - a) + v[o + 1] * a) * (1 - b) + (v[o + w] * (1 - a) + v[o + w + 1] * a) * b;
  };
  const clear = good.filter((q) => q.whole > 0.95 && q.gap < 0.05).slice(0, 600);
  for (const q of clear) {
    const near = all.filter((k) => k !== q && Math.hypot(k.x - q.x, k.y - q.y) < 1.4 * q.d + k.d);
    // the line itself follows the noise, which makes the edge look sharper than it is: only its slow waves are used here
    const at = pointsOf({ ...q, r: calmer(q.r, 2) });
    const lines: number[][] = [];
    for (let a = 0; a < at.length; a += 2) {
      const line: number[] = [];
      for (let k = 0; k < N; k++) {
        const u = ((k + 0.5) / N) * FAR;
        const [x, y] = [q.x + u * (at[a] - q.x), q.y + u * (at[a + 1] - q.y)];
        if (x < 1 || y < 1 || x > w - 1 || y > h - 1 || (u > 1 && near.some((z) => Math.hypot(z.x - x, z.y - y) < 0.62 * z.d))) break;
        line.push(read(x, y));
      }
      if (line.length > 0.75 * N) lines.push(line);
    }
    if (lines.length < at.length / 6) continue;
    // each on its own scale, so that dark ones don't count for more
    const mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length;
    const low = mean(lines.flatMap((l) => l.slice(-3)));
    const height = mean(lines.flatMap((l) => l.slice(0, 6))) - low;
    if (height > 0) for (const l of lines) l.forEach((t, k) => {
      sum[k] += (t - low) / height;
      n[k]++;
    });
  }
  const out: Profile = { at: [], value: [], weight: [] };
  const most = Math.max(...n);
  for (let k = 0; k < N; k++) if (n[k] > 0.05 * most) {
    out.at.push(((k + 0.5) / N) * FAR);
    out.value.push(sum[k] / n[k]);
    out.weight.push(Math.sqrt(n[k] / most));
  }
  return out;
}

/** What is left of the background: the mean around each place of everything that lies well away from the particles. */
function between(v: Float32Array, of: Int32Array, w: number, h: number, d: number): Float32Array {
  const near = grow(of, w, Math.max(2, Math.round(0.22 * d)));
  const free = Float32Array.from(near, (g) => (g ? 0 : 1));
  const [a, b] = [blur(v.map((x, i) => x * free[i]), w, h, d), blur(free, w, h, d)];
  return a.map((x, i) => x / (b[i] + 0.01));
}

/**
 * Even out an outline. In a noisy picture it follows the noise, which makes it longer and larger and the edge look sharper
 * than it is, so there the mean over a longer stretch is taken: from an eighth of the width to more than half.
 */
function calmed(s: { particle: Particle; points: number[]; cut: boolean }, noise: number): typeof s {
  const points = mended(s.points);
  const n = points.length / 2;
  const reach = Math.max(1, Math.round((0.12 + 0.45 * Math.min(1, noise / 0.15)) * s.particle.short));
  const soft: number[] = [];
  for (let i = 0; i < n; i++) {
    let [x, y, all] = [0, 0, 0];
    for (let j = -reach; j <= reach; j++) {
      const share = reach + 1 - Math.abs(j);
      const k = 2 * ((((i + j) % n) + n) % n);
      x += share * points[k];
      y += share * points[k + 1];
      all += share;
    }
    soft.push(x / all, y / all);
  }
  // that draws in every corner, so the area that this takes away is put back
  const [area, x, y] = areaOf(soft);
  const k = area > 0 ? Math.sqrt(areaOf(points)[0] / area) : 1;
  for (let i = 0; i < soft.length; i += 2) {
    soft[i] = x + (soft[i] - x) * k;
    soft[i + 1] = y + (soft[i + 1] - y) * k;
  }
  const particle = measure(soft);
  return particle ? { ...s, particle, points: soft } : s;
}

const circle = (p: Particle): number[] => Array.from({ length: 48 }, (_, i) => (i * Math.PI) / 24).flatMap((a) => [p.x + (p.size / 2) * Math.cos(a), p.y + (p.size / 2) * Math.sin(a)]);

/** Give each particle its own level: half of its height above the background. */
function halfWay(v: Float32Array, of: Int32Array, count: number, w: number, h: number, d: number): { of: Int32Array; height: Float32Array } {
  const room = grow(of, w, Math.max(2, Math.round(d / 6)));
  const inside: number[][] = Array.from({ length: count + 1 }, () => []);
  for (let i = 0; i < of.length; i++) if (of[i]) inside[of[i]].push(v[i]);
  const height = Float32Array.from(inside, (s) => (s.length ? Float32Array.from(s).sort()[Math.floor(0.7 * (s.length - 1))] : 0));
  const next = Int32Array.from(room, (g, i) => (g && v[i] > 0.5 * height[g] ? g : 0));
  return { of: largestPieces(next, count, w, h), height };
}

/** Brightness against the way from the middle of a particle (0) to its edge as first drawn (1) and past it. */
export interface Profile {
  at: number[];
  value: number[];
  weight: number[];
}

/**
 * The mean of all particles from the inside to the outside, along lines across their outlines, from the picture before it
 * was smoothed. A single edge is noisy; the mean of hundreds is not.
 */
function meanProfile(v: Float32Array, of: Int32Array, drawn: { particle: Particle; g: number; height: number }[], w: number, h: number): Profile {
  const N = 36;
  const [sum, n] = [new Float64Array(N), new Float64Array(N)];
  for (const { particle, g, height } of drawn) {
    const [o, r] = [particle.outline, inner(particle)];
    const line = new Float64Array(N);
    for (let i = 0; i < o.length; i += 2) {
      const [a, b] = [(i + o.length - 2) % o.length, (i + 2) % o.length];
      const [tx, ty] = [o[b] - o[a], o[b + 1] - o[a + 1]];
      const l = Math.hypot(tx, ty) || 1;
      const [nx, ny] = [(ty / l) * r, (-tx / l) * r];
      let far = N;
      for (let k = 0; k < N; k++) {
        const out = ((k + 0.5) / N) * 1.8 - 1;
        const [x, y] = [o[i] + nx * out - 0.5, o[i + 1] + ny * out - 0.5];
        const [p, q] = [Math.floor(x), Math.floor(y)];
        if (p < 0 || q < 0 || p >= w - 1 || q >= h - 1) {
          far = Math.min(far, k);
          break;
        }
        const j = q * w + p;
        const other = of[(y - q > 0.5 ? j + w : j) + (x - p > 0.5 ? 1 : 0)];
        if (other && other !== g) {
          // the next particle begins to show a little before its edge
          far = Math.max(0, k - Math.ceil((0.3 / 1.8) * N));
          break;
        }
        const [s, t] = [x - p, y - q];
        line[k] = (v[j] * (1 - s) + v[j + 1] * s) * (1 - t) + (v[j + w] * (1 - s) + v[j + w + 1] * s) * t;
      }
      for (let k = 0; k < far; k++) {
        sum[k] += line[k] / height;
        n[k]++;
      }
    }
  }
  const out: Profile = { at: [], value: [], weight: [] };
  const most = Math.max(...n);
  for (let k = 0; k < N; k++) if (n[k] > 0.05 * most) {
    out.at.push(((k + 0.5) / N) * 1.8);
    out.value.push(sum[k] / n[k]);
    out.weight.push(Math.sqrt(n[k] / most));
  }
  return out;
}

const POWERS = [0, 0.125, 0.25, 0.375, 0.5];
const BLURS = [0.02, 0.05, 0.08, 0.11, 0.15, 0.2, 0.26, 0.33];
const shapesOf = new Map<boolean, Float32Array[][]>();

/** Blurred profiles of particles from flat (power 0) to round (power ½), for r from 0 to 2.5 times the radius. */
function blurred(long: boolean): Float32Array[][] {
  const known = shapesOf.get(long);
  if (known) return known;
  const table = POWERS.map((p) => BLURS.map((sigma) => {
    const steps = Array.from({ length: 25 }, (_, i) => (i - 12) / 4);
    return Float32Array.from({ length: 126 }, (_, k) => {
      let [sum, all] = [0, 0];
      for (const a of steps) for (const b of long ? [0] : steps) {
        const g = Math.exp(-(a * a + b * b) / 2);
        const t = 1 - (k / 50 + a * sigma) ** 2 - (b * sigma) ** 2;
        sum += t > 0 ? g * t ** p : 0;
        all += g;
      }
      return sum / all;
    });
  }));
  shapesOf.set(long, table);
  return table;
}

/**
 * Where the true edge is, as a multiple of the one first drawn. A ball gets thinner towards its rim, so that at half height
 * it looks 13% too small, and more once the picture is blurred; a flat particle does not. Which of the two it is, and how
 * blurred, is read off the whole profile, unless somebody knows the shape. In a small or noisy picture the two can look the
 * same: `doubt` is how much the answers that fit differ. `radius` is in pixels, and `unsure` the error to expect in the
 * profile.
 */
export function trueEdge(p: Profile, long = false, radius = 12, unsure = 0.006, shape?: Search["shape"]): { ratio: number; power: number; blur: number; off: number; doubt: number } {
  const best = { ratio: 1, power: 0, blur: 0, off: Infinity, doubt: 0 };
  const table = blurred(long);
  const fits: { ratio: number; off: number; blur: number }[] = [];
  const tryOne = (i: number, j: number, ratio: number) => {
    const f = table[i][j];
    // the best height and background for this shape follow directly
    let [n, sx, sy, xx, xy, yy] = [0, 0, 0, 0, 0, 0];
    for (let k = 0; k < p.at.length; k++) {
      const at = (p.at[k] / ratio) * 50;
      const q = Math.min(Math.floor(at), 124);
      const x = f[q] + (f[q + 1] - f[q]) * Math.min(at - q, 1);
      const [y, w] = [p.value[k], p.weight[k]];
      n += w;
      sx += w * x;
      sy += w * y;
      xx += w * x * x;
      xy += w * x * y;
      yy += w * y * y;
    }
    const [cx, cxy, cy] = [xx - (sx * sx) / n, xy - (sx * sy) / n, yy - (sy * sy) / n];
    if (!(cx > 0) || cxy <= 0) return;
    const off = Math.sqrt(Math.max(0, cy - (cxy * cxy) / cx) / cy);
    const fit = fits[i * BLURS.length + j];
    if (!fit || off < fit.off) fits[i * BLURS.length + j] = { ratio, off, blur: BLURS[j] };
    if (off < best.off) Object.assign(best, { ratio, power: POWERS[i], blur: BLURS[j], off });
  };
  if (p.at.length < 12) return best;
  const [from, to] = shape === "round" ? [3, 4] : shape === "flat" ? [0, 1] : [0, 4];
  for (let i = from; i <= to; i++) for (let j = 0; j < BLURS.length; j++) for (let r = 0.86; r <= 1.4; r += 0.01) tryOne(i, j, r);
  // a flat particle with a soft edge and a round one with a sharper edge can look the same, so all that fit have a say
  let [all, sum, squares] = [0, 0, 0];
  for (const f of fits) {
    if (!f) continue;
    const share = Math.exp((best.off ** 2 - f.off ** 2) / (2 * unsure ** 2)) * Math.exp(-((Math.log(f.blur * radius) / 0.8) ** 2) / 2);
    all += share;
    sum += share * f.ratio;
    squares += share * f.ratio ** 2;
  }
  if (all > 0) {
    best.ratio = sum / all;
    best.doubt = Math.sqrt(Math.max(0, squares / all - best.ratio ** 2));
  }
  return best;
}

/**
 * In a closely packed layer the background never shows between the particles. The edge then ends near the furthest place
 * that is tried, on a profile that no shape fits well, and sizes came out up to 10% too small in simulated pictures.
 */
export const runTogether = (edge: { ratio: number; off: number }): boolean => edge.ratio > 1.36 && edge.off > 0.025 && edge.off < Infinity;

/** Move an outline outwards by `by`, except where another particle is in the way. */
function widen(points: number[], by: number, free: (x: number, y: number) => boolean): number[] {
  const n = points.length / 2;
  const at = (i: number) => 2 * (((i % n) + n) % n);
  const reach = Math.min(4, Math.max(2, Math.floor(n / 12)));
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const [a, b] = [at(i - reach), at(i + reach)];
    const [tx, ty] = [points[b] - points[a], points[b + 1] - points[a + 1]];
    const l = Math.hypot(tx, ty) || 1;
    const [nx, ny] = [ty / l, -tx / l];
    const [x, y] = [points[2 * i], points[2 * i + 1]];
    const go = free(x + nx * 1.5, y + ny * 1.5) ? by : 0;
    out.push(x + nx * go, y + ny * go);
  }
  return out;
}

function largestPieces(of: Int32Array, count: number, w: number, h: number): Int32Array {
  const piece = new Int32Array(w * h);
  const stack = new Int32Array(w * h);
  const best = new Int32Array(count + 1);
  const size = new Int32Array(count + 1);
  let made = 0;
  for (let s = 0; s < of.length; s++) {
    if (!of[s] || piece[s]) continue;
    made++;
    let [n, area] = [0, 0];
    stack[n++] = s;
    piece[s] = made;
    while (n) {
      const i = stack[--n];
      area++;
      const x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < of.length && of[j] === of[s] && !piece[j]) {
        piece[j] = made;
        stack[n++] = j;
      }
    }
    if (area > size[of[s]]) [size[of[s]], best[of[s]]] = [area, made];
  }
  return of.map((g, i) => (g && piece[i] === best[g] ? g : 0));
}

/** From the middle to the edge: half the width of a rod, and the mean over all directions for what is rather round. */
const inner = (p: Particle): number => (p.short / p.long > 0.75 ? p.size : p.short) / 2;

const inPicture = (p: Particle, rect: Rect, scale: number): Particle => ({
  ...p,
  x: rect.x + p.x / scale,
  y: rect.y + p.y / scale,
  area: p.area / scale ** 2,
  size: p.size / scale,
  long: p.long / scale,
  short: p.short / scale,
  outline: p.outline.map((v, i) => Math.round((v / scale + (i % 2 ? rect.y : rect.x)) * 10) / 10),
});

/** Measure numbered regions. Holes in them count as part of them. */
function trace(of: Int32Array, count: number, w: number, h: number): ({ particle: Particle; points: number[]; cut: boolean } | null)[] {
  const start = new Int32Array(count + 1).fill(-1);
  const cut = new Uint8Array(count + 1);
  for (let i = 0; i < of.length; i++) {
    const g = of[i];
    if (!g) continue;
    if (start[g] < 0) start[g] = i;
    const x = i % w;
    if (x === 0 || x === w - 1 || i < w || i >= w * (h - 1)) cut[g] = 1;
  }
  return Array.from({ length: count }, (_, k) => {
    const g = k + 1;
    if (start[g] < 0) return null;
    const points = around(of, g, start[g], w, h);
    const particle = measure(points);
    return particle && { particle, points, cut: cut[g] === 1 };
  });
}

/** Walk around a region along the borders of its pixels, with the region on the right. */
function around(of: Int32Array, g: number, start: number, w: number, h: number): number[] {
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && of[y * w + x] === g;
  const [sx, sy] = [start % w, Math.floor(start / w)];
  let [x, y, dx, dy] = [sx, sy, 1, 0];
  const out: number[] = [];
  do {
    // the middle of each pixel border
    out.push(x + dx / 2, y + dy / 2);
    x += dx;
    y += dy;
    // the pixels ahead on the left and on the right
    const [lx, ly] = [x + (dx + dy - 1) / 2, y + (dy - dx - 1) / 2];
    const [rx, ry] = [x + (dx - dy - 1) / 2, y + (dy + dx - 1) / 2];
    if (!inside(rx, ry)) [dx, dy] = [-dy, dx];
    else if (inside(lx, ly)) [dx, dy] = [dy, -dx];
  } while ((x !== sx || y !== sy || dx !== 1 || dy !== 0) && out.length < 8 * of.length);
  return out;
}

/** Size and shape from the points around a particle. */
export function measure(points: number[], byHand?: boolean): Particle | null {
  const n = points.length / 2;
  if (n < 6) return null;
  const at = (i: number) => ((i % n) + n) % n;
  // the steps of the pixels are smoothed out, and the little that this shrinks the shape is put back
  const reach = Math.min(Math.max(1, Math.round(n / 24)), 4);
  const soft: number[] = [];
  if (byHand) soft.push(...points);
  else for (let i = 0; i < n; i++) {
    let [x, y, s] = [0, 0, 0];
    for (let j = -reach; j <= reach; j++) {
      const share = reach + 1 - Math.abs(j);
      x += share * points[2 * at(i + j)];
      y += share * points[2 * at(i + j) + 1];
      s += share;
    }
    soft.push(x / s, y / s);
  }
  const [area, cx, cy] = areaOf(points);
  if (!(area > 0)) return null;
  const [softArea, sx, sy] = areaOf(soft);
  const k = softArea > 0 ? Math.sqrt(area / softArea) : 1;
  for (let i = 0; i < soft.length; i += 2) {
    soft[i] = cx + (soft[i] - sx) * k;
    soft[i + 1] = cy + (soft[i + 1] - sy) * k;
  }
  let length = 0;
  for (let i = 0; i < n; i++) length += Math.hypot(soft[2 * at(i + 1)] - soft[2 * i], soft[2 * at(i + 1) + 1] - soft[2 * i + 1]);
  const hull = band(soft);
  const widths = Array.from({ length: 60 }, (_, a) => {
    const [c, s] = [Math.cos((a * Math.PI) / 60), Math.sin((a * Math.PI) / 60)];
    let [lo, hi] = [Infinity, -Infinity];
    for (let i = 0; i < hull.length; i += 2) {
      const t = hull[i] * c + hull[i + 1] * s;
      if (t < lo) lo = t;
      if (t > hi) hi = t;
    }
    return hi - lo;
  });
  // fewer points are enough to draw it
  const every = Math.max(1, Math.floor(n / 48));
  const outline: number[] = [];
  for (let i = 0; i < n; i += every) outline.push(soft[2 * i], soft[2 * i + 1]);
  return {
    x: cx,
    y: cy,
    area,
    size: 2 * Math.sqrt(area / Math.PI),
    long: Math.max(...widths),
    short: Math.min(...widths),
    round: Math.min(1, (4 * Math.PI * area) / (length * length)),
    full: Math.min(1, area / areaOf(hull)[0]),
    outline,
    ...(byHand && { byHand }),
  };
}

function areaOf(p: number[]): [area: number, x: number, y: number] {
  let [a, x, y] = [0, 0, 0];
  const [ox, oy] = [p[0], p[1]];
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length;
    const [x1, y1, x2, y2] = [p[i] - ox, p[i + 1] - oy, p[j] - ox, p[j + 1] - oy];
    const c = x1 * y2 - x2 * y1;
    a += c;
    x += c * (x1 + x2);
    y += c * (y1 + y2);
  }
  return a ? [Math.abs(a) / 2, ox + x / (3 * a), oy + y / (3 * a)] : [0, ox, oy];
}

/**
 * Close a bite. Where a crystal scatters less at one edge, light seems to eat into it, although nobody would draw it that
 * way. Two particles that touch have hollows on both sides, and those stay unless they are narrow.
 */
function mended(points: number[]): number[] {
  const n = points.length / 2;
  const size = 2 * Math.sqrt(areaOf(points)[0] / Math.PI);
  const index = new Map<string, number>();
  for (let i = 0; i < n; i++) index.set(`${points[2 * i]} ${points[2 * i + 1]}`, i);
  const hull = band(points);
  const corners = Array.from({ length: hull.length / 2 }, (_, i) => index.get(`${hull[2 * i]} ${hull[2 * i + 1]}`)!).sort((a, b) => a - b);
  const bites: { from: number; to: number; opening: number; depth: number }[] = [];
  corners.forEach((from, c) => {
    const to = c + 1 < corners.length ? corners[c + 1] : corners[0] + n;
    const [x, y] = [points[2 * from], points[2 * from + 1]];
    const [dx, dy] = [points[2 * (to % n)] - x, points[2 * (to % n) + 1] - y];
    const opening = Math.hypot(dx, dy) || 1;
    let depth = 0;
    for (let i = from + 1; i < to; i++) depth = Math.max(depth, Math.abs((points[2 * (i % n)] - x) * dy - (points[2 * (i % n) + 1] - y) * dx) / opening);
    if (depth > 0.09 * size) bites.push({ from, to, opening, depth });
  });
  const narrow = bites.filter((b) => b.opening < (bites.length > 1 ? 0.35 : 0.75) * size);
  if (!narrow.length) return points;
  // the edge goes on over the opening as that of a circle with the area of the whole
  const r = Math.sqrt(areaOf(hull)[0] / Math.PI);
  const [cx, cy] = areaOf(hull).slice(1);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const b = narrow.find((q) => (i > q.from && i < q.to) || i + n < q.to);
    if (!b) out.push(points[2 * i], points[2 * i + 1]);
    else {
      const t = ((i > b.from ? i : i + n) - b.from) / (b.to - b.from);
      const [p, q] = [b.from, b.to % n];
      const [x, y] = [points[2 * p] + t * (points[2 * q] - points[2 * p]), points[2 * p + 1] + t * (points[2 * q + 1] - points[2 * p + 1])];
      const half = Math.min(b.opening / 2, r);
      const rise = Math.sqrt(r * r - ((2 * t - 1) * half) ** 2) - Math.sqrt(r * r - half * half);
      let [nx, ny] = [(points[2 * q + 1] - points[2 * p + 1]) / b.opening, (points[2 * p] - points[2 * q]) / b.opening];
      if (nx * (x - cx) + ny * (y - cy) < 0) [nx, ny] = [-nx, -ny];
      out.push(x + rise * nx, y + rise * ny);
    }
  }
  return out;
}

/** The points that a rubber band around the shape would touch. */
function band(p: number[]): number[] {
  const points: [number, number][] = [];
  for (let i = 0; i < p.length; i += 2) points.push([p[i], p[i + 1]]);
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: [number, number][]) => {
    const out: [number, number][] = [];
    for (const q of list) {
      while (out.length > 1 && (out.at(-1)![0] - out.at(-2)![0]) * (q[1] - out.at(-2)![1]) - (out.at(-1)![1] - out.at(-2)![1]) * (q[0] - out.at(-2)![0]) <= 0) out.pop();
      out.push(q);
    }
    return out.slice(0, -1);
  };
  return [...half(points), ...half(points.reverse())].flat();
}

/**
 * The particle around a point that somebody clicked on: of all closed lines around the point, the one along which the
 * brightness changes most from inside to outside. `about` is the diameter to expect.
 */
export function particleAt(m: Pick<Micrograph, "data" | "width" | "height">, x: number, y: number, about: number, dark: boolean, shape?: Search["shape"]): Particle | null {
  const reach = Math.max(about * 1.15, 6);
  const rect: Rect = { x: x - reach, y: y - reach, width: 2 * reach, height: 2 * reach };
  const N = Math.min(161, Math.max(41, Math.round(2 * reach)));
  const scale = N / (2 * reach);
  const values = blur(resampled(m, rect, N, N), N, N, Math.max(0.8, (about * scale) / 11));
  const [A, R] = [72, Math.floor(N / 2) - 1];
  const read = (r: number, a: number, from = values) => {
    const [px, py] = [N / 2 - 0.5 + r * Math.cos(a), N / 2 - 0.5 + r * Math.sin(a)];
    const [i, j] = [Math.min(Math.max(Math.floor(px), 0), N - 2), Math.min(Math.max(Math.floor(py), 0), N - 2)];
    const [s, t] = [px - i, py - j];
    return (from[j * N + i] * (1 - s) + from[j * N + i + 1] * s) * (1 - t) + (from[(j + 1) * N + i] * (1 - s) + from[(j + 1) * N + i + 1] * s) * t;
  };
  const gain = new Float64Array(A * R);
  let most = 0;
  for (let a = 0; a < A; a++) {
    const line = Float64Array.from({ length: R + 1 }, (_, r) => (dark ? 1 : -1) * read(r, (2 * Math.PI * a) / A));
    // stepping into the next particle on the way out speaks against a line further out
    let lost = 0;
    for (let r = 1; r < R; r++) {
      const g = line[r + 1] - line[r - 1];
      if (g < 0 && r > 0.25 * about * scale) lost -= g;
      gain[a * R + r] = g - 0.5 * lost;
      most = Math.max(most, g);
    }
  }
  if (!(most > 0)) return null;
  const from = Math.max(2, Math.floor(0.12 * about * scale));
  let best: { score: number; path: number[] } | null = null;
  // a closed line ends where it began, so the start is tried in several places
  const starts = Array.from({ length: R - from }, (_, k) => from + k)
    .sort((p, q) => gain[q] - gain[p])
    .slice(0, 14);
  for (const s0 of starts) {
    const score = new Float64Array(A * R).fill(-Infinity);
    const back = new Int8Array(A * R);
    score[s0] = gain[s0];
    for (let a = 1; a < A; a++) for (let r = from; r < R; r++) {
      let [top, step] = [-Infinity, 0];
      for (let j = -1; j <= 1; j++) {
        const q = r + j;
        if (q < from || q >= R) continue;
        const v = score[(a - 1) * R + q] - (j ? 0.12 * most : 0);
        if (v > top) [top, step] = [v, j];
      }
      score[a * R + r] = top + gain[a * R + r];
      back[a * R + r] = step;
    }
    for (let r = Math.max(from, s0 - 1); r <= Math.min(R - 1, s0 + 1); r++) {
      const total = score[(A - 1) * R + r];
      if (total <= (best?.score ?? 0)) continue;
      const path = [r];
      for (let a = A - 1; a > 0; a--) path.unshift(path[0] + back[a * R + path[0]]);
      best = { score: total, path };
    }
  }
  if (!best) return null;
  const line = best.path.map((r, a) => {
    // the steepest place lies between two steps
    const [p, q, s] = [gain[a * R + r - 1], gain[a * R + r], gain[a * R + r + 1]];
    const bend = p - 2 * q + s;
    return r + (bend < 0 && r > from && r < R - 1 ? Math.min(Math.max((p - s) / (2 * bend), -0.5), 0.5) : 0);
  });
  const first = line.map((_, a) => (line[(a + A - 1) % A] + 2 * line[a] + line[(a + 1) % A]) / 4);
  const raw = resampled(m, rect, N, N);
  const profile: Profile = { at: [], value: [], weight: [] };
  for (let u = 0.03; u < 1.7; u += 0.06) {
    // the middle value of all directions, as some of them run into a neighbour
    const seen = first.flatMap((r, a) => (u * r < R ? [(dark ? -1 : 1) * read(u * r, (2 * Math.PI * a) / A, raw)] : []));
    if (seen.length < A / 2) break;
    profile.at.push(u);
    profile.value.push(median(Float32Array.from(seen)));
    profile.weight.push(1);
  }
  const { ratio, off } = trueEdge(profile, false, about / 2, 0.02, shape);
  const soft = first.map((r) => r * (off < 0.35 ? ratio : 1));
  const outline = soft.flatMap((r, a) => {
    const t = (2 * Math.PI * a) / A;
    return [x + (r * Math.cos(t)) / scale, y + (r * Math.sin(t)) / scale];
  });
  const p = measure(outline, true);
  return p && { ...p, outline: p.outline.map((v) => Math.round(v * 10) / 10) };
}

/** Is the point inside the outline? */
export function holds(p: Particle, x: number, y: number): boolean {
  let inside = false;
  const o = p.outline;
  for (let i = 0, j = o.length - 2; i < o.length; j = i, i += 2) if (o[i + 1] > y !== o[j + 1] > y && x < ((o[j] - o[i]) * (y - o[i + 1])) / (o[j + 1] - o[i + 1]) + o[i]) inside = !inside;
  return inside;
}
