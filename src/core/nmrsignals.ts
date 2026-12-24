import { list } from "./labels";
import { nucleusText, type Nmr } from "./nmr";
import { expected, findPeaks, fits, integral, knownOf, misplaced, nameSignal, narrowest, perProton, signalsOf, type Found, type Known, type NmrPeak, type Signal } from "./nmrpeaks";
import type { Multiplet } from "./multiplet";
import { SOLVENT } from "./shifts";
import { CITE } from "./sources";
import type { Spectrum } from "./types";
import type { Report, Sentence } from "./working";

/* The signals of an NMR spectrum as a list, with what to write about them in a paper. */

export type NmrTrace = Pick<Spectrum, "name" | "x" | "y" | "recorded"> & { nmr: Nmr };

export const hasNmr = <T extends Pick<Spectrum, "nmr">>(t: T): t is T & { nmr: Nmr } => t.nmr !== undefined;

/** A signal in the list. Places are in ppm of the spectrum before it was moved, so that they stay with their peaks. */
export interface Listed {
  from: number;
  to: number;
  /** What the user says it is, where the program is wrong. */
  kind?: string;
  /** What it was assigned to, as in "H-3". */
  note?: string;
  /** Left out of the text and of the figure. */
  skip?: boolean;
}

/** Which signal says how large the area of one nucleus is. */
export interface Counted {
  from: number;
  to: number;
  n: number;
}

export interface SignalRow {
  item: Listed;
  /** In ppm as plotted. */
  from: number;
  to: number;
  at: number;
  m: Multiplet;
  /** "br s" and the like, as it goes into the text. */
  kind: string;
  area: number;
  /** How many nuclei the area stands for. */
  n: number;
  known?: Known;
}

const offsets = new WeakMap<Float64Array, Map<string, number>>();
/** How far a spectrum has to move for its solvent to be where it belongs, unless somebody has seen to that. */
export function offsetOf(t: NmrTrace): number {
  const { nucleus, mhz, solvent, how } = t.nmr;
  if (how.by) return 0;
  const key = [nucleus, mhz, solvent].join(" ");
  const had = offsets.get(t.y) ?? new Map<string, number>();
  offsets.set(t.y, had);
  let by = had.get(key);
  if (by === undefined) had.set(key, (by = misplaced(findPeaks(t, mhz, 0.005), nucleus, mhz, solvent)?.by ?? 0));
  return by;
}

/** Parts with peaks that aren't from the sample. */
const strange = (t: NmrTrace) => {
  const all = expected(t.nmr.nucleus, t.nmr.solvent);
  const off = offsetOf(t);
  return (q: NmrPeak, narrow: number) => all.some((e) => Math.abs(e.at - q.at - off) < 2 * e.near && fits(e, q.width, narrow));
};

const peaksOf = new WeakMap<Float64Array, Map<string, Found>>();
/** The lines of a spectrum that reach this share of the tallest one of the sample. */
export function linesOf(t: NmrTrace, least?: number): Found {
  const share = least ?? (t.nmr.nucleus === "1H" ? 0.01 : 0.03);
  const key = [share, t.nmr.mhz, t.nmr.solvent, t.nmr.nucleus, t.nmr.how.by].join(" ");
  const had = peaksOf.get(t.y) ?? new Map<string, Found>();
  peaksOf.set(t.y, had);
  let found = had.get(key);
  if (!found) had.set(key, (found = findPeaks(t, t.nmr.mhz, share, strange(t))));
  return found;
}

/** The signals that the program finds. Those that aren't from the sample, or hardly there at all, aren't counted. */
export function suggested(t: NmrTrace): Listed[] {
  const { nucleus, mhz, solvent, how } = t.nmr;
  const all = signalsOf(t, linesOf(t), nucleus, mhz, solvent, offsetOf(t)).map((s) => ({ s, area: s.known ? 0 : integral(t, s.from, s.to, mhz) }));
  const least = countable(nucleus) ? 0.003 * all.reduce((sum, a) => sum + a.area, 0) : -Infinity;
  return all.map(({ s, area }) => ({ from: s.from - how.moved, to: s.to - how.moved, ...((s.known || area < least) && { skip: true }) }));
}

