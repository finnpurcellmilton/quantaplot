import { ReadError } from "../core/types";
import { decode } from "./text";
import { every, parseXml, type Element } from "./xml";

/*
 * ChemDraw drawings, binary (.cdx) and XML (.cdxml). The format was published by CambridgeSoft
 * (https://iupac.github.io/IUPAC-FAIRSpec/cdx_sdk/). Only atoms, bonds and captions are read, and not arrows or pictures.
 */

export const isCdx = (b: Uint8Array): boolean => String.fromCharCode(...b.subarray(0, 8)) === "VjCD0100";
export const isCdxml = (text: string): boolean => /<(\w+:)?CDXML\b/.test(text.slice(0, 3000));

/** One object of the drawing, with its properties under the names that the XML form gives them. */
interface Thing {
  tag: string;
  attr: Record<string, string>;
  text: string;
  kids: Thing[];
}

const OBJECTS: Record<number, string> = { 0x8000: "CDXML", 0x8001: "page", 0x8002: "group", 0x8003: "fragment", 0x8004: "n", 0x8005: "b", 0x8006: "t", 0x8007: "graphic", 0x8017: "bracketedgroup" };
const NODES = ["Unspecified", "Element", "ElementList", "ElementListNickname", "Nickname", "Fragment", "Formula", "GenericNickname", "AnonymousAlternativeGroup", "NamedAlternativeGroup", "MultiAttachment", "VariableAttachment", "ExternalConnectionPoint", "LinkNode", "Monomer"];
const DISPLAYS = ["Solid", "Dash", "Hash", "WedgedHashBegin", "WedgedHashEnd", "Bold", "WedgeBegin", "WedgeEnd", "Wavy", "HollowWedgeBegin", "HollowWedgeEnd", "WavyWedgeBegin", "WavyWedgeEnd", "Dot", "DashDot"];
const ORDERS: Record<number, string> = { 1: "1", 2: "2", 4: "3", 8: "4", 0x80: "1.5", 0x1000: "dative", 0x2000: "ionic", 0x4000: "hydrogen", 0x8000: "threecenter" };
const RADICALS = ["None", "Singlet", "Doublet", "Triplet"];

/** The binary form, turned into the same tree as the XML form. */
function readBinary(b: Uint8Array): Thing {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const root: Thing = { tag: "", attr: {}, text: "", kids: [] };
  const open = [root];
  let p = 28;
  // some drawings start with the tag of the document, and others with its properties
  const first = v.getUint16(22, true);
  if (first === 0x8000) p = 22;
  while (p + 2 <= b.length && open.length) {
    const tag = v.getUint16(p, true);
    p += 2;
    const top = open[open.length - 1];
    if (tag === 0) open.pop();
    else if (tag & 0x8000) {
      const thing: Thing = { tag: OBJECTS[tag] ?? `${tag}`, attr: { id: String(v.getUint32(p, true)) }, text: "", kids: [] };
      p += 4;
      top.kids.push(thing);
      open.push(thing);
    } else {
      let size = v.getUint16(p, true);
      p += 2;
      if (size === 0xffff) {
        size = v.getUint32(p, true);
        p += 4;
      }
      if (p + size > b.length) throw new RangeError("cut short");
      property(top, tag, v, p, size);
      p += size;
    }
  }
  return root;
}

function property(on: Thing, tag: number, v: DataView, at: number, size: number): void {
  const whole = () => (size === 1 ? v.getInt8(at) : size === 2 ? v.getInt16(at, true) : v.getInt32(at, true));
  const a = on.attr;
  if (tag === 0x0200 && size === 8) a.p = `${v.getInt32(at + 4, true) / 65536} ${v.getInt32(at, true) / 65536}`;
  else if (tag === 0x0700) {
    const styles = v.getUint16(at, true);
    on.text = decode(new Uint8Array(v.buffer, v.byteOffset + at + 2 + 10 * styles, Math.max(0, size - 2 - 10 * styles)));
  } else if (tag === 0x0400) a.NodeType = NODES[whole()] ?? "Unspecified";
  else if (tag === 0x0402) a.Element = String(whole());
  else if (tag === 0x0420) a.Isotope = String(whole());
  else if (tag === 0x0421) a.Charge = String(size === 4 ? whole() >> 24 : whole());
  else if (tag === 0x0422) a.Radical = RADICALS[whole()] ?? "None";
  else if (tag === 0x042b) a.NumHydrogens = String(whole());
  else if (tag === 0x0600) a.Order = ORDERS[size === 1 ? v.getUint8(at) : v.getUint16(at, true)] ?? "1";
  else if (tag === 0x0601) a.Display = DISPLAYS[whole()] ?? "Solid";
  else if (tag === 0x0604) a.B = String(v.getUint32(at, true));
  else if (tag === 0x0605) a.E = String(v.getUint32(at, true));
}

