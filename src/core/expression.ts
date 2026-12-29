/*
 * Formulas as people type them, "y = a * exp(-x / t) + c": read, worked out, differentiated and written again as they
 * stand in a paper. Nothing that was typed is ever run as a program.
 */

/** The functions that a formula can use, with one argument each. */
const ONE = {
  exp: Math.exp,
  ln: Math.log,
  log: Math.log10,
  log2: Math.log2,
  sqrt: Math.sqrt,
  abs: Math.abs,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  erf,
  sign: Math.sign,
} satisfies Record<string, (v: number) => number>;

/** Those with two or more. The last two only turn up in slopes. */
const MORE = {
  min: (v: number[]) => Math.min(...v),
  max: (v: number[]) => Math.max(...v),
  /** u^w ln u, which is zero at u = 0. */
  powln: ([u, w]: number[]) => (u === 0 && w > 0 ? 0 : u ** w * Math.log(u)),
  /** The third where the first is at least as large as the second, and the fourth elsewhere. */
  pick: ([a, b, c, d]: number[]) => (a >= b ? c : d),
} satisfies Record<string, (v: number[]) => number>;

export type One = keyof typeof ONE;
export type More = keyof typeof MORE;

export type Node =
  | { op: "num"; v: number; text: string }
  | { op: "name"; name: string }
  | { op: "neg"; a: Node }
  | { op: "+" | "-" | "*" | "/" | "^"; a: Node; b: Node }
  | { op: "one"; f: One; a: Node }
  | { op: "more"; f: More; of: Node[] };

/** Other names of the same functions. */
const ALIAS: Record<string, string> = { log10: "log", lg: "log", arcsin: "asin", arccos: "acos", arctan: "atan" };
/** What can be typed with brackets after it. */
const TYPED: ReadonlySet<string> = new Set([...Object.keys(ONE).filter((k) => k !== "sign"), "min", "max", "erfc", ...Object.keys(ALIAS)]);
/** Names that stand for a number. */
const FIXED: Record<string, number> = { e: Math.E, pi: Math.PI, "\u03c0": Math.PI };

const LONGEST = 500;

/** The error function, by its series near zero and by its continued fraction further out. */
export function erf(v: number): number {
  const x = Math.abs(v);
  if (!(x < 6)) return Number.isNaN(v) ? NaN : Math.sign(v);
  if (x < 2.5) {
    let [term, sum] = [x, x];
    for (let n = 1; Math.abs(term) > 1e-17 * sum; n++) {
      term *= (-x * x) / n;
      sum += term / (2 * n + 1);
    }
    return (Math.sign(v) * 2 * sum) / Math.sqrt(Math.PI);
  }
  let f = x;
  for (let n = 60; n > 0; n--) f = x + n / 2 / f;
  return Math.sign(v) * (1 - Math.exp(-x * x) / (f * Math.sqrt(Math.PI)));
}

/* ---------- making them, with what can be left out left out ---------- */

const num = (v: number, text = String(v)): Node => ({ op: "num", v, text });
const ZERO = num(0);
const UNIT = num(1);
const is = (n: Node, v: number) => n.op === "num" && n.v === v;
const plus = (a: Node, b: Node): Node => (is(a, 0) ? b : is(b, 0) ? a : { op: "+", a, b });
const minus = (a: Node, b: Node): Node => (is(b, 0) ? a : is(a, 0) ? less(b) : { op: "-", a, b });
const less = (a: Node): Node => (is(a, 0) ? ZERO : a.op === "neg" ? a.a : { op: "neg", a });
const times = (a: Node, b: Node): Node => (is(a, 0) || is(b, 0) ? ZERO : is(a, 1) ? b : is(b, 1) ? a : { op: "*", a, b });
const over = (a: Node, b: Node): Node => (is(a, 0) ? ZERO : is(b, 1) ? a : { op: "/", a, b });
const power = (a: Node, b: Node): Node => (is(b, 1) ? a : is(b, 0) ? UNIT : { op: "^", a, b });
const one = (f: One, a: Node): Node => ({ op: "one", f, a });
const more = (f: More, ...of: Node[]): Node => ({ op: "more", f, of });

/* ---------- reading ---------- */

/** What is wrong with a formula, in words. */
export class Unclear extends Error {}

interface Token {
  kind: "num" | "name" | "sign";
  text: string;
  v?: number;
}

