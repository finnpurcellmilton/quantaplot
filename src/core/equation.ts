import { compose, isGroup, isSymbol, massOfCounts, numberOf, type Composition, type Counts } from "./formula";

/*
 * Chemical equations as people type them, such as "2 H2 + O2 -> 2 H2O". Numbers after letters become subscripts,
 * signs at the end charges, and text in square brackets after an arrow goes over and under it. A name in curly
 * brackets stands for a drawn structure.
 */

/** A stretch of text with one look. */
export interface Bit {
  text: string;
  script?: "sub" | "super";
  italic?: boolean;
}

export interface Word {
  /** Numbers before the symbol, above and below: a mass number, or 1 for a singlet. */
  pre?: { sup: string; sub: string };
  bits: Bit[];
}

export interface Species {
  kind: "species";
  /** As typed, or empty. */
  coefficient: string;
  /** Where the coefficient stands in the text, or would. */
  at: [from: number, to: number];
  words: Word[];
  state: string;
  /** A gas that leaves, or a solid that settles. */
  mark?: "\u2191" | "\u2193";
  /** The name of a drawn structure that stands here. */
  structure?: string;
  /** As typed, without its number. */
  typed: string;
  /** What it is made of, or null when it isn't a formula. */
  formula: Composition | null;
  charge?: number;
  /** Counts for nothing in a balance: light and heat. */
  energy?: boolean;
  /** A letter in it that stands for a number. */
  open?: string;
  nuclear?: { mass: number; number: number };
}

export type ArrowType = "right" | "left" | "both" | "forward" | "back" | "resonance" | "retro" | "no" | "dashed" | "equals";

export interface Arrow {
  kind: "arrow";
  type: ArrowType;
  over: Word[];
  under: Word[];
  typed: { over: string; under: string };
  at: [from: number, to: number];
}

/** Text after a semicolon, such as an enthalpy. */
export interface Aside {
  kind: "aside";
  words: Word[];
}

export type Part = Species | Arrow | Aside | { kind: "plus" };

export interface Line {
  parts: Part[];
}

export interface Equation {
  lines: Line[];
  /** Ambiguous things, and how they were read. */
  notes: string[];
}

/** Every way to type each arrow, the one that is written back first. */
export const ARROWS: Record<ArrowType, string[]> = {
  forward: ["<=>>"],
  back: ["<<=>"],
  both: ["<=>", "\u21cc", "\u21c4", "\u21c6"],
  resonance: ["<->", "<-->", "\u2194", "\u27f7"],
  no: ["-/->", "-x->", "\u219b"],
  dashed: ["-->", "\u21e2"],
  right: ["->", "\u2192", "\u27f6"],
  left: ["<-", "<--", "\u2190", "\u27f5"],
  retro: ["=>", "\u21d2"],
  equals: ["="],
};
const TYPED = Object.entries(ARROWS)
  .flatMap(([type, list]) => (type === "equals" ? [] : list.map((s) => [s, type as ArrowType] as const)))
  .sort((a, b) => b[0].length - a[0].length);

const GREEK: Record<string, string> = Object.fromEntries(
  "alpha \u03b1 beta \u03b2 gamma \u03b3 delta \u03b4 epsilon \u03b5 zeta \u03b6 eta \u03b7 theta \u03b8 kappa \u03ba lambda \u03bb mu \u03bc nu \u03bd xi \u03be pi \u03c0 rho \u03c1 sigma \u03c3 tau \u03c4 phi \u03c6 chi \u03c7 psi \u03c8 omega \u03c9 Gamma \u0393 Delta \u0394 Theta \u0398 Lambda \u039b Sigma \u03a3 Phi \u03a6 Psi \u03a8 Omega \u03a9 circ \u00b0 degree \u00b0 cdot \u00b7 bullet \u2022 times \u00d7"
    .split(" ")
    .reduce<[string, string][]>((all, v, i, list) => (i % 2 ? all : [...all, [v, list[i + 1]]]), []),
);

const SUBS = "\u2080\u2081\u2082\u2083\u2084\u2085\u2086\u2087\u2088\u2089";
const SUPERS = "\u2070\u00b9\u00b2\u00b3\u2074\u2075\u2076\u2077\u2078\u2079";
/** Text copied from elsewhere, with its small characters written out: SO₄²⁻ becomes SO_4^2-. */
export function spelled(text: string): string {
  const run = (s: string, set: string) => [...s].map((c) => (c === "\u207a" || c === "\u208a" ? "+" : c === "\u207b" || c === "\u208b" ? "-" : c === "\u207f" || c === "\u2099" ? "n" : c === "\u2093" ? "x" : String(set.indexOf(c)))).join("");
  return text
    .replace(/[\u2080-\u2089\u208a\u208b\u2093\u2099]+/g, (s) => (/^[\u2080-\u2089]+$/.test(s) ? run(s, SUBS) : `_{${run(s, SUBS)}}`))
    .replace(/[\u2070\u00b9\u00b2\u00b3\u2074-\u2079\u207a\u207b\u207f]+/g, (s) => `^{${run(s, SUPERS)}}`);
}

