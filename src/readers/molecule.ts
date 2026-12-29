import type { Molecule } from "openchemlib";
import { compose, hill, massOfCounts, numberOf, type Counts } from "../core/formula";
import { writeMolfile } from "../core/molfile";
import { straighten, type Sketch } from "../core/sketch";
import type { Atom, Bond, Structure } from "../core/structure";
import { ReadError } from "../core/types";

export type Chemistry = typeof import("openchemlib");

let library: Promise<Chemistry> | null = null;

/** OpenChemLib is over 1 MB, so it is fetched only when somebody adds a structure. */
export function loadChemistry(): Promise<Chemistry> {
  library ??= import("openchemlib");
  library.catch(() => (library = null));
  return library;
}

const MOLFILE = /V[23]000/;

export const looksLikeMolfile = (text: string): boolean => MOLFILE.test(text.slice(0, 2000));

/** Read SMILES, or a molfile or the first record of an SD file. */
export function readStructure(ocl: Chemistry, text: string): Structure {
  const fromFile = looksLikeMolfile(text);
  const m = parseMolecule(ocl, text);
  if (!fromFile) {
    const s = toStructure(ocl, m);
    return complete(ocl, straighten(s.atoms, s.bonds), s.bonds);
  }
  return toStructure(ocl, m);
}

/**
 * SMILES in which an atom is left with a bond too few, as when a phone makes the first letter of c1ccccc1 a capital. An
 * odd number of electrons gives it away. In square brackets a radical can be meant.
 */
export const lacksBond = (text: string, { counts, charge }: Structure): boolean =>
  !looksLikeMolfile(text) && !text.includes("[") && !!counts && ([...counts].reduce((sum, [k, n]) => sum + numberOf(k) * n, 0) - charge) % 2 !== 0;

/** The same as a molecule of the library, with numbers on the atoms of wavy bonds. */
export function parseMolecule({ Molecule }: Chemistry, text: string): Molecule {
  let m: Molecule | null = null;
  try {
    if (looksLikeMolfile(text)) {
      m = Molecule.fromMolfile(markWavy(text.split(/^\$\$\$\$/m)[0]));
    } else {
      m = Molecule.fromSmiles(smiles(text));
      for (let a = 0; a < m.getAllAtoms(); a++) m.setAtomMapNo(a, 0, false);
      // SMILES that leaves a double bond's geometry open is no reason to draw it crossed
      for (let b = 0; b < m.getAllBonds(); b++) if (m.getBondType(b) === Molecule.cBondTypeCross) m.setBondType(b, Molecule.cBondTypeDouble);
    }
  } catch {
    m = null;
  }
  if (!m?.getAllAtoms()) throw new ReadError(looksLikeMolfile(text) ? "This molfile could not be read." : "This isn't SMILES that can be read. In ChemDraw, use Edit, Copy As, SMILES.");
  // The library keeps "any atom" and lists of atoms as a carbon with a note, which would be drawn as a plain
  // carbon. The note only shows in the molfile that it writes.
  if (m.isFragment()) {
    const lines = m.toMolfile().split("\n");
    const first = lines.findIndex((l) => MOLFILE.test(l)) + 1;
    for (let a = 0; a < m.getAllAtoms(); a++) if (/^[AQL*]$/.test(lines[first + a].slice(31, 34).trim())) m.setAtomicNo(a, 0);
  }
  m.setFragment(false);
  return m;
}

/**
 * Wavy single bonds would be read as wedges, which claims an arrangement that nobody stated. Make them plain, and
 * give their atoms map numbers, 2n - 1 and 2n for the nth, by which they are known afterwards.
 */
function markWavy(text: string): string {
  const lines = text.split(/\r\n|\n|\r/);
  const top = lines.findIndex((l) => MOLFILE.test(l));
  let wavy = 0;
  if (lines[top]?.includes("V3000")) {
    lines.forEach((l, i) => (lines[i] = l.replace(/^(M {2}V30 \d+ [^ ]+ [-\d.]+ [-\d.]+ [-\d.]+) \d+/, "$1 0")));
    const atom = (n: string) => lines.findIndex((l) => new RegExp(`^M {2}V30 ${n} [^ ]+ [-\\d.]+ [-\\d.]+ [-\\d.]+ \\d+`).test(l));
    lines.forEach((l, i) => {
      const m = /^M {2}V30 \d+ 1 (\d+) (\d+)\b.*\bCFG=2\b/.exec(l);
      if (!m) return;
      lines[i] = l.replace(/ CFG=2\b/, "");
      for (const k of [atom(m[1]), atom(m[2])]) if (k >= 0) lines[k] = lines[k].replace(/^((?:\S+\s+){7})\d+/, (_, before: string) => `${before}${++wavy}`);
    });
  } else if (top >= 0) {
    const [atoms, bonds] = [0, 3].map((k) => Number(lines[top].slice(k, k + 3)));
    for (let k = top + 1; k <= Math.min(top + atoms, lines.length - 1); k++) if (lines[k].length > 60) lines[k] = `${lines[k].slice(0, 60)}  0${lines[k].slice(63)}`;
    for (let i = top + 1 + atoms; i < Math.min(top + 1 + atoms + bonds, lines.length); i++) {
      if (Number(lines[i].slice(6, 9)) !== 1 || Number(lines[i].slice(9, 12)) !== 4) continue;
      for (const at of [0, 3]) {
        const k = top + Number(lines[i].slice(at, at + 3));
        const line = lines[k].padEnd(63);
        lines[k] = `${line.slice(0, 60)}${String(++wavy).padStart(3)}${line.slice(63)}`;
      }
      lines[i] = `${lines[i].slice(0, 9)}  0${lines[i].slice(12)}`;
    }
  }
  return lines.join("\n");
}