/** Put a part that was dragged over in the list. Signals that it covers go, and others end where it begins. */
export function withPart(list: Listed[], from: number, to: number): Listed[] {
  const out: Listed[] = [];
  for (const s of list) {
    const both = Math.min(s.to, to) - Math.max(s.from, from);
    if (both <= 0) out.push(s);
    else if (both < 0.5 * (s.to - s.from)) out.push(s.from < from && s.to > to ? { ...s, to: from } : s.from < from ? { ...s, to: from } : { ...s, from: to });
  }
  return [...out, { from, to }].sort((a, b) => a.from - b.from);
}

const named = new WeakMap<Float64Array, Map<string, Multiplet>>();

export function rowsOf(t: NmrTrace, items: Listed[], counted?: Counted): SignalRow[] {
  const { nucleus, mhz, solvent, how } = t.nmr;
  const found = linesOf(t);
  const had = named.get(t.y) ?? new Map<string, Multiplet>();
  named.set(t.y, had);
  const rows = items.map((item): SignalRow => {
    const [from, to] = [item.from + how.moved, item.to + how.moved];
    const peaks = found.peaks.filter((q) => q.at >= from && q.at <= to);
    // weak peaks count where somebody marked them
    const lines = peaks.length ? peaks : linesOf(t, 0.0005).peaks.filter((q) => q.at >= from && q.at <= to);
    const key = [from, to, mhz, item.kind].join(" ");
    let m = had.get(key);
    if (!m) had.set(key, (m = nucleus === "13C" && !item.kind ? alone(lines, from, to, mhz) : nameSignal(t, { from, to, peaks: lines }, mhz, found.noise, item.kind)));
    const s: Signal | undefined = lines.length ? { from, to, peaks: lines } : undefined;
    return { item, from, to, m, at: m.at / (mhz || 1), kind: item.kind?.trim() || (m.name === "s" && m.width > 8 ? "br s" : m.name), area: integral(t, from, to, mhz), n: NaN, known: s && knownOf(s.peaks, nucleus, solvent, offsetOf(t), narrowest(found.peaks)) };
  });
  const unit = counted ? integral(t, counted.from + how.moved, counted.to + how.moved, mhz) / counted.n : perProton(rows.filter((r) => !r.item.skip).map((r) => r.area));
  for (const r of rows) r.n = r.area / unit;
  return rows;
}

/** A carbon has one line, and that of the solvent is told by its middle. */
function alone(peaks: Signal["peaks"], from: number, to: number, mhz: number): Multiplet {
  if (!peaks.length) return { name: "s", J: [], at: ((from + to) / 2) * mhz, width: 0, off: 1 };
  const tall = peaks.reduce((a, b) => (b.height > a.height ? b : a));
  const middle = peaks.length > 2 ? peaks[peaks.length >> 1] : tall;
  return { name: "s", J: [], at: middle.at * (mhz || 1), width: tall.width, off: 0 };
}

const minus = (s: string) => s.replace(/-(?=\d)/g, "\u2212");
/** The name of the program for a nucleus whose areas are counted: "H" for hydrogen. */
export const symbolOf = (nucleus: string): string => nucleus.replace(/^\d+/, "");
/** Are areas proportional to the number of nuclei in the usual experiment? Those of carbon aren't. */
export const countable = (nucleus: string): boolean => nucleus !== "13C" && nucleus !== "15N" && nucleus !== "29Si";

/** How many nuclei, as papers say it: whole numbers, unless there is less than half a nucleus. */
export const wholeOf = (n: number): string => (n >= 0.5 ? n.toFixed(0) : minus(Math.max(0, n).toFixed(1)));

const jText = (J: number[]) => (J.some(Number.isFinite) ? `, J = ${J.filter(Number.isFinite).map((j) => j.toFixed(1)).join(", ")} Hz` : "");