const fromXml = (e: Element): Thing => ({ tag: e.tag, attr: e.attr, text: e.tag === "t" ? every(e, "s").map((s) => s.text).join("") : "", kids: e.kids.map(fromXml) });

const treeOf = (b: Uint8Array): Thing => (isCdx(b) ? readBinary(b) : fromXml(parseXml(decode(b))));

/* ---------- molecules ---------- */

export interface Drawn {
  /** The caption under it, if there is one. */
  name: string;
  molfile: string;
}

export interface Drawing {
  molecules: Drawn[];
  warnings: string[];
}

const SYMBOLS =
  "H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og".split(" ");

interface Atom {
  id: string;
  x: number;
  y: number;
  /** Atomic number, or 0 for a label. */
  element: number;
  label: string;
  charge: number;
  isotope: number;
  radical: number;
  h: number | null;
}
interface Bond {
  a: number;
  b: number;
  /** As in a molfile: 1 to 3, 4 for aromatic, 9 for a bond to a metal and other weak ones. */
  type: number;
  stereo: number;
}

/** Fragments that stand on the page, and not those that spell out a label. */
function fragments(t: Thing): Thing[] {
  return t.kids.flatMap((k) => (k.tag === "fragment" ? [k] : k.tag === "n" ? [] : fragments(k)));
}
const captions = (t: Thing): Thing[] => t.kids.flatMap((k) => (k.tag === "t" ? [k] : k.tag === "fragment" ? [] : captions(k)));

const point = (t: Thing): [number, number] | null => {
  const p = (t.attr.p ?? "").trim().split(/\s+/).map(Number);
  return p.length >= 2 && p.every(Number.isFinite) ? [p[0], p[1]] : null;
};

function atomOf(n: Thing): Atom | null {
  const at = point(n);
  const type = n.attr.NodeType ?? "Element";
  if (!at || type === "MultiAttachment" || type === "ExternalConnectionPoint") return null;
  const text = (n.kids.find((k) => k.tag === "t")?.text ?? "").replace(/\s+/g, " ").trim();
  const real = type === "Element" || (!text && !n.kids.some((k) => k.tag === "fragment"));
  return {
    id: n.attr.id ?? "",
    x: at[0],
    y: -at[1],
    element: real ? Number(n.attr.Element ?? 6) : 0,
    label: real ? "" : text || "R",
    charge: Number(n.attr.Charge ?? 0),
    isotope: Number(n.attr.Isotope ?? 0),
    radical: Math.max(0, RADICALS.indexOf(n.attr.Radical ?? "None")),
    h: n.attr.NumHydrogens === undefined ? null : Number(n.attr.NumHydrogens),
  };
}

const ORDER: Record<string, number> = { "1": 1, "2": 2, "3": 3, "1.5": 4, dative: 9, ionic: 9, hydrogen: 9, threecenter: 9 };
/** Display, to the mark in a molfile and whether the wedge is narrow at the second atom. */
const WEDGE: Record<string, [mark: number, turned: boolean]> = { Hash: [6, false], WedgeBegin: [1, false], WedgeEnd: [1, true], WedgedHashBegin: [6, false], WedgedHashEnd: [6, true], HollowWedgeBegin: [1, false], HollowWedgeEnd: [1, true], Wavy: [4, false] };

export function readChemDraw(b: Uint8Array): Drawing {
  try {
    return drawingIn(treeOf(b));
  } catch (e) {
    // a damaged file can end too early, or hold thousands of objects inside one another
    if (!(e instanceof RangeError)) throw e;
    throw new ReadError("This ChemDraw file is damaged and couldn't be read.");
  }
}

function drawingIn(tree: Thing): Drawing {
  const labels = captions(tree);
  const found: { atoms: Atom[]; bonds: Bond[] }[] = [];
  const ions: Atom[] = [];
  let centres = 0;
  for (const f of fragments(tree)) {
    const nodes = f.kids.filter((k) => k.tag === "n");
    const atoms = nodes.map(atomOf).filter((a) => a !== null);
    const index = new Map(atoms.map((a, i) => [a.id, i]));
    const bonds: Bond[] = [];
    for (const k of f.kids) {
      if (k.tag !== "b") continue;
      const [a, c] = [index.get(k.attr.B), index.get(k.attr.E)];
      if (a === undefined || c === undefined) {
        centres++;
        continue;
      }
      const type = k.attr.Display === "Dash" && (k.attr.Order ?? "1") === "1" ? 9 : (ORDER[k.attr.Order ?? "1"] ?? 1);
      const [stereo, turned] = (type === 1 && WEDGE[k.attr.Display ?? ""]) || [0, false];
      bonds.push(turned ? { a: c, b: a, type, stereo } : { a, b: c, type, stereo });
    }
    // a lone label is a reagent over an arrow, and not a structure
    if (atoms.length === 1 && atoms[0].element && atoms[0].charge) ions.push(atoms[0]);
    if (bonds.length) found.push({ atoms, bonds });
  }
  if (!found.length) throw new ReadError("No structure was found in this ChemDraw file.");
  // a counter-ion belongs to the structure it stands beside
  for (const ion of ions) {
    const far = (m: { atoms: Atom[] }) => Math.min(...m.atoms.map((a) => Math.hypot(a.x - ion.x, a.y - ion.y)));
    found.reduce((a, m) => (far(m) < far(a) ? m : a)).atoms.push(ion);
  }
  const molecules = found.filter((m) => m.atoms.length <= 999 && m.bonds.length <= 999).map(({ atoms, bonds }): Drawn => ({ name: captionOf(atoms, labels), molfile: molfile(atoms, bonds) }));
  return { molecules, warnings: centres ? ["A bond to the middle of a ring can't be drawn here, and was left out."] : [] };
}