const STATE = /\((s|l|g|aq|cr|am|sol|solv|surr|ads|surf|vap|gas|liq|solid)\)$/;
const minus = (s: string) => s.replace(/-/g, "\u2212");
export const METAL = /^(Li|Be|Na|Mg|Al|K|Ca|Sc|Ti|V|Cr|Mn|Fe|Co|Ni|Cu|Zn|Ga|Ge|Rb|Sr|Y|Zr|Nb|Mo|Tc|Ru|Rh|Pd|Ag|Cd|In|Sn|Sb|Cs|Ba|La|Ce|Pr|Nd|Pm|Sm|Eu|Gd|Tb|Dy|Ho|Er|Tm|Yb|Lu|Hf|Ta|W|Re|Os|Ir|Pt|Au|Hg|Tl|Pb|Bi|Po|Ra|Ac|Th|Pa|U|Np|Pu|Am|Cm|Ln|M)$/;
/** Bare numbers and signs after an element that is no metal, and what else they could mean. */
const NONMETAL: Record<string, [asCharge: boolean, name: string, other: string]> = {
  "O2-": [true, "oxide", "O2^-"], "S2-": [true, "sulfide", "S2^-"], "Se2-": [true, "selenide", "Se2^-"], "Te2-": [true, "telluride", "Te2^-"], "P3-": [true, "phosphide", "P3^-"], "As3-": [true, "arsenide", "As3^-"],
  "N3-": [false, "azide", "N^3-"], "I3-": [false, "triiodide", "I^3-"],
};
/** Solvents and salts that crystals hold, after a full stop that could also be a decimal point. */
const HELD = /^\.(?=(?:\d+(?:\.\d+)?|\d\/\d|[nxy])?(?:H2O|D2O|MeOH|EtOH|HCl|HBr|THF|DMF|DMSO|MeCN|NH3|Et2O|CH2Cl2|CHCl3))/;

interface Read {
  word: Word;
  formula: Composition | null;
  charge?: number;
  energy?: boolean;
  open?: string;
  nuclear?: { mass: number; number: number };
  note?: string;
}

