import { smooth } from "./fit";
import { absorbance } from "./infrared";
import { scaledTitle } from "./labels";
import { flatBackground, setting } from "./peak";
import { toUnit, usable, valueAt, withoutSteps, type Points } from "./process";
import { CITE, type Source } from "./sources";
import type { Spectrum } from "./types";
import { convertX, HC_EV_NM } from "./units";
import { figure, mainFeature, measureOn, peakRows, type Report, type Row } from "./working";

/* The size of quantum dots from where they start to absorb, and how many there are, with curves that others measured. */

type Trace = Pick<Spectrum, "name" | "x" | "y" | "xUnit" | "yUnit" | "kind">;

/** What in the spectrum a curve starts from. */
export type Reads = "peak" | "bend" | "half";

export interface Curve {
  id: string;
  material: string;
  /** First author and year, and the crystal structure where the curve is for one only. */
  name: string;
  form?: string;
  /** How the sizes behind it were found. */
  by: "microscopy" | "microscopy and X-ray diffraction" | "X-ray scattering" | "published sizes";
  /** The sizes it was made from, in nm, and where dots of those sizes absorb. */
  sizes: [number, number];
  reach: [number, number];
  reads: Reads;
  what: "diameter" | "edge length";
  source: Source;
  size(nm: number): number;
  /** The same as a sum to follow, and what it comes to with the rounded numbers in it. */
  sum(nm: number): { steps: string[]; d: number };
  epsilon?: {
    /** Measured at the first peak, or always at this wavelength. */
    at: "first" | number;
    /** From a size with two decimals, so that the working comes to the same. */
    of(d: number, nm: number): number;
    sum(d: number, nm: number): string;
    /** Half of the width of the bands that it is for, on their long-wavelength side. */
    width?: { nm: number } | { eV: number };
    /** Dots that absorb below this, in nm, have a larger coefficient by other measurements. */
    smallBelow?: number;
    /** Where it holds, if that is less than the curve. */
    reach?: [number, number];
    note?: string;
  };
}

/** What a material is called in text. */
export const MATERIALS: Record<string, string> = { CdSe: "CdSe", CdS: "CdS", CdTe: "CdTe", ZnSe: "ZnSe", ZnO: "ZnO", PbS: "PbS", PbSe: "PbSe", InP: "InP", CuInS2: "CuInS_{2}", CsPbBr3: "CsPbBr_{3}" };

const M = "M^{\u22121} cm^{\u22121}";
const r = (v: number, digits: number) => Number(v.toFixed(digits));
const num = (v: number, digits = 4) => figure(v, digits);
/** With a space before the sign, for the next term of a sum. */
const plus = (text: string, v: number) => `${v < 0 ? "\u2212" : "+"} ${text}`;
const energy = (nm: number) => r(HC_EV_NM / nm, 4);
const volts = (nm: number) => `E = ${HC_EV_NM.toFixed(2)} / ${nm.toFixed(1)} = ${energy(nm).toFixed(4)} eV.`;

/** A polynomial in the wavelength, the highest power first. */
function polynomial(terms: number[]): Pick<Curve, "size" | "sum"> {
  const power = (i: number) => terms.length - 1 - i;
  const size = (nm: number) => terms.reduce((s, c) => s * nm + c, 0);
  const x = (i: number) => (power(i) === 0 ? "" : power(i) === 1 ? " \u03bb" : ` \u03bb^{${power(i)}}`);
  const line = (write: (i: number) => string) => terms.map((c, i) => (i ? plus(write(i), c) : `${c < 0 ? "\u2212" : ""}${write(i)}`)).join(" ");
  const coefficient = (i: number) => {
    const [m, e] = Math.abs(terms[i]).toExponential().split("e");
    return Number(e) < -3 ? `${m} \u00d7 10^{\u2212${-Number(e)}}` : String(Math.abs(terms[i]));
  };
  return {
    size,
    sum: (nm) => {
      const worth = terms.map((c, i) => r(c * nm ** power(i), 3));
      const d = r(worth.reduce((a, b) => a + b, 0), 2);
      const steps = [
        `d = ${line((i) => `${coefficient(i)}${x(i)}`)}, with \u03bb and d in nm.`,
        `One term after another: d = ${line((i) => String(Math.abs(worth[i])))} = ${d.toFixed(2)} nm.`,
      ];
      return { steps, d };
    },
  };
}

