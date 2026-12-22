import { CRYSTALS, SCATTERING, type Entry } from "./crystals";

/* The distances between planes of atoms in known crystals, and which of them fit what was measured. */

export type Index = [h: number, k: number, l: number];
export type Centring = "P" | "I" | "F" | "C" | "R";

export interface Crystal {
  name: string;
  /** Where the structure is from, for the methods. */
  source: string;
  /** a, b, c in nm and α, β, γ in degrees. */
  cell: number[];
  atoms?: { element: string; share: number; at: Index }[];
  /** For a cell that was typed in, without atoms. */
  centring?: Centring;
}

function crystalFrom([name, cod, cell, atoms]: Entry): Crystal {
  const [a, b = a, c = a, al = 90, be = 90, ga = 90] = cell;
  return {
    name,
    source: cod ? `Crystallography Open Database, entry ${cod}` : "Samarth, N. et al. Appl. Phys. Lett. 1989, 54, 2680\u20132682",
    cell: [a / 10, b / 10, c / 10, al, be, ga],
    atoms: atoms.split("; ").flatMap((group) => {
      const [, element, share, rest] = /^([A-Z][a-z]?)(?:\*([\d.]+))? (.*)$/.exec(group)!;
      return rest.split(", ").map((p) => ({ element, share: Number(share ?? 1), at: p.split(" ").map((v) => Number(v) / 1e4) as Index }));
    }),
  };
}

export const KNOWN: Crystal[] = CRYSTALS.map(crystalFrom);

type Metric = [xx: number, yy: number, zz: number, xy: number, xz: number, yz: number];

/** The metric of the reciprocal cell, which gives 1/d² for any plane. */
function reciprocal(cell: number[]): Metric {
  const [a, b, c] = cell;
  const [ca, cb, cg] = cell.slice(3).map((v) => Math.cos((v * Math.PI) / 180));
  const g = [a * a, b * b, c * c, a * b * cg, a * c * cb, b * c * ca];
  const [xx, yy, zz, xy, xz, yz] = g;
  const det = xx * (yy * zz - yz * yz) - xy * (xy * zz - yz * xz) + xz * (xy * yz - yy * xz);
  return [(yy * zz - yz * yz) / det, (xx * zz - xz * xz) / det, (xx * yy - xy * xy) / det, (xz * yz - xy * zz) / det, (xy * yz - xz * yy) / det, (xy * xz - xx * yz) / det];
}

const dot = (m: Metric, p: Index, q: Index): number => m[0] * p[0] * q[0] + m[1] * p[1] * q[1] + m[2] * p[2] * q[2] + m[3] * (p[0] * q[1] + p[1] * q[0]) + m[4] * (p[0] * q[2] + p[2] * q[0]) + m[5] * (p[1] * q[2] + p[2] * q[1]);

export const spacing = (cell: number[], h: Index): number => 1 / Math.sqrt(dot(reciprocal(cell), h, h));

/** The angle between two sets of planes, in degrees. */
export function angleBetween(cell: number[], p: Index, q: Index): number {
  const m = reciprocal(cell);
  return (Math.acos(Math.min(1, Math.max(-1, dot(m, p, q) / Math.sqrt(dot(m, p, p) * dot(m, q, q))))) * 180) / Math.PI;
}

const ALLOWED: Record<Centring, (h: Index) => boolean> = {
  P: () => true,
  I: ([h, k, l]) => (h + k + l) % 2 === 0,
  F: ([h, k, l]) => (h + k) % 2 === 0 && (h + l) % 2 === 0,
  C: ([h, k]) => (h + k) % 2 === 0,
  R: ([h, k, l]) => (-h + k + l) % 3 === 0,
};

export interface Plane {
  hkl: Index;
  /** In nm. */
  d: number;
  /** How strongly one such set of planes scatters electrons, |F|², over the most it could. */
  strength: number;
}

/** Below this share of the most a reflection could have, it is taken to be absent. */
const ABSENT = 2e-4;
const cache = new WeakMap<Crystal, Plane[]>();