const DIGITS = "\u2070\u00b9\u00b2\u00b3\u2074\u2075\u2076\u2077\u2078\u2079";
/** Signs that word processors and phones put in place of the ones on a keyboard. */
const tidy = (s: string): string =>
  s
    .replace(/[\u2212\u2013\u2010\u2011]/g, "-")
    .replace(/[\u00d7\u00b7\u22c5\u2217\u2022]/g, "*")
    .replace(/\u00f7/g, "/")
    .replace(/\*\*/g, "^")
    .replace(/[\u2080-\u2089]/g, (d) => String(d.charCodeAt(0) - 0x2080))
    .replace(new RegExp(`\u207b?[${DIGITS}]+`, "g"), (d) => `^${d.startsWith("\u207b") ? "(-" : ""}${[...d].map((c) => (DIGITS.includes(c) ? DIGITS.indexOf(c) : "")).join("")}${d.startsWith("\u207b") ? ")" : ""}`)
    .replace(/[[{]/g, "(")
    .replace(/[\]}]/g, ")")
    // the two characters that look like a Greek mu and an ohm
    .replace(/\u00b5/g, "\u03bc")
    .replace(/\u2126/g, "\u03a9");

function cut(s: string): Token[] {
  const out: Token[] = [];
  const of = /\s+|(\d+\.?\d*(?:[eE][-+]?\d+)?|\.\d+(?:[eE][-+]?\d+)?)|([\p{L}_][\p{L}\p{N}_]*)|([-+*/^(),])|(.)/guy;
  for (const [, n, name, sign, other] of s.matchAll(of)) {
    if (n !== undefined) out.push({ kind: "num", text: n, v: Number(n) });
    else if (name !== undefined) out.push({ kind: "name", text: name });
    else if (sign !== undefined) out.push({ kind: "sign", text: sign });
    else if (other !== undefined) throw new Unclear(other === "=" ? "There can only be one = in a formula." : `\u201c${other}\u201d can\u2019t be used in a formula.`);
  }
  return out;
}

/** What was typed, understood. */
export interface Formula {
  /** The right side. */
  body: Node;
  /** What stands on the left of the =, "y" if there is nothing. */
  left: string;
  /** The variable, where the left side names it, as in I(t) = \u2026 */
  of?: string;
  /** All names on the right, in the order in which they turn up. */
  names: string[];
}

function parse(tokens: Token[]): Node {
  let at = 0;
  const next = () => tokens[at];
  const sign = (s: string) => next()?.kind === "sign" && next().text === s && Boolean(++at);
  /** How deep the brackets around several arguments go, inside of which a comma means something. */
  const where = () => (at >= tokens.length ? "at the end" : `before \u201c${next().text}\u201d`);

  function sum(): Node {
    let a = product();
    for (;;) {
      if (sign("+")) a = { op: "+", a, b: product() };
      else if (sign("-")) a = { op: "-", a, b: product() };
      else return a;
    }
  }
  function product(): Node {
    let a = signed();
    for (;;) {
      if (sign("*")) a = { op: "*", a, b: signed() };
      else if (sign("/")) a = { op: "/", a, b: signed() };
      else {
        const [had, now] = [tokens[at - 1], next()];
        if (now && (now.kind !== "sign" || now.text === "(")) throw new Unclear(`Put * between \u201c${had.text}\u201d and \u201c${now.text}\u201d.`);
        return a;
      }
    }
  }
  // -x^2 is -(x^2), as in a paper, and 2^-x needs no brackets
  function signed(): Node {
    if (sign("-")) return { op: "neg", a: signed() };
    if (sign("+")) return signed();
    const a = atom();
    return sign("^") ? { op: "^", a, b: signed() } : a;
  }
  function atom(): Node {
    if (sign("(")) {
      const a = sum();
      if (!sign(")")) throw new Unclear(next()?.text === "," ? comma() : `A closing bracket is missing ${where()}.`);
      return a;
    }
    const t = next();
    if (!t) throw new Unclear("Something is missing at the end.");
    if (t.kind === "sign") throw new Unclear(at ? `Something is missing between \u201c${tokens[at - 1].text}\u201d and \u201c${t.text}\u201d.` : `Something is missing before \u201c${t.text}\u201d.`);
    at++;
    if (t.kind === "num") return num(t.v!, t.text);
    if (next()?.kind === "sign" && next().text === "(") {
      if (!TYPED.has(t.text)) {
        const small = t.text.toLowerCase();
        throw new Unclear(TYPED.has(small) ? `Write ${small} in small letters.` : `There is no function called \u201c${t.text}\u201d. If it is a value to be multiplied, write ${t.text} * (\u2026).`);
      }
      return call(t.text);
    }
    if (TYPED.has(t.text)) throw new Unclear(`${t.text} needs brackets: ${t.text}(\u2026).`);
    // names that JavaScript gives to parts of every object
    if (t.text in {}) throw new Unclear(`\u201c${t.text}\u201d can\u2019t be used as a name.`);
    return t.text in FIXED ? num(FIXED[t.text], t.text === "e" ? "e" : "\u03c0") : { op: "name", name: t.text };
  }
  function call(name: string): Node {
    at++;
    const of = [sum()];
    const many = name === "min" || name === "max";
    while (many && sign(",")) of.push(sum());
    if (!sign(")")) throw new Unclear(next()?.text === "," ? comma() : `A closing bracket is missing ${where()}.`);
    if (many) {
      if (of.length < 2) throw new Unclear(`${name} needs two values with a comma between them: ${name}(a, b).`);
      return { op: "more", f: name as More, of };
    }
    if (name === "erfc") return { op: "-", a: UNIT, b: one("erf", of[0]) };
    return one((ALIAS[name] ?? name) as One, of[0]);
  }
  const comma = () => {
    const [a, b] = [tokens[at - 1], tokens[at + 1]];
    return a?.kind === "num" && b?.kind === "num" ? `Write ${a.text}.${b.text} with a point, not with a comma.` : "A comma only means something between the values of min and max.";
  };

  const all = sum();
  if (at < tokens.length) throw new Unclear(next().text === "," ? comma() : next().text === ")" ? "There is a closing bracket too many." : `Something is missing ${where()}.`);
  return all;
}

