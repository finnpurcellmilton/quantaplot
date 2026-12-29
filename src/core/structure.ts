import { CAP, widthOf } from "./arial";
import type { Counts } from "./formula";

/**
 * Draws a molecule as lines and letters in the proportions of the ACS style that ChemDraw uses:
 * with 10 pt letters, bonds are 14.4 pt long and 0.6 pt wide. Everything grows with the letters.
 */

export interface Atom {
  /** Position in bond lengths, y downwards. */
  x: number;
  y: number;
  /** The element, or a label typed by the user such as CO2H. */
  symbol: string;
  custom?: boolean;
  /** Hydrogens that belong to it but are not drawn as atoms. */
  h: number;
  charge: number;
  /** Mass number, when it isn't the natural mixture. */
  mass?: number;
  radical?: boolean;
  /** How many bonds it has in all, hydrogens included, where a file says so because it isn't the usual number. */
  valence?: number;
  /** It has more bonds than it can have. */
  crowded?: boolean;
}

export interface Bond {
  /** A wedge is narrow at `a`. */
  a: number;
  b: number;
  order: 1 | 2 | 3;
  /** "either" is a double bond whose arrangement is open, drawn crossed, and "wavy" the same for a single bond. */
  stereo?: "up" | "down" | "either" | "wavy";
  /** To a metal, without a bond order. */
  weak?: boolean;
}

export interface Structure {
  atoms: Atom[];
  bonds: Bond[];
  rings: { atoms: number[]; aromatic: boolean }[];
  /** Left out when a typed label or an R group stands for atoms that aren't known. */
  formula?: string;
  /** Relative molecular mass. */
  mass?: number;
  /** What the formula says, for a balance. */
  counts?: Counts;
  charge: number;
  /** To edit it again, or to open it in another program. */
  molfile: string;
}

export interface Drawing {
  /** The content of a group, with its top left corner at 0, 0. */
  svg: string;
  width: number;
  height: number;
  /** Where the point 0, 0 of a structure lies in it. */
  origin?: [x: number, y: number];
}

/** How many H are on O, N or S, also those in labels such as CO2H. */
export const looseH = ({ atoms, bonds }: Structure): number =>
  atoms.reduce((sum, a, i) => {
    if (a.custom) return sum + [...a.symbol.matchAll(/(?:[ONS]|O2)H(\d*)/g)].reduce((n, m) => n + Number(m[1] || 1), 0);
    if (/^[ONS]$/.test(a.symbol)) return sum + a.h;
    return sum + (a.symbol === "H" && !a.mass && bonds.some((b) => (b.a === i && /^[ONS]$/.test(atoms[b.b].symbol)) || (b.b === i && /^[ONS]$/.test(atoms[b.a].symbol))) ? 1 : 0);
  }, 0);

/** Length of a bond, in letter sizes. */
export const BOND = 1.44;
const LINE = 0.06;
const SPACING = 0.18 * BOND;
const WEDGE = 0.15;
const HASH = 0.25;
/** Clear space around letters. */
const MARGIN = 0.14;
const SCRIPT = 0.75;
/** The waves of a bond that points either way: their length and height. */
const WAVE = [0.3, 0.09];

interface Glyph {
  text: string;
  x: number;
  /** Baseline. */
  y: number;
  size: number;
  width: number;
  height: number;
}

type Point = [number, number];
type Side = "right" | "left" | "up" | "down";

const r2 = (v: number) => String(Math.round(v * 100) / 100);
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const halogenLike = new Set(["O", "S", "Se", "Te", "F", "Cl", "Br", "I", "At"]);

/** Parts that a label can be turned round by. Names such as PEG and TOPO are not made of these, and stay as they are. */
const GROUPS = new Set("H D B C N O F Si P S Cl Br I Se Te Me Et Pr Bu Ph Ac Bn Bz Boc Ts Ms Tf".split(" "));