/** The first word of the text, checked for brackets that don't match, which the parser would let through. */
function smiles(text: string): string {
  const s = text.trim().split(/\s/)[0];
  let depth = 0;
  for (const c of s) {
    if (c === "(") depth++;
    else if (c === ")" && --depth < 0) break;
  }
  if (depth || (s.match(/\[/g)?.length ?? 0) !== (s.match(/\]/g)?.length ?? 0)) throw new Error("unbalanced");
  return s;
}

/** Take out what is needed to draw it. */
export function toStructure(ocl: Chemistry, m: Molecule): Structure {
  const { Molecule: M } = ocl;
  m.ensureHelperArrays(M.cHelperParities);
  const n = m.getAllAtoms();
  const bonds = Array.from({ length: m.getAllBonds() }, (_, b): Bond => {
    const type = m.getBondType(b);
    const order = Math.min(Math.max(m.getBondOrder(b), 1), 3) as Bond["order"];
    const stereo = type === M.cBondTypeCross ? "either" : type === M.cBondTypeUp ? "up" : type === M.cBondTypeDown ? "down" : undefined;
    return { a: m.getBondAtom(0, b), b: m.getBondAtom(1, b), order, stereo, weak: type === M.cBondTypeMetalLigand || undefined };
  });
  // lengths are averaged here, because drawings from other programs use other scales
  const lengths = bonds.map(({ a, b }) => Math.hypot(m.getAtomX(a) - m.getAtomX(b), m.getAtomY(a) - m.getAtomY(b))).filter((v) => v > 0).sort((a, b) => a - b);
  const unit = lengths.length ? lengths[lengths.length >> 1] : 1;
  const atoms = Array.from({ length: n }, (_, i): Atom => {
    const label = m.getAtomCustomLabel(i)?.replace(/^\]/, "");
    const valence = m.getAtomAbnormalValence(i);
    return {
      x: m.getAtomX(i) / unit,
      y: m.getAtomY(i) / unit,
      symbol: label || m.getAtomLabel(i).replace("?", "R"),
      custom: label ? true : undefined,
      h: 0,
      charge: label ? 0 : m.getAtomCharge(i),
      mass: m.getAtomMass(i) || undefined,
      radical: m.getAtomRadical(i) !== 0 || undefined,
      valence: valence >= 0 && !label ? valence : undefined,
    };
  });
  for (const b of bonds) {
    const [p, q] = [b.a, b.b].map((i) => m.getAtomMapNo(i));
    if (p && q && Math.abs(p - q) === 1 && Math.max(p, q) % 2 === 0) Object.assign(b, { stereo: "wavy" }, p > q ? { a: b.b, b: b.a } : {});
  }
  return complete(ocl, atoms, bonds);
}

/** Build the library's molecule from atoms and bonds. The number of each atom is its map number, less one. */
export function build({ Molecule: M }: Chemistry, atoms: Atom[], bonds: Bond[]): Molecule {
  const m = new M(atoms.length + 8, bonds.length + 8);
  atoms.forEach((a, i) => {
    const deuterium = a.symbol === "D" && !a.custom;
    m.addAtom(a.custom ? 6 : a.symbol === "R" ? 0 : deuterium ? 1 : M.getAtomicNoFromLabel(a.symbol));
    m.setAtomX(i, a.x);
    m.setAtomY(i, a.y);
    m.setAtomCharge(i, a.charge);
    if (a.mass || deuterium) m.setAtomMass(i, a.mass ?? 2);
    if (a.radical) m.setAtomRadical(i, M.cAtomRadicalStateD);
    if (a.valence !== undefined) m.setAtomAbnormalValence(i, a.valence);
    if (a.custom) m.setAtomCustomLabel(i, `]${a.symbol}`);
    m.setAtomMapNo(i, i + 1, false);
  });
  for (const b of bonds) {
    const type = b.weak ? M.cBondTypeMetalLigand : b.order === 3 ? M.cBondTypeTriple : b.order === 2 ? (b.stereo === "either" ? M.cBondTypeCross : M.cBondTypeDouble) : b.stereo === "up" ? M.cBondTypeUp : b.stereo === "down" ? M.cBondTypeDown : M.cBondTypeSingle;
    m.setBondType(m.addBond(b.a, b.b), type);
  }
  return m;
}

