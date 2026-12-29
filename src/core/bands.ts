import { noise, smooth } from "./fit";
import { median } from "./grid";
import { absorbance, OPAQUE, opaque, rubberBand } from "./infrared";
import { list } from "./labels";
import { careFor, flatTop, maxima, measurePeak, setting, type Peak } from "./peak";
import type { Asked } from "./prepare";
import { valueAt, type Points } from "./process";
import { isPercent } from "./tauc";
import type { Spectrum } from "./types";
import { figure, type Report } from "./working";

type Trace = Pick<Spectrum, "name" | "x" | "y" | "xUnit" | "yUnit" | "kind"> & Pick<Asked, "prep" | "raw">;

/** A band in an infrared spectrum, measured in absorbance above a rubber-band baseline. */
export interface Band {
  /** The reading it was found at, in cm⁻¹. Stays the same however the band is measured. */
  at: number;
  /** Its position. */
  x: number;
  /** Absorbance above the baseline, or height for a trace of unknown kind. */
  height: number;
  fwhm?: number;
  /** How far it stands out from its surroundings. */
  prominence: number;
  /** Compared with the strongest band of the same spectrum. */
  strength: "s" | "m" | "w";
  /** So little light came through that its top is missing. */
  cut: boolean;
  /** What in the instrument may have made it instead of the sample. */
  stray?: "water vapour" | "carbon dioxide" | "diamond";
  /** Narrow, and where carbon dioxide has a line, but without the larger band that goes with it. */
  alone?: boolean;
  /** The furthest, in cm⁻¹, that lines of water vapour on it may have moved its top. */
  moved?: number;
  peak?: Peak;
}

/** The furthest, in cm⁻¹, that readings are smoothed to either side. Bands of solids and liquids are rarely narrower than 8. */
const WIDEST = 4;
/** More than anyone would want to read. */
const MOST = 100;
/** Up to so many bands that aren't listed are named. */
const NAMED = 5;
/** Above this absorbance (3% of the light), small dents in a band are more likely noise than two bands. */
const DIM = 1.5;

/**
 * Gases in the air absorb here, in bands narrower than `width`. Solids and liquids have broad O–H bands instead of
 * the sharp lines of water vapour. The diamond of an ATR accessory absorbs from 1900 to 2400 cm⁻¹, and what is left
 * of that after the background is taken off is never higher than `height`.
 */
const STRAY: { name: NonNullable<Band["stray"]>; from: number; to: number; width: number; height: number }[] = [
  { name: "water vapour", from: 3550, to: 3950, width: 15, height: Infinity },
  { name: "carbon dioxide", from: 2300, to: 2380, width: 80, height: Infinity },
  { name: "carbon dioxide", from: 665, to: 671, width: 12, height: Infinity },
  { name: "diamond", from: 1900, to: 2400, width: 150, height: 0.02 },
];

/**
 * Water vapour also has lines all over the range of C=O and COO bands. These are the places of all that matter, from the
 * lines in HITRAN, each with its usual size beside the tallest one above 3770. Both hold at resolutions from 2 to 10 cm⁻¹.
 */
const LOW: [at: number, size: number][] = [
  [1339, 0.07], [1363, 0.08], [1375, 0.07], [1387, 0.12], [1396, 0.18], [1419, 0.32], [1437, 0.29], [1457, 0.62], [1473, 0.35],
  [1490, 0.17], [1497, 0.33], [1507, 0.72], [1521, 0.48], [1540, 0.95], [1559, 1.13], [1576, 0.45], [1617, 0.45], [1636, 0.5],
  [1647, 0.3], [1653, 1.2], [1670, 0.24], [1684, 0.72], [1699, 0.84], [1717, 0.6], [1734, 0.57], [1751, 0.2], [1772, 0.33],
  [1792, 0.23], [1811, 0.04], [1830, 0.14], [1845, 0.22], [1869, 0.15], [1890, 0.05], [1918, 0.09],
];
/** No sample has narrow bands up here, so lines at these places are a sure sign. */
const HIGH: typeof LOW = [[3802, 0.45], [3816, 0.42], [3838, 0.52], [3854, 1], [3870, 0.29], [3886, 0.18], [3903, 0.26]];

/** Readings closer together than this, in cm⁻¹, are often filled in by the instrument between those it measured. */
const FILLED = 2;

/** Over how many readings the noise rises and falls. It is 1 if every reading has noise of its own. */
function lagOf({ x, y }: { x: Float64Array; y: Float64Array }): number {
  const most = Math.round((FILLED * (x.length - 1)) / (x[x.length - 1] - x[0]));
  if (most < 2) return 1;
  // noise of its own looks the same whether neighbours are compared or readings further apart
  return Math.min(most, Math.max(1, Math.round((noise(y, most) / noise(y)) ** 2) || most));
}