/** The text of `{...}` or the single thing after `^` or `_`. */
function script(s: string, at: number): { text: string; end: number } {
  if (s[at] === "{") {
    const end = s.indexOf("}", at);
    if (end > 0) return { text: s.slice(at + 1, end), end: end + 1 };
  }
  const m = /^(?:\d*[+\u2212-](?![A-Za-z\d])|[+\u2212-]\d+|\d+[a-z]?(?=[A-Z[(]|$)|[a-z]{2,4}(?![A-Za-z])|\d+|[IVX]+(?![a-z])|\\[A-Za-z]+|[^\s])/.exec(s.slice(at));
  const text = m?.[0] ?? "";
  return { text, end: at + text.length };
}

/** A small number or letter, in italics where it stands for a number that isn't known. */
const small = (text: string, kind: "sub" | "super"): Bit[] =>
  kind === "sub" && /[nmxyz]/.test(text) && /^[\dnmxyz+\u2212\u2013/.-]+$/.test(text)
    ? [...minus(text).matchAll(/[a-z]+|[^a-z]+/g)].map(([v]): Bit => (/[a-z]/.test(v) ? { text: v, script: kind, italic: true } : { text: v, script: kind }))
    : [{ text: minus(greek(text)), script: kind }];
const greek = (s: string) => s.replace(/\\([A-Za-z]+) ?/g, (all, name: string) => GREEK[name] ?? all);

const chargeOf = (s: string): number | undefined => {
  const m = /^(\d*)([+-])(\d*)$/.exec(s.replace(/\u2212/g, "-"));
  return m && !(m[1] && m[3]) ? Number(m[1] || m[3] || 1) * (m[2] === "+" ? 1 : -1) : undefined;
};

/** Letters that stand for a quantity, which are in italics: k1, K_a, ΔH°, E_a. */
function quantity(s: string): Bit[] | null {
  const change = /^(\u0394(?:_(?:\{[^{}]*\}|[a-z]))?)([HGSUE])(?![A-Z])(.*)$/.exec(s);
  if (change) return [...marked(change[1]), { text: change[2], italic: true }, ...marked(change[3].replace(/^[a-z]+/, "_{$&}"))];
  const constant = /^(k)(-?\d|_.+)?$/.exec(s) ?? /^([KE])(_\{?[a-z]+\}?.*|\u00b0.*)$/.exec(s);
  return constant && [{ text: constant[1], italic: true }, ...marked((constant[2] ?? "").replace(/^-?\d$/, "_{$&}"))];
}

/** Read one word: a formula with its numbers and charge, or plain text. */
function readWord(typed: string): Read {
  const quoted = /^"([^"]*)"(.*)$/.exec(typed);
  let s = quoted ? quoted[2] : typed;
  if (quoted) {
    const rest = s ? readWord(s).word.bits : [];
    return { word: { bits: [...marked(quoted[1]), ...rest] }, formula: null };
  }
  if (s === "hv" || s === "h\u03bd" || s === "h\\nu") return { word: { bits: [{ text: "h\u03bd", italic: true }] }, formula: null, energy: true };

  const [one, two, ...others] = s.split("/").map(quantity);
  if (one && two !== null && !others.length) return { word: { bits: [...one, ...(two ? [{ text: "/" }, ...two] : [])] }, formula: null };

  // concentrations, as in [Ag+][Cl-]
  const amount = /^(.*?)\[([^[\]]*[A-Za-z\d)][+\u2212-])\](.*)$/.exec(s);
  if (amount) {
    const bits = (t: string) => (t ? readWord(t).word.bits : []);
    return { word: { bits: [...bits(amount[1]), { text: "[" }, ...bits(amount[2]), { text: "]" }, ...bits(amount[3])] }, formula: null };
  }

  // punctuation belongs to the sentence
  const tail = /[,;:]+$/.exec(s)?.[0] ?? "";
  s = s.slice(0, s.length - tail.length);
  const end: Bit[] = tail ? [{ text: tail }] : [];

  let pre: Word["pre"];
  const before = /^(?:\^(?:\{([^{}]*)\}|(\d+m?))(?:_(?:\{([^{}]*)\}|(-?\d+)))?|_(?:\{([^{}]*)\}|(-?\d+))\^(?:\{([^{}]*)\}|(\d+m?)))(?=\S)/.exec(s);
  if (before) {
    pre = { sup: minus(before[1] ?? before[2] ?? before[7] ?? before[8] ?? ""), sub: minus(before[3] ?? before[4] ?? before[5] ?? before[6] ?? "") };
    s = s.slice(before[0].length);
  }
  const nuclear = pre && /^\d+$/.test(pre.sup) && /^\u2212?\d+$/.test(pre.sub) ? { mass: Number(pre.sup), number: Number(pre.sub.replace("\u2212", "-")) } : undefined;

  // the form of a solid, as in \alpha-Fe2O3, and a radical written with its dot in front
  const form = /^(?:\\[a-z]+|[\u03b1-\u03c9])-(?=[A-Z])/.exec(s)?.[0] ?? /^(?:\.|\u2022)(?=[A-Z])/.exec(s)?.[0] ?? "";
  s = s.slice(form.length);

  // words such as "heat", "nm" and "4-nitrophenol" are left as they are
  const particle = /^(e|h|p)(\^?\{?[+\u2212-]\}?)$/.exec(s);
  if (particle) {
    const plus = particle[2].includes("+");
    return { word: { pre, bits: [{ text: particle[1] }, { text: plus ? "+" : "\u2212", script: "super" }, ...end] }, formula: { counts: new Map(), unknown: new Set() }, charge: plus ? 1 : -1, nuclear };
  }
  const chemical = /^[[({]*(?:\^(?:\{\d+\}|\d+)(?=[A-Z]))?(?:[A-Z]|\\?[\u03b1-\u03c9]|\u2022)/.test(s) || isGroup(s.replace(/[\d^_{}+-]+$/, "")) || (/^[a-z]?(?:-|(?=[A-Z]))/.test(s) && isGroup(/^[a-z]-?[A-Z][a-z]+/.exec(s)?.[0] ?? ""));
  if (!chemical) {
    const bits = marked(s.replace(/^-(?=\d)/, "\u2212"));
    return { word: { pre, bits: [...bits, ...end] }, formula: null, energy: /^(heat|light|energy|\\Delta|\u0394|\\gamma|\u03b3)$/.test(s), nuclear };
  }

  // the end of the word first: a star for an excited state, a dot for a radical, and the charge
  const last: Bit[] = [];
  let charge: number | undefined;
  let note: string | undefined;
  for (;;) {
    const star = /(?:\^\{?)?(\*|\u2022|(?<=\^\{?)\.)\}?$/.exec(s);
    if (star && s.length > star[0].length && !/Cp\*$/.test(s)) {
      last.unshift({ text: star[1] === "." ? "\u2022" : star[1], script: "super" });
      s = s.slice(0, -star[0].length);
      continue;
    }
    if (charge !== undefined) break;
    const set = /\^(?:\{(\d*[+\u2212-]\d*)([*\u2022]?)\}|(\d*[+\u2212-]))$/.exec(s);
    if (set) {
      if (set[2]) last.unshift({ text: set[2], script: "super" });
      const v = set[1] ?? set[3];
      charge = chargeOf(v);
      last.unshift({ text: minus(v), script: "super" });
      s = s.slice(0, -set[0].length);
      continue;
    }
    const bare = /^(.*?)(\d*)([+\u2212-])$/.exec(s);
    if (!bare?.[1] || /[_^]\{?$/.test(bare[1])) break;
    const [, body, digits, sign] = bare;
    const plain = digits ? `${body}${digits}${sign.replace("\u2212", "-")}` : "";
    let n = "";
    if (/\]$/.test(body)) n = digits;
    else if (isSymbol(body) || METAL.test(body)) {
      const known = NONMETAL[plain];
      if (METAL.test(body)) {
        n = digits.slice(-1);
        if (digits.length > 1) note = `${plain} was read as ${body}${digits.slice(0, -1)} with a charge of ${n}${sign}.`;
      }
      else if (known) {
        if (known[0]) n = digits;
        note = `${plain} was read as ${known[1]}. For the other ion, write ${known[2]}.`;
      }
    } else if (digits.length > 1 && digits.slice(0, -1) !== "1" && /[2-4]$/.test(digits) && (!/[HC]$/.test(body) || digits.length > 2)) {
      n = digits.slice(-1);
      note = `${plain} was read as ${body}${digits.slice(0, -1)} with a charge of ${n}${sign}. Write ${body}${digits.slice(0, -1)}^${n}${sign.replace("\u2212", "-")} to be sure.`;
    }
    charge = Number(n || 1) * (sign === "+" ? 1 : -1);
    last.unshift({ text: `${n}${sign === "+" ? "+" : "\u2212"}`, script: "super" });
    s = s.slice(0, s.length - 1 - n.length);
  }

  const spelt = shares(s);
  if (spelt) {
    note = [note, `${s} was read as ${spelt}.`].filter(Boolean).join(" ");
    s = spelt;
  }

  // the rest from left to right
  const bits: Bit[] = form ? [{ text: greek(form).replace(".", "\u2022") }] : [];
  const say = (text: string) => {
    const before = bits.at(-1);
    if (before && !before.script && !before.italic) before.text += text;
    else bits.push({ text });
  };
  /** The same without markup, for counting atoms, in parts that were joined by a dot. An atom with a mass number is <13C>. */
  const parts = [""];
  let countable = true;
  let open: string | undefined;
  let [depth, inner] = [0, 0];
  /** The element that a number in front of it is the mass number of. In ¹O₂ the number is too small for that. */
  const labelled = (mass: string, from: number): string => {
    const two = /^[A-Z][a-z]?/.exec(s.slice(from))?.[0] ?? "";
    const element = isSymbol(two) ? two : two.slice(0, 1);
    if (!/^\d+m?$/.test(mass) || !isSymbol(element) || parseInt(mass) < numberOf(element)) return "";
    say(element);
    parts[parts.length - 1] += `<${mass}${element}>`;
    return element;
  };
  for (let i = pre ? labelled(pre.sup, 0).length : 0; i < s.length; ) {
    const c = s[i];
    depth += /[([]/.test(c) ? 1 : /[)\]]/.test(c) ? -1 : 0;
    if (c === "_" || c === "^") {
      const { text, end } = script(s, i + 1);
      if (text) bits.push(...small(text, c === "_" ? "sub" : "super"));
      if (c === "_") {
        if (/^\d+(\.\d+)?$/.test(text)) parts[parts.length - 1] += text;
        else {
          countable = false;
          open ??= /[nmxyz\u03b4]/.exec(text)?.[0];
        }
      } else if (chargeOf(text) !== undefined) {
        // one ion of a salt, unless it is in brackets, where it can count several times
        if (depth) countable = false;
        else inner += chargeOf(text)!;
      }
      i = Math.max(end, i + 1);
      if (c === "^") i += labelled(text, i).length;
      continue;
    }
    const held = HELD.exec(s.slice(i));
    if (held || ((c === "\u00b7" || c === "*") && i)) {
      say("\u00b7");
      parts.push("");
      const n = /^(?:\d+(?:\.\d+)?(?:\/\d+)?|[nxy](?=[A-Z]))/.exec(s.slice(i + 1))?.[0] ?? "";
      if (n) {
        if (/[a-z]/.test(n)) bits.push({ text: n, italic: true });
        else say(n);
        const [a, b = "1"] = n.split("/");
        if (/[a-z]/.test(n)) [countable, open] = [false, n];
        else parts[parts.length - 1] = `${Number(a) / Number(b)}|`;
      }
      i += 1 + n.length;
      continue;
    }
    const digits = /^\d+(?:\.\d+)?/.exec(s.slice(i))?.[0].replace(/\.\d+$/, (d) => (HELD.test(d + s.slice(i).replace(/^\d+\.\d+/, "")) ? "" : d));
    if (digits) {
      const follows = i > 0 && /[A-Za-z)\]}\u03b1-\u03c9]/.test(s[i - 1]);
      if (follows) bits.push({ text: digits, script: "sub" });
      else say(digits);
      parts[parts.length - 1] += digits;
      i += digits.length;
      continue;
    }
    if (c === "\\") {
      const name = /^\\[A-Za-z]+ ?/.exec(s.slice(i))?.[0] ?? c;
      say(greek(name));
      countable = false;
      i += name.length;
      continue;
    }
    if (c === "'") {
      const primes = /^'+/.exec(s.slice(i))![0];
      say(["\u2032", "\u2033"][primes.length - 1] ?? primes);
      parts[parts.length - 1] += primes;
      i += primes.length;
      continue;
    }
    if (c === "-" || c === "#") say(c === "-" ? "\u2013" : "\u2261");
    else say(c);
    if (c === "/" || c === "@") countable = false;
    parts[parts.length - 1] += c;
    i++;
  }

  const counts: Counts = new Map();
  const labels: Counts = new Map();
  const unknown = new Set<string>();
  let fine = countable && parts.some(Boolean);
  for (const p of fine ? parts : []) {
    const [, times, body] = /^(?:([\d.]+)\|)?(.*)$/.exec(p)!;
    const c = compose(body);
    if (!c) {
      fine = false;
      break;
    }
    for (const [from, to] of [[c.counts, counts], [c.labels ?? [], labels]] as const) for (const [k, n] of from) to.set(k, (to.get(k) ?? 0) + n * Number(times ?? 1));
    for (const u of c.unknown) unknown.add(u);
  }
  return { word: { pre, bits: [...bits, ...last, ...end] }, formula: fine ? { counts, unknown, ...(labels.size && { labels }) } : null, charge: fine ? (charge ?? 0) + inner : charge, open, nuclear, note };
}

