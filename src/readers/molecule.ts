import type { Molecule } from "openchemlib";
import type { Bond, Structure } from "../core/structure";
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
export function parseMolecule({ Molecule }: Chemistry, text: string): Molecule {
  let m: Molecule | null = null;
  try {
    if (looksLikeMolfile(text)) {
      m = Molecule.fromMolfile(withoutWavy(text.split(/^\$\$\$\$/m)[0]).text);
    } else {
      m = Molecule.fromSmiles(smiles(text));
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
 * Make wavy single bonds plain, and count them. The library would read them as wedges, which claims
 * an arrangement that nobody stated.
 */
export function withoutWavy(text: string): { text: string; count: number } {
  const lines = text.split(/\r\n|\n|\r/);
  const top = lines.findIndex((l) => MOLFILE.test(l));
  let count = 0;
  const change = (i: number, line: string) => {
    lines[i] = line;
    count++;
  };
  if (lines[top]?.includes("V3000")) lines.forEach((l, i) => /^M {2}V30 \d+ 1 \d+ \d+\b.*\bCFG=2\b/.test(l) && change(i, l.replace(/ CFG=2\b/, "")));
  else if (top >= 0) {
    const [atoms, bonds] = [0, 3].map((k) => Number(lines[top].slice(k, k + 3)));
    for (let i = top + 1 + atoms; i < Math.min(top + 1 + atoms + bonds, lines.length); i++) {
      if (Number(lines[i].slice(6, 9)) === 1 && Number(lines[i].slice(9, 12)) === 4) change(i, `${lines[i].slice(0, 9)}  0${lines[i].slice(12)}`);
    }
  }
  return { text: lines.join("\n"), count };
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
export function toStructure({ Molecule: M }: Chemistry, m: Molecule): Structure {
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
  const set = m.getRingSet();
  const { formula, relativeWeight } = m.getMolecularFormula();
  const partial = Array.from({ length: n }, (_, i) => m.getAtomCustomLabel(i) || m.getAtomicNo(i) < 1 || m.getAtomicNo(i) > 118).some(Boolean);
  return {
    atoms: Array.from({ length: n }, (_, i) => {
      const label = m.getAtomCustomLabel(i)?.replace(/^\]/, "");
      return {
        x: m.getAtomX(i) / unit,
        y: m.getAtomY(i) / unit,
        symbol: label || m.getAtomLabel(i).replace("?", "R"),
        custom: label ? true : undefined,
        h: label ? 0 : m.getImplicitHydrogens(i),
        charge: label ? 0 : m.getAtomCharge(i),
        mass: m.getAtomMass(i) || undefined,
        radical: m.getAtomRadical(i) !== 0 || undefined,
      };
    }),
    bonds,
    rings: Array.from({ length: set.getSize() }, (_, r) => ({ atoms: set.getRingAtoms(r), aromatic: set.isAromatic(r) })),
    formula: partial ? undefined : hill(formula),
    mass: partial ? undefined : relativeWeight,
    molfile: m.toMolfile(),
  };
}

/** Carbon and hydrogen first, then the others by letter, as journals and suppliers write it. */
function hill(formula: string): string {
  const parts = [...formula.matchAll(/([A-Z][a-z]?)(\d*)/g)].map((m) => [m[1], m[2]] as const);
  const rank = (e: string) => (parts.some(([q]) => q === "C") ? { C: "0", H: "1" }[e] : undefined) ?? `2${e}`;
  return parts.sort((a, b) => (rank(a[0]) < rank(b[0]) ? -1 : 1)).map(([e, n]) => e + n).join("");
}
