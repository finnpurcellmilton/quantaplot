import type { NmrPeak } from "./nmrpeaks";
import type { Points } from "./process";

/*
 * Broad signals, as those of an acid, an OH or an NH, which can be 1000 Hz wide. They have the area of a proton, but no
 * height, so the search for lines doesn't see them. One broad line on a straight base is fitted to the mean heights in
 * steps of 0.05 ppm, where there are no other lines.
 */

const STEP = 0.05;
/** Lines wider than this, in Hz, can be noise on a broad signal, and don't hide what lies under them. */
export const SHARP = 25;

export interface Broad {
  /** Its middle and its width at half height, in ppm. */
  at: number;
  wide: number;
  /** In height times Hz, as that of other signals. */
  area: number;
}

export interface Steps {
  at: number[];
  mean: number[];
  /** How much of each step can be used: nothing where other signals are. */
  use: number[];
}

/**
 * The mean heights without the feet of the sharp lines. `busy` are the places of signals with sharp lines, and `one` is
 * the area of one proton: where a foot is higher than a tenth of a proton for each ppm, nothing can be said.
 */
export function steps({ x, y }: Points, mhz: number, sharp: NmrPeak[], busy: [number, number][], one: number): Steps {
  const f = mhz || 1;
  const dx = x[1] - x[0];
  const many = Math.max(1, Math.round(STEP / dx));
  const hidden = new Uint8Array(x.length);
  for (const [a, b] of busy) hidden.fill(1, Math.max(0, Math.floor((a - x[0]) / dx)), Math.max(0, Math.ceil((b - x[0]) / dx) + 1));
  const out: Steps = { at: [], mean: [], use: [] };
  // the ends are where the filter of the spectrometer bends the baseline
  const edge = Math.round(0.02 * x.length);
  for (let k = edge; k + many < x.length - edge; k += many) {
    const at = x[k] + ((many - 1) / 2) * dx;
    const foot = sharp.reduce((sum, q) => sum + q.height / (1 + (((at - q.at) * f) / (q.width / 2)) ** 2), 0);
    let [sum, n] = [0, 0];
    for (let i = k; i < k + many; i++) if (!hidden[i]) [sum, n] = [sum + y[i], n + 1];
    out.at.push(at);
    out.mean.push(sum / (n || 1) - foot);
    out.use.push(n >= many / 2 && (foot * f) / one < 0.1 ? n / many : 0);
  }
  return out;
}

/**
 * A broad line falls to a fifth of its height one width away from its middle, and to a tenth after one and a half. A top
 * on the slope of something else doesn't. One side is enough, as there can be other lines on the other one.
 */
export function isBroad({ x, y }: Points, q: NmrPeak, mhz: number): boolean {
  const [wide, dx] = [q.width / (mhz || 1), x[1] - x[0]];
  const mean = (at: number) => {
    const [a, b] = [at - wide / 10, at + wide / 10].map((v) => Math.max(0, Math.round((v - x[0]) / dx)));
    return y.subarray(a, b + 1).reduce((sum, v) => sum + v, 0) / (b + 1 - a);
  };
  return [-1, 1].some((way) => [0.5, 1, 1.5, 2].every((k) => Math.abs(mean(q.at + way * k * wide) / q.height - 1 / (1 + 4 * k * k)) < 0.08));
}

const det = (m: number[][]) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);

/** A line of this place and width on a straight base, by least squares: its height, and how much of the shape it explains. */
function fitted(s: Steps, a: number, b: number, at: number, wide: number): { height: number; explains: number; off: number } | undefined {
  const [M, r] = [[[0, 0, 0], [0, 0, 0], [0, 0, 0]], [0, 0, 0]];
  let [all, n] = [0, 0];
  for (let k = a; k <= b; k++) {
    if (!s.use[k]) continue;
    const u = (v: number) => (v - at) / (wide / 2);
    // the mean of the line over the step
    const row = [(wide / 2 / STEP) * (Math.atan(u(s.at[k] + STEP / 2)) - Math.atan(u(s.at[k] - STEP / 2))), 1, u(s.at[k])];
    for (let i = 0; i < 3; i++) {
      r[i] += s.use[k] * row[i] * s.mean[k];
      for (let j = 0; j < 3; j++) M[i][j] += s.use[k] * row[i] * row[j];
    }
    [all, n] = [all + s.use[k] * s.mean[k] ** 2, n + 1];
  }
  const [D, base] = [det(M), M[1][1] * M[2][2] - M[1][2] ** 2];
  if (n < 6 || !(Math.abs(D) > 1e-9) || !(base > 1e-9)) return undefined;
  const p = [0, 1, 2].map((i) => det(M.map((row, j) => row.map((v, l) => (l === i ? r[j] : v)))) / D);
  const left = Math.max(0, all - p[0] * r[0] - p[1] * r[1] - p[2] * r[2]);
  const bare = all - (r[1] ** 2 * M[2][2] - 2 * r[1] * r[2] * M[1][2] + r[2] ** 2 * M[1][1]) / base;
  return { height: p[0], explains: bare > 0 ? 1 - left / bare : 0, off: Math.sqrt(left / (n - 3)) / Math.abs(p[0]) };
}