/**
 * What a signal is assigned to, as people type it, with the numbers of a formula as subscripts: CH3, N(CH3)2, C6H5.
 * H2 or C3 alone stay as they are, because there the number is the place of an atom in the molecule.
 */
export function assigned(note: string): string {
  if (/[_^]\{/.test(note)) return note;
  return note.replace(/[^\s,;/=\u2013-]+/g, (word) => (/(?:[CNOSPB]|Si)H\d|\)\d|CF\d|C\d+H/.test(word) ? word.replace(/(?<=[A-Za-z)])\d+/g, "_{$&}") : word));
}

/** One signal, "7.26 (d, J = 8.1 Hz, 2H)". */
export function signalText(r: SignalRow, nucleus: string): string {
  const note = assigned(r.item.note?.trim() ?? "");
  if (nucleus === "13C") return `${minus(r.at.toFixed(1))}${note ? ` (${note})` : ""}`;
  const digits = nucleus === "1H" ? 2 : 1;
  const many = /\bm\b/.test(r.kind);
  const at = many ? `${minus(r.to.toFixed(digits))}\u2013${minus(r.from.toFixed(digits))}` : minus(r.at.toFixed(digits));
  return `${at} (${r.kind}${many || /\bs\b/.test(r.kind) ? "" : jText(r.m.J)}${countable(nucleus) ? `, ${wholeOf(r.n)}${symbolOf(nucleus)}` : ""}${note ? `, ${note}` : ""})`;
}

/** What chemists write about a spectrum, from high shifts to low ones. */
export function paperText(t: NmrTrace, rows: SignalRow[]): string {
  const { nucleus, mhz, solvent } = t.nmr;
  const from = [mhz ? `${Math.round(mhz)} MHz` : "", solvent ? (SOLVENT[solvent]?.text ?? solvent) : "[solvent]"].filter(Boolean).join(", ");
  const own = rows.filter((r) => !r.item.skip).sort((a, b) => b.at - a.at);
  let each = own.map((r) => signalText(r, nucleus));
  // two carbons that would read the same get another digit
  if (nucleus === "13C") each = own.map((r, i) => (each.filter((e) => e === each[i]).length > 1 ? each[i].replace(/^[\u2212\d.]+/, minus(r.at.toFixed(2))) : each[i]));
  return `${nucleusText(nucleus)}${nucleus === "13C" ? "{^{1}H}" : ""} NMR (${from}) \u03b4 ${each.join(", ")}.`;
}

/** "7.26 ppm" as part of a sentence. */
export const ppm = (v: number, nucleus: string): string => `${minus(v.toFixed(nucleus === "1H" ? 2 : 1))} ppm`;

/** How shifts were set, for the methods. */
export function referenced(n: Nmr): Sentence {
  if (n.how.by) return { text: `Chemical shifts are given relative to ${n.how.by}.`, cites: n.solvent && /CD|OD|DMSO|acetone|C_\{6\}/i.test(n.how.by) || /CHCl|HDO/.test(n.how.by) ? [CITE.fulmer] : undefined };
  return { text: "Chemical shifts are given in ppm relative to [reference]." };
}

/** The time from one pulse to the next, in s. The signal is recorded in a part of it, in which the sample recovers as well. */
function betweenPulses(t: NmrTrace): number {
  const { fid } = t.nmr;
  return Number.parseFloat(t.recorded?.wait ?? "") + (fid ? fid.re.length / fid.width : 0);
}
const seconds = (v: number) => `${v < 10 ? v.toFixed(1).replace(/\.0$/, "") : v.toFixed(0)} s`;