/** E = E₀ + 1/(a d² + b d + c), turned round. */
function inverse(e0: number, a: number, b: number, c = 0): Pick<Curve, "size" | "sum"> {
  const solve = (k: number) => (-b + Math.sqrt(b * b + 4 * a * (k - c))) / (2 * a);
  return {
    size: (nm) => solve(1 / (HC_EV_NM / nm - e0)),
    sum: (nm) => {
      const k = r(1 / (energy(nm) - e0), 4);
      const rest = c ? `(${k} \u2212 ${c})` : String(k);
      const steps = [
        `E = ${e0} + 1/(${a} d^{2} + ${b} d${c ? ` + ${c}` : ""}), with E in eV and d in nm. ${volts(nm)}`,
        `Solved for d: 1/(E \u2212 ${e0}) = 1 / (${energy(nm).toFixed(4)} \u2212 ${e0}) = ${k}, and d = (\u2212${b} + (${b}^{2} + 4 \u00d7 ${a} \u00d7 ${rest})^{(1/2)}) / (2 \u00d7 ${a}) = ${solve(k).toFixed(2)} nm.`,
      ];
      return { steps, d: r(solve(k), 2) };
    },
  };
}

/** The general expression of Aubert and co-workers. For cubes, the edge is what a sphere of that size stands for. */
function general(e0: number, eps: number, fit: number, cube = false): Pick<Curve, "size" | "sum"> {
  const under = 0.7 * Math.PI ** 2 * 13.606 * 0.053;
  const root = (e: number, u = under) => 1 + (2 * eps * fit * e * (e - e0)) / (u * e0);
  const across = (x: number) => fit * Math.log((x + 1) / (x - 1));
  const edge = Math.sqrt(3) / 2;
  return {
    size: (nm) => across(Math.sqrt(root(HC_EV_NM / nm))) * (cube ? edge : 1),
    sum: (nm) => {
      const e = energy(nm);
      const u = r(under, 4);
      const k = r(root(e, u), 4);
      const x = r(Math.sqrt(k), 4);
      const inside = r((x + 1) / (x - 1), 4);
      const d = r(fit * Math.log(inside), 2);
      const steps = [
        `d = d_{fit} ln[(x + 1)/(x \u2212 1)], where x^{2} = 1 + 2\u03b5_{\u221e}d_{fit}E(E \u2212 E_{0})/(0.7\u03c0^{2} \u00d7 13.606 eV \u00d7 0.053 nm \u00d7 E_{0}), with E_{0} = ${e0} eV, \u03b5_{\u221e} = ${eps} and d_{fit} = ${fit} nm. ${volts(nm)}`,
        `x^{2} = 1 + 2 \u00d7 ${eps} \u00d7 ${fit} \u00d7 ${e.toFixed(4)} \u00d7 (${e.toFixed(4)} \u2212 ${e0}) / (${u} \u00d7 ${e0}) = ${k}, so x = ${x} and (x + 1)/(x \u2212 1) = (${x} + 1) / (${x} \u2212 1) = ${inside}.`,
        `d = ${fit} \u00d7 ln(${inside}) = ${d.toFixed(2)} nm.${cube ? ` This is the sphere that such a cube stands for. The edge of the cube is 3^{(1/2)} / 2 times as long: ${d.toFixed(2)} \u00d7 0.866 = ${(d * 0.866).toFixed(2)} nm.` : ""}`,
      ];
      return { steps, d: cube ? r(d * 0.866, 2) : d };
    },
  };
}

/** ε = a dᵇ. */
const grows = (at: "first" | number, a: number, b: number, more: Partial<NonNullable<Curve["epsilon"]>> = {}): NonNullable<Curve["epsilon"]> => ({
  at,
  of: (d) => a * r(d, 2) ** b,
  sum: (d) => `\u03b5 = ${num(a, 5)} d^{${b}} = ${num(a, 5)} \u00d7 ${d.toFixed(2)}^{${b}} = ${num(a * r(d, 2) ** b)} ${M}`,
  ...more,
});

const aubert = (id: string, material: string, by: Curve["by"], sizes: Curve["sizes"], reach: Curve["reach"], of: [number, number, number], form?: string): Curve => ({ id, material, name: "Aubert 2022", form, by, sizes, reach, reads: "peak", what: "diameter", source: CITE.aubert, ...general(...of) });

/**
 * Every formula and number here was read in the paper itself, except those of Jasieniak, which are from works that quote
 * it. The supporting information of that paper has another formula for the coefficient, which agrees with this one to 4%.
 * The ones a reader is most likely to want come first. Each has its own absorption coefficient or none, because sizes
 * found in different ways differ so much that one paper's coefficient is wrong with another paper's size.
 *
 * Yu's coefficient for small CdSe dots is less than half of Jasieniak's, and other work is on the side of the second: the
 * number of ligands on the dots (Knauf 2016), the optical constants of the solid, and the yield of the reaction that
 * makes them, which would be above 100% with Yu's.
 */