/** Read a formula, or say what is wrong with it. */
export function readFormula(typed: string): Formula | string {
  if (typed.length > LONGEST) return `This formula is longer than ${LONGEST} characters.`;
  const s = tidy(typed).trim();
  if (!s) return "Type a formula.";
  const cutAt = s.indexOf("=");
  const [before, right] = cutAt < 0 ? ["", s] : [s.slice(0, cutAt).trim(), s.slice(cutAt + 1)];
  try {
    if (cutAt >= 0 && !right.trim()) return "Something is missing after the =.";
    const side = /^([\p{L}_][\p{L}\p{N}_]*)\s*(?:\(\s*([\p{L}_][\p{L}\p{N}_]*)\s*\))?$/u.exec(before);
    if (before && (!side || TYPED.has(side[1]))) return `Only one name can stand on the left of the =. Bring the rest of \u201c${before}\u201d to the right.`;
    const body = parse(cut(right));
    const names = namesIn(body);
    const left = side?.[1] ?? "y";
    if (side && names.includes(left)) return `\u201c${left}\u201d stands on both sides of the =.`;
    return { body, left, ...(side?.[2] && { of: side[2] }), names };
  } catch (e) {
    if (e instanceof Unclear) return e.message;
    // brackets within brackets without end
    if (e instanceof RangeError) return "This formula has too many brackets.";
    throw e;
  }
}

const parts = (n: Node): Node[] => (n.op === "num" || n.op === "name" ? [] : n.op === "neg" || n.op === "one" ? [n.a] : n.op === "more" ? n.of : [n.a, n.b]);

export function namesIn(n: Node): string[] {
  const out = new Set<string>();
  const walk = (q: Node): void => {
    if (q.op === "name") out.add(q.name);
    else parts(q).forEach(walk);
  };
  walk(n);
  return [...out];
}

const has = (n: Node, name: string): boolean => (n.op === "name" ? n.name === name : parts(n).some((q) => has(q, name)));

/* ---------- working them out ---------- */

export type Values = Record<string, number | Float64Array>;

/**
 * What several formulas come to, for one value of each name or for many. Parts that they share are worked out once,
 * which is what makes slopes cheap.
 */