/** A share in an alloy, such as x or 1-x. */
const SHARE = /^(?:\d*[xyz]|\d+(?:\.\d+)?(?=[+\u2212\u2013-]\d*[xyz\u03b4]))(?:[+\u2212\u2013-]\d*[xyz\u03b4])*(?![a-z])/;

/** ZnxCd1-xS as Zn_xCd_{1-x}S, or nothing where the word isn't an alloy. One element with an x can be a word, such as Ox. */
function shares(s: string): string | undefined {
  let [out, elements, x] = ["", 0, false];
  for (let i = 0; i < s.length; ) {
    const two = /^[A-Z][a-z]?/.exec(s.slice(i))?.[0] ?? "";
    const piece = isSymbol(two) ? two : isSymbol(two.slice(0, 1)) ? two[0] : /^[()[\]/@:\u00b7]/.exec(s.slice(i))?.[0];
    if (!piece) return undefined;
    i += piece.length;
    out += piece;
    if (/^[A-Z]/.test(piece)) elements++;
    else if (!/[)\]]/.test(piece)) continue;
    const share = SHARE.exec(s.slice(i))?.[0];
    if (share) out += share.length === 1 ? `_${share}` : `_{${share}}`;
    x ||= /x|\d[+\u2212\u2013-]/.test(share ?? "");
    const number = share ? "" : (/^\d+(?:\.\d+)?/.exec(s.slice(i))?.[0] ?? "");
    out += number;
    i += (share ?? number).length;
  }
  return x && elements > 1 ? out : undefined;
}