export const CURVES: Curve[] = [
  {
    id: "cdse-jasieniak", material: "CdSe", name: "Jasieniak 2009", by: "microscopy", sizes: [2, 8], reach: [458, 657], reads: "peak", what: "diameter", source: CITE.jasieniak,
    ...polynomial([1.62974e-9, -2.85743e-6, 1.8873e-3, -0.54736, 59.60816]),
    epsilon: {
      at: "first",
      reach: [456, 620],
      width: { eV: 0.06 },
      of: (_, nm) => 155507 + 6.67054e13 * Math.exp(-r(energy(nm) / 0.10551, 3)),
      sum: (_, nm) => {
        const [e, k] = [energy(nm), r(energy(nm) / 0.10551, 3)];
        return `\u03b5 = 155507 + 6.67054 \u00d7 10^{13} e^{\u2212E/0.10551}, where E/0.10551 = ${e.toFixed(4)} / 0.10551 = ${k}, so \u03b5 = 155507 + 6.67054 \u00d7 10^{13} \u00d7 e^{\u2212${k}} = ${num(155507 + 6.67054e13 * Math.exp(-k))} ${M}`;
      },
    },
  },
  { id: "cdse-yu", material: "CdSe", name: "Yu 2003", by: "microscopy", sizes: [0.9, 8.6], reach: [325, 660], reads: "peak", what: "diameter", source: CITE.yu, ...polynomial([1.6122e-9, -2.6575e-6, 1.6242e-3, -0.4277, 41.57]), epsilon: grows("first", 5857, 2.65, { width: { nm: 14 }, smallBelow: 590 }) },
  aubert("cdse-aubert", "CdSe", "X-ray scattering", [2.6, 6.3], [459, 644], [1.698, 6.2, 6.8]),
  aubert("cdse-aubert-w", "CdSe", "X-ray scattering", [2.6, 6.3], [480, 648], [1.736, 6.2, 5.4], "wurtzite"),
  aubert("cdse-aubert-z", "CdSe", "X-ray scattering", [2.6, 6.3], [450, 647], [1.66, 6.2, 7.7], "zinc blende"),
  { id: "cds-yu", material: "CdS", name: "Yu 2003", by: "microscopy", sizes: [1.3, 5.6], reach: [280, 463], reads: "peak", what: "diameter", source: CITE.yu, ...polynomial([-6.6521e-8, 1.9557e-4, -9.2352e-2, 13.29]), epsilon: grows("first", 21536, 2.3, { width: { nm: 11 } }) },
  aubert("cds-aubert", "CdS", "X-ray scattering", [2.5, 5.6], [383, 471], [2.471, 5.3, 3.5]),
  { id: "cdte-yu", material: "CdTe", name: "Yu 2003", by: "microscopy", sizes: [3.4, 9.1], reach: [570, 748], reads: "peak", what: "diameter", source: CITE.yu, ...polynomial([9.8127e-7, -1.7147e-3, 1.0064, -194.84]), epsilon: grows("first", 10043, 2.12, { width: { nm: 18 } }) },
  aubert("cdte-aubert", "CdTe", "published sizes", [2.5, 11], [471, 782], [1.5, 7.1, 8.9]),
  {
    id: "znse-toufanian", material: "ZnSe", name: "Toufanian 2021", by: "X-ray scattering", sizes: [2.07, 5.75], reach: [361, 422], reads: "peak", what: "diameter", source: CITE.toufanian,
    size: (nm) => 215 / (459 - nm),
    sum: (nm) => ({ steps: ["d = 215/(459 \u2212 \u03bb), with \u03bb and d in nm.", `d = 215 / (459 \u2212 ${nm.toFixed(1)}) = ${(215 / (459 - nm)).toFixed(2)} nm.`], d: r(215 / (459 - nm), 2) }),
    epsilon: grows("first", 35100, 1.71, { note: "for bands as narrow as those in the paper" }),
  },
  {
    id: "zno-meulenkamp", material: "ZnO", name: "Meulenkamp 1998", by: "microscopy and X-ray diffraction", sizes: [2.5, 6.5], reach: [325, 366], reads: "half", what: "diameter", source: CITE.meulenkamp,
    size: (nm) => across(1240 / nm - 3.301) / 10,
    sum: (nm) => {
      const k = r(1240 / nm - 3.301, 4);
      const steps = [
        "1240/\u03bb_{\u00bd} = 3.301 + 294.0/d^{2} + 1.09/d, with \u03bb_{\u00bd} in nm and d in \u00e5ngstr\u00f6m.",
        `1240/\u03bb_{\u00bd} \u2212 3.301 = 1240 / ${nm.toFixed(1)} \u2212 3.301 = ${k}, so d = (1.09 + (1.09^{2} + 4 \u00d7 294 \u00d7 ${k})^{(1/2)}) / (2 \u00d7 ${k}) = ${across(k).toFixed(1)} \u00c5, or ${(across(k) / 10).toFixed(2)} nm.`,
      ];
      return { steps, d: r(across(k) / 10, 2) };
    },
  },
  { id: "pbs-moreels", material: "PbS", name: "Moreels 2009", by: "microscopy", sizes: [3.9, 13.3], reach: [1145, 2332], reads: "peak", what: "diameter", source: CITE.moreels, ...inverse(0.41, 0.0252, 0.283), epsilon: grows(400, 23300, 3, { note: "measured in tetrachloroethylene" }) },
  aubert("pbs-aubert", "PbS", "X-ray scattering", [2.8, 10], [819, 1978], [0.42, 17.4, 54]),
  aubert("pbse-aubert", "PbSe", "X-ray scattering", [3.1, 7.8], [1014, 2057], [0.31, 23.6, 82]),
  aubert("inp-aubert", "InP", "published sizes", [2, 5.4], [434, 733], [1.345, 9.5, 12.3]),
  { id: "cuins2-xia", material: "CuInS2", name: "Xia 2018", form: "wurtzite", by: "microscopy", sizes: [2.7, 6.1], reach: [640, 734], reads: "bend", what: "diameter", source: CITE.xia, ...inverse(1.327, 0.0125, 0.225, 0.938), epsilon: grows(400, 10175, 3) },
  { ...aubert("cspbbr3-aubert", "CsPbBr3", "published sizes", [4.7, 12.7], [471.5, 515], [2.38, 7.3, 6.3]), what: "edge length", ...general(2.38, 7.3, 6.3, true) },
];

