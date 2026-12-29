/**
 * Formulas as chemists type them, turned into numbers of atoms and masses. Shorthand such as Ph, OAc or bpy counts
 * as the atoms it stands for.
 */

/** The elements in order, with the atomic weights that IUPAC gives in short form (2021), or the mass number of a long-lived isotope. */
const ELEMENTS =
  "H 1.008 He 4.0026 Li 6.94 Be 9.0122 B 10.81 C 12.011 N 14.007 O 15.999 F 18.998 Ne 20.180 Na 22.990 Mg 24.305 Al 26.982 Si 28.085 P 30.974 S 32.06 Cl 35.45 Ar 39.95 K 39.098 Ca 40.078 Sc 44.956 Ti 47.867 V 50.942 Cr 51.996 Mn 54.938 Fe 55.845 Co 58.933 Ni 58.693 Cu 63.546 Zn 65.38 Ga 69.723 Ge 72.630 As 74.922 Se 78.971 Br 79.904 Kr 83.798 Rb 85.468 Sr 87.62 Y 88.906 Zr 91.224 Nb 92.906 Mo 95.95 Tc 97 Ru 101.07 Rh 102.91 Pd 106.42 Ag 107.87 Cd 112.41 In 114.82 Sn 118.71 Sb 121.76 Te 127.60 I 126.90 Xe 131.29 Cs 132.91 Ba 137.33 La 138.91 Ce 140.12 Pr 140.91 Nd 144.24 Pm 145 Sm 150.36 Eu 151.96 Gd 157.25 Tb 158.93 Dy 162.50 Ho 164.93 Er 167.26 Tm 168.93 Yb 173.05 Lu 174.97 Hf 178.49 Ta 180.95 W 183.84 Re 186.21 Os 190.23 Ir 192.22 Pt 195.08 Au 196.97 Hg 200.59 Tl 204.38 Pb 207.2 Bi 208.98 Po 209 At 210 Rn 222 Fr 223 Ra 226 Ac 227 Th 232.04 Pa 231.04 U 238.03 Np 237 Pu 244 Am 243 Cm 247 Bk 247 Cf 251 Es 252 Fm 257 Md 258 No 259 Lr 262 Rf 267 Db 268 Sg 269 Bh 270 Hs 269 Mt 277 Ds 281 Rg 282 Cn 285 Nh 286 Fl 290 Mc 290 Lv 293 Ts 294 Og 294"
    .split(" ")
    .reduce<[string, number][]>((all, v, i, list) => (i % 2 ? all : [...all, [v, Number(list[i + 1])]]), []);

/** Element symbols in the order of their numbers. */
export const SYMBOLS: string[] = ELEMENTS.map(([s]) => s);
const WEIGHT = new Map([...ELEMENTS, ["D", 2.014], ["T", 3.016]] as [string, number][]);
export const weightOf = (s: string): number => WEIGHT.get(s) ?? 0;
export const isSymbol = (s: string): boolean => WEIGHT.has(s);
/** Isotopes that atoms are labelled with, by the tables of NIST. */
const ISOTOPES: Record<string, number> = { "1H": 1.0078, "2H": 2.0141, "3H": 3.016, "13C": 13.0034, "14C": 14.0032, "15N": 15.0001, "17O": 16.9991, "18O": 17.9992 };
export const numberOf = (s: string): number => (s === "D" || s === "T" ? 1 : SYMBOLS.indexOf(s) + 1);

export type Counts = Map<string, number>;

