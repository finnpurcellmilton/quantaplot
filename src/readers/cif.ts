import type { Crystal, Index } from "../core/lattice";
import { isElement } from "../core/scattering";
import { ReadError } from "../core/types";
import { baseName } from "./columns";

/* Crystal structures in the format that journals and databases use (S. R. Hall, F. H. Allen & I. D. Brown, Acta Crystallogr. A 1991, 47, 655). */

export const isCif = (top: string): boolean => /^\s*data_/im.test(top) && /^\s*(_cell_length_a|loop_|_\w+)/im.test(top);

/** Words, quoted texts and texts between lines that start with a semicolon. */
const TOKEN = /(?:^|\n);([\s\S]*?)\n;|'((?:[^'\n]|'(?=\S))*)'(?=\s|$)|"((?:[^"\n]|"(?=\S))*)"(?=\s|$)|#[^\n]*|(\S+)/g;

interface Block {
  name: string;
  single: Map<string, string>;
  loops: { keys: string[]; rows: string[][] }[];
}

function blocksIn(text: string): Block[] {
  const out: Block[] = [];
  const words = [...text.replace(/\r\n?/g, "\n").matchAll(TOKEN)].flatMap((m): { word: string; bare: boolean }[] => (m[0].trimStart().startsWith("#") ? [] : [{ word: (m[1] ?? m[2] ?? m[3] ?? m[4]).trim(), bare: m[4] !== undefined }]));
  let block: Block | undefined;
  const isKey = (i: number) => words[i]?.bare && words[i].word.startsWith("_");
  const isWord = (i: number, re: RegExp) => words[i]?.bare && re.test(words[i].word);
  const ends = (i: number) => i >= words.length || isKey(i) || isWord(i, /^(loop_|data_|save_)/i);
  for (let i = 0; i < words.length; ) {
    if (isWord(i, /^data_/i)) {
      out.push((block = { name: words[i++].word.slice(5), single: new Map(), loops: [] }));
    } else if (block && isWord(i, /^loop_$/i)) {
      const keys: string[] = [];
      for (i++; isKey(i); i++) keys.push(words[i].word.toLowerCase());
      const values: string[] = [];
      for (; !ends(i); i++) values.push(words[i].word);
      if (keys.length) block.loops.push({ keys, rows: Array.from({ length: Math.floor(values.length / keys.length) }, (_, r) => values.slice(r * keys.length, (r + 1) * keys.length)) });
    } else if (block && isKey(i)) {
      const key = words[i++].word.toLowerCase();
      if (!ends(i)) block.single.set(key, words[i++].word);
    } else i++;
  }
  return out;
}