/** Meulenkamp's formula turned round, in ångström. */
function across(k: number): number {
  return (1.09 + Math.sqrt(1.09 ** 2 + 4 * 294 * k)) / (2 * k);
}

export const curvesFor = (material: string): Curve[] => CURVES.filter((c) => c.material === material);
export const curveName = (c: Curve): string => `${c.name}${c.form ? `, ${c.form}` : ""}`;

/** The material that a trace is named after. */
export function materialIn(name: string): string | undefined {
  const plain = name.replace(/[_^]\{([^{}]*)\}/g, "$1");
  return Object.keys(MATERIALS).find((m) => new RegExp(`(?<![A-Za-z]|\\.\\d{1,2})${m}(?!(?!QD|NC|NP|\\d\\d)[A-Za-z0-9.])`).test(plain)) ?? (/\bCIS\b/.test(plain) ? "CuInS2" : undefined);
}
const SHELL = /[/@]|\bshell/i;

/** How far past the sizes that were measured a curve is still followed, as a guess. */
const PAST = 0.25;

/** A size from a curve, and whether the wavelength is one it was made for. Nothing where the formula goes astray. */
export function sizeFrom(c: Curve, nm: number): { d: number; inside: boolean } | null {
  const d = c.size(nm);
  const [lo, hi] = c.reach;
  if (nm >= lo - 0.5 && nm <= hi + 0.5) return { d: c.sum(nm).d, inside: true };
  if (!(d > c.sizes[0] * (1 - PAST) && d < c.sizes[1] * (1 + PAST))) return null;
  // polynomials turn round, and give sizes that look right for the wrong reason
  let last = c.size(nm < lo ? nm : hi);
  for (let x = (nm < lo ? nm : hi) + 1; x <= (nm < lo ? lo : nm); x++) {
    const next = c.size(x);
    if (!(next > last)) return null;
    last = next;
  }
  return { d: c.sum(nm).d, inside: false };
}

/* ---------- reading the spectrum ---------- */

/** Where a size could be read. */
export interface Place {
  /** In nm; stays the same while the spectrum does. */
  at: number;
  type: "peak" | "shoulder" | "bend" | "half" | "typed";
  /** Where the curve is read, to 0.1 nm. */
  nm: number;
  /** Absorbance at the first band, above the background. */
  a: number;
  /** Half of the band's width, on its long-wavelength side. */
  half?: number;
}

const absorbing = (t: Trace): Trace => (t.kind === "transmittance" ? { ...t, y: absorbance(t), kind: "absorption" } : t);

/** The trace in absorbance against nm, as far as it can be real, and its flat background. */
function read(t: Trace, background: boolean): { s: Trace; p: Points; under: number } {
  const s = usable(absorbing(t)).trace;
  return { s, p: toUnit(s, "nm"), under: background ? flatBackground(s) : 0 };
}

/** How far apart readings are taken together, in eV, to find where the curve bends most. The bands of CuInS₂ are broad. */
const WIDE = 0.1;