/** Groups, and ligands that are written inside formulas. */
const GROUPS: Record<string, string> = {
  Me: "CH3", Et: "C2H5", iPr: "C3H7", nPr: "C3H7", "i-Pr": "C3H7", "n-Pr": "C3H7", Bu: "C4H9", nBu: "C4H9", tBu: "C4H9", iBu: "C4H9", sBu: "C4H9", "t-Bu": "C4H9", "n-Bu": "C4H9",
  Ph: "C6H5", Bn: "C7H7", Bz: "C7H5O", Ac: "C2H3O", Boc: "C5H9O2", Cbz: "C8H7O2", Fmoc: "C15H11O2", Ts: "C7H7O2S", Tos: "C7H7O2S", Ms: "CH3O2S", Tf: "CF3O2S",
  TMS: "C3H9Si", TBS: "C6H15Si", TBDMS: "C6H15Si", TES: "C6H15Si", TIPS: "C9H21Si", TBDPS: "C16H19Si", Cy: "C6H11", Cp: "C5H5", "Cp*": "C10H15",
  py: "C5H5N", bpy: "C10H8N2", bipy: "C10H8N2", dcbpy: "C12H8N2O4", phen: "C12H8N2", ppy: "C11H8N", tpy: "C15H11N3", terpy: "C15H11N3", en: "C2H8N2", acac: "C5H7O2", dppe: "C26H24P2", dppp: "C27H26P2", dba: "C17H14O", cod: "C8H12", ox: "C2O4",
};
/** Whole compounds that are known by their initials. They can stand alone, or in brackets in a complex. */
const COMPOUNDS: Record<string, string> = {
  THF: "C4H8O", DMF: "C3H7NO", DMSO: "C2H6OS", DCM: "CH2Cl2", NMP: "C5H9NO", TEA: "C6H15N", DIPEA: "C8H19N", TFA: "C2HF3O2", DMAP: "C7H10N2", DCC: "C13H22N2", TOP: "C24H51P", TOPO: "C24H51OP", TBP: "C12H27P", OAm: "C18H37N", OA: "C18H33O2", ODE: "C18H36", DDT: "C12H26S", MPA: "C3H6O2S", TGA: "C2H4O2S",
  GSH: "C10H17N3O6S", GSSG: "C20H32N6O12S2", ODPA: "C18H39O3P", TDPA: "C14H31O3P",
};

const add = (to: Counts, from: Counts, times: number) => {
  for (const [k, n] of from) to.set(k, (to.get(k) ?? 0) + n * times);
};

export interface Composition {
  counts: Counts;
  /** Parts that stand for atoms that nobody can count, such as R. They are counted as units of their own. */
  unknown: Set<string>;
  /** How many atoms have a mass number, by names such as 13C. They are in `counts` too, as a balance is about elements. */
  labels?: Counts;
  /** The mass in g/mol, where the drawing of a molecule gave it. */
  mass?: number;
}

const escaped = (s: string) => s.replace(/[*+.]/g, "\\$&");
const NAMES = Object.keys(GROUPS).sort((a, b) => b.length - a.length).map(escaped).join("|");
/** A shorthand group, an element, any other capital, a bracket, a number, a bond, or an atom with its mass number, as <13C>. */
const PIECE = new RegExp(`(${NAMES}|(?<=^|[([])(?:${Object.keys(COMPOUNDS).sort((a, b) => b.length - a.length).join("|")})(?=$|[)\\]]|[-=]?(?:S|Se|Te)$))|([A-Z][a-z]?'*)|([([{])|([)\\]}])|(\\d+(?:\\.\\d+)?)|([-=#\\u2013\\u2261]+)|<(\\d+m?[A-Z][a-z]?)>`, "y");

/**
 * Count the atoms of a formula without its charge, such as Cu(NO3)2 or Pd(OAc)2. Returns null for anything else,
 * such as a word. `organic` reads Pr as propyl, as in the label of a structure.
 */