export function work(of: Node[], values: Values): (number | Float64Array)[] {
  const known = new Map<Node, number | Float64Array>();
  const each = (args: (number | Float64Array)[], f: (v: number[]) => number): number | Float64Array => {
    const long = args.find((v) => typeof v !== "number") as Float64Array | undefined;
    const now = args.map((v) => (typeof v === "number" ? v : 0));
    if (!long) return f(now);
    const out = new Float64Array(long.length);
    for (let i = 0; i < out.length; i++) {
      for (let k = 0; k < args.length; k++) if (typeof args[k] !== "number") now[k] = (args[k] as Float64Array)[i];
      out[i] = f(now);
    }
    return out;
  };
  const two = (op: "+" | "-" | "*" | "/" | "^", a: number | Float64Array, b: number | Float64Array): number | Float64Array => {
    if (typeof a === "number" && typeof b === "number") return op === "+" ? a + b : op === "-" ? a - b : op === "*" ? a * b : op === "/" ? a / b : a ** b;
    const n = (typeof a === "number" ? (b as Float64Array) : a).length;
    const [p, q] = [typeof a === "number" ? null : a, typeof b === "number" ? null : b];
    const [s, t] = [p ? 0 : (a as number), q ? 0 : (b as number)];
    const out = new Float64Array(n);
    if (op === "+") for (let i = 0; i < n; i++) out[i] = (p ? p[i] : s) + (q ? q[i] : t);
    else if (op === "-") for (let i = 0; i < n; i++) out[i] = (p ? p[i] : s) - (q ? q[i] : t);
    else if (op === "*") for (let i = 0; i < n; i++) out[i] = (p ? p[i] : s) * (q ? q[i] : t);
    else if (op === "/") for (let i = 0; i < n; i++) out[i] = (p ? p[i] : s) / (q ? q[i] : t);
    else if (t === 2 && p) for (let i = 0; i < n; i++) out[i] = p[i] * p[i];
    else for (let i = 0; i < n; i++) out[i] = (p ? p[i] : s) ** (q ? q[i] : t);
    return out;
  };
  const get = (n: Node): number | Float64Array => {
    if (n.op === "num") return n.v;
    if (n.op === "name") return values[n.name] ?? NaN;
    const had = known.get(n);
    if (had !== undefined) return had;
    let v: number | Float64Array;
    if (n.op === "neg") {
      const a = get(n.a);
      v = typeof a === "number" ? -a : a.map((q) => -q);
    } else if (n.op === "one") {
      const [a, f] = [get(n.a), ONE[n.f]];
      if (typeof a === "number") v = f(a);
      else {
        v = new Float64Array(a.length);
        for (let i = 0; i < a.length; i++) v[i] = f(a[i]);
      }
    } else if (n.op === "more") v = each(n.of.map(get), MORE[n.f]);
    else v = two(n.op, get(n.a), get(n.b));
    known.set(n, v);
    return v;
  };
  return of.map(get);
}

/* ---------- slopes ---------- */

const TWO = num(2);

/** How a formula changes with one of its names. */
export function slope(n: Node, by: string): Node {
  if (!has(n, by)) return ZERO;
  if (n.op === "name") return UNIT;
  if (n.op === "neg") return less(slope(n.a, by));
  if (n.op === "one") return times(outer(n.f, n.a, n), slope(n.a, by));
  if (n.op === "more") {
    // the largest of three is the larger of one and the largest of the others
    const [a, ...rest] = n.of;
    const b = rest.length > 1 ? more(n.f, ...rest) : rest[0];
    return n.f === "max" ? more("pick", a, b, slope(a, by), slope(b, by)) : more("pick", b, a, slope(a, by), slope(b, by));
  }
  if (n.op === "num") return ZERO;
  const { a, b } = n;
  const [da, db] = [slope(a, by), slope(b, by)];
  if (n.op === "+") return plus(da, db);
  if (n.op === "-") return minus(da, db);
  if (n.op === "*") return plus(times(da, b), times(a, db));
  // the quotient itself is known already
  if (n.op === "/") return over(minus(da, times(n, db)), b);
  const first = is(da, 0) ? ZERO : times(times(b, power(a, b.op === "num" ? num(b.v - 1) : minus(b, UNIT))), da);
  return plus(first, is(db, 0) ? ZERO : times(more("powln", a, b), db));
}