interface Prepared {
  x: Float64Array;
  a: Float64Array;
  under: Float64Array;
  flat: Float64Array;
  bad: boolean[];
}

const prepared = new WeakMap<Float64Array, Prepared & { kind: Spectrum["kind"] }>();

/** Absorbance without its baseline. Where no light came through it is level, at the highest value that can be trusted. */
function prepare(s: Trace): Prepared {
  const last = prepared.get(s.y);
  if (last?.kind === s.kind) return last;
  const raw = absorbance(s);
  const bad = s.kind === "other" ? [...raw].map(Number.isNaN) : opaque({ x: s.x, y: raw });
  const a = raw.map((v, i) => (bad[i] ? OPAQUE : v));
  const under = rubberBand({ x: s.x, y: a }, bad);
  const out = { kind: s.kind, x: s.x, a, under, flat: a.map((v, i) => v - under[i]), bad };
  prepared.set(s.y, out);
  return out;
}

/** How wide a top is, in cm⁻¹, at half of how far it stands out. */
function widthAt({ x, y }: Points, i: number, prominence: number): number {
  let [a, b] = [i, i];
  while (a > 0 && y[a] > y[i] - prominence / 2) a--;
  while (b < x.length - 1 && y[b] > y[i] - prominence / 2) b++;
  return x[b] - x[a];
}

interface Top {
  x: number;
  size: number;
}
type Line = Top & { usual: number };

/** Tops narrower than a line of water vapour can be, with how far each stands out from what lies that close on either side. */
function narrowTops({ x, y }: Points, left: Float64Array): Top[] {
  const { width } = STRAY[0];
  const out: Top[] = [];
  for (let i = 1; i < y.length - 1; i++) {
    if (!(y[i] > y[i - 1] && y[i] >= y[i + 1])) continue;
    const valley = (step: number) => {
      let least = y[i];
      for (let k = i + step; Math.abs(x[k] - x[i]) <= width && y[k] <= y[i]; k += step) least = Math.min(least, y[k]);
      return least;
    };
    const size = y[i] - Math.max(valley(-1), valley(1));
    if (size > 5 * left[i] && widthAt({ x, y }, i, size) < width) out.push({ x: x[i], size });
  }
  return out;
}

/**
 * The lines of water vapour from 1300 to 2000 cm⁻¹, and how much vapour there is: the size of the tallest line above 3770.
 * There is none without a clear sign: three lines above 3770, or six below 2000, nearly all at the right places.
 */
function vapourLines(p: Points, left: Float64Array): { lines: Line[]; amount: number } {
  const tops = narrowTops(p, left);
  const lying = (places: typeof LOW) =>
    tops.map((q) => ({ ...q, usual: Math.max(0, ...places.map(([at, size]) => (Math.abs(at - q.x) <= 3 ? size : 0))) })).filter((q) => q.usual);
  const [high, low] = [lying(HIGH), lying(LOW)];
  const all = (from: number, to: number) => tops.filter((q) => q.x > from && q.x < to).length;
  const amount = (lines: Line[]) => median(lines.map((q) => q.size / q.usual));
  if (high.length > 2 && high.length > 0.6 * all(3770, 3950)) return { lines: low, amount: amount(high) };
  if (low.length > 5 && low.length > 0.75 * all(1300, 2000)) return { lines: low, amount: amount(low) };
  return { lines: [], amount: 0 };
}

/** Where there was less vapour than in the background, its lines point down, and a gap between two of them looks like a band. */
function isGap(x: number, height: number, lines: Line[]): boolean {
  const beside = [1, -1].map((side) => lines.filter((q) => side * (q.x - x) > 0 && side * (q.x - x) < 30).map((q) => q.size));
  return beside.every((q) => q.length) && height < 1.5 * Math.max(...beside.flat());
}

/**
 * The furthest, in cm⁻¹, that the lines on a band can move its top: their slope over its bend. `share` is the amount of
 * vapour in heights of the band. With 35, none of 768 made-up bands with the lines of HITRAN up to a fifth of their height
 * on them moved more than 0.5 further. Lines as tall as the band itself can put the top anywhere in its upper half.
 */
const movedBy = (x: number, width: number, share: number): number =>
  Math.min(width / 2, (share * width ** 2 * Math.max(0, ...LOW.map(([at, size]) => (Math.abs(at - x) < width / 3 ? size : 0)))) / 35);