export function compose(formula: string, organic = false): Composition | null {
  const unknown = new Set<string>();
  const stack: { counts: Counts; close: string }[] = [{ counts: new Map(), close: "" }];
  let last: Counts | null = null;
  let at = 0;
  const top = () => stack[stack.length - 1].counts;
  while (at < formula.length) {
    PIECE.lastIndex = at;
    const m = PIECE.exec(formula);
    if (!m) return null;
    let [piece, group, element, open, close, number, , label] = m;
    // a group whose name is also an element: Pr is praseodymium unless it hangs on something organic, and Ac alone is actinium
    if (element === "Pr" && (organic || /[OSNCP]$/.test(formula.slice(0, at)) || /^(?:OH|SH|NH2|Mg|Li|I$|Br$|Cl$)/.test(formula.slice(at + 2)))) [group, element] = ["nPr", ""];
    if (group === "Ac" && formula === "Ac") [group, element] = ["", "Ac"];
    if (formula === "TMS") return { counts: new Map([["C", 4], ["H", 12], ["Si", 1]]), unknown }; // alone it is the standard, tetramethylsilane
    if (formula === "OA") return null; // oleate in Cd(OA)2, but alone it can be the acid as well
    if (label) last = new Map([[label, 1]]);
    else if (group) last = compose(GROUPS[group] ?? COMPOUNDS[group])!.counts;
    else if (element) {
      // argon forms no compounds, so there Ar is an aryl group. R' is another group than R.
      const bare = element.replace(/'+$/, "");
      if (element !== bare && isSymbol(bare)) return null;
      if (!isSymbol(bare) && isSymbol(bare[0])) piece = element = element[0];
      if (!isSymbol(element) || (element === "Ar" && formula !== "Ar")) {
        if (bare.length > 1 && !["Ar", "Nu", "Ln"].includes(bare)) piece = element = element[0];
        unknown.add(element);
      }
      last = new Map([[element, 1]]);
    } else if (open) {
      stack.push({ counts: new Map(), close: { "(": ")", "[": "]", "{": "}" }[open]! });
      last = null;
      at += piece.length;
      continue;
    } else if (close) {
      const inner = stack.pop()!;
      if (inner.close !== close || !stack.length) return null;
      last = inner.counts;
    } else if (number) {
      return null; // a number that belongs to nothing
    } else {
      at += piece.length;
      last = null;
      continue;
    }
    at += piece.length;
    const times = /^\d+(\.\d+)?/.exec(formula.slice(at))?.[0] ?? "";
    add(top(), last, times ? Number(times) : 1);
    at += times.length;
  }
  if (stack.length !== 1 || !top().size) return null;
  const [counts, labels]: [Counts, Counts] = [new Map(), new Map()];
  for (const [k, n] of top()) {
    const bare = k.replace(/^\d+m?/, "");
    add(counts, new Map([[bare, n]]), 1);
    if (bare !== k) labels.set(k, n);
  }
  return { counts, unknown, ...(labels.size && { labels }) };
}

/** The mass of one mole in grams, or undefined when it holds something unknown. */
export function massOfCounts({ counts, unknown, labels, mass }: Composition): number | undefined {
  if (mass !== undefined) return mass;
  if (unknown.size) return undefined;
  let sum = 0;
  for (const [k, n] of counts) sum += WEIGHT.get(k)! * n;
  for (const [k, n] of labels ?? []) {
    if (!(k in ISOTOPES)) return undefined;
    sum += (ISOTOPES[k] - WEIGHT.get(k.replace(/^\d+/, ""))!) * n;
  }
  return sum;
}

/** Carbon and hydrogen first, with deuterium after it, then the others by letter, as journals and suppliers write it. */
export function hill(counts: Counts): string {
  const rank = (e: string) => (counts.has("C") ? { C: "0", H: "1", D: "11", T: "12" }[e] : undefined) ?? `2${e}`;
  return [...counts].filter(([, n]) => n).sort(([a], [b]) => (rank(a) < rank(b) ? -1 : 1)).map(([e, n]) => (n === 1 ? e : `${e}${Number(n.toFixed(3))}`)).join("");
}

/** The compound that a whole word stands for, such as THF. */
export const compound = (word: string): string | undefined => (Object.hasOwn(COMPOUNDS, word) ? COMPOUNDS[word] : undefined);
export const isGroup = (word: string): boolean => Object.hasOwn(GROUPS, word);