/** Work out hydrogens, rings, formula and mass for a drawing of atoms and bonds. */
export function complete(ocl: Chemistry, drawn: Atom[], bonds: Bond[]): Structure {
  const { Molecule: M } = ocl;
  const m = build(ocl, drawn, bonds);
  m.ensureHelperArrays(M.cHelperRings);
  /** From the library's order, which has the drawn hydrogens last, to this one. */
  const index = drawn.map((_, i) => m.getAtomMapNo(i) - 1);
  const atoms = drawn.map((a) => ({ ...a, h: 0, crowded: undefined }) as Atom);
  index.forEach((to, i) => {
    const a = atoms[to];
    if (a.custom) return;
    a.h = m.getImplicitHydrogens(i);
    if (m.getAtomicNo(i) > 0 && m.getOccupiedValence(i) > m.getMaxValence(i)) a.crowded = true;
  });
  const set = m.getRingSet();
  const counts: Counts = new Map();
  const add = (k: string, n: number) => n && counts.set(k, (counts.get(k) ?? 0) + n);
  let [known, labelled, charge] = [true, false, 0];
  for (const a of atoms) {
    charge += a.charge;
    if (a.custom) {
      labelled = true;
      const [, body, sign] = /^(.*?)([+\u2212-]?)$/.exec(a.symbol)!;
      const c = compose(body, true);
      if (!c || c.unknown.size) known = false;
      else for (const [k, n] of c.counts) add(k, n);
      charge += sign === "+" ? 1 : sign ? -1 : 0;
    } else if (a.symbol === "R") known = false;
    else {
      add(a.symbol === "H" && a.mass === 2 ? "D" : a.symbol === "H" && a.mass === 3 ? "T" : a.symbol, 1);
      add("H", a.h);
    }
  }
  known &&= atoms.length > 0;
  return {
    atoms,
    bonds: bonds.map((b) => ({ ...b })),
    rings: Array.from({ length: set.getSize() }, (_, r) => ({ atoms: set.getRingAtoms(r).map((i) => index[i]), aromatic: set.isAromatic(r) })),
    formula: known ? hill(counts) : undefined,
    // the library knows the masses of isotopes, but not what labels stand for
    mass: known ? (labelled ? massOfCounts({ counts, unknown: new Set() }) : m.getMolecularFormula().relativeWeight) : undefined,
    counts: known ? counts : undefined,
    charge,
    molfile: writeMolfile(atoms, bonds),
  };
}

/** Lay it out afresh, with even bonds and angles. The stereocentres stay what they are. */
export function tidied(ocl: Chemistry, s: Sketch): Sketch {
  const { Molecule: M } = ocl;
  if (s.bonds.length < 2) return s;
  const m = build(ocl, s.atoms, s.bonds);
  m.ensureHelperArrays(M.cHelperParities);
  m.inventCoordinates();
  m.setStereoBondsFromParity();
  const atoms = s.atoms.map((a) => ({ ...a }));
  const lengths: number[] = [];
  for (let i = 0; i < m.getAllAtoms(); i++) Object.assign(atoms[m.getAtomMapNo(i) - 1], { x: m.getAtomX(i), y: m.getAtomY(i) });
  for (const b of s.bonds) lengths.push(Math.hypot(atoms[b.a].x - atoms[b.b].x, atoms[b.a].y - atoms[b.b].y));
  const unit = lengths.sort((a, b) => a - b)[lengths.length >> 1] || 1;
  for (const a of atoms) Object.assign(a, { x: a.x / unit, y: a.y / unit });
  const bonds = Array.from({ length: m.getAllBonds() }, (_, k): Bond => {
    const [a, b] = [m.getBondAtom(0, k), m.getBondAtom(1, k)].map((i) => m.getAtomMapNo(i) - 1);
    const had = s.bonds.find((o) => (o.a === a && o.b === b) || (o.a === b && o.b === a))!;
    const type = m.getBondType(k);
    // what was left open stays open
    if (had.stereo === "wavy" || had.stereo === "either") return { ...had };
    return { ...had, a, b, stereo: type === M.cBondTypeUp ? "up" : type === M.cBondTypeDown ? "down" : undefined };
  });
  return { atoms: straighten(atoms, bonds), bonds };
}