/** What a search finds: the clearest bands, how many clear ones the list has no space for, and those that stand out too little. */
interface Found {
  list: Band[];
  more: number;
  /** How many there are, and which, if they are few. */
  faint: { n: number; few: Band[] };
}

/**
 * Bands from high to low wavenumber. Those that stand out by less than `least` of the strongest are left out. The
 * list on the page starts at 2%. Fits and series start from 3%, as they always did, so that saved ones stay the same.
 */
export const findBands = (s: Trace, least = 0.03): Band[] => clearestBands(s, least).list;

/** The clearest bands, and how many less clear ones are left out of the list. */
export function clearestBands(s: Trace, least = 0.03): Found {
  const last = found.get(s.y);
  if (last?.kind === s.kind && last.least === least) return last;
  const made = { kind: s.kind, least, ...search(s, least) };
  found.set(s.y, made);
  return made;
}

/** The last answer for each trace, because the figure asks again each time it is drawn. */
const found = new WeakMap<Float64Array, Found & { kind: Spectrum["kind"]; least: number }>();

/** Which bands stand out by less than `least`, in words. On the flank of a stronger band that happens to strong ones too. */
export function leftOut(s: Trace, least: number): string | null {
  const { n, few } = clearestBands(s, least).faint;
  if (!n) return null;
  const which = few.length ? `: ${few.map((b) => `${b.x.toFixed(0)}${b.stray ? ` (${b.stray}?)` : ""}`).join(", ")} ${CM}` : "";
  return `${n === 1 ? "One less clear band is" : `${n} less clear bands are`} left out${which}. ${n === 1 ? "It stands" : "They stand"} out by less than ${figure(100 * least)}% of the strongest${few.length ? "" : ", and some may be noise"}.`;
}

function search(s: Trace, least: number): Found {
  if (s.x.length < 7) return { list: [], more: 0, faint: { n: 0, few: [] } };
  const { x, a, flat, bad } = prepare(s);
  const p = { x, y: flat };
  const care = { ...careFor(s), widest: WIDEST, lag: lagOf(p) };
  const { half, left } = setting(p, care);
  const curve = smooth(p, half).y;
  const y = curve.map((v, i) => (bad[i] ? flat[i] : v));
  /** Smoothing makes a false top on the side of a band whose real one is missing. */
  const near = Math.ceil((2 * half * (x.length - 1)) / (x[x.length - 1] - x[0])) + 1;
  // smoothed noise alone swings by up to 8 of its standard deviations, and grows fast where little light is left
  const beside = (i: number) => bad.slice(Math.max(0, i - near), i + near + 1).includes(true);
  const all = maxima(y).filter(({ i, prominence }) => y[i] > 0 && (bad[i] || (!beside(i) && (prominence > 10 * left[i] && (a[i] < DIM || prominence > 0.1 * y[i])))));
  const top = Math.max(0, ...all.map(({ i }) => y[i]));
  // more vapour in the sample's run than in the background's, or less: then the lines point down, and the gaps look like bands
  const up = vapourLines({ x, y }, left);
  const down = vapourLines({ x, y: y.map((v) => -v) }, left);
  const kept = all.filter(({ i, prominence }) => prominence >= least * top && y[i] >= least * top).sort((a, b) => b.prominence - a.prominence);
  const measured = ({ i, prominence }: (typeof all)[0]): Band[] => {
    if (bad[i]) {
      let [a, b] = [i, i];
      while (a > 0 && bad[a - 1]) a--;
      while (b < x.length - 1 && bad[b + 1]) b++;
      return [{ at: x[i], x: (x[a] + x[b]) / 2, height: y[i], prominence, strength: "s", cut: true }];
    }
    const peak = measurePeak(p, x[i], 1, 0, { ...care, ready: { curve, left } });
    if (!peak || !(peak.height > 0)) return [];
    const wide = widthAt({ x, y }, i, prominence);
    let stray = STRAY.find((q) => peak.x > q.from && peak.x < q.to && wide < q.width && peak.height < q.height)?.name;
    const line = wide < STRAY[0].width && up.lines.some((q) => q.x === x[i] && prominence < 2 * up.amount * q.usual + 10 * left[i]);
    if (line || isGap(x[i], prominence, down.lines)) stray = "water vapour";
    const moved = stray ? 0 : movedBy(peak.x, wide, Math.max(up.amount, down.amount) / peak.height);
    return [{ at: x[i], x: peak.x, height: peak.height, prominence, fwhm: crossings(peak)?.width, strength: strength(peak.height / top), cut: false, stray, moved, peak }];
  };
  const bands = kept.slice(0, MOST).flatMap(measured).sort((a, b) => b.x - a.x);
  const rest = all.filter((m) => !kept.includes(m));
  const few = rest.length > NAMED ? null : rest.flatMap(measured).sort((a, b) => b.x - a.x);
  // lines of water vapour come together, and those that run into each other look like one broader band
  const [vapour] = STRAY;
  const tallest = Math.max(up.amount, down.amount, ...bands.map((b) => (b.stray === vapour.name && b.x > vapour.from ? b.prominence : 0)));
  for (const b of bands) if (!b.cut && b.x > vapour.from && b.x < vapour.to && b.prominence < 3 * tallest) b.stray = vapour.name;
  // the line at 667 is smaller than the band at 2349 at any resolution, and chloroform left in a film has one at 669
  const carbon = Math.max(0, ...bands.map((b) => (b.stray === "carbon dioxide" && b.x > 2300 ? b.prominence : 0)));
  for (const b of bands) if (b.stray === "carbon dioxide" && b.prominence > carbon) [b.stray, b.alone] = [undefined, true];
  // where the trace stays above half of the height across a neighbour, the width would be that of the group
  for (const b of bands) {
    const { low, high } = b.peak ?? {};
    if (low === undefined || high === undefined || !bands.some((q) => q !== b && !q.stray && q.x > low && q.x < high && q.prominence > 0.1 * b.height)) continue;
    b.peak = { ...b.peak!, low: undefined, high: undefined, fwhm: undefined };
    b.fwhm = undefined;
  }
  return { list: bands, more: Math.max(0, kept.length - MOST), faint: { n: few?.length ?? rest.length, few: few ?? [] } };
}