function outer(f: One, a: Node, whole: Node): Node {
  switch (f) {
    case "exp": return whole;
    case "ln": return over(UNIT, a);
    case "log": return over(num(1 / Math.LN10), a);
    case "log2": return over(num(1 / Math.LN2), a);
    case "sqrt": return over(num(0.5), whole);
    case "abs": return one("sign", a);
    case "sin": return one("cos", a);
    case "cos": return less(one("sin", a));
    case "tan": return plus(UNIT, power(whole, TWO));
    case "asin": return over(UNIT, one("sqrt", minus(UNIT, power(a, TWO))));
    case "acos": return less(over(UNIT, one("sqrt", minus(UNIT, power(a, TWO)))));
    case "atan": return over(UNIT, plus(UNIT, power(a, TWO)));
    case "sinh": return one("cosh", a);
    case "cosh": return one("sinh", a);
    case "tanh": return minus(UNIT, power(whole, TWO));
    case "erf": return times(num(2 / Math.sqrt(Math.PI)), one("exp", less(power(a, TWO))));
    case "sign": return ZERO;
  }
}

/** The names that a formula is a straight line in, all of them together: a and c in a exp(\u2212x/t) + c. */
export function straight(n: Node, names: string[]): string[] {
  const out: string[] = [];
  for (const name of names) {
    const s = slope(n, name);
    if (!has(s, name) && !out.some((o) => has(s, o))) out.push(name);
  }
  return out;
}

/** All numbers in a formula. */
export const numbersIn = (n: Node): number[] => (n.op === "num" ? [n.v] : parts(n).flatMap(numbersIn));

/** Names that are added to an angle, such as f in cos(2\u03c0x/p + f). A whole turn more or less changes nothing. */
export function phases(n: Node): string[] {
  const out = new Set<string>();
  const walk = (q: Node, angle: boolean): void => {
    if (angle && q.op === "name") out.add(q.name);
    else if (q.op === "+" || q.op === "-") [q.a, q.b].forEach((c) => walk(c, angle));
    else if (q.op === "neg") walk(q.a, angle);
    else parts(q).forEach((c) => walk(c, q.op === "one" && (q.f === "sin" || q.f === "cos")));
  };
  walk(n, false);
  return [...out];
}

/* ---------- writing ---------- */

const GREEK: Record<string, string> = {
  alpha: "\u03b1", beta: "\u03b2", gamma: "\u03b3", delta: "\u03b4", epsilon: "\u03b5", eps: "\u03b5", zeta: "\u03b6", eta: "\u03b7", theta: "\u03b8", kappa: "\u03ba", lambda: "\u03bb", mu: "\u03bc", nu: "\u03bd", xi: "\u03be", rho: "\u03c1", sigma: "\u03c3", tau: "\u03c4", phi: "\u03c6", chi: "\u03c7", psi: "\u03c8", omega: "\u03c9",
  Gamma: "\u0393", Delta: "\u0394", Theta: "\u0398", Lambda: "\u039b", Sigma: "\u03a3", Phi: "\u03a6", Psi: "\u03a8", Omega: "\u03a9",
};
/** Names that are always written with a small part, such as Km and Vmax. */
const SPLIT = /^(?:([A-Za-z])(max|min|obs|cat|eff|sat|inf|tot|eq)|(K)([a-zA-Z]|sv|SV)|(E)([abgF])|(T)([cgm]))$/;

/** A name as it is written in a paper: tau1 is \u03c4 with a small 1. */
export function symbol(name: string): string {
  const m = /^(.*?[^_\d])_?(\d+)$/.exec(name) ?? /^([^_]+)_(.+)$/.exec(name) ?? SPLIT.exec(name)?.filter(Boolean);
  const [main, small] = m ? [m[1], m[2]] : [name, ""];
  const greek = (s: string) => GREEK[s] ?? s;
  return `${greek(main).replaceAll("_", " ")}${small && `_{${small === "inf" ? "\u221e" : greek(small).replaceAll("_", " ")}}`}`;
}

export interface Writing {
  /** How a name is written. */
  name(name: string): string;
  /** Between values that are multiplied, where the names alone don't tell them apart. */
  times?: boolean;
}

/** 0 for a sum, 1 for a product, 2 for a power, 3 for what holds together by itself. */
type Written = { text: string; rank: 0 | 1 | 2 | 3; /** A minus stands in front of all of it. */ minus?: true };

/** A formula as it is written in a paper, with `_{}` and `^{}`. */
export function writeFormula(n: Node, o: Writing = { name: symbol }): string {
  return write(n, { ...o, done: new Map() }).text;
}

