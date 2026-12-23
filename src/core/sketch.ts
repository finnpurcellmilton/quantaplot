import { isGroup, isSymbol } from "./formula";
import type { Atom, Bond } from "./structure";

/*
 * Drawing a structure by hand, one step at a time. Each step takes a sketch and returns a new one, so that going back
 * is a matter of keeping the old one. Lengths are in bonds, with y downwards.
 */

export interface Sketch {
  atoms: Atom[];
  bonds: Bond[];
}

export const EMPTY: Sketch = { atoms: [], bonds: [] };
/** Two atoms nearer than this are one. */
const SAME = 0.3;
const DEG = Math.PI / 180;

const copy = (s: Sketch): Sketch => ({ atoms: s.atoms.map((a) => ({ ...a })), bonds: s.bonds.map((b) => ({ ...b })) });
const atom = (x: number, y: number, symbol = "C"): Atom => ({ x, y, symbol, h: 0, charge: 0 });
export const near = (s: Sketch, i: number): number[] => s.bonds.flatMap((b) => (b.a === i ? [b.b] : b.b === i ? [b.a] : []));
export const between = (s: Sketch, i: number, j: number): number => s.bonds.findIndex((b) => (b.a === i && b.b === j) || (b.a === j && b.b === i));
const angle = (s: Sketch, i: number, j: number) => Math.atan2(s.atoms[j].y - s.atoms[i].y, s.atoms[j].x - s.atoms[i].x);
const wrap = (v: number) => Math.atan2(Math.sin(v), Math.cos(v));

/** The atom at a place, or -1. */
export function atomAt(s: Sketch, x: number, y: number, within: number, not?: number): number {
  let [best, far] = [-1, within];
  s.atoms.forEach((a, i) => {
    const d = Math.hypot(a.x - x, a.y - y);
    if (i !== not && d < far) [best, far] = [i, d];
  });
  return best;
}

/** The bond at a place, or -1. */
export function bondAt(s: Sketch, x: number, y: number, within: number): number {
  let [best, far] = [-1, within];
  s.bonds.forEach((b, k) => {
    const [p, q] = [s.atoms[b.a], s.atoms[b.b]];
    const [dx, dy] = [q.x - p.x, q.y - p.y];
    const t = Math.min(Math.max(((x - p.x) * dx + (y - p.y) * dy) / (dx * dx + dy * dy || 1), 0.15), 0.85);
    const d = Math.hypot(p.x + t * dx - x, p.y + t * dy - y);
    if (d < far) [best, far] = [k, d];
  });
  return best;
}

/** Where the next bond of an atom goes, as a chemist would draw it. */
export function bestAngle(s: Sketch, i: number, order: Bond["order"] = 1): number {
  const taken = near(s, i).map((j) => angle(s, i, j));
  if (!taken.length) return -30 * DEG;
  if (taken.length === 1) {
    const had = s.bonds[between(s, i, near(s, i)[0])].order;
    if (order === 3 || had === 3 || (order === 2 && had === 2)) return wrap(taken[0] + Math.PI);
    // the open side, and else the way that carries a chain on across the page
    const room = (v: number) => {
      const [x, y] = [s.atoms[i].x + Math.cos(v), s.atoms[i].y + Math.sin(v)];
      return Math.min(1.5, ...s.atoms.filter((_, k) => k !== i).map((a) => Math.hypot(a.x - x, a.y - y)));
    };
    const [a, b] = [wrap(taken[0] + 120 * DEG), wrap(taken[0] - 120 * DEG)];
    const [ra, rb] = [room(a), room(b)];
    if (Math.abs(ra - rb) > 0.05) return ra > rb ? a : b;
    const flat = Math.abs(Math.cos(a)) - Math.abs(Math.cos(b));
    return Math.abs(flat) > 0.01 ? (flat > 0 ? a : b) : Math.sin(a) < Math.sin(b) ? a : b;
  }
  const sorted = [...taken].sort((a, b) => a - b);
  const gaps = sorted.map((v, k) => [v, (k + 1 < sorted.length ? sorted[k + 1] : sorted[0] + 2 * Math.PI) - v] as const);
  const widest = Math.max(...gaps.map(([, g]) => g));
  // of equal gaps the one that points up, where there is mostly room
  const [from, gap] = gaps.filter(([, g]) => g > widest - 0.05).sort((a, b) => Math.sin(a[0] + a[1] / 2) - Math.sin(b[0] + b[1] / 2))[0];
  return wrap(from + gap / 2);
}