/** The signal that was picked, with where its numbers come from. */
export function signalReport(t: NmrTrace, rows: SignalRow[], picked: SignalRow, counted?: Counted): Report {
  const { nucleus, mhz } = t.nmr;
  const { m } = picked;
  const symbol = symbolOf(nucleus);
  const counts = countable(nucleus);
  const inside = linesOf(t).peaks.filter((q) => q.at >= picked.from && q.at <= picked.to);
  const reference = counted ? rows.find((r) => Math.abs(r.item.from - counted.from) < 1e-9 && Math.abs(r.item.to - counted.to) < 1e-9) : undefined;
  const digits = nucleus === "1H" ? 3 : 2;
  const cautions: string[] = [];
  const wait = betweenPulses(t);
  if (t.nmr.guessed) cautions.push("The file doesn\u2019t say at how many MHz this was recorded, so the coupling constants in Hz rest on a guess. Set it under \u201cFrom signal to spectrum\u201d.");
  if (counts && wait > 0 && wait < 5) cautions.push(`Only ${seconds(wait)} passed from one pulse to the next. Signals that relax slowly, often aromatic ones and those of solvents, then come out too small.`);
  if (m.name === "m" && !picked.item.kind) cautions.push("No simple pattern fits these lines. They can belong to several signals, or to protons that couple strongly.");
  else if (m.off > 0.03 && m.off < 1) cautions.push(`The pattern leaves ${(100 * m.off).toFixed(0)}% of the signal unexplained. Look at whether it is the right one.`);
  const text = paperText(t, rows);
  return {
    results: [
      { name: "Chemical shift", value: `${minus(picked.at.toFixed(digits))} ppm`, note: `${minus((picked.at * mhz).toFixed(1))} Hz` },
      ...(nucleus === "13C" ? [] : [{ name: "Pattern", value: picked.kind, ...(m.J.length && { note: `J = ${m.J.map((j) => j.toFixed(1)).join(", ")} Hz` }) }]),
      ...(m.width > 0 ? [{ name: "Width of a line", value: `${m.width.toFixed(1)} Hz` }] : []),
      ...(counts ? [{ name: "Area", value: `${picked.n.toFixed(2)} ${symbol}` }] : []),
    ],
    steps: [
      `The signal runs from ${minus(picked.to.toFixed(digits))} to ${minus(picked.from.toFixed(digits))} ppm. In it ${inside.length === 1 ? "is one line" : `are ${inside.length || "no clear"} lines`}${inside.length ? `, at ${list([...inside].reverse().slice(0, 12).map((q) => minus(q.at.toFixed(digits + 1))))}${inside.length > 12 ? " and more" : ""} ppm` : ""}.`,
      ...(m.J.length ? [`${mhz.toFixed(2)} Hz are one ppm at this frequency. The pattern \u201c${m.name}\u201d with J = ${m.J.map((j) => j.toFixed(1)).join(" and ")} Hz and lines ${m.width.toFixed(1)} Hz wide was fitted to the spectrum in this range, and explains ${(100 * (1 - m.off)).toFixed(m.off < 0.01 ? 1 : 0)}% of it.`] : []),
      ...(counts ? [reference ? (reference === picked ? `The area of this signal was set to ${counted!.n} ${symbol}, and the others follow from it.` : `Its area is ${(picked.area / reference.area).toFixed(3)} times that of the signal at ${ppm(reference.at, nucleus)}, which was set to ${counted!.n} ${symbol}: ${(picked.area / reference.area).toFixed(3)} \u00d7 ${counted!.n} = ${picked.n.toFixed(2)}.`) : `The program chose a scale at which most areas are near whole numbers. Type the number for one signal that you are sure of, and the others follow.`] : []),
    ],
    cautions,
    sources: [CITE.gottlieb, CITE.fulmer],
    written: { result: text, method: [referenced(t.nmr)] },
  };
}

