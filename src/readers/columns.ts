import { usualRadiation } from "../core/powder";
import { conditionOf } from "../core/series";
import { plainNmr } from "../core/nmr";
import { asElectric } from "../core/currents";
import { list, scaledTitle } from "../core/labels";
import { coreIn } from "../core/levels";
import { parted, PHOTONS, type Photo } from "../core/photo";
import { scannedBy } from "../core/scan";
import { particleCurve } from "./particles";
import { cyclesIn, sweepsIn, type Sweep } from "../core/sweeps";
import type { GivenError } from "../core/bars";
import { inOrder, SINGLE, tidy, type Kind, type Spectrum, type XUnit } from "../core/types";
import { convertX } from "../core/units";
import { plainTitle } from "./words";

/* What column titles say about the numbers under them. Text files, spreadsheets and Origin projects all use this. */

export const baseName = (f: string) => f.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, "");

/** "Binding Energy (eV)", "BE (eV)" and "B.E.", but not "Be" for beryllium. */
const isBound = (head: string) => /\bbinding[\s_-]*energ|\bbindungsenerg/i.test(head) || /\b(BE|B\.\s?E\.?)\s*([([/,]?\s*(eV|E)\b.*)?$/.test(head);
const isKinetic = (head: string) => /\bkineti(c|sche)[\s_-]*energ/i.test(head) || /\b(KE|K\.\s?E\.?)\s*([([/,]?\s*(eV|E)\b.*)?$/.test(head);

/** "2theta", "2-Theta", "2θ (°)", "°2Th." and "Two theta". */
const ANGLE = /(2|two)\s*[-_*]?\s*(theta|θ|ϑ|th\b)/;

/** Shifts are given in ppm, and so are concentrations of metals and gases: "Cu (ppm)". Only what is known to be a shift is one. */
const SHIFT = /chemical shift|^\W*(ppm|(\u03b4|delta|shifts?|[fx]\s?[12]?|((1\s?)?h|(13\s?)?c|(19\s?)?f|(31\s?)?p|\d{1,3}\s?[a-z]{1,2}|proton|carbon|fluorine|phosphorus)(\s*(nmr|shifts?))?)\s*[([/,_]*\s*(in\s*)?ppm)\W*$/;
/** Lengths that aren't those of waves. A letter before an apostrophe is a word of its language, as in "longueur d'onde". */
const LENGTH = /\b(size|diameter|radius|thickness|height|depth|distance|displacement|length|width|fwhm|spacing|separation|roughness|pore|[xyzdr](?!['\u2019]))\b/;
/** A scattering vector, in 1/Å or 1/nm. The charge of a battery is a Q as well: "Q (mA-h/g)". */
const SCATTERED = /^\s*q\b.*(\u00e5|(?<![a-z])(ang(str[o\u00f6]m)?s?|nm)(?![a-z])|(?<![a-z])a\s*\^?\s*[{(]?[-\u2013\u2212\u207b]\s*[1\u00b9]|1\s*\/\s*a(?![a-z]))|scattering vector/;
/** What a histogram stands on. Its counts are particles, and no light. */
const SIZED = /\bbins?\b|\bsizes?\b|\bdiameters?\b|\bradi(us|i)\b/i;
/** Energies that are given in another unit than eV: "Energy (kJ/mol)". */
const JOULES = /\b(k?j|k?cal|hartree|ha|rydberg|ry|kwh|wh)\b/;

/**
 * A unit right behind a number belongs to that number: "Abs 412 nm", "PL (\u03bbex = 365 nm)" and "A at 1650 cm-1" name one
 * place in a spectrum, and no column of them.
 */
const ONE_PLACE = /((wave\s?length|lambda|\u03bb)[\s_{]*[a-z]{0,3}[\s}.]*[=:~\u2248]?\s*)?(?<![a-z\d^{\u2212-])\d[\d.,]*\s*(nm|\u00e5|\u212b|[u\u00b5\u03bc]m|[km]?ev|cm\s*\^?\{?[-\u2212\u207b]\s*[1\u00b9]\}?)(?![a-z\d])/gi;
const withoutPlaces = (title: string): string => title.replace(ONE_PLACE, " ");

interface Position {
  unit: XUnit;
  /** How many of it one unit of the title is. */
  by: number;
}

/** What a title says about positions, or null. A title such as "Energy (kJ/mol)" names a quantity that isn't one of those used here. */
export function positionOf(title: string): Position | null {
  const header = withoutPlaces(plainTitle(title));
  const h = header.toLowerCase();
  const one = (unit: XUnit, by = 1): Position => ({ unit, by });
  if (isBound(header) || isKinetic(header)) return one("BE");
  if (/raman/.test(h)) return one("raman");
  if (SHIFT.test(h) && !/\bhz\b/.test(h)) return one("ppm");
  if (ANGLE.test(h)) return one("2theta");
  if (SCATTERED.test(h)) return one("q");
  if (/cm\s*\^?\{?[-\u2212\u207b]\s*[1\u00b9]|1\/cm|wavenumber/.test(h)) return one("cm-1");
  if (/\bkev\b/.test(h)) return one("eV", 1000);
  if (/\bmeV\b/.test(header)) return one("eV", 1e-3);
  if (/\bev\b/.test(h) || (/energy/.test(h) && !JOULES.test(h) && !/\bmev\b/.test(h))) return one("eV");
  const wave = /wavelength|lambda|\u03bb|^wav$/.test(h);
  if (wave && /(^|[^a-z])[u\u00b5\u03bc]m\b|\bmicron|micromet/.test(h)) return one("nm", 1000);
  if (wave && (/\u00e5|\u212b|\bang(strom)?s?\b/.test(h) || /[([/]\s*A\s*[)\]]?\s*$/.test(header))) return one("nm", 0.1);
  if (wave || (/\bnm\b|nanomet/.test(h) && !LENGTH.test(h))) return one("nm");
  if (timeScale(h) !== null) return one("ns");
  return null;
}

export const unitOf = (header: string): XUnit | null => positionOf(header)?.unit ?? null;

/** Does a title name a unit that none of the positions here has, such as a size in nm or an amount in ppm? Then nothing is guessed from the numbers. */
const isElse = (title: string): boolean => unitOf(title) === null && (/\b(ppm|ppb|nm|hz|mev)\b|(^|[^a-z])[u\u00b5\u03bc]m\b|\u00e5/i.test(withoutPlaces(plainTitle(title))) || (/energy/i.test(title) && JOULES.test(title.toLowerCase())));

/** Of the titles over a column of positions, the one that says most. A bare "eV" can stand under "Binding Energy". */
export const positionIn = (heads: string[]): string => heads.find((h) => unitOf(h) === "BE") ?? heads.find((h) => h && unitOf(h) !== null) ?? "";

/** How many ns one unit of a time column is, or null when the header doesn't name a time unit. */
export function timeScale(header: string): number | null {
  const h = plainTitle(header).toLowerCase();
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

export function kindOf(title: string): Kind {
  const header = plainTitle(title);
  const h = header.toLowerCase();
  if (/^g[\s_-]*(value|factor)?$/.test(h)) return "g";
  // Cd is cadmium, and cd/m2 the unit of brightness
  if (/mdeg|circular/.test(h) || /\bCD\b/.test(header) || /^\s*cd\s*$/.test(header)) return "cd";
  // in the name of a sample, HT is "hydrothermal" or "high temperature"
  if (/^\W*ht\b\W*v?\W*$|\bht\W*volt|detector voltage/.test(h)) return "ht";
  if (/%\s*t\b|\bt\s*%|transmi|^trans\.?$/.test(h)) return "transmittance";
  if (/%\s*r\b|\br\s*%|reflect|^refl?\.$/.test(h)) return "reflectance";
  if (/\babs(olute)?\.?\s+(emission|intensity|irradiance|(pl|fluor|fluorescence)\b)/.test(h)) return "emission";
  // Au is gold
  if (/\babs(?!olut|orptan|ciss|en[ct])|absorb|optical density|\bo\.?d\.?(\b|_?\d{3}\b)|^a$/.test(h) || /^(au|AU)$/.test(header)) return "absorption";
  if (/excitation/.test(h)) return "excitation";
  // "em 520" is where the light of an excitation spectrum was read
  if (/\bint|counts|\bcps\b|fluor|emission|lumin|\bs1c?\b|\bfl spectrum\b|(?<![a-z\d])(pl|em(?![\W_]*\d{3}))(?![a-z\d])/.test(h)) return "emission";
  return "other";
}

/** Words for what is measured on a sample, as opposed to what is set or added before. */
const RESULT = /\b(pl)?qy\b|yield|life\s?time|\btau\b|τ|(?<!co)efficien|peak|\bmax(imum)?\b|λ_?\{?max|\bfwhm\b|width|shift|\bsize|diameter|\bgap\b|brightness|conversion|selectivity|activity|stability|retained|remaining|\bg[-_ ]?factor|loss/i;
/** What Origin writes over a column that it normalised: "Divided by Max of C1" or 'Normalize to [0, 1] of "S1"'. It says nothing of what was measured. */
const NOTE = /^\s*(divided by\b.*|normali[sz]ed?(\s+to\b)?(\s*[[(][\d\s.,]+[\])])?(\s+(max|min)\w*)?)\s+of\b/i;
export const isResult = (title: string): boolean => !NOTE.test(title) && RESULT.test(plainTitle(title));
/** Light is given in counts and arbitrary units, and never in these. "Counts/s" and "W/m2/nm" are other units. */
const NO_LIGHT = /[([]\s*(nm|m?eV|[npu\u00b5\u03bcm]?s|min|h)\s*[)\]]\s*$|^[^/()[\]]*(\/|\s)\s*(nm|m?eV|[npu\u00b5\u03bcm]s)\s*$/;
const SIGNAL = /\bint(ens\w*)?\b|\babs\b|absorbance|counts|\bcps\b|signal|\bo\.?d\b|optical density/i;
const PLACE = /\bonset|\bposition|\bedge\b|\bcent(er|re)\b/i;

/**
 * "PL lifetime (ns)", "Emission maximum (nm)" and "PL QY (%)" over a time or a dose are results, and no light that was
 * measured. Beside wavelengths the title has to say so with its unit as well, because a peak can also be the top of a spectrum.
 */
function isOutcome(title: string, spectrum: boolean): boolean {
  if (NOTE.test(title)) return false;
  const t = withoutPlaces(title);
  if (/\b(pl)?qy\b|yield|life\s?time/i.test(t)) return true;
  const named = isResult(t) || PLACE.test(t);
  return NO_LIGHT.test(t) ? named || !spectrum : named && !spectrum && !SIGNAL.test(t);
}

const MEASURED = /\b(measured|experiment\w*|exp|observed|obs|actual)\b/i;
const WORKED_OUT = /\b(predict\w*|calc\w*|theor\w*|simulat\w*|model\w*|literature)\b/i;
/** Does one of these titles name a result, and the other what was predicted or reported for it? */
export function isCompared(a: string, b: string): boolean {
  const unit = unitAtEnd(a);
  return (MEASURED.test(a) && WORKED_OUT.test(b)) || (WORKED_OUT.test(a) && MEASURED.test(b)) || (unit !== "" && unit === unitAtEnd(b) && (WORKED_OUT.test(a) || WORKED_OUT.test(b)));
}

/** "Retention time (min)", "R.Time (min)" and "RT [min]" say it all. A plain "Time (min)" needs a detector beside it. */
const RETENTION = /\bretention\b|^\s*r\.?\s?t(ime)?\b\.?\s*([([/]\s*(min|s(ec)?\b)|$)/i;
/** How many minutes one of its unit is. */
const minutesIn = (title: string): number => (/\b(s|sec|seconds?)\b/i.test(title) ? 1 / 60 : /\b(h|hrs?|hours?)\b/i.test(title) ? 60 : 1);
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
export const detectorUnit = (yHead: string): string => (/\b(mAU|AU|nRIU|pA|nA|LU|nC|mV)\b/.exec(yHead)?.[1] ?? (/[u\u00b5\u03bc]V\b/.test(yHead) ? "\u03bcV" : /counts?|abundance/i.test(yHead) ? "counts" : ""));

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
/** Does a title name a quantity that isn't one of the positions here, such as a temperature, a voltage or a size? */
export const isOtherQuantity = (title: string): boolean => conditionOf(title) !== null || DRIVEN.test(title) || isElse(title);

/** What stands beside the readings of a table: an error for each, with its kind and what to tell of them, and a name for each. */
export interface Beside {
  errors?: ArrayLike<number>;
  given?: GivenError;
  notes?: string[];
  called?: string[];
}

export interface Pair extends Beside {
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
    warnings.push(`The file gives kinetic energies and doesn\u2019t say which X-rays were used. Binding energies were calculated for ${tube} (${photon} eV). If that is wrong, choose the X-rays beside this trace.`);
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

/** A trace with the errors and the names of its readings beside them, in the same order. */
export function withBeside(s: Spectrum, { x, y, given, notes = [], ...beside }: Pick<Pair, "x" | "y" | keyof Beside>): Spectrum {
  const { errors, called } = beside;
  const at = errors || called ? inOrder(x, y) : [];
  if (!at.length || s.kind === "nmr" || at.length !== s.x.length) return s;
  // binding energies go the other way than those that were measured
  if (s.photo?.kinetic) at.reverse();
  const unseen = errors && at.length > SINGLE ? ["Each reading has an error. To see them as error bars, choose \u201cPoints\u201d under \u201cDraw as\u201d."] : [];
  return { ...s, ...besideAt(beside, at), ...(errors && given && { given }), warnings: [...s.warnings, ...notes, ...unseen] };
}
const besideAt = ({ errors, called }: Beside, at: number[]): Pick<Spectrum, "errors" | "called"> =>
  ({ ...(errors && { errors: Float64Array.from(at, (i) => Math.abs(errors[i])) }), ...(called && { called: at.map((i) => called[i]) }) });
const waysWith = (ways: Sweep[], p: Pair): Sweep[] => (p.errors || p.called ? ways.map((w) => ({ ...w, ...besideAt(p, w.rows ?? []) })) : ways);

/**
 * How many positions stand before the zeros that a formula gives for the empty rows below a table. Zeros that the positions
 * come down to step by step are meant, and so can be the blank at the end of a short table.
 */
export function beforeZeros(x: ArrayLike<number>): number {
  let to = x.length;
  while (to > 0 && x[to - 1] === 0) to--;
  return to < x.length && to >= SHORT && Math.abs(x[to - 1]) > 2 * Math.abs(x[to - 1] - x[to - 2]) && strictlyMonotonic(Array.from(x).slice(0, to)) ? to : x.length;
}

/** A column of positions and a column of values, with what their titles say about them. */
export function spectrumOf(p: Pair): Spectrum {
  const to = beforeZeros(p.x);
  const under = Array.from(p.y).slice(to);
  if (!under.length || under.some((v) => v)) return spectrumFrom(p);
  const upTo = (v: ArrayLike<number>) => Array.from(v).slice(0, to);
  const s = spectrumFrom({ ...p, x: upTo(p.x), y: upTo(p.y), ...(p.errors && { errors: upTo(p.errors) }), ...(p.called && { called: p.called.slice(0, to) }) });
  // where only the positions are worked out, no reading is left out
  return under.includes(0) ? { ...s, warnings: [...s.warnings, "Rows of nothing but zeros at the end of the table were left out. A formula gives such rows where no reading stands yet."] } : s;
}

function spectrumFrom(given: Pair): Spectrum {
  const by = positionOf(given.xHead)?.by ?? 1;
  // "Wavelength (\u03bcm)" and "Energy (keV)" are turned into the units used here
  const p = by === 1 ? given : { ...given, x: Array.from(given.x, (v) => Number((v * by).toPrecision(12))) };
  const s = withBeside(/\bkeV\b/i.test(given.xHead) ? (xraysOf(given) ?? asOne(p)) : asOne(p), p);
  const volts = asElectric(s);
  if (volts !== s) {
    const cycles = cyclesIn(p.x, p.y);
    return asElectric({ ...s, ...(!cycles && { down: falling(p.x) }), ...(p.rate && { recorded: { scan: rateText(p.rate) } }), ...(cycles && { sweeps: waysWith(cycles.sweeps, p), warnings: [...s.warnings, ...left(cycles.of)] }) });
  }
  // shifts only ever go one way
  if (!["other", "nm", "eV", "cm-1", "raman", "2theta", "q", "ns", "min"].includes(s.xUnit) || s.x.length < 2) return s;
  const [lo, hi] = [s.x[0], s.x[s.x.length - 1]];
  if (s.samples) return s;
  const real = tidy(p.x, p.y).x;
  const scale = hi === lo ? 1 : (hi - lo) / (real[real.length - 1] - real[0]);
  const sweeps = sweepsIn(scale === 1 ? p.x : Array.from(p.x, (v) => v * scale), p.y);
  return sweeps ? { ...s, sweeps: waysWith(sweeps, p) } : s;
}

/** A spectrum of X-rays that were counted, unless its readings are something else, such as how much of a beam in keV is absorbed. */
function xraysOf(p: Pair): Spectrum | null {
  if (kindOf(p.yHead) !== "emission" && p.yHead.trim() && !PLAIN.test(p.yHead)) return null;
  const { x, y } = tidy(p.x, p.y);
  if (!(x[x.length - 1] <= 100)) return null;
  return { name: p.name, source: p.source, x, y, kind: "edx", xUnit: "keV", yUnit: "counts", warnings: [] };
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

/** Light of which more is said than its brightness, whatever wavelength stands beside it. */
const OTHER_LIGHT = /anisotrop|polari[sz]|\bcpl\b|\braman\b|\bratio\b/i;

/**
 * The kind of a curve by its title. For emission and excitation spectra the wavelength in the title or in the name of the
 * curve has the last word, since "Excitation 400 nm" is what many call the emission spectrum that was excited there.
 */
function lightOf(p: Pair, x: Float64Array, y: Float64Array, xUnit: XUnit): { kind: Kind; fixed?: number } {
  const kind = kindOf(p.yHead);
  const lit = kind === "emission" || kind === "excitation";
  if ((xUnit !== "nm" && xUnit !== "eV") || !(lit || kind === "other") || OTHER_LIGHT.test(`${p.yHead} ${p.yTitle ?? ""}`)) return { kind };
  const [from, to] = [x[0], x[x.length - 1]].map((v) => convertX(v, xUnit, "nm")).sort((a, b) => a - b);
  // the name of a curve whose title says something else can be about another reading
  const said = [p.yHead, ...(lit || !p.yHead.trim() ? [p.yTitle ?? "", p.name] : [])].map((s) => scannedBy(s, from, to)).find((s) => s !== null);
  // samples are also called by where they emit, so without a word for light it can be their absorbance
  const absorbance = !lit && said?.kind === "excitation" && y.every((v) => !(v > 10));
  return said && !absorbance ? said : { kind };
}

function asOne(p: Pair): Spectrum {
  const particles = particleCurve(p);
  if (particles) return particles;
  const { x, y } = tidy(p.x, p.y);
  let said = unitOf(p.xHead);
  if (said === "BE" || (said === null && isLevel(p, x))) return electrons(p, x, y, said === null);
  const title = p.xTitle?.trim() || p.xHead;
  if (isRun(title, p.yTitle?.trim() || p.yHead, x)) return { name: p.name, source: p.source, x: minutesIn(title) === 1 ? x : x.map((v) => v * minutesIn(title)), y, kind: "chrom", xUnit: "min", yUnit: detectorUnit(p.yTitle?.trim() || p.yHead), warnings: [] };
  /** The title of a result, which can also stand over several columns. */
  const result = (spectrum: boolean) => [p.yTitle?.trim() ?? "", p.yHead].find((s) => kindOf(s) !== "g" && isOutcome(s, spectrum));
  // absorbance against time is a reaction, and light that is followed for seconds is no photon-counting decay
  const slow = said === "ns" && (result(false) !== undefined || kindOf(p.yHead) === "absorption" || (timeScale(p.xHead) === 1e9 && x[x.length - 1] >= 5));
  // each row can be a sample of its own, and then a size or a peak in nm is no wavelength of a scan
  const samples = isCompared(title, p.yTitle?.trim() || p.yHead) || (inNoOrder(p.x) && [null, "nm", "eV", "ns"].includes(said) && !/wave|lambda|\u03bb/i.test(plainTitle(title)) && (result(false) !== undefined || kindOf(p.yHead) === "other"));
  // a column of concentrations or temperatures isn't one of wavelengths
  if (slow || samples || (said === null && ((conditionOf(title) !== null && !(x[x.length - 1] < 1e-3)) || DRIVEN.test(title) || SIZED.test(title) || isElse(title)))) said = "other";
  const common = { name: p.name, source: p.source, yUnit: "", warnings: [], ...(samples && { samples }) };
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
  const own = result(LIGHT.has(xUnit) || xUnit === "raman");
  if (own !== undefined) return { ...common, ...(xUnit === "other" && { xTitle: titles.xTitle ?? (p.xHead.trim() || undefined) }), yTitle: own, x, y, kind: "other", xUnit, xUnitGuessed: said === null };
  const { kind: seen, ...fixed } = lightOf(p, x, y, xUnit);
  Object.assign(common, fixed);
  // light that was scattered is no emission, though its counts look the same, and neither are particles that were counted by their size
  const counted = xUnit === "other" && SIZED.test(title) && /\bcounts?\b/i.test(p.yHead);
  // no absorption coefficient follows from normalised readings
  const kind = (seen === "emission" && (xUnit === "raman" || counted)) || (xUnit === "other" && seen === "absorption" && scaledTitle({ kind: seen, ...titles })) ? "other" : seen;
  if ((kind === "transmittance" || kind === "reflectance") && /%|\bpercent/i.test(`${p.yHead} ${p.yTitle ?? ""}`)) common.yUnit = "%";
  // the programs of PANalytical write "Angle, Intensity" over a pattern
  if (xUnit === "2theta" || xUnit === "q" || (xUnit === "other" && (kind === "other" || /^\s*(angle|degrees?)\b/i.test(title)) && isScan(x, y))) {
    // spacings can be given in nm as well
    const by = xUnit === "q" && /nm/i.test(p.xHead) ? 0.1 : 1;
    return { ...common, x: by === 1 ? x : x.map((v) => v * by), y, kind: "xrd", xUnit: xUnit === "q" ? "q" : "2theta", xUnitGuessed: said === null, radiation: usualRadiation() };
  }
  return { ...common, ...(xUnit === "other" && { xTitle: titles.xTitle ?? (p.xHead.trim() || undefined) }), ...((kind === "other" || scaledTitle({ kind, yTitle: titles.yTitle })) && { yTitle: titles.yTitle }), x, y, kind: kind === "other" && xUnit === "cm-1" ? guessInfrared(y) : kind, xUnit, xUnitGuessed: said === null };
}

/* ---------- errors beside the readings ---------- */

/** Words for a column with errors, and what kind of error they say it is. */
const ERRORS: [RegExp, GivenError | undefined][] = [
  [/\b(std|st\.?|standard)\s*\.?\s*err(or)?\b\.?|\bs\.?e\.?m\b\.?|\bstandardfehler\b/i, "se"],
  [/\bSE\b|\bS\.E\./, "se"],
  [/\bst(andar)?d\.?\s*dev(iation)?s?\b\.?|\bs\.?t\.?\s*dev\b\.?|\bstdev[ps]?\b\.?|\bstd\b\.?|\bsd\b|\bs\.d\.|\b1\s*(\u03c3|sigma\b)|\bstandardabweichung\b|\bstabw\b\.?|\b[e\u00e9]cart[\s-]?type\b/i, "sd"],
  [/\b95\s*%\s*(ci\b|c\.i\.|conf\w*(\s*interval)?)|\bCI\b|\bconfidence(\s*interval)?\b/, "ci"],
  [/\b[xy]?\s?(errors?|err|uncertainty|uncert)\b\.?|\b[xy]er(?=\s*\u00b1)|\b[23]\s*(\u03c3|sigma\b)|\bfehler\b|\bunsicherheit\b|\berreur\b|\bincertitude\b|\u00b1|\+\s*\/?\s*[-\u2212]/i, undefined],
];
/** One end of an interval, an error for each 100 of the readings, and how well a curve was fitted are other numbers. */
const NO_ERRORS = /\b(lower|upper|low|high|min(imum)?|max(imum)?|limits?|bounds?|rel(ative)?|rms|mean squared?|code|fit(ting)?|residual)\b|\brsd\b/i;
/** "Std" is a standard as often as a deviation, "SEM" can be a microscope, and "SE" and "CI" are short enough for names. */
const VAGUE = /^(std|sem|se|ci)$/i;
const MEAN = /\b(mean|average|avg|av|mittelwert)\b/i;
/** Twice a standard deviation is none. */
const TWICE = /(^|[\u00b1(])\s*[23]\s*[x\u00d7*]?\s*(sd|s\.d|st)/i;

/** What a title says about errors: their kind, and the words for what they are the errors of, if there are any. */
export function errorIn(title: string): { is?: GivenError; of: string[]; vague: boolean } | null {
  const t = title.replace(/_/g, " ").replace(/\bof\s+(the\s+)?mean\b|\b1\s*(?=sd\b)/gi, " ");
  const known = NO_ERRORS.test(t) ? undefined : ERRORS.find(([r]) => r.test(t));
  if (!known) return null;
  const of = ERRORS.reduce((rest, [r]) => rest.replace(r, (m) => (/^x/i.test(m) ? " x " : " ")), t);
  return { is: TWICE.test(t) ? undefined : known[1], of: wordsIn(of).filter((w) => !/^(y|in|of|the|for|on|bars?|95)$/.test(w)), vague: VAGUE.test(known[0].exec(t)![0]) };
}

/** The words of a title, without its unit. */
const wordsIn = (title: string): string[] => title.replace(/_/g, " ").replace(/[([][^()[\]]*[)\]]/g, " ").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
/** The unit at the end of a title, as in "Yield (%)" and "SD (a. u.)". */
const unitAtEnd = (title: string): string => {
  const unit = /[([]([^()[\]=]+)[)\]]\s*$/.exec(title)?.[1].toLowerCase().replace(/[\s.\u00b0]+/g, "").replace(/[\u00b5\u03bc]/g, "u") ?? "";
  return /[a-z%\u03a9\u00c5]/.test(unit) ? unit.replace(/^arb(itrary)?(units?)?$/, "au") : "";
};
const middle = (v: number[]): number => [...v].sort((a, b) => a - b)[v.length >> 1];
const isSmaller = (errors: ArrayLike<number>, readings: ArrayLike<number>): boolean => {
  const both = Array.from(errors, (e, i) => [e, Math.abs(readings[i])]).filter((q) => q.every(Number.isFinite));
  return both.length > 0 && middle(both.map(([e]) => e)) < 0.5 * middle(both.map(([, v]) => v));
};

/** A column of a table: its number there, the title over it, and what it holds. */
export interface Column {
  at: number;
  title: string;
  v: ArrayLike<number>;
}

/** A column with the errors of another, and more that say something about the same readings, such as "SE" and "n" beside "SD". */
export interface ErrorColumn {
  at: number;
  given?: GivenError;
  more: number[];
}

/** What a column holds: positions, readings, their errors, their names, or something that isn't wanted. */
export type Role = "x" | "y" | "e" | "n" | "";

/** How many measurements each mean is of. */
const isCount = ({ title, v }: Column): boolean => /^\(?n\)?$/i.test(title.trim()) && Array.from(v).every((n) => !Number.isFinite(n) || (n > 0 && Number.isInteger(n)));

/**
 * Which columns hold the errors of which readings. A column of errors says so in its title, stands to the right of its
 * readings and never goes below zero. The first of these columns holds the positions.
 */
export function errorsAmong(columns: Column[]): Map<number, ErrorColumn> {
  const out = new Map<number, ErrorColumn>();
  const titles = columns.map((c) => c.title);
  const said = columns.map(({ title, v }, c) => {
    const e = c ? errorIn(title) : null;
    return e && Array.from(v).some((q) => q > 0) && !Array.from(v).some((q) => q < 0) ? e : null;
  });
  // samples can be called SA, SB, SC and SD
  if (!said.some(Boolean) || titles.some((t, c) => c && !said[c] && /^\W*S[A-Z]\W*$/.test(t))) return out;
  const roles = columns.map((q, c): Role => (!c ? "x" : said[c] ? "e" : isCount(q) ? "" : "y"));
  const spectra = !([null, "ns"] as (XUnit | null)[]).includes(unitOf(titles[0]));
  for (const [c, y] of ownersOf(titles, roles).entries()) {
    if (y === undefined) continue;
    const [errors, readings, { is, vague }] = [columns[c], columns[y], said[c]!];
    const [mine, theirs] = [unitAtEnd(errors.title), unitAtEnd(readings.title)];
    if (mine && theirs && mine !== theirs) continue;
    if (vague && ((spectra && !MEAN.test(readings.title)) || !isSmaller(errors.v, readings.v))) continue;
    const had = out.get(readings.at);
    if (had) had.more.push(errors.at);
    else out.set(readings.at, { at: errors.at, ...(is && { given: is }), more: [] });
  }
  for (const [c, role] of roles.entries()) if (!role) out.get(columns[roles.lastIndexOf("y", c)]?.at)?.more.push(columns[c].at);
  return out;
}

/** What to tell of other columns that belong to the same readings. The first of these titles is that of the errors that are drawn. */
export const errorsNote = ([drawn, ...more]: string[]): string[] => (more.length ? [`The error bars show \u201c${drawn}\u201d, and ${list(more.map((s) => `\u201c${s}\u201d`))} ${more.length > 1 ? "were" : "was"} left out. You can change that under \u201cHow it was read\u201d.`] : []);

/**
 * What to tell of readings without a position, each with the word in its row. Unknown samples often stand under the
 * amounts of a calibration, but words and numbers under a spectrum are settings, or its mean.
 */
export function aloneNote(all: [reading: number, called: string][], across: string): string[] {
  const what = conditionOf(across)?.what ?? "other";
  const alone = what === "other" ? all.filter(([, called]) => !called) : all;
  // a formula that was dragged on below the table gives a 0 in each row
  if (alone.every(([v, called]) => v === 0 && !called)) return [];
  const said = alone.map(([v, called]) => `${Number(v.toPrecision(6))}${called && ` (${called})`}`);
  return [
    `${alone.length > 1 ? `${alone.length} readings have` : "One reading has"} no ${what === "other" ? "X value" : what === "ph" ? "pH" : what} beside ${alone.length > 1 ? "them and were" : "it and was"} left out: ` +
      `${list(said.length > 4 ? [...said.slice(0, 3), `${said.length - 3} more`] : said)}.${what === "concentration" ? " Those of unknown samples can be typed into \u201cValues of unknown samples\u201d under Series." : ""}`,
  ];
}

/** What stands beside the readings and makes no curve. */
export interface Left {
  /** The titles of columns with a single reading. */
  single: string[];
  /** Columns that are the same in every row, and with what. */
  same: [title: string, value: number][];
  /** A small table of its own. */
  apart?: [rows: number, column: string | number];
}

/** What to tell of it. */
export function leftNote({ single, same, apart }: Left): string[] {
  const some = (n: number, one: string, more: string) => (n > 1 ? more : one);
  const said = (all: string[]) => list(all.length > 4 ? [...all.slice(0, 3), `${all.length - 3} more`] : all);
  return [
    ...(single.length ? [`${said(single.map((s) => `\u201c${s}\u201d`))} ${some(single.length, "has", "have")} one reading only, which makes no curve, and ${some(single.length, "was", "were")} left out.`] : []),
    ...(same.length ? [`${said(same.map(([s, v]) => `\u201c${s}\u201d (${v})`))} ${some(same.length, "is", "are")} the same in every row and ${some(same.length, "was", "were")} left out. You can change that under \u201cHow it was read\u201d.`] : []),
    ...(apart ? [`Another table beside the readings was not read. It has ${apart[0]} ${some(apart[0], "row", "rows")} and begins in column ${apart[1]}.`] : []),
  ];
}

/** The place of the readings that each column of errors belongs to. The first title is that of the positions. */
export function ownersOf(titles: string[], roles: Role[]): (number | undefined)[] {
  /** The words of each title that says whose errors these are. */
  const of = titles.map((t, c) => (roles[c] === "e" ? (errorIn(t)?.of ?? []) : undefined));
  return of.map((words, c) => {
    if (!words) return undefined;
    const before = roles.flatMap((r, k) => (r === "y" && k < c ? [k] : []));
    return words.length ? readingOf(words, before, titles) : readingBefore(c, of, before, titles);
  });
}

/** "Error in slope" belongs to "Slope", and "c error" to the positions, which are drawn without errors. */
function readingOf(words: string[], before: number[], titles: string[]): number | undefined {
  const whole = (title: string) => words.every((w) => wordsIn(title).includes(w));
  const short = (title: string) => words.every((w) => wordsIn(title).some((q) => q === w || (w.length > 2 && q.startsWith(w))));
  const same = [whole, short].map((is) => before.filter((r) => is(titles[r]))).find((l) => l.length);
  if (same || words[0] === "x" || short(titles[0])) return same?.at(-1);
  // "M. Std. Err." stands beside a moment
  return before.length === 1 ? before[0] : before.filter((r) => words.length === 1 && words[0].length === 1 && wordsIn(titles[r])[0]?.startsWith(words[0])).at(-1);
}

/** Errors without a name belong to the readings on their left, or, where several stand side by side, to as many readings before them in the same order. */
function readingBefore(c: number, of: (string[] | undefined)[], before: number[], titles: string[]): number | undefined {
  const plain = (k: number) => of[k]?.length === 0;
  let [from, to] = [c, c + 1];
  while (plain(from - 1)) from--;
  while (plain(to)) to++;
  // those since the errors before
  const row = before.filter((r) => r < from && r > of.findLastIndex((w, k) => w && k < from));
  const [last, other] = [row.at(-1), row.at(-2)];
  if (row.length > 1 && to - from > 1) return row.length === to - from ? row[c - from] : undefined;
  // the error of several repeats is that of their mean, and not of the last one
  return last !== undefined && (other === undefined || MEAN.test(titles[last]) || unitAtEnd(titles[last]) !== unitAtEnd(titles[other])) ? last : undefined;
}

/** Titles of columns that only number the rows. */
export const COUNTER = /^(index|no\.?|nr\.?|#|chan(nel)?|points?|row)$/i;

/** Units of light, of which each can be worked out from the others. */
const LIGHT: ReadonlySet<XUnit> = new Set(["nm", "eV", "cm-1"]);
const inWaves = (v: number, { unit, by }: Position): number => (unit === "nm" ? 1e7 / (v * by) : unit === "eV" ? (v * by * 1e7) / 1239.84 : v * by);

/**
 * Does this column only repeat the X column in another unit, such as eV beside nm, or count the rows? Without X only its
 * title is asked. A size in nm or a position of a peak that rises with the time is a reading like any other.
 */
export function isPosition(head: string, values: ArrayLike<number>, xHead = "", xs?: ArrayLike<number>): boolean {
  if (COUNTER.test(head.trim())) return true;
  const [mine, main] = [positionOf(head), positionOf(xHead)];
  if (!mine || kindOf(head) !== "other" || !strictlyMonotonic(values)) return false;
  if (!xs || !main) return main !== null || !xHead.trim();
  if (LIGHT.has(mine.unit) && LIGHT.has(main.unit)) return Array.from(values).every((v, i) => !Number.isFinite(v) || !Number.isFinite(xs[i]) || Math.abs(inWaves(v, mine) / inWaves(xs[i], main) - 1) < 0.01);
  if (mine.unit === "ns" || main.unit === "ns") return mine.unit === main.unit && !isResult(head);
  // the spacing or the length of a vector beside an angle, or a column that is there twice
  return mine.unit !== main.unit || Array.from(values).every((v, i) => !Number.isFinite(v) || v === xs[i]);
}

/** What is left of a title without the number or the name of a sample behind it: "X1" and "x_A" are both "x". */
const stem = (title: string): string => title.trim().toLowerCase().replace(/\d+/g, "").split(/[\s_([/-]/)[0];

/**
 * Without titles that name positions, X and Y can still take turns, as where every sample has positions of its own.
 * Every other column only rises or only falls then, in steps like those of the first, and those between don't all.
 */
export function takeTurns(titles: string[], columns: ArrayLike<number>[]): boolean {
  const n = columns.length;
  if (n < 4 || n % 2) return false;
  const xs = columns.flatMap((_, c) => (c % 2 ? [] : [c]));
  if (!xs.every((c) => strictlyMonotonic(columns[c])) || columns.every((c) => strictlyMonotonic(c))) return false;
  // four columns with four names are one of positions and three of readings
  if (titles.slice(0, n).every((s) => s?.trim()) && new Set(xs.map((c) => stem(titles[c]))).size > 1) return false;
  // what came out of a reaction is an amount as well
  if (conditionOf(titles[0] ?? "")?.what === "concentration" && !xs.slice(1).every((c) => isNext(titles, titles.slice(c)))) return false;
  return xs.every((c) => alikeInSteps(columns[xs[0]], columns[c]));
}
/** What the numbers under a title are given in: the unit of a scale, or that of an amount, a time or a temperature. */
export const scaleOf = (title: string): string | null => {
  const condition = conditionOf(title);
  return unitOf(title) ?? (condition && `${condition.what} ${condition.unit}`);
};
/** The words of a title without its unit and its numbers: "Abs dye (a.u.)" has "abs" and "dye", and "A1" has "a". */
const wordsOf = (title: string): string[] => title.replace(/[([/][^()[\]]*[)\]]?\s*$/, "").toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);

/**
 * Do these titles of a column of positions and the readings beside it say the same as those of the first sample, but for its
 * name? "Conc. dye (uM)", "Abs dye" and then "Conc. dots (uM)", "Abs dots" are two samples, each with its own amounts, and
 * "Added (uM)", "Abs", "Found (uM)", "Recovery (%)" are the results of one.
 */
export function isNext([x, y]: string[], [nextX, nextY]: string[]): boolean {
  const scale = scaleOf(x);
  // the next sample can have its amounts in another unit, as in "Conc. A (mM)" and "Conc. B (uM)"
  const other = scale !== scaleOf(nextX);
  const quantity = conditionOf(x)?.what;
  if ((other && (!quantity || quantity !== conditionOf(nextX)?.what)) || errorIn(y) || errorIn(nextX)) return false;
  if (scale !== null && x.trim().toLowerCase() === nextX.trim().toLowerCase()) return true;
  const [a, b, c, d] = [x, y, nextX, nextY].map(wordsOf);
  const share = (one: string[], two: string[], ...others: string[][]) => one.some((w) => two.includes(w) && !others.some((o) => o.includes(w)));
  const readings = share(b, d, a, c) || (kindOf(y) !== "other" && kindOf(y) === kindOf(nextY));
  // or the readings are only called by the name that is in the title of their amounts
  const named = share(a, b, c) && share(c, d, a);
  return (readings || named) && (share(a, c, b, d) || (!other && scale !== null && scaleOf(y) !== scale));
}

/** Positions of two samples can differ this much in their steps and sizes. */
const LIKE = 6;

/** Could these two columns both be positions, by their steps and how far they go? */
export function alikeInSteps(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
  const reach = (c: ArrayLike<number>): [number, number] => {
    const v = Array.from(c).filter(Number.isFinite);
    return [Math.abs(v[v.length - 1] - v[0]) / (v.length - 1), Math.max(...[v[0], v[v.length - 1]].map(Math.abs))];
  };
  const near = (p: number, q: number) => p / q < LIKE && q / p < LIKE;
  const [[step, size], [other, wide]] = [reach(a), reach(b)];
  return near(step, other) && near(size, wide);
}

/** The steps between these are the same, or up to `most` times as large as one another. */
export function isEven(v: number[], most: number): boolean {
  const steps = v.slice(1).map((q, i) => Math.abs(q - v[i]));
  return Math.max(...steps) <= most * Math.min(...steps);
}

/** Do these go up and down from row to row, often and far? Those of a scan never do, also where it runs back or stands still. */
export function inNoOrder(a: ArrayLike<number>): boolean {
  const v = Array.from(a).filter(Number.isFinite);
  const steps = v.slice(1).map((q, i) => q - v[i]).filter((d) => d !== 0);
  const turns = steps.filter((d, i) => i > 0 && Math.sign(d) !== Math.sign(steps[i - 1])).length;
  const [lo, hi] = v.reduce(([a, b], q) => [Math.min(a, q), Math.max(b, q)], [Infinity, -Infinity]);
  return v.length > 3 && turns >= v.length / 4 && steps.reduce((n, d) => n + Math.abs(d), 0) > 1.5 * (hi - lo);
}

/** Does this column never go back, and stand still only now and then, as a time that was rounded does? */
export function neverBack(a: ArrayLike<number>): boolean {
  const v = Array.from(a).filter(Number.isFinite);
  const up = v[v.length - 1] > v[0];
  return v.length > 2 && new Set(v).size > v.length / 2 && v.every((y, i) => i === 0 || (up ? y >= v[i - 1] : y <= v[i - 1]));
}

export const strictlyMonotonic = (a: ArrayLike<number>) => {
  const v = Array.from(a).filter(Number.isFinite);
  if (v.length < 3) return false;
  const up = v[1] > v[0];
  return v.every((y, i) => i === 0 || (up ? y > v[i - 1] : y < v[i - 1]));
};