/** Plain text, in which only ^ and _ and Greek letters mean something. */
function marked(s: string): Bit[] {
  const bits: Bit[] = [];
  let from = 0;
  const flush = (to: number) => to > from && bits.push({ text: greek(s.slice(from, to)).replace(/(?<=^|\s)-(?=\d)/g, "\u2212") });
  for (let i = 0; i < s.length; i++) {
    if ((s[i] !== "^" && s[i] !== "_") || i === s.length - 1) continue;
    flush(i);
    const { text, end } = script(s, i + 1);
    bits.push(...small(text, s[i] === "_" ? "sub" : "super"));
    from = end;
    i = end - 1;
  }
  flush(s.length);
  return bits;
}

/** Split at spaces that are not inside brackets or quotes. */
function split(s: string): string[] {
  const out: string[] = [];
  let [depth, quoted, from] = [0, false, 0];
  for (let i = 0; i <= s.length; i++) {
    const c = s[i];
    if (c === '"') quoted = !quoted;
    else if (!quoted && c === "{") depth++;
    else if (!quoted && c === "}") depth = Math.max(0, depth - 1);
    if (i === s.length || (!quoted && !depth && /\s/.test(c))) {
      if (i > from) out.push(s.slice(from, i));
      from = i + 1;
    }
  }
  return out;
}

/** Words that only describe, as over an arrow. */
export function readText(text: string): Word[] {
  return split(text).map((w) => {
    // a bracket that was opened in another word, as in (350 nm)
    const open = /^\((?=[^()]*$)/.exec(w)?.[0] ?? "";
    const close = /^[^()]*\)[,;]?$/.test(w) ? (/\)[,;]?$/.exec(w)?.[0] ?? "") : "";
    const { word } = readWord(w.slice(open.length, w.length - close.length) || w);
    if (!open && !close) return word;
    return { ...word, bits: [...(open ? [{ text: open }] : []), ...word.bits, ...(close ? [{ text: close }] : [])] };
  });
}

/** What a structure stands for in a balance. */
export type Known = (name: string) => { formula: Composition | null; charge: number } | undefined;