/** Every reflection of a crystal down to 0.08 nm, widest first. Those that its symmetry forbids are left out. */
export function reflections(c: Crystal, least = 0.08): Plane[] {
  const known = cache.get(c);
  if (known) return known;
  const m = reciprocal(c.cell);
  const most = c.cell.slice(0, 3).map((v) => Math.floor(v / least));
  const out: Plane[] = [];
  const elements = [...new Set(c.atoms?.map((a) => a.element))];
  for (let h = -most[0]; h <= most[0]; h++) for (let k = -most[1]; k <= most[1]; k++) for (let l = -most[2]; l <= most[2]; l++) {
    if (!h && !k && !l) continue;
    const hkl: Index = [h, k, l];
    const inverse = dot(m, hkl, hkl);
    if (inverse > 1 / least ** 2) continue;
    if (!c.atoms) {
      if (ALLOWED[c.centring ?? "P"](hkl)) out.push({ hkl, d: 1 / Math.sqrt(inverse), strength: 1 });
      continue;
    }
    const s2 = inverse / 400; // (sin θ / λ)² in 1/å²
    const f = new Map(elements.map((e) => [e, scattering(e, s2)]));
    let [re, im, all] = [0, 0, 0];
    for (const a of c.atoms) {
      const w = a.share * f.get(a.element)!;
      const phase = 2 * Math.PI * (h * a.at[0] + k * a.at[1] + l * a.at[2]);
      re += w * Math.cos(phase);
      im += w * Math.sin(phase);
      all += w;
    }
    const strength = (re * re + im * im) / (all * all);
    if (strength > ABSENT) out.push({ hkl, d: 1 / Math.sqrt(inverse), strength });
  }
  out.sort((p, q) => q.d - p.d || lead(q.hkl) - lead(p.hkl));
  cache.set(c, out);
  return out;
}

function scattering(element: string, s2: number): number {
  const v = SCATTERING[element];
  let f = 0;
  for (let i = 0; i < 5; i++) f += v[i] * Math.exp(-v[i + 5] * s2);
  return f;
}

/** Prefer to write planes with the largest positive numbers first: (111) and not (−1 1 1). */
const lead = ([h, k, l]: Index): number => 1e4 * ((h >= 0 ? 1 : 0) + (k >= 0 ? 1 : 0) + (l >= 0 ? 1 : 0)) + 100 * h + 10 * k + l;

export interface Ring {
  hkl: Index;
  d: number;
  /** Of the strongest ring, from 0 to 1, for many small crystals that lie in every direction. */
  strength: number;
}

/** The rings that many small crystals make together. Planes whose rings can't be told apart are taken as one. */
export function ringsOf(c: Crystal, least = 0.08): Ring[] {
  const out: Ring[] = [];
  for (const p of reflections(c)) {
    if (p.d < least) break;
    const at = p.d;
    // how strongly the whole set scatters: every plane adds, and those further out are spread along a longer ring
    const add = c.atoms ? p.strength * weight(c, p.d) * p.d : 1;
    const last = out.at(-1);
    if (last && Math.abs(last.d - at) < 1e-4 * at) {
      last.strength += add;
      if (lead(p.hkl) > lead(last.hkl)) last.hkl = p.hkl;
    } else out.push({ hkl: p.hkl, d: at, strength: add });
  }
  const top = Math.max(...out.map((r) => r.strength), 1e-30);
  return out.map((r) => ({ ...r, strength: r.strength / top }));
}

/** The most that the cell could scatter at this distance, squared. */
function weight(c: Crystal, d: number): number {
  const s2 = 1 / (400 * d * d);
  return c.atoms!.reduce((n, a) => n + a.share * scattering(a.element, s2), 0) ** 2;
}

/** "(111)", "(1 0 −10)" with bars over negative numbers. */
export const planeText = (h: Index, brackets = "()"): string => {
  const wide = h.some((v) => Math.abs(v) > 9);
  return brackets[0] + h.map((v) => (v < 0 ? `${String(-v).split("").map((c) => `${c}\u0305`).join("")}` : String(v))).join(wide ? " " : "") + brackets[1];
};

/** The planes whose distance fits a measured one to within `tolerance` (0.03 for 3%), strong ones first. */
export function fitting(c: Crystal, d: number, tolerance: number): Ring[] {
  return ringsOf(c).filter((r) => Math.abs(r.d / d - 1) <= tolerance && r.strength > 0.002);
}

export interface Measured {
  /** In nm. */
  d: number;
  /** In degrees, from 0 to 180. */
  angle: number;
}

export interface Solution {
  crystal: Crystal;
  /** The direction that the crystal is seen along. */
  zone: Index;
  /** The planes behind each spot, or null for a spot that doesn't fit. */
  planes: (Index | null)[];
  /** How many spots fit. */
  hits: number;
  /** Typical differences: distances in percent, angles in degrees. */
  offD: number;
  offAngle: number;
  /** Measured distances over those of the crystal, on average. */
  scale: number;
  /** How much more likely the fit is than chance, as a logarithm. */
  worth: number;
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : Math.abs(a));
const turn = (a: number, b: number): number => {
  const v = Math.abs(a - b) % 180;
  return Math.min(v, 180 - v);
};