export interface Kind {
  order: Bond["order"];
  stereo?: Bond["stereo"];
}

/** Draw a bond from an atom, to a new atom or to one that is there already. */
export function extend(s: Sketch, from: number, at: number, kind: Kind, symbol = "C"): Sketch {
  const out = copy(s);
  const [x, y] = [s.atoms[from].x + Math.cos(at), s.atoms[from].y + Math.sin(at)];
  let to = atomAt(s, x, y, SAME, from);
  if (to < 0) to = out.atoms.push(atom(x, y, symbol)) - 1;
  else if (symbol !== "C") out.atoms[to] = { ...atom(s.atoms[to].x, s.atoms[to].y, symbol) };
  return join(out, from, to, kind);
}

/** A bond between two atoms that are there, or a change to the one between them. */
export function join(s: Sketch, a: number, b: number, kind: Kind): Sketch {
  if (a === b) return s;
  const out = copy(s);
  const k = between(s, a, b);
  const bond: Bond = { a, b, ...kind };
  if (k < 0) out.bonds.push(bond);
  else out.bonds[k] = bond;
  return out;
}

/** What a click on a bond does with a bond tool: a plain bond goes from single to double to triple, and a wedge turns round. */
export function change(s: Sketch, k: number, kind: Kind): Sketch {
  const out = copy(s);
  const b = s.bonds[k];
  const same = b.order === kind.order && b.stereo === kind.stereo;
  if (kind.order === 1 && !kind.stereo) out.bonds[k] = { a: b.a, b: b.b, order: b.stereo || b.weak ? 1 : (((b.order % 3) + 1) as Bond["order"]) };
  else if (kind.stereo && same && kind.stereo !== "wavy") out.bonds[k] = { ...b, a: b.b, b: b.a };
  else if (kind.order === 2 && same) out.bonds[k] = { ...b, stereo: "either" };
  else if (kind.order === 2 && b.order === 2) out.bonds[k] = { ...b, stereo: undefined };
  else out.bonds[k] = { a: b.a, b: b.b, ...kind };
  return out;
}

/** A label as somebody types it: an element with its hydrogens and charge, or a group. Hydrogens that aren't the usual number keep it a label. */
export function relabel(s: Sketch, i: number, text: string, hydrogens: (s: Sketch, i: number) => number): Sketch {
  const out = copy(s);
  const { x, y } = s.atoms[i];
  const t = text.trim().replace(/\u2212/g, "-");
  const m = /^(?:\^?(\d+))?([A-Z][a-z]?)(?:H(\d*))?(?:\^?(\d*)([+-]))?$/.exec(t);
  if (!t || t === "C") out.atoms[i] = atom(x, y);
  else if (t === "R" || (m && isSymbol(m[2]) && !isGroup(m[2]) && m[2] !== "Pr")) {
    const charge = m?.[5] ? Number(m[4] || 1) * (m[5] === "+" ? 1 : -1) : 0;
    out.atoms[i] = { ...atom(x, y, m?.[2] ?? "R"), charge, mass: m?.[1] ? Number(m[1]) : undefined };
    const said = /H\d*(?:\^?\d*[+-])?$/.test(t.slice(m?.[1]?.length ?? 0).slice(1)) ? Number(m?.[3] || 1) : undefined;
    if (said !== undefined && said !== hydrogens(out, i)) out.atoms[i] = { ...atom(x, y, t), custom: true };
    // CH3 is written out only because somebody asked for it
    else if (said !== undefined && m?.[2] === "C") out.atoms[i] = { ...atom(x, y, t), custom: true };
  } else out.atoms[i] = { ...atom(x, y, t), custom: true };
  return out;
}

export function charge(s: Sketch, i: number, by: number): Sketch {
  const out = copy(s);
  if (out.atoms[i].custom) return s;
  out.atoms[i].charge = Math.min(Math.max(out.atoms[i].charge + by, -9), 9);
  return out;
}

export const addAtom = (s: Sketch, x: number, y: number, symbol: string): Sketch => ({ ...copy(s), atoms: [...copy(s).atoms, atom(x, y, symbol)] });