/** A label for the left end of a bond: CO2H becomes HO2C, so that the bond meets the carbon. */
function turned(label: string): string | undefined {
  const m = /^((?:[A-Z][a-z]*\d*){2,})([+\u2212-]?)$/.exec(label);
  const parts = m?.[1].match(/[A-Z][a-z]*\d*/g) ?? [];
  if (!m || label === "NHS" || !parts.every((v) => GROUPS.has(v.replace(/\d+$/, "")))) return undefined;
  // a plus belongs to the atom with the bond, as in Me3N+, and a minus to the far end, as in \u2212O3S
  return `${m[2] === "+" ? "" : m[2]}${parts.reverse().join("")}${m[2] === "+" ? "+" : ""}`;
}

/** Which way the hydrogens go: away from the bonds, and to the right when there is a choice. */
function sideOf(atom: Atom, around: number[]): Side {
  if (!around.length) return atom.h && halogenLike.has(atom.symbol) ? "left" : "right";
  const clear = (angle: number) => Math.min(...around.map((v) => Math.abs(Math.atan2(Math.sin(v - angle), Math.cos(v - angle)))));
  const [right, left, down, up] = [0, Math.PI, Math.PI / 2, -Math.PI / 2].map(clear);
  const enough = (75 * Math.PI) / 180;
  if (right >= enough && right >= left - 0.02) return "right";
  if (left >= enough) return "left";
  if (right >= enough) return "right";
  const most = Math.max(right, left, down, up);
  return most === right ? "right" : most === left ? "left" : most === down ? "down" : "up";
}

/** The letters of one atom, placed around it, or none for a plain carbon in a chain. */
function letters(atom: Atom, around: number[], L: number): Glyph[] {
  const bare = atom.symbol === "C" && !atom.custom && !atom.charge && !atom.mass && !atom.radical && around.length > 0;
  if (bare) return [];
  const side = atom.custom ? (Math.min(...around.map((v) => Math.abs(v)), 9) < Math.PI / 2 - 0.1 ? "left" : "right") : sideOf(atom, around);
  const small = L * SCRIPT;
  const base = atom.y + (CAP * L) / 2;
  type Bit = { text: string; script?: "sub" | "super" };
  const charge: Bit[] = [];
  if (atom.charge) charge.push({ text: `${Math.abs(atom.charge) > 1 ? Math.abs(atom.charge) : ""}${atom.charge > 0 ? "+" : "\u2212"}`, script: "super" });
  // on the left it goes first, where it doesn't hide the bond
  const dot: Bit[] = atom.radical ? [{ text: "\u2022", script: "super" }] : [];
  const mass: Bit[] = atom.mass ? [{ text: String(atom.mass), script: "super" }] : [];
  const hydrogens: Bit[] = atom.h ? [{ text: "H" }, ...(atom.h > 1 ? [{ text: String(atom.h), script: "sub" } as Bit] : [])] : [];
  // in a typed label such as CO2H or NMe3+, digits after a letter are subscripts and a last sign is a charge
  const other = atom.custom && side === "left" ? turned(atom.symbol) : undefined;
  const symbol: Bit[] = /^R\d{1,2}$/.test(atom.symbol) && atom.custom
    ? [{ text: "R" }, { text: atom.symbol.slice(1), script: "super" }]
    : atom.custom
    ? [...(other ?? atom.symbol).matchAll(/(?<=[A-Za-z)\]])\d+|(?<=.)\d*[+\u2212-]$|[^\d+\u2212-]+|./g)].map(([text], i): Bit => ((i || other) && /[+\u2212-]$/.test(text) ? { text: text.replace("-", "\u2212"), script: "super" } : i && /^\d+$/.test(text) ? { text, script: "sub" } : { text }))
    : [{ text: atom.symbol }];

  const wide = (b: Bit) => widthOf(b.text, b.script ? small : L);
  const out: Glyph[] = [];
  const set = (bits: Bit[], from: number, line: number) => {
    let x = from;
    for (const b of bits) {
      const size = b.script ? small : L;
      const width = wide(b);
      out.push({ text: b.text, x, y: line + (b.script === "sub" ? 0.24 * L : b.script === "super" ? -0.38 * L : 0), size, width, height: /^[acegmnopqrsuvwxyz\u2022]+$/.test(b.text) ? 0.53 * size : CAP * size });
      x += width;
    }
  };
  const total = (bits: Bit[]) => bits.reduce((s, b) => s + wide(b), 0);
  const letter = (c: string) => widthOf(c, L);
  /** The letter that sits on the atom: the first, or the last when the label runs to the left. */
  const first = letter(symbol[0].text[0]) / 2;
  const plain = [...symbol].reverse().find((b) => !b.script)!;
  const last = atom.custom && !other ? wide({ ...symbol.at(-1)!, text: symbol.at(-1)!.text.at(-1)! }) / 2 : letter(plain.text.at(-1)!) / 2 + total(symbol.slice(symbol.indexOf(plain) + 1));
  if (!around.length) {
    const all = side === "left" ? [...mass, ...hydrogens, ...symbol, ...charge, ...dot] : [...mass, ...symbol, ...hydrogens, ...charge, ...dot];
    set(all, atom.x - total(all) / 2, base);
  } else if (side === "right") set([...mass, ...symbol, ...hydrogens, ...charge, ...dot], atom.x - first - total(mass), base);
  else if (side === "left") set([...dot, ...hydrogens, ...mass, ...symbol, ...charge], atom.x + last - total([...dot, ...hydrogens, ...mass, ...symbol]), base);
  else {
    set([...mass, ...symbol, ...charge, ...dot], atom.x - total(symbol) / 2 - total(mass), base);
    if (hydrogens.length) set(hydrogens, atom.x - letter("H") / 2, base + (side === "down" ? 1 : -1) * L * 0.92);
  }
  return out;
}