/** The part of the axis with signals in it, and the heights in it without those of the solvent. */
export function windowOf(t: NmrTrace): [number, number] {
  const { peaks } = linesOf(t);
  const [a, b] = [t.x[0], t.x[t.x.length - 1]];
  if (!peaks.length) return [a, b];
  const H = t.nmr.nucleus === "1H";
  const own = peaks.map((q) => q.at);
  const room = H ? 0.5 : 0.05 * Math.max(20, own[own.length - 1] - own[0]);
  const [lo, hi] = [Math.min(own[0], H ? 1 : 10) - room, Math.max(own[own.length - 1], H ? 7.5 : 80) + room];
  return H || t.nmr.nucleus === "13C" ? [Math.max(a, H ? Math.floor(2 * lo) / 2 : Math.floor(lo / 5) * 5), Math.min(b, H ? Math.ceil(2 * hi) / 2 : Math.ceil(hi / 5) * 5)] : [Math.max(a, own[0] - Math.max(room, 0.15 * (b - a))), Math.min(b, own[own.length - 1] + Math.max(room, 0.15 * (b - a)))];
}

/** Which points belong to the solvent, water or the reference, so that they don't decide how tall the rest is. */
export function without(t: NmrTrace): Float64Array {
  const { mhz, nucleus, solvent } = t.nmr;
  const { peaks } = linesOf(t);
  const off = offsetOf(t);
  const apart = strange(t);
  const narrow = narrowest(peaks);
  const own = peaks.filter((q) => !apart(q, narrow));
  // where there is nothing else, they are what there is to see
  if (!own.length) return t.y;
  // water and the reference are single lines, so one with a line on each side is the middle of a signal of the sample
  const inside = (q: NmrPeak) => [-1, 1].every((way) => peaks.some((o) => (o.at - q.at) * way * (mhz || 1) > 2 && (o.at - q.at) * way * (mhz || 1) < 15 && o.height > 0.25 * q.height));
  const parts = expected(nucleus, solvent).flatMap((e) => peaks.filter((q) => Math.abs(q.at + off - e.at) < 2 * e.near && !(e.shape === "s" && inside(q)) && fits(e, q.width, narrow) && q.height > 1.05 * Math.max(...own.map((o) => o.height))).map((q) => [q.at - Math.max(12 * q.width, 10) / (mhz || 1), q.at + Math.max(12 * q.width, 10) / (mhz || 1)]));
  return parts.length ? t.y.map((v, i) => (parts.some(([a, b]) => t.x[i] > a && t.x[i] < b) ? NaN : v)) : t.y;
}

/* ---------- amounts ---------- */

/** Substances that people weigh in to compare others with: their singlets, and what a mole of them weighs. */
export const STANDARDS: { name: string; mass: number; signals: { n: number; about: string }[] }[] = [
  { name: "1,3,5-Trimethoxybenzene", mass: 168.19, signals: [{ n: 3, about: "CH, near 6.1 ppm" }, { n: 9, about: "OCH_{3}, near 3.8 ppm" }] },
  { name: "Maleic acid", mass: 116.07, signals: [{ n: 2, about: "CH, near 6.3 ppm" }] },
  { name: "Dimethyl sulfone", mass: 94.13, signals: [{ n: 6, about: "CH_{3}, near 3.0 ppm" }] },
  { name: "Dibromomethane", mass: 173.83, signals: [{ n: 2, about: "CH_{2}, near 4.9 ppm" }] },
  { name: "1,4-Dioxane", mass: 88.11, signals: [{ n: 8, about: "CH_{2}, near 3.7 ppm" }] },
  { name: "Ferrocene", mass: 186.03, signals: [{ n: 10, about: "CH, near 4.2 ppm" }] },
  { name: "Mesitylene", mass: 120.19, signals: [{ n: 3, about: "CH, near 6.8 ppm" }, { n: 9, about: "CH_{3}, near 2.3 ppm" }] },
  { name: "1,2,4,5-Tetrachloro-3-nitrobenzene", mass: 260.88, signals: [{ n: 1, about: "CH" }] },
];

export interface AmountInput {
  sample: { row: SignalRow; n: number };
  standard: { row: SignalRow; n: number; name: string };
  /** The concentration of the standard in the tube, in mmol/L. */
  concentration?: number;
  /** That of the quantum dots, in \u03bcmol/L. */
  dots?: number;
  /** What was weighed in: milligrams, grams per mole, and the purity of the standard in percent. */
  weighed?: { sample: number; sampleMass: number; standard: number; standardMass: number; purity: number };
}