/** A name, or a number such as 2a. Reagents and notes such as "R = H" also stand near structures. */
const CAPTION = /^\(?\d{1,3}[a-z]?\)?$|^(?!.*([=/]|caution|warning)).*\p{Ll}{4}/iu;

/** The nearest text under a structure, when it is short enough to be a name. */
function captionOf(atoms: Atom[], captions: Thing[]): string {
  const xs = atoms.map((a) => a.x);
  const [left, right, bottom] = [Math.min(...xs), Math.max(...xs), Math.max(...atoms.map((a) => -a.y))];
  let best: [far: number, name: string] | null = null;
  for (const c of captions) {
    const at = point(c);
    const name = c.text.replace(/\s+/g, " ").trim();
    if (!at || name.length > 60 || !CAPTION.test(name)) continue;
    const far = at[1] - bottom;
    if (far > 0 && far < 60 && at[0] > left - 30 && at[0] < right + 10 && (!best || far < best[0])) best = [far, name];
  }
  return best?.[1] ?? "";
}

/** How many bonds an atom has as a rule, given its charge. */
function usual(element: number, charge: number): number[] {
  const n = { 5: [3], 6: [4], 7: [3], 8: [2], 9: [1], 14: [4], 15: [3, 5], 16: [2, 4, 6], 17: [1], 34: [2, 4, 6], 35: [1], 53: [1] }[element];
  if (!n) return [];
  const by = element === 6 || element === 14 ? -Math.abs(charge) : element === 5 ? -charge : charge;
  return n.map((v) => v + by);
}

function molfile(atoms: Atom[], bonds: Bond[]): string {
  const lengths = bonds.map((k) => Math.hypot(atoms[k.a].x - atoms[k.b].x, atoms[k.a].y - atoms[k.b].y)).sort((a, b) => a - b);
  const scale = 1.5 / (lengths[lengths.length >> 1] || 1);
  const pad = (v: number | string, n: number) => String(v).padStart(n);
  const place = (v: number) => pad(v.toFixed(4), 10);
  const [x0, y0] = [Math.min(...atoms.map((a) => a.x)), Math.min(...atoms.map((a) => a.y))];
  const orders = atoms.map(() => 0);
  for (const k of bonds) for (const i of [k.a, k.b]) orders[i] += k.type === 9 ? 0 : k.type === 4 ? 1.5 : k.type;
  const lines = ["", "", "", `${pad(atoms.length, 3)}${pad(bonds.length, 3)}  0  0${pad(bonds.some((k) => k.stereo === 1 || k.stereo === 6) ? 1 : 0, 3)}  0  0  0  0  0999 V2000`];
  atoms.forEach((a, i) => {
    const total = Math.floor(orders[i]) + (a.h ?? 0);
    const odd = a.element && a.h !== null && a.radical === 0 && usual(a.element, a.charge).length && !usual(a.element, a.charge).includes(total);
    const symbol = a.element ? (SYMBOLS[a.element - 1] ?? "C") : "C";
    lines.push(`${place((a.x - x0) * scale)}${place((a.y - y0) * scale)}${place(0)} ${symbol.padEnd(3)} 0  0  0  0  0${pad(odd ? total || 15 : 0, 3)}  0  0  0  0  0  0`);
  });
  for (const k of bonds) lines.push(`${pad(k.a + 1, 3)}${pad(k.b + 1, 3)}${pad(k.type, 3)}${pad(k.stereo, 3)}`);
  atoms.forEach((a, i) => a.label && lines.push(`A  ${pad(i + 1, 3)}`, a.label));
  const list = (what: string, of: (a: Atom) => number) => atoms.forEach((a, i) => of(a) && a.element && lines.push(`M  ${what}  1 ${pad(i + 1, 3)} ${pad(of(a), 3)}`));
  list("CHG", (a) => a.charge);
  list("RAD", (a) => a.radical);
  list("ISO", (a) => a.isotope);
  lines.push("M  END", "");
  return lines.join("\n");
}
