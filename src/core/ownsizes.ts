import type { Node } from "./expression";

/*
 * What the values in a typed formula must be like, from where they stand in it. In a exp(−x/t) + c, t has the unit of
 * x and a and c have that of y, and t can't be much smaller than the steps of x or much larger than all of it.
 */

/** A sum of unknowns with a number in front of each, and what is known already. */
interface Sum {
  c: number[];
  of: Map<string, number>;
}

const sumOf = (...c: number[]): Sum => ({ c, of: new Map() });
const single = (name: string, wide: number): Sum => ({ c: new Array<number>(wide).fill(0), of: new Map([[name, 1]]) });
function join(a: Sum, b: Sum, by: number): Sum {
  const of = new Map(a.of);
  for (const [k, v] of b.of) {
    const now = (of.get(k) ?? 0) + by * v;
    if (Math.abs(now) > 1e-12) of.set(k, now);
    else of.delete(k);
  }
  return { c: a.c.map((v, i) => v + by * b.c[i]), of };
}
const scaled = (a: Sum, by: number): Sum => join({ c: a.c.map(() => 0), of: new Map() }, a, by);

/** Numbers that surely have no unit, unlike a gas constant: whole ones, simple fractions and those of logarithms and widths. */
const BARE = [0.25, 0.5, 0.75, 1.5, 2.5, 1 / 3, 2 / 3, Math.LN2, 2 * Math.LN2, 4 * Math.LN2, Math.LN10, 2 * Math.sqrt(2 * Math.LN2), Math.E, Math.PI];
const isBare = (v: number) => (Number.isInteger(v) && v <= 100) || BARE.some((b) => Math.abs(v / b - 1) < 0.002);

const isZero = (n: Node) => n.op === "num" && n.v === 0;
/** A name alone, or with a minus. */
const alone = (n: Node): string | undefined => (n.op === "name" ? n.name : n.op === "neg" ? alone(n.a) : undefined);

/* ---------- units ---------- */

/** What the unit of a value is made of: powers of that of x and of that of y. */
export type Powers = [x: number, y: number];

/** Equations with these unknowns, solved as far as they go. */
class System {
  private rows: Sum[] = [];
  /** They contradict each other, as in ln(x) of a time. */
  broken = false;
  reduce(s: Sum): Sum {
    let out = s;
    for (const r of this.rows) {
      const [lead] = r.of.keys();
      const by = out.of.get(lead);
      if (by) out = join(out, r, -by);
    }
    return out;
  }
  /** Say that this is zero. */
  add(s: Sum): boolean {
    const left = this.reduce(s);
    const [lead] = left.of.keys();
    if (lead === undefined) {
      if (left.c.some((v) => Math.abs(v) > 1e-9)) this.broken = true;
      return false;
    }
    const row = scaled(left, 1 / left.of.get(lead)!);
    // the leading unknown has to come first
    const of = new Map([[lead, 1], ...[...row.of].filter(([k]) => k !== lead)]);
    this.rows = [...this.rows.map((r) => (r.of.has(lead) ? tidy(join(r, row, -r.of.get(lead)!), [...r.of.keys()][0]) : r)), { c: row.c, of }];
    return true;
  }
}
const tidy = (s: Sum, lead: string): Sum => ({ c: s.c, of: new Map([[lead, s.of.get(lead)!], ...[...s.of].filter(([k]) => k !== lead)]) });

/** The units of the values in a formula, where it leaves only one possibility. */
export function unitsIn(body: Node, variable: string, names: string[]): Map<string, Powers> {
  const all = new System();
  let free = 0;
  const any = () => single(`#${free++}`, 2);
  /** Powers whose exponent is to be found: base and result. */
  const raised: [Sum, Sum][] = [];
  const walk = (n: Node): Sum => {
    if (n.op === "num") return !isZero(n) && isBare(Math.abs(n.v)) ? sumOf(0, 0) : any();
    if (n.op === "name") return n.name === variable ? sumOf(1, 0) : single(n.name, 2);
    if (n.op === "neg") return walk(n.a);
    if (n.op === "one") {
      const a = walk(n.a);
      if (n.f === "sqrt") return scaled(a, 0.5);
      if (n.f === "abs") return a;
      all.add(a);
      return sumOf(0, 0);
    }
    if (n.op === "more") {
      const [first, ...rest] = n.of.map(walk);
      for (const r of rest) all.add(join(r, first, -1));
      return first;
    }
    const [a, b] = [walk(n.a), walk(n.b)];
    if (n.op === "*") return join(a, b, 1);
    if (n.op === "/") return join(a, b, -1);
    if (n.op === "^") {
      if (n.b.op === "num") return scaled(a, n.b.v);
      if (n.b.op === "neg" && n.b.a.op === "num") return scaled(a, -n.b.a.v);
      all.add(b);
      const out = any();
      raised.push([a, out]);
      return out;
    }
    all.add(join(a, b, -1));
    return a;
  };
  all.add(join(walk(body), sumOf(0, 1), -1));
  const none = (s: Sum) => {
    const r = all.reduce(s);
    return !r.of.size && r.c.every((v) => Math.abs(v) < 1e-9);
  };
  // something without a unit stays so when it is raised, and nothing else gives a number without one for every exponent
  for (let more = true; more; ) {
    more = false;
    for (const [a, b] of raised) {
      if (none(a) !== none(b)) more = all.add(none(a) ? b : a) || more;
    }
  }
  const out = new Map<string, Powers>();
  if (all.broken) return out;
  for (const name of names) {
    const r = all.reduce(single(name, 2));
    if (!r.of.size) out.set(name, [r.c[0], r.c[1]].map((v) => Number(v.toFixed(6)) + 0) as Powers);
  }
  return out;
}

