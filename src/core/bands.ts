import { noise, smooth } from "./fit";
import { absorbance, OPAQUE, opaque, rubberBand } from "./infrared";
import { flatTop, maxima, measurePeak, setting, type Peak } from "./peak";
import { valueAt } from "./process";
import { isPercent } from "./tauc";
import type { Spectrum } from "./types";
import { figure, type Report } from "./working";

type Trace = Pick<Spectrum, "name" | "x" | "y" | "xUnit" | "yUnit" | "kind">;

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
  peak?: Peak;
}

/** The furthest, in cm⁻¹, that readings are smoothed to either side. Bands of solids and liquids are rarely narrower than 8. */
const WIDEST = 4;
/** More than anyone would want to read. */
const MOST = 100;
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
  { name: "diamond", from: 1900, to: 2400, width: 150, height: 0.02 },
];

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

/** Bands from high to low wavenumber. Those that stand out by less than `least` of the strongest are left out. */
export const findBands = (s: Trace, least = 0.03): Band[] => clearestBands(s, least).list;

/** The clearest bands, and how many less clear ones are left out of the list. */
export function clearestBands(s: Trace, least = 0.03): { list: Band[]; more: number } {
  const last = found.get(s.y);
  if (last?.kind === s.kind && last.least === least) return last;
  const made = { kind: s.kind, least, ...search(s, least) };
  found.set(s.y, made);
  return made;
}

/** The last answer for each trace, because the figure asks again each time it is drawn. */
const found = new WeakMap<Float64Array, { kind: Spectrum["kind"]; least: number; list: Band[]; more: number }>();

function search(s: Trace, least: number): { list: Band[]; more: number } {
  if (s.x.length < 7) return { list: [], more: 0 };
  const { x, a, flat, bad } = prepare(s);
  const p = { x, y: flat };
  const care = { widest: WIDEST, lag: lagOf(p) };
  const { half, left } = setting(p, care);
  const curve = smooth(p, half).y;
  const y = curve.map((v, i) => (bad[i] ? flat[i] : v));
  /** Smoothing makes a false top on the side of a band whose real one is missing. */
  const near = Math.ceil((2 * half * (x.length - 1)) / (x[x.length - 1] - x[0])) + 1;
  // smoothed noise alone swings by up to 8 of its standard deviations, and grows fast where little light is left
  const beside = (i: number) => bad.slice(Math.max(0, i - near), i + near + 1).includes(true);
  const all = maxima(y).filter(({ i, prominence }) => y[i] > 0 && (bad[i] || (!beside(i) && (prominence > 10 * left[i] && (a[i] < DIM || prominence > 0.1 * y[i])))));
  const top = Math.max(0, ...all.map(({ i }) => y[i]));
  const kept = all.filter(({ i, prominence }) => prominence >= least * top && y[i] >= least * top).sort((a, b) => b.prominence - a.prominence);
  const bands = kept
    .slice(0, MOST)
    .flatMap(({ i, prominence }): Band[] => {
      if (bad[i]) {
        let [a, b] = [i, i];
        while (a > 0 && bad[a - 1]) a--;
        while (b < x.length - 1 && bad[b + 1]) b++;
        return [{ at: x[i], x: (x[a] + x[b]) / 2, height: y[i], prominence, strength: "s", cut: true }];
      }
      const peak = measurePeak(p, x[i], 1, 0, { ...care, ready: { curve, left } });
      if (!peak || !(peak.height > 0)) return [];
      let [a, b] = [i, i];
      while (a > 0 && y[a] > y[i] - prominence / 2) a--;
      while (b < x.length - 1 && y[b] > y[i] - prominence / 2) b++;
      const stray = STRAY.find((q) => peak.x > q.from && peak.x < q.to && x[b] - x[a] < q.width && peak.height < q.height)?.name;
      return [{ at: x[i], x: peak.x, height: peak.height, prominence, fwhm: crossings(peak)?.width, strength: strength(peak.height / top), cut: false, stray, peak }];
    })
    .sort((a, b) => b.x - a.x);
  // lines of water vapour come together, and those that run into each other look like one broader band
  const [vapour] = STRAY;
  const tallest = Math.max(0, ...bands.map((b) => (b.stray === vapour.name ? b.prominence : 0)));
  for (const b of bands) if (!b.cut && b.x > vapour.from && b.x < vapour.to && b.prominence < 3 * tallest) b.stray = vapour.name;
  // where the trace stays above half of the height across a neighbour, the width would be that of the group
  for (const b of bands) {
    const { low, high } = b.peak ?? {};
    if (low === undefined || high === undefined || !bands.some((q) => q !== b && !q.stray && q.x > low && q.x < high && q.prominence > 0.1 * b.height)) continue;
    b.peak = { ...b.peak!, low: undefined, high: undefined, fwhm: undefined };
    b.fwhm = undefined;
  }
  return { list: bands, more: Math.max(0, kept.length - MOST) };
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
      `Highest point: a smooth curve through the ${p.fitted} readings around the top, with the baseline taken off, puts it at ${at} ${CM}, ${figure(p.height, 3)} high. ${p.error >= 0.5 ? `Scatter makes the position uncertain by about \u00b1${figure(p.error, 1)} ${CM}.` : `Readings are ${figure(p.step, 2)} ${CM} apart.`}`,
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
  else if (band.stray) out.cautions.push(`This is probably ${band.stray} in the air and not your sample, because the air changed between the background and the sample. It is left out of the list for a report unless you tick it.`);

  out.results.push({ name: listed.length === 1 ? "Band for a report" : "Bands for a report", value: bandList(listed) });
  out.written.result = `${s.name}: infrared band${listed.length === 1 ? "" : "s"} at ${bandList(listed)}.`;
  out.written.method.push({
    text: `Infrared band positions were taken from a polynomial fitted to the absorbance around each maximum, after subtracting a rubber-band baseline (straight lines between the lowest points of the spectrum). Bands are strong (s) above two thirds of the height of the strongest band, weak (w) below one third, and medium (m) in between.`,
  });
  return out;
}