/** Where the second derivative against energy is lowest, which is where broad bands lie that don't rise to a maximum. */
function bends(s: Trace): number[] {
  const p = toUnit(withoutSteps(s), "eV");
  const n = p.x.length;
  if (n < 20 || p.x[n - 1] - p.x[0] < 4 * WIDE) return [];
  const { y, bend } = smooth(p, WIDE, 7);
  const { left } = setting(p);
  const top = y.reduce((m, v) => (v > m ? v : m), 0);
  const found: number[] = [];
  for (let i = 1; i < n - 1; i++) {
    if (p.x[i] - p.x[0] < WIDE || p.x[n - 1] - p.x[i] < WIDE || !(bend[i] < 0 && bend[i] <= bend[i - 1] && bend[i] <= bend[i + 1])) continue;
    const bulge = (-bend[i] * WIDE ** 2) / 2;
    if (y[i] < 0.02 * top || bulge < Math.max(0.01 * y[i], left[i])) continue;
    const last = found[found.length - 1];
    if (last !== undefined && p.x[i] - p.x[last] < WIDE) {
      if (bend[i] < bend[last]) found[found.length - 1] = i;
    } else found.push(i);
  }
  return found.map((i) => HC_EV_NM / p.x[i]);
}

/** On from a band to longer wavelengths, to where half of its absorbance is left. */
function halfway(p: Points, from: number, under: number): number | null {
  const half = (valueAt(p, from) - under) / 2 + under;
  for (let i = p.x.findIndex((x) => x > from); i > 0 && i < p.x.length; i++) {
    if (p.y[i] > half) continue;
    const x0 = Math.max(from, p.x[i - 1]);
    const y0 = valueAt(p, x0);
    return y0 === p.y[i] ? p.x[i] : x0 + ((p.x[i] - x0) * (y0 - half)) / (y0 - p.y[i]);
  }
  return null;
}

interface Survey {
  key: string;
  places: Place[];
  /** The bands they belong to, unless they are bends. */
  rows: Map<Place, Row>;
  /** In absorbance. */
  s: Trace;
}
/** The last answers for each trace, because they are asked for each time something is typed. */
const surveys = new WeakMap<Float64Array, Survey[]>();

function survey(t: Trace, reads: Reads, background: boolean): Survey {
  const key = [t.kind, t.xUnit, reads, background].join();
  const had = surveys.get(t.y) ?? [];
  const last = had.find((q) => q.key === key);
  if (last) return last;
  const made = search(t, reads, background);
  surveys.set(t.y, [...had, { key, ...made }]);
  return { key, ...made };
}

function search(t: Trace, reads: Reads, background: boolean): Omit<Survey, "key"> {
  const { s, p, under } = read(t, background);
  const height = (nm: number) => valueAt(p, nm) - under;
  if (reads === "bend") return { s, places: bends(s).map((nm) => ({ at: nm, type: "bend", nm: r(nm, 1), a: height(nm) })), rows: new Map() };
  const rows = new Map<Place, Row>();
  // from the whole trace, because a band is told from the end of the light by where the readings stop
  for (const row of peakRows(absorbing(t), background)) {
    const at = convertX(row.feature.at, s.xUnit, "nm");
    const shoulder = row.feature.type === "shoulder";
    if (reads === "half") {
      const nm = halfway(p, row.own.x, under);
      if (nm !== null) rows.set({ at, type: "half", nm: r(nm, 1), a: height(row.own.x) }, row);
      continue;
    }
    const high = shoulder ? undefined : measureOn(s, row.feature, "nm", background)?.high;
    rows.set({ at, type: shoulder ? "shoulder" : "peak", nm: r(row.own.x, 1), a: row.height ?? height(row.own.x), half: high === undefined ? undefined : high - row.own.x }, row);
  }
  return { s, places: [...rows.keys()].sort((a, b) => b.nm - a.nm), rows };
}

/** The places in a spectrum where this curve could be read, from long wavelengths to short. */
export const placesIn = (t: Trace, c: Curve, background = false): Place[] => survey(t, c.reads, background).places;

/** Bands below this part of the height of the next one are more likely an impurity or a fault of the instrument. */
const SLIGHT = 1 / 6;

/** The place to start from: the first band, also where the dots are too large for this curve. */
export function firstPlace(t: Trace, c: Curve, background = false): Place | undefined {
  const { s, places, rows } = survey(t, c.reads, background);
  const fits = places.filter((q) => sizeFrom(c, q.nm));
  const among = fits.length ? fits : places;
  const main = mainFeature(s, among.flatMap((q) => rows.get(q) ?? []));
  const first = among.find((q) => main && rows.get(q) === main) ?? among[0];
  // without this, dots too large for the curve would get the size that belongs to their second band
  return first && (before(places, first).find((q) => q.type !== "bend" && !sizeFrom(c, q.nm)) ?? first);
}

/** Bands at longer wavelengths than this one that are too high to pass over, the longest first. */
const before = (places: Place[], than: Place): Place[] => places.filter((q) => q.nm > than.nm + 1 && q.a > SLIGHT * than.a);

/** A wavelength that was typed, for a band that isn't found. */
export function typedPlace(t: Trace, nm: number, background = false): Place {
  const { p, under } = read(t, background);
  return { at: nm, type: "typed", nm: r(nm, 1), a: valueAt(p, nm) - under };
}

/* ---------- the answer ---------- */