/** "5.4307(2)" without its uncertainty. */
const number = (s: string | undefined): number => (s === undefined || !/\d/.test(s) ? NaN : Number(s.replace(/\(.*$/, "")));

/** An operation such as "1/2-x, y+1/2, -z" as a matrix with a shift in its last column. */
function operation(text: string): number[][] | null {
  const parts = text.toLowerCase().replace(/\s/g, "").split(",");
  if (parts.length !== 3) return null;
  const rows = parts.map((p) => {
    const row = [0, 0, 0, 0];
    let rest = p;
    for (const m of p.matchAll(/([+-]?)(?:(\d*\.?\d+)\*?)?([xyz])/g)) {
      row["xyz".indexOf(m[3])] += (m[1] === "-" ? -1 : 1) * Number(m[2] ?? 1);
      rest = rest.replace(m[0], "");
    }
    for (const m of rest.matchAll(/([+-]?)(\d*\.?\d+)(?:\/(\d+))?/g)) row[3] += ((m[1] === "-" ? -1 : 1) * Number(m[2])) / Number(m[3] ?? 1);
    return row;
  });
  return rows.every((r) => r.every(Number.isFinite) && r.slice(0, 3).some(Boolean)) ? rows : null;
}

/** The order that elements have in the formula of a mineral or a semiconductor. */
const ORDER = "Cs Rb K Na Li Ba Sr Ca Mg Be La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Y Sc Cu Ag Au Zn Cd Hg Mn Fe Co Ni Ru Rh Pd Os Ir Pt Cr V Ti Zr Hf Nb Ta Mo W Re Al Ga In Tl Si Ge Sn Pb Th U B Sb Bi As P Te Se C S N H I Br Cl O F".split(" ");

/** "Br2 Pb" as "PbBr_{2}". Databases sort by the alphabet, which suits molecules only. */
function formula(s: string): string {
  const parts = [...s.matchAll(/([A-Z][a-z]?)([\d.]*)/g)].map((m) => ({ e: m[1], n: m[2] }));
  const place = (e: string) => (ORDER.indexOf(e) + ORDER.length + 1) % (ORDER.length + 1);
  if (!(parts.some((p) => p.e === "C") && parts.some((p) => p.e === "H"))) parts.sort((a, b) => place(a.e) - place(b.e));
  return parts.map(({ e, n }) => (n && Number(n) !== 1 ? `${e}_{${n}}` : e)).join("");
}

const wrapped = (v: number) => {
  const w = ((v % 1) + 1) % 1;
  return w > 0.99999 ? 0 : w;
};

function crystalFrom(b: Block, source: string): Crystal | null {
  const cell = ["length_a", "length_b", "length_c", "angle_alpha", "angle_beta", "angle_gamma"].map((k) => number(b.single.get(`_cell_${k}`)));
  const sites = b.loops.find((l) => l.keys.includes("_atom_site_fract_x"));
  if (!cell.slice(0, 3).every((v) => v > 0.5 && v < 500) || !sites) return null;
  for (const i of [3, 4, 5]) if (!(cell[i] > 5 && cell[i] < 175)) cell[i] = 90;

  const column = (loop: Block["loops"][number], ...names: string[]) => names.map((n) => loop.keys.indexOf(n)).find((i) => i >= 0) ?? -1;
  const how = ["_space_group_symop_operation_xyz", "_symmetry_equiv_pos_as_xyz", "_space_group_symop.operation_xyz"];
  const loop = b.loops.find((l) => how.some((k) => l.keys.includes(k)));
  const texts = loop ? loop.rows.map((r) => r[column(loop, ...how)]) : how.flatMap((k) => b.single.get(k) ?? []);
  const group = (b.single.get("_space_group_name_h-m_alt") ?? b.single.get("_symmetry_space_group_name_h-m") ?? "").replace(/\s/g, "");
  if (!texts.length && !/^P1$/i.test(group)) throw new ReadError(`This .cif file doesn\u2019t list its symmetry operations${group ? ` (its space group is ${group})` : ""}, so the places of the atoms can\u2019t be calculated. Open it in a program such as VESTA or Mercury, save it as .cif again, and open that.`);
  const operations = (texts.length ? texts : ["x,y,z"]).map(operation);
  if (operations.includes(null)) throw new ReadError("A symmetry operation in this .cif file couldn\u2019t be understood.");

  const [x, y, z] = ["x", "y", "z"].map((k) => column(sites, `_atom_site_fract_${k}`));
  const [type, label, share] = [column(sites, "_atom_site_type_symbol"), column(sites, "_atom_site_label"), column(sites, "_atom_site_occupancy")];
  const atoms: NonNullable<Crystal["atoms"]> = [];
  const unknown = new Set<string>();
  for (const row of sites.rows) {
    const at = [x, y, z].map((i) => number(row[i]));
    if (!at.every(Number.isFinite)) continue; // atoms whose place isn't known are listed with a question mark
    const said = /^[A-Za-z]{1,2}/.exec(row[type] ?? "")?.[0] ?? /^[A-Za-z]{1,2}/.exec(row[label] ?? "")?.[0] ?? "";
    const tidy = said.charAt(0).toUpperCase() + said.slice(1).toLowerCase();
    const element = /^[DT]$/.test(tidy) ? "H" : [tidy, tidy[0]].find((e) => e && isElement(e));
    if (!element) {
      unknown.add(said || row[label] || "?");
      continue;
    }
    const filled = share < 0 || !Number.isFinite(number(row[share])) ? 1 : number(row[share]);
    const places: Index[] = [];
    for (const o of operations as number[][][]) {
      const p = o.map((r) => wrapped(r[0] * at[0] + r[1] * at[1] + r[2] * at[2] + r[3])) as Index;
      // a place on a symmetry element is reached more than once, and rounding can leave the copies a little apart
      const there = places.some((q) => q.every((v, i) => {
        const off = Math.abs(v - p[i]);
        return Math.min(off, 1 - off) * cell[i] < 0.06;
      }));
      if (!there) places.push(p);
    }
    atoms.push(...places.map((p) => ({ element, share: filled, at: p })));
  }
  if (unknown.size) throw new ReadError(`This .cif file has atoms that aren\u2019t known elements: ${[...unknown].join(", ")}.`);
  if (!atoms.length) return null;
  if (atoms.length > 4000) throw new ReadError("This crystal has too many atoms in its cell for this program.");

  const say = (k: string) => {
    const v = b.single.get(k)?.replace(/\s+/g, " ").trim();
    return v && !/^[?.]*$/.test(v) && v.length < 60 ? v : undefined;
  };
  const made = formula(say("_chemical_formula_sum") ?? [...new Set(atoms.map((a) => a.element))].join(""));
  const known = say("_chemical_name_mineral") ?? say("_chemical_name_common");
  const code = say("_cod_database_code") ?? /^\d{7}$/.exec(b.name)?.[0];
  const doi = say("_journal_paper_doi");
  return {
    name: known && known.toLowerCase() !== made.toLowerCase() ? `${made}, ${known.charAt(0).toLowerCase()}${known.slice(1)}` : made,
    source: code ? `Crystallography Open Database, entry ${code}` : doi ? `CIF of https://doi.org/${doi.replace(/^.*?(10\.)/, "$1")}` : `the CIF ${source}`,
    cell: [...cell.slice(0, 3).map((v) => v / 10), ...cell.slice(3)],
    atoms,
  };
}

/** Every structure in a file, with the atoms of the whole cell. */
export function readCif(text: string, source: string): Crystal[] {
  const out = blocksIn(text).flatMap((b) => crystalFrom(b, source) ?? []);
  if (!out.length) throw new ReadError("There is no crystal structure in this .cif file: it needs a cell and the places of the atoms.");
  return out.map((c, i) => (out.findIndex((o) => o.name === c.name) === i ? c : { ...c, name: `${c.name} (${i + 1})` })).map((c) => ({ ...c, name: c.name || baseName(source) }));
}