/** Where a band crosses half its height, rounded so that subtracting them gives the width that is shown. Narrow bands get one decimal. */
function crossings(p: Peak): { low: string; high: string; width: number; digits: number } | null {
  if (p.low === undefined || p.high === undefined) return null;
  const digits = p.high - p.low < 20 ? 1 : 0;
  const [low, high] = [p.low.toFixed(digits), p.high.toFixed(digits)];
  return { low, high, width: Number(high) - Number(low), digits };
}
export const widthOf = (b: Band): string | undefined => b.fwhm?.toFixed(b.fwhm < 20 ? 1 : 0);

const strength = (share: number): Band["strength"] => (share > 2 / 3 ? "s" : share > 1 / 3 ? "m" : "w");
const WORD = { s: "strong", m: "medium", w: "weak" };
const CM = "cm^{\u22121}";

/** As in a paper: 2922 (s), 1708 (s), 1284 (m) cm⁻¹. */
export const bandList = (bands: Band[]): string => `${bands.map((b) => `${b.x.toFixed(0)} (${b.strength})`).join(", ")} ${CM}`;

/** The line for a paper: IR (ATR) 2922 (s), 1708 (s) cm⁻¹. No file says how the sample was held, so the user fills that in. */
export const infraredText = (bands: Band[]): string => `IR ([ATR, KBr or film]) ${bandList(bands)}.`;