export interface DotsInput {
  trace: Trace;
  curve: Curve;
  place: Place;
  background?: boolean;
  /** In cm. */
  path?: number;
  /** How many times the sample was diluted for the measurement. */
  diluted?: number;
  /** Allow for a band that is wider than those the coefficient was measured with. */
  widen?: boolean;
}

export interface Dots {
  d: number;
  inside: boolean;
  /** Per mole of dots, and the absorbance it goes with. */
  epsilon?: number;
  a?: number;
  /** In M, before dilution. */
  c?: number;
  /** Why there is no concentration. */
  without?: string;
}

/** The half-width that a coefficient is for, in nm at this wavelength, and in words. */
function widthFor(e: NonNullable<Curve["epsilon"]>, nm: number): { nm: number; said: string } | undefined {
  const w = e.width;
  if (!w) return undefined;
  if ("nm" in w) return { nm: w.nm, said: `${w.nm} nm` };
  const wide = r(HC_EV_NM / (HC_EV_NM / nm - w.eV) - nm, 1);
  return { nm: wide, said: `${w.eV} eV, which is ${wide.toFixed(1)} nm here` };
}

const list = (words: string[]) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`);

export function dots(o: DotsInput): Dots | string {
  const { curve: k, place } = o;
  const found = sizeFrom(k, place.nm);
  if (!found) {
    const others = curvesFor(k.material).filter((c) => c !== k && c.reads === k.reads && sizeFrom(c, place.nm)?.inside);
    const [lo, hi] = k.reach;
    return `${curveName(k)} covers ${MATERIALS[k.material].replace(/[_^]\{([^{}]*)\}/g, "$1")} dots that absorb from about ${Math.round(lo)} to ${Math.round(hi)} nm, which are ${k.sizes[0]} to ${k.sizes[1]} nm across. It can\u2019t give a size for ${place.nm.toFixed(1)} nm.${others.length ? ` Try ${list(others.map(curveName))}.` : " Check the material, or choose another band."}`;
  }
  const out: Dots = { d: found.d, inside: found.inside };
  const e = k.epsilon;
  if (!e) return { ...out, without: `${curveName(k)} gives sizes only.` };
  if (e.reach && !(place.nm >= e.reach[0] && place.nm <= e.reach[1])) return { ...out, without: `The absorption coefficient of ${curveName(k)} holds from ${e.reach[0]} to ${e.reach[1]} nm only.` };
  const scaled = scaledTitle(o.trace);
  if (scaled) return { ...out, without: `This spectrum gives \u201c${scaled}\u201d and not an absorbance, so it can\u2019t tell how many dots there are.` };
  const path = o.path ?? 1;
  const times = o.diluted ?? 1;
  if (!(path > 0) || !(times > 0)) return { ...out, without: "The path length and the dilution have to be above zero." };
  let a = place.a;
  if (e.at !== "first") {
    const { p, under } = read(o.trace, !!o.background);
    a = valueAt(p, e.at) - under;
    if (!Number.isFinite(a)) return { ...out, without: `The absorption coefficient of ${curveName(k)} is for ${e.at} nm, where this spectrum has no reading that can be used.` };
  } else if (o.widen && place.half) a *= place.half / (widthFor(e, place.nm)?.nm ?? place.half);
  if (!(a > 0)) return { ...out, without: "The absorbance has to be above zero for a concentration." };
  out.epsilon = e.of(found.d, place.nm);
  out.a = a;
  out.c = (a / (out.epsilon * path)) * times;
  return out;
}

/** A concentration in the unit that suits it. */
export function amount(c: number): string {
  const [by, unit] = c >= 1e-3 ? [1e3, "mM"] : c >= 1e-6 ? [1e6, "\u03bcM"] : c >= 1e-9 ? [1e9, "nM"] : [1e12, "pM"];
  return `${figure(c * by, 3)} ${unit}`;
}

const READS: Record<Place["type"], string> = {
  peak: "First absorption peak",
  shoulder: "First absorption band, a shoulder, placed where the second derivative against energy is lowest",
  bend: "First absorption band, where the second derivative against energy is lowest, as this curve was made",
  half: "Where the absorbance has fallen to half of what it is at the first band, as this curve was made",
  typed: "Wavelength that was typed",
};

export function dotsReport(o: DotsInput, found: Dots): Report {
  const { curve: k, place } = o;
  const nm = place.nm;
  const material = MATERIALS[k.material];
  const out: Report = { results: [], steps: [], cautions: [], sources: [k.source], written: { result: "", method: [] } };
  const say = (text: string) => out.cautions.push(text);
  const symbol = k.reads === "half" ? "\u03bb_{\u00bd}" : "\u03bb";
  const way = (c: Curve) => c.by.replace("microscopy", "electron microscopy");
  const how = way(k);

  out.results.push({ name: k.what === "diameter" ? "Diameter" : "Edge length", value: `${found.d.toFixed(2)} nm`, note: `${curveName(k)}, from ${how}` });
  out.steps.push(`${READS[place.type]}: ${symbol} = ${nm.toFixed(1)} nm.`);
  const [first, ...rest] = k.sum(nm).steps;
  out.steps.push(`Size of ${material} dots, from the curve of ${curveName(k)}: ${first}`, ...rest);

  const e = k.epsilon;
  const wide = e && place.half !== undefined ? widthFor(e, nm) : undefined;
  if (found.c !== undefined && found.epsilon !== undefined && found.a !== undefined && e) {
    const path = o.path ?? 1;
    const times = o.diluted ?? 1;
    const eps = Number(found.epsilon.toPrecision(4));
    const where = e.at === "first" ? "at the first peak" : `at ${e.at} nm`;
    out.steps.push(`Absorption coefficient of one mole of dots ${where}${e.note ? `, ${e.note}` : ""}: ${e.sum(found.d, nm)}.`);
    let a = Number(found.a.toPrecision(4));
    if (o.widen && wide) {
      const [seen, half] = [Number(place.a.toPrecision(4)), r(place.half!, 1)];
      a = Number(((seen * half) / wide.nm).toPrecision(4));
      out.steps.push(`This band is ${half.toFixed(1)} nm wide from its top to half its height, on the long-wavelength side. \u03b5 is for bands of ${wide.said}. Such a band would have the absorbance A = ${figure(seen)} \u00d7 ${half.toFixed(1)} / ${wide.nm} = ${figure(a)}.`);
    }
    const c = a / (eps * Number(path.toPrecision(4)));
    out.steps.push(`Concentration of dots: c = A/(\u03b5l) = ${figure(a)} / (${figure(eps)} \u00d7 ${figure(path)}) = ${figure(c, 3)} M${times === 1 ? `, or ${amount(c)}` : `. Before it was diluted ${figure(times)} times: ${figure(c, 3)} \u00d7 ${figure(times)} = ${figure(Number(c.toPrecision(3)) * times, 3)} M`}.`);
    out.results.push(
      { name: "Concentration", value: amount(found.c), note: times === 1 ? "of dots, not of atoms" : "of dots, before dilution" },
      { name: "Absorption coefficient", value: `${figure(found.epsilon, 3)} ${M}`, note: where },
    );
    if (found.a > 2 || place.a > 2) say(`The absorbance is ${figure(Math.max(found.a, place.a), 3)}. Above about 2, stray light makes most instruments read too low.`);
    else if (found.a < 0.02) say(`The absorbance is only ${figure(found.a, 2)}, so an offset of 0.002 already matters. A more concentrated sample or a longer cuvette would help.`);
    const off = wide ? wide.nm / place.half! - 1 : 0;
    if (!o.widen && (off < 1 / 1.15 - 1 || off > 0.15)) say(`This band is ${place.half!.toFixed(0)} nm wide from its top to half its height, and \u03b5 is for bands of ${wide!.said}. That makes the concentration about ${Math.abs(100 * off).toFixed(0)}% too ${off < 0 ? "low" : "high"}. Turn on the correction for the width.`);
    const { p, under } = read(o.trace, !!o.background);
    const beyond = valueAt(p, p.x[p.x.length - 1]) - under;
    if (p.x[p.x.length - 1] > nm + 60 && beyond > 0.05 * place.a) say(`At ${p.x[p.x.length - 1].toFixed(0)} nm, where these dots don\u2019t absorb, the absorbance is still ${figure(beyond, 2)}. That is scattering or a baseline offset, and it makes the concentration too high.`);
  } else if (found.without) out.steps.push(`No concentration: ${found.without}`);

  // coefficients differ more than sizes do
  const rival = e && curvesFor(k.material).find((c) => c !== k && c.epsilon && c.reads === k.reads);
  const its = rival && dots({ ...o, curve: rival });
  const second = rival && typeof its === "object" && its.c !== undefined ? { name: curveName(rival), d: its.d, c: amount(its.c), sum: rival.epsilon!.sum(its.d, nm) } : undefined;
  const small = [e, rival?.epsilon].map((q) => q?.smallBelow ?? 0).find((below) => nm < below);
  if (second) {
    out.results.push({ name: `Concentration by ${second.name}`, value: second.c, note: "see the working" });
    out.steps.push(`${second.name} measured \u03b5 too. With the size from its own curve, ${second.d.toFixed(2)} nm: ${second.sum}. That gives ${second.c}.${small ? ` For ${material} dots that absorb below about ${small} nm, other measurements agree better with the larger \u03b5.` : ""}`);
  }
  if (small && (second || found.c !== undefined)) out.sources.push(CITE.knauf);
  if (e?.smallBelow && small && found.c !== undefined) say(`For ${material} dots that absorb below about ${small} nm, other measurements give a larger \u03b5 than ${curveName(k)}, so this concentration is probably too high.${second ? ` By ${second.name} it is ${second.c}.` : ""}`);

  // how much a small error in reading the band would matter
  if (sizeFrom(k, nm - 1) && sizeFrom(k, nm + 1)) {
    const dd = (k.size(nm + 1) - k.size(nm - 1)) / 2;
    const more = e && found.c !== undefined ? (e.of(k.size(nm + 1), nm + 1) / e.of(k.size(nm - 1), nm - 1) - 1) / 2 : 0;
    out.steps.push(`Placing the band 1 nm too far to long wavelengths makes the size ${dd.toFixed(dd < 0.095 ? 3 : 2)} nm too large${Math.abs(more) > 0.0005 ? ` and the concentration ${figure(100 * Math.abs(more), 1)}% too ${more > 0 ? "low" : "high"}` : ""}.`);
  }

  const others = curvesFor(k.material).filter((c) => c !== k && c.reads === k.reads && c.what === k.what).flatMap((c) => {
    const s = sizeFrom(c, nm);
    return s ? [{ c, ...s }] : [];
  });
  if (others.length) {
    const sizes = others.map((q) => q.d);
    const [a, b] = [Math.min(...sizes).toFixed(2), Math.max(...sizes).toFixed(2)];
    out.results.push({ name: others.length > 1 ? "By other curves" : "By another curve", value: `${a === b ? a : `${a} to ${b}`} nm`, note: "see the working" });
    out.steps.push(`Other curves for ${material}: ${others.map((q) => `${curveName(q.c)} (${way(q.c)}) gives ${q.d.toFixed(2)} nm${q.inside ? "" : ", outside its sizes"}`).join("; ")}. Sizes from X-ray scattering are often larger than those from microscope images${e ? ", and \u03b5 rises steeply with size, so use the \u03b5 of one paper only with the size from the same paper" : ""}. In a paper, say which curve you used.`);
    out.sources.push(CITE.kuno);
  }

  const [longer] = place.type === "typed" ? [] : before(placesIn(o.trace, k, o.background), place);
  if (longer) say(`There is also a band at ${longer.nm.toFixed(1)} nm. If it is one of these dots, it is their first band and not the one used here, and the size is wrong.`);

  if (!found.inside) {
    const good = others.filter((q) => q.inside).map((q) => curveName(q.c));
    out.cautions.unshift(`This curve was made from dots of ${k.sizes[0]} to ${k.sizes[1]} nm that absorb from about ${Math.round(k.reach[0])} to ${Math.round(k.reach[1])} nm. Outside that, the size is a guess.${good.length ? ` ${list(good)} ${good.length > 1 ? "cover" : "covers"} this wavelength.` : ""}`);
  }
  if (place.type === "shoulder") say("The first band is a shoulder, not a peak, so its place and its absorbance are less certain, and so are the size and the concentration.");
  if (place.type === "typed" && k.reads === "half" && found.inside) out.steps.push("This curve needs the wavelength where half of the absorbance is left, not that of the peak.");
  const called = materialIn(o.trace.name);
  if (called && called !== k.material) say(`The name of this trace says ${MATERIALS[called]}, and the curve is for ${material}.`);
  if (SHELL.test(o.trace.name)) say("This looks like a core with a shell. These curves are for bare dots, and a shell moves the band. Measure the cores before the shell goes on.");

  const [size, c] = [`${found.d.toFixed(1)} nm`, found.c];
  const read1 = k.reads === "half" ? `the absorbance falls to half of that of the first absorption band at ${nm.toFixed(0)} nm` : `the first absorption band is at ${nm.toFixed(0)} nm`;
  out.written = {
    result: `${o.trace.name}: ${read1}, which gives ${k.what === "diameter" ? "a diameter" : "an edge length"} of ${size}${c === undefined ? "" : ` and a concentration of ${amount(c)}`}.`,
    ...(c !== undefined && { path: o.path ?? 1 }),
    method: [
      { text: `The size of the ${material} dots was determined from ${k.reads === "half" ? "the wavelength at which the absorbance falls to half of that of their first absorption band" : `the position of their first absorption band${k.reads === "bend" ? " in the second derivative of the spectrum" : ""}`}, with the sizing curve of ${k.name.replace(/ \d+$/, "")}${k.name.startsWith("Meulenkamp") ? "" : " and co-workers"}${k.form ? ` for ${k.form} dots` : ""}, which is based on ${how}.`, cites: [k.source] },
      ...(c === undefined ? [] : [{ text: `Their concentration was determined from the absorbance ${e!.at === "first" ? "of that band" : `at ${e!.at} nm`} and the size-dependent absorption coefficient of the same work${o.widen && wide ? ", corrected for the width of the band" : ""}.`, cites: [k.source] }]),
    ],
  };
  return out;
}
