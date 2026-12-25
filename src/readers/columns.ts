import { usualRadiation } from "../core/powder";
import { conditionOf } from "../core/series";
import { plainNmr } from "../core/nmr";
import { asElectric } from "../core/currents";
import { coreIn } from "../core/levels";
import { parted, PHOTONS, type Photo } from "../core/photo";
import { particleCurve } from "./particles";
import { cyclesIn, sweepsIn } from "../core/sweeps";
import { tidy, type Kind, type Spectrum, type XUnit } from "../core/types";

/* What column titles say about the numbers under them. Text files, spreadsheets and Origin projects all use this. */

export const baseName = (f: string) => f.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, "");

/** "Binding Energy (eV)", "BE (eV)" and "B.E.", but not "Be" for beryllium. */
const isBound = (head: string) => /\bbinding[\s_-]*energ|\bbindungsenerg/i.test(head) || /\b(BE|B\.\s?E\.?)\s*([([/,]?\s*(eV|E)\b.*)?$/.test(head);
const isKinetic = (head: string) => /\bkineti(c|sche)[\s_-]*energ/i.test(head) || /\b(KE|K\.\s?E\.?)\s*([([/,]?\s*(eV|E)\b.*)?$/.test(head);

/** "2theta", "2-Theta", "2θ (°)", "°2Th." and "Two theta". */
const ANGLE = /(2|two)\s*[-_*]?\s*(theta|θ|ϑ|th\b)/;

export function unitOf(header: string): XUnit | null {
  const h = header.toLowerCase();
  if (isBound(header) || isKinetic(header)) return "BE";
  if (/raman/.test(h)) return "raman";
  if (/\bppm\b|chemical shift/.test(h)) return "ppm";
  if (ANGLE.test(h)) return "2theta";
  if (/^\s*q\b.*(\u00e5|ang|nm|a\s*\^?\{?[-\u2212\u207b]|1\s*\/\s*a)|scattering vector/.test(h)) return "q";
  if (/cm\s*\^?\{?[-\u2212\u207b]\s*[1\u00b9]|1\/cm|wavenumber/.test(h)) return "cm-1";
  if (/\bev\b|energy/.test(h)) return "eV";
  if (/\bnm\b|nanomet|wavelength|lambda|^wav$/.test(h)) return "nm";
  if (timeScale(h) !== null) return "ns";
  return null;
}

/** Of the titles over a column of positions, the one that says most. A bare "eV" can stand under "Binding Energy". */
export const positionIn = (heads: string[]): string => heads.find((h) => unitOf(h) === "BE") ?? heads.find((h) => h && unitOf(h) !== null) ?? "";

/** How many ns one unit of a time column is, or null when the header doesn't name a time unit. */
export function timeScale(header: string): number | null {
  const h = header.toLowerCase();
  if (/\bns\b|nanosec/.test(h)) return 1;
  if (/\bps\b|picosec/.test(h)) return 1e-3;
  if (/(^|[^a-z])[u\u00b5\u03bc]s\b|microsec/.test(h)) return 1e3;
  if (/\bms\b|millisec/.test(h)) return 1e6;
  if (/\btime\b.*\b(s|sec|seconds?)\b/.test(h)) return 1e9;
  return null;
}

/** Names people give the trace of the light pulse itself. */
const PROMPT = /\b(irf|prompt|instrument(al)? response|lamp|scatter(er)?|ludox)\b/i;
export const decayKind = (name: string): Kind => (PROMPT.test(name.replace(/_/g, " ")) ? "irf" : "decay");

export function kindOf(header: string): Kind {
  const h = header.toLowerCase();
  if (/^g[\s_-]*(value|factor)?$/.test(h)) return "g";
  if (/mdeg|circular|\bcd\b/.test(h)) return "cd";
  if (/\bht\b/.test(h)) return "ht";
  if (/%\s*t\b|transmi/.test(h)) return "transmittance";
  if (/%\s*r\b|reflect/.test(h)) return "reflectance";
  if (/\babs|absorb|optical density|\bo\.?d\.?\b|^a$|^au$/.test(h)) return "absorption";
  if (/excitation/.test(h)) return "excitation";
  if (/\bint|counts|\bcps\b|fluor|emission|lumin|\bpl\b|\bs1c?\b|\bfl spectrum\b/.test(h)) return "emission";
  return "other";
}

/** "Retention time (min)", "R.Time (min)" and "RT [min]" say it all. A plain "Time (min)" needs a detector beside it. */
const RETENTION = /\bretention\b|^\s*r\.?\s?t(ime)?\b\.?\s*([([/]\s*min|$)/i;
const MINUTES = /\btime\b.*\bmin|^\s*min(utes?)?\.?\s*$/i;
/** The units and names that chromatographs give their readings: mAU, pA, \u03bcV, nRIU, LU and counts. */
const DETECTOR = /\bmAU\b|\bnRIU\b|\bpA\b|\bLU\b|\b(m|[u\u00b5\u03bc])V\b|\bTIC\b|\b(FID|TCD|ECD|DAD|PDA|VWD|RID|ELSD)\d?[A-Z]?\b|\bnm\b/;
const PLAIN = /^\s*(intensity|signal|response|value|abundance|counts?|detector.*)\s*([([].*)?$/i;

/** Is this column of times, with that column of readings, a chromatogram? A run has hundreds of readings, in even steps. */
function isRun(xHead: string, yHead: string, x: Float64Array): boolean {
  const steps = x.length > 200 && Math.abs((x[x.length >> 1] - x[0]) / (x[x.length - 1] - x[0]) - 0.5) < 0.02;
  if (!steps || /\b(PL|fluorescence|emission|luminescence)\b/i.test(yHead)) return false;
  return RETENTION.test(xHead) || (MINUTES.test(xHead) && (DETECTOR.test(yHead) || PLAIN.test(yHead)));
}
const detectorUnit = (yHead: string): string => (/\b(mAU|AU|nRIU|pA|nA|LU|nC|mV)\b/.exec(yHead)?.[1] ?? (/[u\u00b5\u03bc]V\b/.test(yHead) ? "\u03bcV" : /counts?|abundance/i.test(yHead) ? "counts" : ""));

/** The laser that times FTIR readings, in cm⁻¹. Steps are this divided by a power of two, such as 0.9642 or 1.9285. */
const LASER = 15798;

/** A table shorter than this is only a spectrum where it goes up in small, even steps. Amounts seldom do. */
const SHORT = 12;

export function guessUnit(x: Float64Array): XUnit {
  const n = x.length;
  const [lo, hi] = [x[0], x[n - 1]];
  // shifts begin below zero and come in thousands of small, even steps
  if (n >= 4000 && lo < 0 && lo > -60 && hi > 5 && hi < 260 && hi > -1.5 * lo && (hi - lo) / n < 0.02) return "ppm";
  if (n < SHORT && (hi - lo > 0.1 * hi * (n - 1) || x.some((v, i) => Math.abs(v - lo - (i * (hi - lo)) / (n - 1)) > 0.02 * (hi - lo)))) return "other";
  if (hi > 3300 && hi <= 8000 && lo >= 150 && lo < 2500) return "cm-1";
  const step = (hi - lo) / (n - 1);
  const halvings = Math.log2(LASER / step);
  const even = n > 20 && Math.abs(x[1] - x[0] - step) < 0.02 && Math.abs(x[n >> 1] - lo - step * (n >> 1)) < 0.02;
  if (even && lo >= 150 && hi <= 8000 && step > 0.1 && Math.abs(halvings - Math.round(halvings)) < 0.001) return "cm-1";
  if (lo >= 150 && hi <= 3300) return "nm";
  if (lo >= 0.2 && hi <= 8) return "eV";
  return "other";
}

/** Do these look like the angles of a diffractometer? They go up in small, even steps from a few degrees to far more. */
function isScan(x: Float64Array, y: Float64Array): boolean {
  const n = x.length;
  const step = (x[n - 1] - x[0]) / (n - 1);
  if (n < 500 || x[0] < 2 || x[0] > 60 || x[n - 1] < 30 || x[n - 1] > 165 || step < 0.004 || step > 0.11) return false;
  for (let i = 1; i < n; i++) if (Math.abs(x[i] - x[0] - i * step) > 0.3 * step) return false;
  // counts, or a share of the highest peak, but not something like a current
  return y.every((v) => v >= 0) && y.some((v) => v > 0.5);
}

/** Infrared exports often have no titles. Percentages run up to about 100, and absorbances to a few. */
function guessInfrared(y: Float64Array): Kind {
  const s = Float64Array.from(y).sort();
  const [low, middle, high] = [0.01, 0.5, 0.99].map((q) => s[Math.floor(q * (s.length - 1))]);
  if (high > 10 && high <= 125 && low > -10 && middle > high / 4) return "transmittance";
  return high <= 6 && low > -2 ? "absorption" : "other";
}

const ELECTRIC = /\b(current|potential|voltage)\b/i;
/** "Potential (V)", "Ewe/V", "E vs. Ag/AgCl (V)", "Bias [mV]" and "H (Oe)": what a curve that runs back is recorded against. */
export const DRIVEN = /\b(potential|voltage|bias)\b|^\s*(e|ewe|u|v)\s*[/([]\s*m?v\b|\bvs\.?\s*(ag|sce|fc|nhe|rhe|she|li)|\b(oe|tesla|ka\/m)\b|p\/p_?0/i;

export interface Pair {
  x: ArrayLike<number>;
  y: ArrayLike<number>;
  /** The titles over each column, as far as there are any. */
  xHead: string;
  yHead: string;
  /** Titles for the axes of a plot, when they say something. */
  xTitle?: string;
  yTitle?: string;
  name: string;
  source: string;
  /** How fast a potential was changed, in V/s, where there is a time beside it. */
  rate?: number;
}

/** Without titles, a name such as "C1s" says that these are electrons, as long as the energies of that level are among them. */
function isLevel({ name, source }: Pair, x: Float64Array): boolean {
  const [from, to] = [x[0], x[x.length - 1]];
  return x.length > 20 && [name, baseName(source)].some((n) => {
    const core = coreIn(n.replace(/_/g, " "));
    return core !== null && to - from < 80 && core.at > from - 1 && core.at < to + 1;
  });
}

/** Photoelectrons, as programs of XPS instruments write them to tables. The curves of a fit are kept, but not shown. */
function electrons(p: Pair, x: Float64Array, y: Float64Array, guessed: boolean): Spectrum {
  const { name, source } = p;
  const warnings: string[] = [];
  const kinetic = isKinetic(p.xHead) && !isBound(p.xHead);
  const [tube, photon] = PHOTONS.find(([, e]) => e > x[x.length - 1]) ?? PHOTONS[0];
  if (kinetic) {
    warnings.push(`The file gives kinetic energies and doesn\u2019t say which X-rays were used. Binding energies were worked out for ${tube} (${photon} eV). If that is wrong, choose the X-rays beside this trace.`);
    [x, y] = [x.map((v) => Number((photon - v).toFixed(5))).reverse(), Float64Array.from(y).reverse()];
  }
  const file = baseName(source);
  const [mine, whole] = [parted(name), parted(file)];
  const title = `${p.yHead} ${name}`;
  const part: Photo["part"] | undefined = /\bback\s?gn?r?o?u?n?d\b/i.test(title) ? "background" : /\benvelope\b/i.test(title) ? "sum" : undefined;
  const region = mine.region ?? whole.region;
  // files with one region each belong together when the rest of their names agrees
  const [sample, apart] = name === file ? [mine.rest, mine.region !== undefined] : mine.region ? [mine.rest.length > 2 ? mine.rest : undefined, false] : whole.region ? [name, true] : [undefined, false];
  const photo: Photo = { ...(kinetic && { photon, kinetic }), guessed: true, ...(region && { region }), ...(sample && region && { sample }), ...(apart && { apart }), ...(part && { part }) };
  const unit = /\b(cps|counts?)\b\s*[/.\s]*\s*(s\b|sec|per s)|\bcps\b/i.test(title) ? "cps" : /\bcounts?\b/i.test(title) ? "counts" : "";
  return { name, source, x, y, kind: "xps", xUnit: "BE", ...(guessed && { xUnitGuessed: true }), yUnit: unit, photo, ...(part && { hidden: true }), warnings };
}

/** A column of positions and a column of values, with what their titles say about them. */
export function spectrumOf(p: Pair): Spectrum {
  const s = asOne(p);
  const volts = asElectric(s);
  if (volts !== s) {
    const cycles = cyclesIn(p.x, p.y);
    return asElectric({ ...s, ...(!cycles && { down: falling(p.x) }), ...(p.rate && { recorded: { scan: rateText(p.rate) } }), ...(cycles && { sweeps: cycles.sweeps, warnings: left(cycles.of) }) });
  }
  // shifts, angles and times only ever go one way
  const sweeps = ["other", "nm", "eV", "cm-1"].includes(s.xUnit) ? sweepsIn(p.x, p.y) : null;
  return sweeps ? { ...s, sweeps } : s;
}

/** "100 mV/s" from V/s. A rate from the readings is a little off, so one next to a round number is that number. */
export function rateText(rate: number): string {
  const [v, round] = [1000 * rate, Number((1000 * rate).toPrecision(1))];
  const half = Number((v * 2).toPrecision(1)) / 2;
  const near = [round, half].find((q) => Math.abs(q - v) < 0.012 * v);
  return `${near ?? Number(v.toPrecision(3))} mV/s`;
}

/** Was this recorded from high to low? */
export function falling(x: ArrayLike<number>): boolean {
  const v = Array.from(x).filter(Number.isFinite);
  return v[0] > v[v.length - 1];
}

/** What to say about a voltammogram with more cycles than can be plotted. */
export const left = (of: number): string[] => (of > 100 ? [`This file has ${of} cycles. A hundred of them are here, from the first to the last at even distances.`] : []);

function asOne(p: Pair): Spectrum {
  const particles = particleCurve(p);
  if (particles) return particles;
  const { x, y } = tidy(p.x, p.y);
  let said = unitOf(p.xHead);
  if (said === "BE" || (said === null && isLevel(p, x))) return electrons(p, x, y, said === null);
  const title = p.xTitle?.trim() || p.xHead;
  if (isRun(title, p.yTitle?.trim() || p.yHead, x)) return { name: p.name, source: p.source, x, y, kind: "chrom", xUnit: "min", yUnit: detectorUnit(p.yTitle?.trim() || p.yHead), warnings: [] };
  // absorbance against time is a reaction, and light that is followed for seconds is no photon-counting decay
  const slow = said === "ns" && (kindOf(p.yHead) === "absorption" || (timeScale(p.xHead) === 1e9 && x[x.length - 1] >= 5));
  // a column of concentrations or temperatures isn't one of wavelengths
  if (slow || (said === null && ((conditionOf(title) !== null && !(x[x.length - 1] < 1e-3)) || DRIVEN.test(title)))) said = "other";
  const common = { name: p.name, source: p.source, yUnit: "", warnings: [] };
  const titles = { xTitle: p.xTitle?.trim() || undefined, yTitle: p.yTitle?.trim() || undefined };
  if (said === "ns" && ELECTRIC.test(`${p.yHead} ${p.yTitle}`)) return { ...common, ...titles, x, y, kind: "other", xUnit: "other" }; // seconds, not a decay
  if (said === "ns") {
    const by = timeScale(p.xHead)!;
    return { ...common, x: x.map((v) => v * by), y, kind: decayKind(`${p.name} ${p.yHead}`), xUnit: said };
  }
  // a time without a unit, all of it far below a thousandth, is in seconds
  if (said === null && x[x.length - 1] < 1e-3 && /\btime\b/i.test(`${p.xHead} ${p.xTitle}`)) return { ...common, x: x.map((v) => v * 1e9), y, kind: decayKind(`${p.name} ${p.yHead}`), xUnit: "ns", xUnitGuessed: true };
  const xUnit = said ?? (/\.xye?$/i.test(p.source) && x[0] >= 0.5 && x[x.length - 1] <= 170 ? "2theta" : guessUnit(x));
  if (xUnit === "ppm") return { ...plainNmr(x, y, p.name, p.source), xUnitGuessed: said === null };
  const seen = kindOf(p.yHead);
  // light that was scattered is no emission, though its counts look the same
  const kind = xUnit === "raman" && seen === "emission" ? "other" : seen;
  if ((kind === "transmittance" || kind === "reflectance") && /%|\bpercent/i.test(`${p.yHead} ${p.yTitle ?? ""}`)) common.yUnit = "%";
  if (xUnit === "2theta" || xUnit === "q" || (xUnit === "other" && kind === "other" && isScan(x, y))) {
    // spacings can be given in nm as well
    const by = xUnit === "q" && /nm/i.test(p.xHead) ? 0.1 : 1;
    return { ...common, x: by === 1 ? x : x.map((v) => v * by), y, kind: "xrd", xUnit: xUnit === "q" ? "q" : "2theta", xUnitGuessed: said === null, radiation: usualRadiation() };
  }
  return { ...common, ...(xUnit === "other" && { xTitle: titles.xTitle ?? (p.xHead.trim() || undefined) }), ...(kind === "other" && { yTitle: titles.yTitle }), x, y, kind: kind === "other" && xUnit === "cm-1" ? guessInfrared(y) : kind, xUnit, xUnitGuessed: said === null };
}

/** Titles of columns that only number the rows. */
const COUNTER = /^(index|no\.?|nr\.?|#|chan(nel)?|points?|row)$/i;

/** Is this column another X, such as eV beside nm, or a count of the rows? */
export const isPosition = (head: string, values: ArrayLike<number>): boolean => COUNTER.test(head.trim()) || (unitOf(head) !== null && kindOf(head) === "other" && strictlyMonotonic(values));

export const strictlyMonotonic = (a: ArrayLike<number>) => {
  const v = Array.from(a).filter(Number.isFinite);
  if (v.length < 3) return false;
  const up = v[1] > v[0];
  return v.every((y, i) => i === 0 || (up ? y > v[i - 1] : y < v[i - 1]));
};