const HALVES: Record<string, string> = { "0.5": "(1/2)", "-0.5": "\u2212(1/2)", "1.5": "(3/2)", "-1.5": "\u2212(3/2)" };

/** "mN/m" as mN once and m the other way, or nothing for a unit that isn't made of such parts. */
function partsOf(unit: string): [string, number][] | null {
  const out: [string, number][] = [];
  let side = 1;
  for (const word of unit.split(/(\/)|[\s\u00b7\u22c5]+/).filter(Boolean)) {
    if (word === "/") {
      side = -1;
      continue;
    }
    const m = /^([^\d^{}()/]+)(?:\^\{([-\u2212]?\d+)\})?$/.exec(word);
    if (!m) return null;
    out.push([m[1], side * Number((m[2] ?? "1").replace("\u2212", "-"))]);
  }
  return out;
}

/** A unit as it is written, "nm^{\u22121}". */
export function unitText([px, py]: Powers, x: string, y: string): string {
  const raise = (base: string, p: number) => (p === 1 ? base : `${base}^{${HALVES[String(p)] ?? String(p).replace("-", "\u2212")}}`);
  if (py === 1 && (!px || !x)) return y;
  if (px === 1 && (!py || !y)) return x;
  const all = new Map<string, number>();
  let whole = true;
  for (const [unit, p] of [[y, py], [x, px]] as const) {
    if (!p || !unit) continue;
    const of = partsOf(unit);
    if (!of) whole = false;
    for (const [base, q] of of ?? []) all.set(base, (all.get(base) ?? 0) + p * q);
  }
  if (!whole) return [[y, py], [x, px]].flatMap(([u, p]) => (p && u ? [raise(p === 1 ? String(u) : `(${u})`, p as number)] : [])).join(" ");
  return [...all].filter(([, p]) => p).sort(([, a], [, b]) => Number(a < 0) - Number(b < 0)).map(([base, p]) => raise(base, p)).join(" ");
}

/* ---------- sizes ---------- */

export interface Sizes {
  /** The logarithm of about how large each value should be. */
  size: Map<string, number>;
  /** Values that are places along x, with 1 for those taken off x and \u22121 for those added to it. */
  place: Map<string, 1 | -1>;
  /** Values that something is raised to. */
  power: Set<string>;
}

/** About how large the values must be for a formula to do anything between these x, and to come to about this y. */
export function sizesIn(body: Node, variable: string, names: string[], x: { usual: number; span: number }, y: number): Sizes {
  const place = new Map<string, 1 | -1>();
  const power = new Set<string>();
  const alike: Sum[] = [];
  const log = (v: number) => Math.log(Math.max(Math.abs(v), 1e-300));
  const walk = (n: Node): Sum => {
    if (n.op === "num") return sumOf(isZero(n) ? 0 : log(n.v));
    if (n.op === "name") return n.name === variable ? sumOf(log(x.usual)) : single(n.name, 1);
    if (n.op === "neg") return walk(n.a);
    if (n.op === "one") {
      const a = walk(n.a);
      if (n.f === "sqrt") return scaled(a, 0.5);
      if (n.f === "abs") return a;
      if (n.f !== "ln" && n.f !== "log" && n.f !== "log2") alike.push(a);
      return sumOf(0);
    }
    if (n.op === "more") {
      const all = n.of.map((q) => (isZero(q) ? null : walk(q))).filter((s) => s !== null);
      for (const r of all.slice(1)) alike.push(join(r, all[0], -1));
      return all[0] ?? sumOf(0);
    }
    const [a, b] = [walk(n.a), walk(n.b)];
    if (n.op === "*") return join(a, b, 1);
    if (n.op === "/") return join(a, b, -1);
    if (n.op === "^") {
      if (n.b.op === "num") return scaled(a, n.b.v);
      for (const name of names) if (alone(n.b) === name || (n.b.op === "/" && (alone(n.b.b) === name || alone(n.b.a) === name))) power.add(name);
      alike.push(b);
      return a;
    }
    const [p, q] = [alone(n.a), alone(n.b)];
    const other = p === variable ? q : q === variable ? p : undefined;
    if (other !== undefined && names.includes(other)) {
      place.set(other, n.op === "-" ? 1 : -1);
      return sumOf(log(n.op === "-" ? x.span / 6 : x.usual));
    }
    if (!isZero(n.a) && !isZero(n.b)) alike.push(join(a, b, -1));
    return isZero(n.a) ? b : a;
  };
  const whole = walk(body);
  alike.push(join(whole, sumOf(log(y)), -1));

  // least squares, as such guesses contradict each other here and there
  const at = new Map(names.map((name, i) => [name, i]));
  const m = names.length;
  const a = names.map((_, i) => names.map((_, j) => (i === j ? 1e-3 : 0)));
  const g = names.map(() => 0);
  for (const s of alike) {
    for (const [p, v] of s.of) {
      const i = at.get(p);
      if (i === undefined) continue;
      g[i] -= v * s.c[0];
      for (const [q, w] of s.of) if (at.has(q)) a[i][at.get(q)!] += v * w;
    }
  }
  for (let i = 0; i < m; i++) {
    for (let j = i + 1; j < m; j++) {
      const by = a[j][i] / a[i][i];
      for (let k = i; k < m; k++) a[j][k] -= by * a[i][k];
      g[j] -= by * g[i];
    }
  }
  for (let i = m - 1; i >= 0; i--) {
    for (let k = i + 1; k < m; k++) g[i] -= a[i][k] * g[k];
    g[i] /= a[i][i];
  }
  return { size: new Map(names.map((name, i) => [name, Math.min(Math.max(g[i], -200), 200)])), place, power };
}