/** One band with its working, and the list of `listed` bands for a report. */
export function bandReport(s: Trace, all: Band[], band: Band, listed: Band[]): Report {
  const known = s.kind !== "other";
  const light = s.kind === "transmittance" || s.kind === "reflectance";
  const out: Report = { results: [], steps: [], cautions: [], sources: [], written: { result: "", method: [] } };
  const { x, a, under } = prepare(s);
  const top = all.reduce((m, b) => (b.height > m.height ? b : m), band);
  const at = band.x.toFixed(0);
  out.results.push({ name: "Band", value: `${at} ${CM}`, note: `${figure(1e4 / Number(at), 3)} \u03bcm` });

  const what = s.kind === "reflectance" ? "reflectance" : "transmittance";
  const p = band.peak;
  if (band.cut) {
    out.steps.push(`Almost no light came through here (absorbance over ${OPAQUE}), so the top of the band is missing. The position is the middle of the gap, and there is no height or width.`);
    out.cautions.push("The sample was too thick or too concentrated for this band. Measure a thinner or more dilute one before you use it.");
  } else if (p) {
    if (light) {
      const v = valueAt(s, band.x);
      const share = isPercent(s) ? `${figure(v)}/100` : figure(v);
      const abs = figure(-Math.log10(isPercent(s) ? Number(v.toPrecision(4)) / 100 : Number(v.toPrecision(4))), 3);
      out.steps.push(`Bands are measured in absorbance, because ${what} is not proportional to the amount of sample. At the band, A = \u2212log_{10}(${share}) = ${abs}.`);
    }
    out.steps.push(
      `The baseline is a line stretched under the whole ${known ? "absorbance " : ""}spectrum, touching it at its lowest points. Here it is at ${figure(valueAt({ x, y: under }, band.x), 3)}, and the trace is at ${figure(valueAt({ x, y: a }, band.x), 3)}.`,
      `Highest point: a smooth curve through the ${p.fitted} readings around the top, with the baseline subtracted, puts it at ${at} ${CM}, ${figure(p.height, 3)} high. ${p.error >= 0.5 ? `Scatter and the shape of the band make the position uncertain by about \u00b1${figure(p.error, 1)} ${CM}.` : `Readings are ${figure(p.step, 2)} ${CM} apart.`}`,
    );
    const half = figure(Number(p.height.toPrecision(3)) / 2, 4);
    const c = crossings(p);
    if (c) {
      const wide = c.width.toFixed(c.digits);
      out.steps.push(`Half of the height is ${figure(p.height, 3)} / 2 = ${half}. The band crosses it at ${c.high} and ${c.low} ${CM}, so the full width at half maximum (FWHM) = ${c.high} \u2212 ${c.low} = ${wide} ${CM}.`);
      out.results.push({ name: "FWHM", value: `${wide} ${CM}` });
      if (c.width / p.step < 5) out.cautions.push("There are fewer than 5 readings across this band, so its height and width are rough. Measure at a finer resolution if they matter.");
    } else out.steps.push(`The trace doesn't fall to half of the height (${half}) on both sides before it meets another band, so no width is given.`);
    out.results.push({ name: known ? "Absorbance above the baseline" : "Height above the baseline", value: figure(p.height, 3) });
    if (known && valueAt({ x, y: a }, band.x) > 2) out.cautions.push("Less than 1% of the light came through here, so the band may look lower and broader than it is.");
    if (!light && flatTop(s, band.at)) out.cautions.push("The top is flat, with several readings of the same value, so it was probably cut off.");
  }
  const share = Math.min(100, Math.round((100 * band.height) / top.height));
  out.steps.push(band === top ? `This is the strongest band, so it is marked ${band.strength}.` : `It is ${share}% as high as the strongest band, at ${top.x.toFixed(0)} ${CM}, which makes it ${WORD[band.strength]} (${band.strength}). Strong is over two thirds, weak is under one third.`);
  out.steps.push(`Wavelength: 10 000 / ${at} = ${figure(1e4 / Number(at), 3)} \u03bcm.`);
  if (band.stray === "diamond") out.cautions.push("If you used an ATR accessory with a diamond, this is probably the diamond and not your sample. It absorbs between 1900 and 2400 cm^{\u22121}, and a little of that is often left over. Weak C\u2261N and C\u2261C bands also fall here. It is left out of the list for a report unless you tick it.");
  else if (band.stray) {
    const many = band.stray === "water vapour" && band.x < 2000 ? " Vapour has many narrow lines from 1300 to 2000 cm^{\u22121}, among the bands of C=O and COO^{\u2212}. Where they point down, the gaps between them look like bands." : "";
    out.cautions.push(`This is probably ${band.stray} in the air and not your sample, because the air changed between the background and the sample.${many} It is left out of the list for a report unless you tick it.`);
  } else if (band.alone) out.cautions.push(`Carbon dioxide in the air has a line at 667 ${CM} too. It comes with a larger band at 2349 ${CM}, which isn't seen here, but some instruments take that one out by themselves.`);
  // said for the whole list, because that is what goes into a report
  const moved = all.filter((b) => (b === band || listed.includes(b)) && (b.moved ?? 0) >= 2);
  if (moved.length) {
    const which = moved.length > 1 ? "these bands, and may have moved their tops" : "this band, and may have moved its top";
    out.cautions.push(`Lines of water vapour in the air lie on ${which}: ${list(moved.map((b) => `${b.x.toFixed(0)} by up to ${Math.ceil(b.moved!)}`))} ${CM}. Measure the background again just before the sample if that matters.`);
  }

  out.results.push({ name: listed.length === 1 ? "Band for a report" : "Bands for a report", value: bandList(listed) });
  out.written.result = `${s.name}: infrared band${listed.length === 1 ? "" : "s"} at ${bandList(listed)}.`;
  out.written.method.push({
    text: `Infrared band positions were taken from a polynomial fitted to the absorbance around each maximum, after subtracting a rubber-band baseline (straight lines between the lowest points of the spectrum). Bands are strong (s) above two thirds of the height of the strongest band, weak (w) below one third, and medium (m) in between.`,
  });
  return out;
}