/**
 * Which crystal, seen from where, has planes with these distances and directions? Two spots choose the planes, and the
 * others have to follow from them.
 */
export function solve(c: Crystal, spots: Measured[], tolerance = 0.04, angles = 3): Solution | null {
  if (spots.length < 2) return null;
  const all = reflections(c);
  const m = reciprocal(c.cell);
  const near = (d: number) => all.filter((p) => Math.abs(p.d / d - 1) <= tolerance);
  let first = 0;
  // the pair whose directions differ most says most
  let second = 1;
  for (let i = 0; i < Math.min(spots.length, 4); i++) for (let j = i + 1; j < Math.min(spots.length, 5); j++) if (turn(spots[i].angle, spots[j].angle) > turn(spots[first].angle, spots[second].angle) + 5) [first, second] = [i, j];
  const wanted = turn(spots[first].angle, spots[second].angle);
  if (wanted < 5) return null;
  const vector = (s: Measured): [number, number] => [Math.cos((s.angle * Math.PI) / 180) / s.d, Math.sin((s.angle * Math.PI) / 180) / s.d];
  const [u, v] = [vector(spots[first]), vector(spots[second])];
  const det = u[0] * v[1] - u[1] * v[0];
  const allowed = new Set(all.map((p) => p.hkl.join()));
  let best: Solution | null = null;
  let top = -Infinity;
  const P = near(spots[first].d);
  const Q = near(spots[second].d);
  for (const p of P) {
    // a plane and its back are the same
    if (p.hkl[0] < 0 || (p.hkl[0] === 0 && (p.hkl[1] < 0 || (p.hkl[1] === 0 && p.hkl[2] < 0)))) continue;
    for (const q of Q) {
      const cos = dot(m, p.hkl, q.hkl) * p.d * q.d;
      const between = (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI;
      const measured = (Math.acos(Math.min(1, Math.max(-1, (u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v))))) * 180) / Math.PI;
      if (Math.abs(between - measured) > angles) continue;
      const planes: (Index | null)[] = [];
      let [sumD, sumA, hits, ratio] = [0, 0, 0, 0];
      for (const [i, s] of spots.entries()) {
        const w = vector(s);
        const [x, y] = i === first ? [1, 0] : i === second ? [0, 1] : [(w[0] * v[1] - w[1] * v[0]) / det, (u[0] * w[1] - u[1] * w[0]) / det];
        const hkl = [0, 1, 2].map((k) => Math.round(x * p.hkl[k] + y * q.hkl[k]) || 0) as Index;
        const d = 1 / Math.sqrt(dot(m, hkl, hkl));
        const off = turn((Math.atan2(...swap(place(m, p.hkl, q.hkl, hkl, u, v))) * 180) / Math.PI, s.angle);
        const fits = hkl.some(Boolean) && allowed.has(hkl.join()) && Math.abs(d / s.d - 1) <= tolerance && off <= angles;
        planes.push(fits ? hkl : null);
        if (!fits) continue;
        hits++;
        ratio += s.d / d;
        sumD += (s.d / d - 1) ** 2;
        sumA += off * off;
      }
      if (hits < 2) continue;
      const mean = ratio / hits;
      // a wrong calibration moves every distance alike, which says less against a crystal than distances that disagree
      const spread = Math.sqrt(Math.max(0, sumD / hits - (mean - 1) ** 2));
      const [offD, offAngle] = [Math.sqrt(sumD / hits), Math.abs(between - measured) / 2 + Math.sqrt(sumA / hits)];
      const size = Math.max(...planes.flatMap((h) => (h ? h.map(Math.abs) : [0])));
      const score = 10 * hits - 100 * spread - 25 * Math.abs(mean - 1) - offAngle - 0.05 * size + 0.02 * (Number(lead(p.hkl) > 3e4) + Number(lead(q.hkl) > 3e4));
      if (score > top) {
        const cross: Index = [p.hkl[1] * q.hkl[2] - p.hkl[2] * q.hkl[1], p.hkl[2] * q.hkl[0] - p.hkl[0] * q.hkl[2], p.hkl[0] * q.hkl[1] - p.hkl[1] * q.hkl[0]];
        const g = cross.reduce(gcd, 0) || 1;
        const sign = cross.find((z) => z)! < 0 ? -1 : 1;
        best = { worth: 0, crystal: c, zone: cross.map((z) => (sign * z) / g || 0) as Index, planes, hits, offD: 100 * offD, offAngle, scale: mean };
        top = score;
      }
    }
  }
  if (best) best.worth = worth(best, spots, all, P, Q, tolerance, angles);
  return best;
}