const MINUS = "\u2212";
const marked = (s: string) => /[_^]\{/.test(s);
const number = (n: { v: number; text: string }): string => {
  const [m, p] = n.text.toLowerCase().split("e");
  if (n.text === "e" || p === undefined) return n.text;
  return `${m} \u00d7 10^{${String(Number(p)).replace("-", MINUS)}}`;
};

/** What is written already is kept. A part is looked at more than once, and without this every bracket would double the work. */
type Under = Writing & { done: Map<Node, Written> };

function write(n: Node, o: Under): Written {
  const had = o.done.get(n);
  if (had) return had;
  const w = written(n, o);
  o.done.set(n, w);
  return w;
}

function written(n: Node, o: Under): Written {
  const inside = (q: Node, least: number): string => {
    const w = write(q, o);
    return w.rank < least ? `(${w.text})` : w.text;
  };
  if (n.op === "num") return { text: number(n), rank: /\u00d7/.test(number(n)) ? 1 : 3 };
  if (n.op === "name") {
    const text = o.name(n.name);
    return text.startsWith(MINUS) ? { text, rank: 0, minus: true } : { text, rank: text.includes("\u00d7") ? 1 : 3 };
  }
  if (n.op === "neg") return { text: `${MINUS}${inside(n.a, 1)}`, rank: 0, minus: true };
  if (n.op === "+") return { text: `${write(n.a, o).text} + ${write(n.b, o).text.startsWith(MINUS) ? inside(n.b, 1) : write(n.b, o).text}`, rank: 0 };
  if (n.op === "-") return { text: `${write(n.a, o).text} ${MINUS} ${inside(n.b, 1)}`, rank: 0 };
  if (n.op === "*" || n.op === "/") {
    // -x/t is read as (-x)/t, and written with the minus in front of all of it
    const first = write(n.a, o);
    const own = first.minus ? first.text.slice(1) : first.text;
    // (a/b) x isn't a/b x, which some would read as a/(b x)
    const left = n.a.op === "/" || (n.a.op === "neg" && n.a.a.op === "/" && write(n.a.a, o).rank > 0) || (!first.minus && first.rank < 1) ? `(${own})` : own;
    let text: string;
    if (n.op === "/") text = `${left}${o.times ? " / " : "/"}${inside(n.b, 2)}`;
    else {
      const right = inside(n.b, 1);
      const dot = o.times || /^[\d.]/.test(right) || right.startsWith("|") || left.endsWith("|");
      const close = /^[\d.]{1,3}$/.test(left) && n.b.op !== "one" && /^[\p{L}(]/u.test(right);
      text = `${left}${dot ? " \u00d7 " : close ? "" : " "}${right}`;
    }
    return first.minus ? { text: `${MINUS}${text}`, rank: 0, minus: true } : { text, rank: 1 };
  }
  if (n.op === "more") return { text: `${n.f}(${n.of.map((q) => write(q, o).text).join(", ")})`, rank: 3 };
  if (n.op === "one") {
    const { text, rank } = write(n.a, o);
    if (n.f === "exp") return marked(text) || text.length > 24 ? { text: `exp(${text})`, rank: 3 } : { text: `e${raised(n.a, o, true)}`, rank: 2 };
    if (n.f === "sqrt") return { text: rank === 3 && !text.startsWith("|") ? `\u221a${text}` : `\u221a(${text})`, rank: 3 };
    if (n.f === "abs") return { text: `|${text}|`, rank: 3 };
    return { text: `${n.f === "log" ? "log_{10}" : n.f === "log2" ? "log_{2}" : n.f}(${text})`, rank: 3 };
  }
  // a power of a function has brackets around it, as sin(x)^2 can be read in two ways
  return { text: `${n.a.op === "one" || n.a.op === "more" ? `(${write(n.a, o).text})` : inside(n.a, 3)}${raised(n.b, o, false)}`, rank: 2 };
}

/** What stands up. Small letters can't have smaller ones of their own, so then it stays on the line after a ^. */
function raised(n: Node, o: Under, bare: boolean): string {
  const w = write(n, o);
  const simple = bare || w.rank === 3 || (n.op === "neg" && write(n.a, o).rank === 3);
  return marked(w.text) ? `^(${w.text})` : `^{${simple ? w.text : `(${w.text})`}}`;
}