const sig = (v: number, digits = 3) => (v !== 0 && Math.abs(v) < 1e4 && Math.abs(v) >= 1e-3 ? String(Number(v.toPrecision(digits))) : v.toExponential(digits - 1));

/** How much there is of something, from its signal and that of a substance whose amount is known. */
export function amountReport(t: NmrTrace, o: AmountInput): Report {
  const { nucleus } = t.nmr;
  const [s, r] = [o.sample, o.standard];
  const ratio = (s.row.area / s.n) / (r.row.area / r.n);
  const symbol = symbolOf(nucleus);
  const results: Report["results"] = [{ name: "Molecules for each one of the standard", value: sig(ratio) }];
  const standard = r.name || "the standard";
  const steps = [
    `The area of the signal at ${ppm(s.row.at, nucleus)} is ${(s.row.area / r.row.area).toFixed(4)} times that of ${standard} at ${ppm(r.row.at, nucleus)}.`,
    `They stand for ${s.n} and ${r.n} ${symbol} of a molecule: ${(s.row.area / r.row.area).toFixed(4)} \u00d7 ${r.n} / ${s.n} = ${sig(ratio, 4)} molecules for each one of the standard.`,
  ];
  let written = `From the ${nucleusText(nucleus)} NMR spectrum of ${t.name}, with ${standard} as an internal standard, `;
  const found: string[] = [];
  if (o.concentration) {
    const c = ratio * o.concentration;
    results.push({ name: "Concentration", value: `${sig(c)} mmol/L` });
    steps.push(`Times the ${sig(o.concentration, 4)} mmol/L of the standard, that is ${sig(c, 4)} mmol/L.`);
    found.push(`the concentration is ${sig(c)} mmol/L`);
    if (o.dots) {
      const each = (1000 * c) / o.dots;
      results.push({ name: "Ligands for each dot", value: sig(each) });
      steps.push(`There are ${sig(o.dots, 4)} \u03bcmol/L of quantum dots, so ${sig(1000 * c, 4)} / ${sig(o.dots, 4)} = ${sig(each, 4)} for each of them.`);
      found.push(`there are ${sig(each)} for each quantum dot`);
    }
  }
  if (o.weighed) {
    const w = o.weighed;
    const purity = (ratio * w.sampleMass * w.standard * w.purity) / (w.standardMass * w.sample);
    results.push({ name: "Purity by mass", value: `${purity.toFixed(1)}%` });
    steps.push(`Purity = ${sig(ratio, 4)} \u00d7 (${w.sampleMass} / ${w.standardMass}) \u00d7 (${w.standard} mg / ${w.sample} mg) \u00d7 ${w.purity}% = ${purity.toFixed(1)}%.`);
    found.push(`the purity is ${purity.toFixed(1)}% by mass`);
  }
  if (!found.length) found.push(`there are ${sig(ratio)} molecules for each one of the standard`);
  written += `${list(found)}.`;
  const wait = betweenPulses(t);
  return {
    results,
    steps,
    cautions: [
      ...(wait > 0 && wait < 30 ? [`The file says that ${seconds(wait)} passed from one pulse to the next. For amounts it should be at least five times the longest T_{1}, often 30 to 60 s, or slow signals count for too little.`] : wait > 0 ? [] : ["Areas only give amounts when the time from one pulse to the next was at least five times the longest T_{1}, often 30 to 60 s. The file doesn\u2019t say how long it was."]),
      ...(o.dots ? ["Ligands bound to dots have broad signals. If those lie under others, or are too broad to see, the number comes out too small."] : []),
    ],
    sources: [CITE.bharti],
    written: { result: written, method: [{ text: `Amounts were found from the areas of ${nucleusText(nucleus)} NMR signals, relative to an internal standard.`, cites: [CITE.bharti] }] },
  };
}