/**
 * A large cell of low symmetry has so many planes that some of them fit any spots. So each spot counts by how unlikely it
 * was to be hit by chance, given how densely the planes of this zone lie.
 */
function worth(s: Solution, spots: Measured[], all: Plane[], P: Plane[], Q: Plane[], tolerance: number, angles: number): number {
  const most = 1.05 * Math.max(...spots.map((q) => 1 / q.d));
  const inZone = all.filter((p) => 1 / p.d <= most && p.hkl[0] * s.zone[0] + p.hkl[1] * s.zone[1] + p.hkl[2] * s.zone[2] === 0).length;
  const share = (d: number) => Math.min(1, (inZone * 4 * tolerance * ((angles * Math.PI) / 180)) / (d * most) ** 2 / Math.PI);
  const kinds = (list: Plane[]) => new Set(list.map((p) => p.d.toFixed(5))).size;
  const hits = spots.filter((_, i) => s.planes[i]).map((q) => -Math.log(share(q.d))).sort((a, b) => a - b);
  // the first two were chosen to fit
  return hits.slice(0, Math.max(0, hits.length - 2)).reduce((a, b) => a + b, 0) - 2 * (spots.length - s.hits) - Math.log(kinds(P) * kinds(Q)) - (s.offD / 1.5) ** 2 - (s.offAngle / 1.5) ** 2;
}

const swap = ([a, b]: [number, number]): [number, number] => [b, a];

/** Where the spot of a plane should be, given where those of two others are. */
function place(m: Metric, p: Index, q: Index, h: Index, u: [number, number], v: [number, number]): [number, number] {
  // h = x·p + y·q, solved with the lengths and angles of the crystal itself
  const [pp, qq, pq, hp, hq] = [dot(m, p, p), dot(m, q, q), dot(m, p, q), dot(m, h, p), dot(m, h, q)];
  const det = pp * qq - pq * pq;
  const [x, y] = [(hp * qq - hq * pq) / det, (hq * pp - hp * pq) / det];
  return [x * u[0] + y * v[0], x * u[1] + y * v[1]];
}

/** Try every known crystal and put those first that explain most and differ least. */
export function identify(crystals: Crystal[], spots: Measured[], tolerance = 0.04, angles = 3): Solution[] {
  return crystals.flatMap((c) => solve(c, spots, tolerance, angles) ?? []).sort((a, b) => b.worth - a.worth);
}

/** Which crystals have rings at these distances, and few strong ones that weren't seen. Best first. */
export function identifyRings(crystals: Crystal[], ds: number[], tolerance = 0.025): { crystal: Crystal; hits: number; offD: number }[] {
  if (!ds.length) return [];
  const [least, most] = [Math.min(...ds) * (1 - tolerance), Math.max(...ds) * (1 + tolerance)];
  return crystals
    .map((crystal) => {
      const rings = ringsOf(crystal).filter((r) => r.d >= least);
      const strong = rings.filter((r) => r.strength > 0.004);
      let [hits, off, luck] = [0, 0, 0];
      const seen = new Set<Ring>();
      for (const d of ds) {
        const near = strong.filter((r) => Math.abs(r.d / d - 1) <= tolerance);
        if (!near.length) continue;
        const best = near.reduce((a, b) => (b.strength > a.strength ? b : a));
        for (const r of near) seen.add(r);
        hits++;
        off += (best.d / d - 1) ** 2;
        // how much of the range around this ring is within reach of some plane
        luck += Math.log(Math.min(1, (2 * tolerance * strong.length) / Math.log(Math.max(most, strong[0].d) / least + 1e-9)) + 0.05);
      }
      const missed = rings.filter((r) => r.d <= most && !seen.has(r)).reduce((n, r) => n + r.strength, 0);
      const offD = hits ? 100 * Math.sqrt(off / hits) : 0;
      return { crystal, hits, offD, worth: -luck - 1.5 * (ds.length - hits) - 3 * missed - (offD / 1.2) ** 2 };
    })
    .filter((s) => s.hits > 0)
    .sort((a, b) => b.worth - a.worth);
}