/** Take away atoms and bonds. Plain carbons that lose their last bond go too. */
export function remove(s: Sketch, atoms: ReadonlySet<number>, bonds: ReadonlySet<number> = new Set()): Sketch {
  const gone = new Set(atoms);
  const left = s.bonds.filter((b, k) => !bonds.has(k) && !gone.has(b.a) && !gone.has(b.b));
  s.atoms.forEach((a, i) => {
    if (!gone.has(i) && a.symbol === "C" && !a.custom && !a.charge && near(s, i).length && !left.some((b) => b.a === i || b.b === i)) gone.add(i);
  });
  return without(s, gone, left);
}

function without(s: Sketch, gone: ReadonlySet<number>, bonds: Bond[]): Sketch {
  const index = new Map<number, number>();
  s.atoms.forEach((_, i) => !gone.has(i) && index.set(i, index.size));
  return { atoms: s.atoms.filter((_, i) => !gone.has(i)).map((a) => ({ ...a })), bonds: bonds.map((b) => ({ ...b, a: index.get(b.a)!, b: index.get(b.b)! })) };
}

/** Make one atom of those that lie on each other, as after moving a part onto another. */
export function merge(s: Sketch): Sketch {
  const to = s.atoms.map((a, i) => {
    const k = s.atoms.findIndex((o, j) => j < i && Math.hypot(o.x - a.x, o.y - a.y) < SAME);
    return k < 0 ? i : k;
  });
  const gone = new Set(to.flatMap((k, i) => (k === i ? [] : [i])));
  if (!gone.size) return s;
  const out = copy(s);
  // the one that says more stays
  to.forEach((k, i) => {
    if (k !== i && out.atoms[k].symbol === "C" && !out.atoms[k].custom) out.atoms[k] = { ...out.atoms[i], x: out.atoms[k].x, y: out.atoms[k].y };
  });
  const bonds: Bond[] = [];
  for (const b of out.bonds) {
    const [a, c] = [to[b.a], to[b.b]];
    const had = bonds.find((o) => (o.a === a && o.b === c) || (o.a === c && o.b === a));
    if (a !== c && !had) bonds.push({ ...b, a, b: c });
    else if (had && b.order > had.order) had.order = b.order;
  }
  return without(out, gone, bonds);
}

export function move(s: Sketch, some: ReadonlySet<number>, dx: number, dy: number): Sketch {
  return { atoms: s.atoms.map((a, i) => (some.has(i) ? { ...a, x: a.x + dx, y: a.y + dy } : { ...a })), bonds: s.bonds };
}

const middle = (s: Sketch, some: ReadonlySet<number>): [number, number] => {
  const list = s.atoms.filter((_, i) => some.has(i));
  const of = (k: "x" | "y") => (Math.min(...list.map((a) => a[k])) + Math.max(...list.map((a) => a[k]))) / 2;
  return list.length ? [of("x"), of("y")] : [0, 0];
};
export const centre = (s: Sketch, some: ReadonlySet<number> = new Set(s.atoms.keys())): [number, number] => middle(s, some);

export function rotate(s: Sketch, some: ReadonlySet<number>, by: number, about = middle(s, some)): Sketch {
  const [c, d] = [Math.cos(by), Math.sin(by)];
  return { atoms: s.atoms.map((a, i) => (some.has(i) ? { ...a, x: about[0] + (a.x - about[0]) * c - (a.y - about[1]) * d, y: about[1] + (a.x - about[0]) * d + (a.y - about[1]) * c } : { ...a })), bonds: s.bonds };
}

/** Turn it over like a page. Wedges and hashes change places, so that the molecule stays the same one. */
export function flip(s: Sketch, some: ReadonlySet<number>, across: boolean): Sketch {
  const [cx, cy] = middle(s, some);
  return {
    atoms: s.atoms.map((a, i) => (some.has(i) ? { ...a, ...(across ? { x: 2 * cx - a.x } : { y: 2 * cy - a.y }) } : { ...a })),
    bonds: s.bonds.map((b) => (some.has(b.a) && some.has(b.b) && (b.stereo === "up" || b.stereo === "down") ? { ...b, stereo: b.stereo === "up" ? "down" : "up" } : { ...b })),
  };
}