/** How far from its middle a line of this width is looked at, in ppm. */
const reach = (wide: number) => Math.max(0.35, 1.7 * wide);

/** The line near this place and width that explains most, unless its middle or one of its sides can't be seen. */
function best(s: Steps, at: number, wide: number, mhz: number): Broad | undefined {
  const index = (ppm: number) => Math.round((ppm - s.at[0]) / STEP);
  const seen = (from: number, to: number, share: number) => {
    let n = 0;
    for (let k = Math.max(0, index(from)); k <= Math.min(s.at.length - 1, index(to)); k++) if (s.use[k]) n++;
    return n >= share * (index(to) - index(from) + 1);
  };
  const look = (c: number, w: number) => {
    // it has to be seen that it falls on both sides: the tail of a tall line whose phase is a little off does that on one only
    const all = seen(c - 0.5 * w, c + 0.5 * w, 0.6) && [-1, 1].every((way) => [[0.5, 1], [0.7, reach(w) / w]].every(([a, b]) => seen(c + way * (way > 0 ? a : b) * w, c + way * (way > 0 ? b : a) * w, 0.5)));
    const f = all ? fitted(s, Math.max(0, index(c - reach(w))), Math.min(s.at.length - 1, index(c + reach(w))), c, w) : undefined;
    return f && f.height > 0 ? { c, w, ...f } : undefined;
  };
  const first = look(at, wide);
  if (!first || first.explains < 0.4) return undefined;
  let now = first;
  for (let by = 0.25; by > 0.01; by /= 2) {
    for (let again = true; again; ) {
      again = false;
      for (const [c, w] of [[now.c - by * now.w, now.w], [now.c + by * now.w, now.w], [now.c, now.w / (1 + by)], [now.c, now.w * (1 + by)]]) {
        const next = w >= 0.08 && w <= 3 ? look(c, w) : undefined;
        if (next && next.explains > now.explains + 1e-6) [now, again] = [next, true];
      }
    }
  }
  // where one side can't be seen any further, a wider line could fit better still
  if (now.explains < 0.9 || now.off > 0.12 || !look(now.c, 1.1 * now.w)) return undefined;
  return { at: now.c, wide: now.w, area: (Math.PI / 2) * now.height * now.w * (mhz || 1) };
}

/** The steps without these broad signals. */
const less = (s: Steps, all: Broad[], mhz: number): Steps => ({ ...s, mean: s.mean.map((v, k) => all.reduce((left, q) => left - q.area / ((Math.PI / 2) * q.wide * (mhz || 1)) / (1 + ((s.at[k] - q.at) / (q.wide / 2)) ** 2), v)) });

/** All broad signals with an area of at least `least`, the largest first. */
export function broadSignals(s: Steps, mhz: number, least: number): Broad[] {
  let all = humps(s, mhz, least);
  // side by side they lift each other
  if (all.length > 1) for (let k = 0; k < 3; k++) all = all.map((q) => best(less(s, all.filter((o) => o !== q), mhz), q.at, q.wide, mhz) ?? q);
  // a baseline that rolls has dips as large as its humps, and signals have none
  const left = less(s, all, mhz);
  const dips = all.length ? humps({ ...left, mean: left.mean.map((v) => -v) }, mhz, least / 3) : [];
  return all.filter((q) => q.area >= Math.max(least, ...dips.map((d) => 3 * d.area)));
}

function humps(s: Steps, mhz: number, least: number): Broad[] {
  const all: Broad[] = [];
  for (let wide = 0.15; wide < 3; wide *= 1.5) {
    for (let at = s.at[0]; at < s.at[s.at.length - 1]; at += wide / 4) {
      if (all.some((q) => Math.abs(q.at - at) < 0.5 * q.wide && Math.abs(Math.log(q.wide / wide)) < 0.5)) continue;
      const q = best(s, at, wide, mhz);
      if (q && q.area >= least) all.push(q);
    }
  }
  const out: Broad[] = [];
  for (const q of all.sort((a, b) => b.area - a.area)) if (!out.some((o) => Math.abs(o.at - q.at) < 0.8 * (o.wide + q.wide))) out.push(q);
  return out;
}

/** How much of the area of a broad signal lies between two places. */
export const partOf = (b: Broad, from: number, to: number): number => ((Math.atan((to - b.at) / (b.wide / 2)) - Math.atan((from - b.at) / (b.wide / 2))) / Math.PI) * b.area;

/** The broad signal between two places, if there is one. */
export function broadIn(s: Steps, mhz: number, from: number, to: number): Broad | undefined {
  const tries = [0.6, 0.4, 0.25].map((share) => best(s, (from + to) / 2, share * (to - from), mhz)).filter((q) => q !== undefined);
  return tries.filter((q) => q.at > from && q.at < to).sort((a, b) => b.area - a.area)[0];
}