const COEFFICIENT = /^(?:(\d+(?:\.\d+)?(?:\/\d+)?|[\u00bd\u00bc\u00be]|\d*[nxy](?=\s)|\d*n(?=[A-Z[(])(?!-?(?:Bu|Pr))|\([^()\s]*[nxy][^()\s]*\)(?=\s|[A-Z]))\s*)(?=[A-Za-z[({"^_\\\u2022\u0370-\u03ff])/;

function readSpecies(text: string, start: number, known: Known, notes: string[]): Species {
  let from = start + /^\s*/.exec(text)![0].length;
  let s = text.trim();
  const m = COEFFICIENT.exec(s);
  // in "4 nitrophenol" too the number counts, but in "4-nitrophenol" it doesn't
  const coefficient = m?.[1] ?? "";
  const at: [number, number] = [from, from + (m?.[0].length ?? 0)];
  s = s.slice(m?.[0].length ?? 0);

  let mark: Species["mark"];
  const gone = /(?:\s+(\^|v)|\s*([\u2191\u2193]))$/.exec(s);
  if (gone) {
    mark = gone[1] === "^" || gone[2] === "\u2191" ? "\u2191" : "\u2193";
    s = s.slice(0, -gone[0].length).trimEnd();
  }
  const state = STATE.exec(s)?.[0] ?? "";
  if (state) s = s.slice(0, -state.length).trimEnd();
  const base = { kind: "species" as const, coefficient, at, state, mark, typed: s };

  const drawn = /^\{([^{}]+)\}$/.exec(s);
  if (drawn) {
    const name = drawn[1].trim();
    const k = known(name);
    return { ...base, words: [], structure: name, formula: k?.formula ?? null, charge: k?.charge };
  }
  const typed = split(s);
  // "SO4 2-" is one ion
  for (let i = typed.length - 1; i > 0; i--) if (/^\d*[+\u2212-]$/.test(typed[i]) && /[\w)\]]$/.test(typed[i - 1])) typed.splice(i - 1, 2, `${typed[i - 1]}^${typed[i]}`);
  const words = typed.map(readWord);
  for (const w of words) if (w.note && !notes.includes(w.note)) notes.push(w.note);
  const one = words.length === 1 ? words[0] : undefined;
  return { ...base, words: words.map((w) => w.word), formula: one?.formula ?? null, charge: one?.formula ? one.charge : undefined, energy: one?.energy, open: one?.open, nuclear: one?.nuclear };
}

/** Text in square brackets that starts at `i`, or null. */
function bracket(s: string, i: number): { text: string; end: number } | null {
  if (s[i] !== "[") return null;
  let depth = 0;
  for (let k = i; k < s.length; k++) {
    if (s[k] === "[") depth++;
    else if (s[k] === "]" && --depth === 0) return { text: s.slice(i + 1, k), end: k + 1 };
  }
  return null;
}

function readLine(s: string, start: number, known: Known, notes: string[]): Line {
  const parts: Part[] = [];
  let [depth, quoted, from] = [0, false, 0];
  const flush = (to: number) => {
    const text = s.slice(from, to);
    if (text.trim()) parts.push(readSpecies(text, start + from, known, notes));
  };
  const arrows = TYPED.some(([t]) => s.includes(t));
  for (let i = 0; i < s.length; ) {
    const c = s[i];
    if (c === '"') quoted = !quoted;
    else if (!quoted && /[[({]/.test(c)) depth++;
    else if (!quoted && /[\])}]/.test(c)) depth = Math.max(0, depth - 1);
    if (quoted || depth) {
      i++;
      continue;
    }
    if (c === ";") {
      flush(i);
      parts.push({ kind: "aside", words: readText(s.slice(i + 1)) });
      return { parts };
    }
    const arrow = TYPED.find(([t]) => s.startsWith(t, i)) ?? (!arrows && /^=(?=\s)/.test(s.slice(i)) && /\s/.test(s[i - 1] ?? "") ? (["=", "equals"] as const) : undefined);
    if (arrow) {
      flush(i);
      let end = i + arrow[0].length;
      const texts: string[] = [];
      for (let k = 0; k < 2; k++) {
        const b = bracket(s, end);
        // a complex that follows directly is no condition
        if (!b || !/^(?:\s|$|\[)/.test(s.slice(b.end))) break;
        texts.push(b.text.trim());
        end = b.end;
      }
      const [over = "", under = ""] = texts;
      parts.push({ kind: "arrow", type: arrow[1], over: readText(over), under: readText(under), typed: { over, under }, at: [start + i, start + end] });
      i = from = end;
      continue;
    }
    if (c === "+") {
      const [spaceBefore, spaceAfter] = [i === 0 || /\s/.test(s[i - 1]), i === s.length - 1 || /[\s+]/.test(s[i + 1])];
      const charge = /\^\d*$/.test(s.slice(from, i)) || (!spaceBefore && (spaceAfter || STATE.test(/^\+(\([a-z]+\))/.exec(s.slice(i))?.[1] ?? "") || TYPED.some(([t]) => s.startsWith(t, i + 1)) || /^\+[*\u2022]/.test(s.slice(i))) && !/[+\u2212-]$/.test(s.slice(from, i)));
      if (!charge) {
        flush(i);
        parts.push({ kind: "plus" });
        from = i + 1;
      }
    }
    i++;
  }
  flush(s.length);
  return { parts };
}

const nobody: Known = () => undefined;

export function readEquation(text: string, known: Known = nobody): Equation {
  const notes: string[] = [];
  const lines: Line[] = [];
  let at = 0;
  for (const l of text.split("\n")) {
    if (l.trim()) lines.push(readLine(l, at, known, notes));
    at += l.length + 1;
  }
  return { lines, notes };
}

export const speciesOf = (e: Equation): Species[] => e.lines.flatMap((l) => l.parts).filter((p) => p.kind === "species");

/** The mass of one mole, where it is known. */
export const molarMass = (s: Species): number | undefined => (s.formula?.counts.size ? massOfCounts(s.formula) : undefined);

/** The text with the arrow at that place changed. */
export function withArrow(text: string, a: Arrow, change: { type?: ArrowType; over?: string; under?: string }): string {
  const { type, over, under } = { type: a.type, ...a.typed, ...change };
  // a bracket that doesn't close would swallow the rest of the line
  const safe = (s: string) => {
    let depth = 0;
    for (const c of s) if ((c === "[" && ++depth) || (c === "]" && --depth < 0)) if (depth < 0) break;
    return depth ? s.replace(/[[\]]/g, "") : s;
  };
  const [o, u] = [over, under].map((s) => safe(s.replace(/\n/g, " ")));
  const after = text.slice(a.at[1]);
  return `${text.slice(0, a.at[0])}${ARROWS[type][0]}${o || u ? `[${o}]` : ""}${u ? `[${u}]` : ""}${after && !/^\s/.test(after) ? " " : ""}${after}`;
}

/* ---------- balance ---------- */

export type Balance =
  | { state: "balanced" }
  | { state: "off"; off: { what: string; left: number; right: number }[] }
  /** It can't be said, and why. */
  | { state: "open"; why: string }
  /** There is nothing to check, as in a line without an arrow. */
  | { state: "none" };

const REACTIONS = new Set<ArrowType>(["right", "left", "both", "forward", "back", "dashed", "equals"]);

/** The two sides of an equation with one arrow, without light and heat. All lines count as one equation. */
function sides(e: Equation): [Species[], Species[]] | string | null {
  const parts = e.lines.flatMap((l) => l.parts);
  const arrows = parts.filter((p) => p.kind === "arrow");
  if (!arrows.length || arrows.some((a) => !REACTIONS.has(a.type))) return null;
  if (arrows.length > 1) return "There are several steps.";
  const at = parts.indexOf(arrows[0]);
  const of = (list: Part[]) => list.filter((p) => p.kind === "species" && !p.energy) as Species[];
  const both: [Species[], Species[]] = [of(parts.slice(0, at)), of(parts.slice(at + 1))];
  return both[0].length && both[1].length ? both : null;
}

const plain = (s: Species) => s.structure ?? s.typed.replace(/[\^_{}"]/g, "");
const nameIt = (s: Species) =>
  s.structure !== undefined ? `The formula of ${s.structure} isn\u2019t known.` : s.open ? `The ${s.open} in ${plain(s)} can have any value.` : `\u201c${plain(s)}\u201d isn\u2019t a formula.`;

function amount(coefficient: string): number | null {
  const [a, b = "1"] = ({ "\u00bd": "1/2", "\u00bc": "1/4", "\u00be": "3/4" }[coefficient] ?? (coefficient || "1")).split("/");
  const v = Number(a) / Number(b);
  return Number.isFinite(v) ? v : null;
}

/** What each species counts for: its atoms, and its charge if all are known. */
function tally(list: Species[]): Map<string, number>[] {
  if (list.some((s) => s.nuclear)) return list.map((s) => new Map([["mass number", s.nuclear!.mass], ["atomic number", s.nuclear!.number]]));
  const charged = list.every((s) => s.charge !== undefined);
  return list.map((s) => new Map([...s.formula!.counts, ...(charged ? [["charge", s.charge!] as const] : [])]));
}

/** Why it can't be counted, if it can't. */
function obstacle(all: Species[]): string | null {
  if (all.some((s) => s.nuclear)) {
    const bare = all.find((s) => !s.nuclear);
    return bare ? `${plain(bare)} needs its mass number and atomic number.` : null;
  }
  const odd = all.find((s) => !s.formula);
  return odd ? nameIt(odd) : null;
}

export function checkBalance(e: Equation): Balance {
  const s = sides(e);
  // in "E + S <=> ES -> E + P" the letters only stand for something
  const letters = speciesOf(e);
  if (!s || (letters.every((v) => /^[A-Z]{1,2}$/.test(v.typed)) && letters.some((v) => v.formula?.unknown.size))) return { state: "none" };
  if (typeof s === "string") return { state: "open", why: s };
  const all = [...s[0], ...s[1]];
  const why = obstacle(all);
  // an equals sign can also stand in a formula of another kind, as in K_a = 0.1
  if (why && e.lines.some((l) => l.parts.some((p) => p.kind === "arrow" && p.type === "equals"))) return { state: "none" };
  if (why) return { state: "open", why };
  const n = all.map((v) => amount(v.coefficient));
  if (n.includes(null)) return { state: "open", why: `The number ${all[n.indexOf(null)].coefficient} can have any value.` };
  const total = new Map<string, [number, number]>();
  tally(all).forEach((t, i) => {
    for (const [k, v] of t) {
      const sum = total.get(k) ?? total.set(k, [0, 0]).get(k)!;
      sum[i < s[0].length ? 0 : 1] += v * n[i]!;
    }
  });
  const off = [...total].filter(([, [a, b]]) => Math.abs(a - b) > 1e-6).map(([what, [left, right]]) => ({ what, left, right }));
  return off.length ? { state: "off", off } : { state: "balanced" };
}

/* Whole numbers can get large on the way, so fractions are kept exactly. */
type Fraction = [bigint, bigint];
const gcd = (a: bigint, b: bigint): bigint => (b ? gcd(b, a % b) : a < 0n ? -a : a);
const reduced = (a: bigint, b: bigint): Fraction => {
  const g = gcd(a, b) * (b < 0n ? -1n : 1n) || 1n;
  return [a / g, b / g];
};
const times = (a: Fraction, b: Fraction) => reduced(a[0] * b[0], a[1] * b[1]);
const less = (a: Fraction, b: Fraction) => reduced(a[0] * b[1] - b[0] * a[1], a[1] * b[1]);

/** Find the smallest whole numbers that balance it. Returns the new text, or says why there are none. */
export function balance(text: string, known: Known = nobody): { text: string } | { why: string } {
  const e = readEquation(text, known);
  const s = sides(e);
  if (!s) return { why: "There is no reaction to balance. Type an arrow, such as ->, between the two sides." };
  if (typeof s === "string") return { why: `${s} Balance them one at a time.` };
  const all = [...s[0], ...s[1]];
  const why = obstacle(all);
  if (why) return { why };
  const counts = tally(all);
  const rows = [...new Set(counts.flatMap((t) => [...t.keys()]))].map((k) => counts.map((t, i): Fraction => reduced(BigInt(Math.round((t.get(k) ?? 0) * 1e6)) * (i < s[0].length ? 1n : -1n), 1_000_000n)));
  const lead: number[] = [];
  for (let c = 0; c < all.length && lead.length < rows.length; c++) {
    const r = lead.length;
    const p = rows.findIndex((row, i) => i >= r && row[c][0] !== 0n);
    if (p < 0) continue;
    [rows[r], rows[p]] = [rows[p], rows[r]];
    const by: Fraction = [rows[r][c][1], rows[r][c][0]];
    rows[r] = rows[r].map((v) => times(v, by));
    rows.forEach((row, i) => {
      if (i !== r && row[c][0] !== 0n) rows[i] = row.map((v, k) => less(v, times(row[c], rows[r][k])));
    });
    lead.push(c);
  }
  const free = all.map((_, i) => i).filter((i) => !lead.includes(i));
  if (!free.length) {
    const lonely = [...new Set(counts.flatMap((t) => [...t.keys()]))].find((k) => k !== "charge" && [s[0], s[1]].some((_, side) => counts.every((t, i) => !t.get(k) || (i < s[0].length) === (side === 1))));
    return { why: lonely ? `It can\u2019t be balanced: ${lonely} is on one side only.` : "It can\u2019t be balanced as it stands. Something is missing, such as water, H+ or electrons." };
  }
  if (free.length > 1) return { why: "It can be balanced in more than one way, so the numbers are left to you." };
  const answer = all.map((_, i): Fraction => (i === free[0] ? [1n, 1n] : reduced(-rows[lead.indexOf(i)][free[0]][0], rows[lead.indexOf(i)][free[0]][1])));
  if (answer.some(([a]) => a <= 0n)) return { why: "It can\u2019t be balanced as it stands. Something is missing, or stands on the wrong side." };
  const common = answer.reduce((m, [, b]) => (m * b) / gcd(m, b), 1n);
  const whole = answer.map(([a, b]) => (a * common) / b);
  const share = whole.reduce(gcd);
  let out = text;
  all
    .map((v, i) => ({ at: v.at, n: whole[i] / share }))
    .sort((a, b) => b.at[0] - a.at[0])
    .forEach(({ at, n }) => (out = `${out.slice(0, at[0])}${n === 1n ? "" : `${n} `}${out.slice(at[1])}`));
  return { text: out };
}