/** Everything that hangs together with some atom. */
export function whole(s: Sketch, i: number): Set<number> {
  const seen = new Set([i]);
  for (const k of seen) for (const j of near(s, k)) seen.add(j);
  return seen;
}

/** Put another sketch in as well, to the right of what is there. */
export function beside(s: Sketch, more: Sketch): Sketch {
  if (!s.atoms.length) return more;
  const right = Math.max(...s.atoms.map((a) => a.x));
  const left = Math.min(...more.atoms.map((a) => a.x));
  const [, y] = middle(s, new Set(s.atoms.keys()));
  const [, my] = middle(more, new Set(more.atoms.keys()));
  const n = s.atoms.length;
  return { atoms: [...copy(s).atoms, ...more.atoms.map((a) => ({ ...a, x: a.x + right - left + 1.5, y: a.y + y - my }))], bonds: [...copy(s).bonds, ...more.bonds.map((b) => ({ ...b, a: b.a + n, b: b.b + n }))] };
}

/* ---------- rings and chains ---------- */

/** Where a ring goes: in the open, on an atom, or on a bond. */
export type Target = { x: number; y: number } | { atom: number } | { bond: number };

/** Bonds that an atom usually has. The others have four, as far as rings go. */
const SPARE: Record<string, number> = { N: 3, P: 3, O: 2, S: 2, Se: 2, F: 1, Cl: 1, Br: 1, I: 1, H: 1 };

export function ring(s: Sketch, on: Target, size: number, aromatic: boolean): Sketch {
  const reach = 1 / (2 * Math.sin(Math.PI / size));
  const step = (2 * Math.PI) / size;
  const around = (cx: number, cy: number, from: number, way = 1) => Array.from({ length: size }, (_, k): [number, number] => [cx + reach * Math.cos(from + way * k * step), cy + reach * Math.sin(from + way * k * step)]);
  let places: [number, number][];
  if ("atom" in on) {
    const a = s.atoms[on.atom];
    const v = bestAngle(s, on.atom);
    const taken = s.bonds.reduce((t, b) => (b.a === on.atom || b.b === on.atom ? t + b.order : t), 0);
    // an atom that has no bonds left to be part of the ring gets it on a bond of its own
    if (taken && taken + (aromatic ? 3 : 2) > (SPARE[a.symbol] ?? 4)) {
      const next = extend(s, on.atom, v, { order: 1 });
      if (next.atoms.length > s.atoms.length) return ring(next, { atom: s.atoms.length }, size, aromatic);
    }
    places = around(a.x + reach * Math.cos(v), a.y + reach * Math.sin(v), v + Math.PI);
  } else if ("bond" in on) {
    const b = s.bonds[on.bond];
    const [p, q] = [s.atoms[b.a], s.atoms[b.b]];
    const long = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    const deep = reach * Math.cos(Math.PI / size) * long;
    const [nx, ny] = [-(q.y - p.y) / long, (q.x - p.x) / long];
    /** How crowded a side is. */
    const crowd = (way: number) => {
      const [cx, cy] = [(p.x + q.x) / 2 + way * nx * deep, (p.y + q.y) / 2 + way * ny * deep];
      return s.atoms.reduce((t, a, i) => (i === b.a || i === b.b ? t : t + Math.exp(-((a.x - cx) ** 2 + (a.y - cy) ** 2))), 0);
    };
    const [one, other] = [crowd(1), crowd(-1)];
    // with the same space on both sides, above
    const way = Math.abs(one - other) > 1e-6 ? (one < other ? 1 : -1) : ny < 0 || (Math.abs(ny) < 1e-9 && nx > 0) ? 1 : -1;
    const [cx, cy] = [(p.x + q.x) / 2 + way * nx * deep, (p.y + q.y) / 2 + way * ny * deep];
    const from = Math.atan2(p.y - cy, p.x - cx);
    const turn = Math.sign(wrap(Math.atan2(q.y - cy, q.x - cx) - from)) || 1;
    places = around(cx, cy, from, turn);
  } else places = around(on.x, on.y, size === 4 ? -135 * DEG : -90 * DEG);

  const out = copy(s);
  const at = places.map(([x, y]) => {
    const had = atomAt(s, x, y, SAME);
    return had >= 0 ? had : out.atoms.push(atom(x, y)) - 1;
  });
  const sides = at.map((i, k) => [i, at[(k + 1) % size]] as const);
  const had = sides.map(([i, j]) => between(s, i, j));
  /** Atoms with a double bond outside the ring's own sides, which can't have another. */
  const full = new Set(at.filter((i) => i < s.atoms.length && s.bonds.some((b, k) => (b.a === i || b.b === i) && b.order > 1 && !had.includes(k))));
  let double = sides.map(() => false);
  if (aromatic) {
    /** The two ways to share out the double bonds, by how well they suit what is there. */
    const ways = [0, 1].map((odd) => sides.map((_, k) => k % 2 === odd));
    const fits = (way: boolean[]) => way.reduce((t, on, k) => t + (had[k] >= 0 ? (s.bonds[had[k]].order > 1 === on ? 2 : -1) : 0) - (on && had[k] < 0 && sides[k].some((i) => full.has(i)) ? 3 : 0), 0);
    double = fits(ways[0]) >= fits(ways[1]) ? ways[0] : ways[1];
  }
  sides.forEach(([a, b], k) => {
    if (had[k] >= 0) return;
    out.bonds.push({ a, b, order: 1 });
    if (!double[k] || full.has(a) || full.has(b)) return;
    // an older side of the ring can have a double bond here already
    if ([a, b].some((i) => out.bonds.some((o) => (o.a === i || o.b === i) && o.order > 1))) return;
    out.bonds.at(-1)!.order = 2;
  });
  return out;
}