/** The part of the line from p towards q that some letters cover, as the share of its length to skip. */
function hidden(p: Point, q: Point, glyphs: Glyph[], margin: number): number {
  let skip = 0;
  for (const g of glyphs) {
    const box = [g.x - margin * 0.7, g.x + g.width + margin * 0.7, g.y - g.height - margin, g.y + margin];
    let [from, to] = [0, 1];
    for (const [k, lo, hi] of [[0, box[0], box[1]], [1, box[2], box[3]]] as const) {
      const d = q[k] - p[k];
      if (Math.abs(d) < 1e-9) {
        if (p[k] < lo || p[k] > hi) from = 2;
        continue;
      }
      const [a, b] = [(lo - p[k]) / d, (hi - p[k]) / d];
      from = Math.max(from, Math.min(a, b));
      to = Math.min(to, Math.max(a, b));
    }
    if (from < to && from < 0.6) skip = Math.max(skip, to);
  }
  return skip;
}

/** Draw with letters of the given size, in points. */
export function drawStructure(s: Structure, letterPt: number, color = "#191919"): Drawing {
  const L = letterPt;
  const atoms = s.atoms.map((a) => ({ ...a, x: a.x * BOND * L, y: a.y * BOND * L }));
  const near: number[][] = atoms.map(() => []);
  for (const b of s.bonds) {
    near[b.a].push(b.b);
    near[b.b].push(b.a);
  }
  const angle = (i: number, j: number) => Math.atan2(atoms[j].y - atoms[i].y, atoms[j].x - atoms[i].x);
  const text = atoms.map((a, i) => letters(a, near[i].map((j) => angle(i, j)), L));

  const box = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
  const reach = (x: number, y: number) => {
    box.x0 = Math.min(box.x0, x);
    box.x1 = Math.max(box.x1, x);
    box.y0 = Math.min(box.y0, y);
    box.y1 = Math.max(box.y1, y);
  };
  const at = (x: number, y: number) => {
    reach(x, y);
    return `${r2(x)} ${r2(y)}`;
  };

  /** The line of a bond moved sideways by `off`, cut back at letters, or by `ends` where it meets other bonds. */
  const line = (b: Bond, off: number, ends: [number, number] = [0, 0]): [Point, Point] | null => {
    const [p, q] = [atoms[b.a], atoms[b.b]];
    const length = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    const [ux, uy] = [(q.x - p.x) / length, (q.y - p.y) / length];
    const [m, n] = [p, q].map((a): Point => [a.x - uy * off, a.y + ux * off]);
    const from = text[b.a].length ? hidden(m, n, text[b.a], MARGIN * L) : ends[0] / length;
    const to = 1 - (text[b.b].length ? hidden(n, m, text[b.b], MARGIN * L) : ends[1] / length);
    const point = (t: number): Point => [m[0] + ux * length * t, m[1] + uy * length * t];
    return to - from < 0.05 ? null : [point(from), point(to)];
  };
  const stroke = (l: [Point, Point] | null) => (l ? `M${at(...l[0])}L${at(...l[1])}` : "");

  /** Seen from atom `i` towards `j`, the angle to the next bond on the side that `off` points to. */
  const next = (i: number, j: number, off: number): number | undefined => {
    const turn = 2 * Math.PI;
    const all = near[i].filter((k) => k !== j).map((k) => (((angle(i, k) - angle(i, j)) * Math.sign(off)) % turn + turn) % turn);
    const least = Math.min(...all.filter((v) => v > 0.05 && v < Math.PI - 0.02));
    return Number.isFinite(least) ? least : undefined;
  };
  /** Stops an even double bond where it touches the next bond. */
  const touch = (i: number, j: number, off: number) => Math.abs(off) / Math.tan(next(i, j, off) ?? Math.PI / 2);
  /** Stops an inner line halfway to the next bond, where the next inner line would start. */
  const inset = (i: number, j: number, off: number) => {
    const v = next(i, j, off);
    return v === undefined ? 0 : Math.abs(off) / Math.tan(v / 2);
  };

  /** Which side the second line of a double bond goes, as 1 or -1, or 0 for two lines spaced evenly. */
  const sideOfSecond = (b: Bond): number => {
    const [p, q] = [atoms[b.a], atoms[b.b]];
    const towards = (x: number, y: number) => Math.sign((q.x - p.x) * (y - p.y) - (q.y - p.y) * (x - p.x));
    const ring = s.rings
      .filter((r) => r.atoms.includes(b.a) && r.atoms.includes(b.b))
      .sort((m, n) => Number(n.aromatic) - Number(m.aromatic) || Math.abs(m.atoms.length - 6) - Math.abs(n.atoms.length - 6))[0];
    if (ring) {
      const mean = (k: "x" | "y") => ring.atoms.reduce((t, i) => t + atoms[i][k], 0) / ring.atoms.length;
      return towards(mean("x"), mean("y"));
    }
    const others = (i: number, j: number) => near[i].filter((k) => k !== j).map((k) => towards(atoms[k].x, atoms[k].y));
    // two double bonds on one atom lie on one line, so neither has an inner side
    if ([b.a, b.b].some((i) => s.bonds.filter((o) => o.order > 1 && (o.a === i || o.b === i)).length > 1)) return 0;
    const [a, c] = [others(b.a, b.b), others(b.b, b.a)];
    const lone = (list: number[], i: number) => !list.length && (text[i].length > 0 || a.length + c.length !== 1);
    if (lone(a, b.a) || lone(c, b.b)) return 0;
    return Math.sign([...a, ...c].reduce((t, v) => t + v, 0)) || a[0] || c[0] || 1;
  };

  let [thin, filled, dotted] = ["", "", ""];
  for (const b of s.bonds) {
    const gap = SPACING * L;
    if (b.weak) dotted += stroke(line(b, 0));
    else if (b.order === 3) thin += [0, gap, -gap].map((off) => stroke(line(b, off))).join("");
    else if (b.order === 2) {
      const side = b.stereo ? 0 : sideOfSecond(b);
      if (side) thin += stroke(line(b, 0)) + stroke(line(b, side * gap, [inset(b.a, b.b, side * gap), inset(b.b, b.a, -side * gap)]));
      else {
        const [m, n] = [gap / 2, -gap / 2].map((off) => line(b, off, [touch(b.a, b.b, off), touch(b.b, b.a, -off)]));
        // crossed lines mean that either arrangement is possible
        thin += b.stereo && m && n ? stroke([m[0], n[1]]) + stroke([n[0], m[1]]) : stroke(m) + stroke(n);
      }
    } else {
      const l = line(b, 0);
      if (l) {
        const [[x0, y0], [x1, y1]] = l;
        const long = Math.hypot(x1 - x0, y1 - y0);
        const across = (t: number, w: number) => at(x0 + (x1 - x0) * t - ((y1 - y0) / long) * w * L, y0 + (y1 - y0) * t + ((x1 - x0) / long) * w * L);
        if (b.stereo === "wavy") {
          const n = Math.max(4, 2 * Math.round(long / (WAVE[0] * L)));
          const along = (t: number, w: number) => [x0 + (x1 - x0) * t - ((y1 - y0) / long) * w * L, y0 + (y1 - y0) * t + ((x1 - x0) / long) * w * L] as const;
          let wave = `M${at(x0, y0)}`;
          for (let k = 0; k < n; k++) {
            const [cx, cy] = along((k + 0.5) / n, (k % 2 ? -2 : 2) * WAVE[1]); // the curve reaches half as far as this point
            wave += `Q${r2(cx)} ${r2(cy)} ${at(...along((k + 1) / n, 0))}`;
            reach(...along((k + 0.5) / n, (k % 2 ? -1 : 1) * WAVE[1]));
          }
          thin += wave;
        } else if (!b.stereo) thin += stroke(l);
        else if (b.stereo === "up") filled += `M${across(0, LINE / 2)}L${across(1, WEDGE)}L${across(1, -WEDGE)}L${across(0, -LINE / 2)}Z`;
        else {
          const n = Math.max(3, Math.round(long / (HASH * L)));
          for (let k = 0; k <= n; k++) {
            const w = LINE / 2 + (WEDGE - LINE / 2) * (k / n);
            thin += `M${across(k / n, w)}L${across(k / n, -w)}`;
          }
        }
      }
    }
  }

  const glyphs = text.flat();
  for (const g of glyphs) {
    reach(g.x, g.y - g.height);
    reach(g.x + g.width, g.y);
  }
  if (!Number.isFinite(box.x0)) return { svg: "", width: 0, height: 0 };
  const pad = LINE * L;
  const pen = `fill="none" stroke="${esc(color)}" stroke-width="${r2(Math.max(LINE * L, 0.5))}"`; // thinner lines can vanish in print
  const parts = [
    thin && `<path d="${thin}" ${pen} stroke-linecap="round" stroke-linejoin="round"/>`,
    dotted && `<path d="${dotted}" ${pen} stroke-dasharray="${r2(0.16 * L)} ${r2(0.14 * L)}"/>`,
    filled && `<path d="${filled}" fill="${esc(color)}"/>`,
    ...glyphs.map((g) => `<text x="${r2(g.x)}" y="${r2(g.y)}" font-size="${r2(g.size)}">${esc(g.text)}</text>`),
  ];
  return {
    svg: `<g transform="translate(${r2(pad - box.x0)} ${r2(pad - box.y0)})" fill="${esc(color)}">${parts.join("")}</g>`,
    width: box.x1 - box.x0 + 2 * pad,
    height: box.y1 - box.y0 + 2 * pad,
    origin: [pad - box.x0, pad - box.y0],
  };
}