/** The corners of a zigzag from a point towards another. */
export function zigzag(x: number, y: number, tx: number, ty: number, from?: number): [number, number][] {
  const step = Math.cos(30 * DEG);
  const n = Math.max(1, Math.min(60, Math.round(Math.hypot(tx - x, ty - y) / step)));
  const v = Math.round(Math.atan2(ty - y, tx - x) / (30 * DEG)) * 30 * DEG;
  // the first bond keeps 120 degrees to a bond that is there, if either way does
  const first = from === undefined ? -1 : Math.abs(Math.abs(wrap(v - 30 * DEG - from)) - 120 * DEG) < Math.abs(Math.abs(wrap(v + 30 * DEG - from)) - 120 * DEG) ? -1 : 1;
  const out: [number, number][] = [];
  for (let k = 0; k < n; k++) {
    const a = v + first * (k % 2 ? -1 : 1) * 30 * DEG;
    [x, y] = [x + Math.cos(a), y + Math.sin(a)];
    out.push([x, y]);
  }
  return out;
}

export function chain(s: Sketch, from: number, corners: [number, number][]): Sketch {
  let out = s;
  let last = from;
  for (const [x, y] of corners) {
    const { x: px, y: py } = out.atoms[last];
    const n = out.atoms.length;
    out = extend(out, last, Math.atan2(y - py, x - px), { order: 1 });
    last = out.atoms.length > n ? n : atomAt(out, x, y, SAME);
    if (last < 0) break;
  }
  return out;
}

/* ---------- making it straight ---------- */

/**
 * Turn a layout that a program made so that its bonds point where a chemist would draw them: rings on a corner, chains
 * across the page. The mean direction of the bonds, counted in sixths of a circle, says how far it is off.
 */
export function straighten(atoms: Atom[], bonds: Bond[]): Atom[] {
  const s = { atoms, bonds };
  let [x, y] = [0, 0];
  for (const b of bonds) {
    const v = 6 * angle(s, b.a, b.b);
    x += Math.cos(v);
    y += Math.sin(v);
  }
  if (Math.hypot(x, y) < 1e-6) return atoms;
  const off = 30 * DEG - Math.atan2(y, x) / 6;
  const all = new Set(atoms.keys());
  let best = atoms;
  let most = -Infinity;
  for (let k = 0; k < 6; k++) {
    const turned = rotate(s, all, off + k * 60 * DEG, [0, 0]).atoms;
    const size = (c: "x" | "y") => Math.max(...turned.map((a) => a[c])) - Math.min(...turned.map((a) => a[c]));
    // wide rather than tall, and of the two ways round the one nearer to the layout as it was
    const score = size("x") - size("y") + 0.01 * Math.cos(off + k * 60 * DEG);
    if (score > most + 1e-9) [best, most] = [turned, score];
  }
  return best;
}
