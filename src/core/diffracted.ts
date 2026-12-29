import { italics } from "./ink";
import { list } from "./labels";
import { planeText, type Crystal } from "./lattice";
import { FAR, farthest, linesOf, RADIATION, radiationText, SPHERE, systemOf } from "./powder";
import type { PatternFit, PatternInput, PhaseFit } from "./powderfit";
import type { Match } from "./powdermatch";
import { CITE } from "./sources";
import type { Radiation } from "./types";
import { toTwoTheta } from "./units";
import type { Report, Sentence } from "./working";
import { scherrer, type XrdPeak } from "./xrdpeaks";

/* What the tools for powder X-ray diffraction say about their answers. */

const sig = (v: number, digits: number): string => String(Number(v.toPrecision(digits)));

/** A value with its uncertainty, both to where the uncertainty begins. */
export function within(v: number, error: number, digits = 4): string {
  if (!Number.isFinite(error) || !(error > 0)) return sig(v, digits);
  const first = Math.floor(Math.log10(error));
  // an uncertainty of 1.4 written as 1 would lose too much
  const places = Math.min(6, Math.max(0, -first + (error / 10 ** first < 2 ? 1 : 0)));
  return `${v.toFixed(places)} \u00b1 ${error.toFixed(places)}`;
}

const percent = (v: number): string => `${sig(100 * v, 2)}%`;
const degrees = (v: number, places = 2): string => `${v.toFixed(places)}\u00b0`;

/* ---------- peaks ---------- */

export interface SizeInput {
  K: number;
  /** The width that the diffractometer gives by itself, in degrees. */
  instrument: number;
  /** The user typed that width. */
  known: boolean;
}

/** A lower limit, rounded down so that it stays one. */
const least = (v: number): string => {
  const place = 10 ** (Math.floor(Math.log10(v)) - 1);
  return sig(Math.floor(v / place + 1e-9) * place, 2);
};

/** The strong lines of one crystal that lie under a peak. */
export interface Beneath {
  crystal: string;
  planes: string[];
  /** The distances between them take up so much of the width that a size from it is a tenth too small or worse. */
  hump: boolean;
}

export const sizeText = (q: XrdPeak, r: Radiation, o: SizeInput, hump = false): string => {
  const s = scherrer(q, r.first, o.instrument, o.K);
  return s.limit || hump ? `over ${least(s.size)}` : sig(s.size, 2);
};

/** Which lines of a crystal make up a peak. In small wurtzite dots, (100), (002) and (101) run together into one. */
export function beneath(q: XrdPeak, all: XrdPeak[], c: Chosen, r: Radiation): Beneath {
  const near = linesOf(c.crystal, r, Math.min(175, q.at + q.width), cellNear(c))
    .map((l) => ({ hkl: planeText(l.hkl), at: toTwoTheta(l.q, r.first), height: l.height }))
    // a line belongs to the peak that lies nearest
    .filter((l) => Math.abs(l.at - q.at) < 0.7 * q.width && !all.some((p) => Math.abs(l.at - p.at) < Math.abs(l.at - q.at)));
  const strong = near.filter((l) => l.height > 0.15 * Math.max(...near.map((k) => k.height)));
  const mean = (f: (l: (typeof near)[number]) => number) => strong.reduce((s, l) => s + l.height * f(l), 0) / strong.reduce((s, l) => s + l.height, 0);
  const middle = mean((l) => l.at);
  // widths add up as squares, and 2.355 standard deviations are one width
  const apart = 2.355 * Math.sqrt(mean((l) => (l.at - middle) ** 2));
  return { crystal: c.crystal.name, planes: strong.map((l) => l.hkl), hump: apart > q.width * Math.sqrt(1 - 0.9 ** 2) };
}

/** What was taken in place of a wavelength that the file doesn't tell. */
const guessedText = (r: Radiation): string =>
  Math.abs(r.first / RADIATION.Cu.first - 1) < 1e-3
    ? "The file doesn\u2019t say which X-rays were used, so copper was assumed, with both K\u03b1_{1} and K\u03b1_{2}. Set them in the list of traces. If a monochromator took K\u03b1_{2} out, choose \u201cCu K\u03b1\u2081 only\u201d there, or large crystals come out too large."
    : `The file doesn\u2019t say which X-rays were used. The pattern reaches further than copper can, so a wavelength of ${sig(r.first, 4)} \u00c5 was made up to turn q into angles. The distances between planes don\u2019t depend on it, but the angles do. Set the X-rays in the list of traces.`;

/** For forms that large crystals only have when they are warm. */
const warmText = (all: Crystal[]): string[] =>
  all.filter((c) => c.above !== undefined).map((c) => `${c.name}: large crystals have this form only above ${c.above} \u00b0C. At room temperature their lattice is slightly distorted, which adds weak lines and splits others. Where the lines are wide, the pattern can\u2019t tell the two apart.`);

const leansText = (leans: number): string => `Much of the width comes from the diffractometer. If the width typed for it is wrong by 10%, the size changes by about ${Math.round(10 * leans)}%.`;
const instrumentCaution = "The width that the diffractometer gives by itself was left at 0.1\u00b0, which is typical and not measured. For crystals this large it matters. Measure a standard with large crystals, such as LaB_{6}, and type the width of its lines.";

export function xrdPeakReport(name: string, q: XrdPeak, all: XrdPeak[], r: Radiation, o: SizeInput, under?: Beneath): Report {
  const s = scherrer(q, r.first, o.instrument, o.K);
  const floor = s.limit || !!under?.hump;
  const theta = q.at / 2;
  const cautions: string[] = [];
  if (s.limit) cautions.push(`This peak is hardly wider than the diffractometer makes it, so the size is only a lower limit.`);
  if (!o.known && s.size > 15) cautions.push(instrumentCaution);
  else if (!s.limit && s.leans > 1) cautions.push(leansText(s.leans));
  if (!Number.isFinite(q.widthError)) cautions.push("The width of this peak ended at the edge of what the fit allows, so it has no error, and the size is only a rough guess. Record it for longer, so that it has more counts.");
  const beside = all.filter((p) => p !== q && Math.abs(p.at - q.at) < 0.8 * (p.width + q.width));
  if (under?.hump) cautions.push(`This peak can be the lines ${list(under.planes)} of ${under.crystal} together. Much of its width is then the distance between them, and the crystals are larger than Scherrer\u2019s equation says, up to three times for small ones. Tick the crystal under \u201cIdentify phases\u201d and use \u201cFit the pattern\u201d, which knows where its lines are, or take a peak that is one line.`);
  else if (beside.length) cautions.push(`This peak runs into ${beside.length === 1 ? `the one at ${degrees(beside[0].at, 1)}` : `those at ${list(beside.map((p) => degrees(p.at, 1)))}`}, which makes its width and size less certain. If the crystal has two lines here that weren\u2019t told apart, the size comes out too small.`);
  if (r.guessed) cautions.push(guessedText(r));
  return {
    results: [
      { name: "2\u03b8", value: `${within(q.at, q.error, 4)}\u00b0` },
      { name: "d", value: `${sig(q.d, 4)} \u00c5` },
      { name: "Width (FWHM)", value: `${within(q.width, q.widthError, 3)}\u00b0` },
      { name: "Crystallite size", value: floor ? `over ${least(s.size)} nm` : `${within(s.size, s.error, 3)} nm`, note: `K = ${o.K}` },
    ],
    steps: [
      `The peak was fitted with a shape between a Gaussian and a Lorentzian (${percent(q.mix)} Lorentzian) on a smooth background${r.second ? ", together with the smaller copy of it that K\u03b1_{2} makes. The numbers are those of K\u03b1_{1}" : ""}. It is at 2\u03b8 = ${within(q.at, q.error, 5)}\u00b0 and ${within(q.width, q.widthError, 3)}\u00b0 wide at half height.`,
      `Bragg\u2019s law gives the distance between the planes: d = \u03bb/(2 sin \u03b8) = ${r.first.toFixed(4)}/(2 \u00d7 sin ${degrees(theta, 3)}) = ${sig(q.d, 4)} \u00c5.`,
      `The diffractometer alone would make the peak b = ${o.instrument}\u00b0 wide. ${s.limit ? `That is so much of its width that what small crystals add can\u2019t be told. It is less than all of it, \u03b2 = B = ${q.width.toFixed(3)}` : `What small crystals add is \u03b2 = B \u2212 b^{2}/B = ${q.width.toFixed(3)} \u2212 ${o.instrument}^{2}/${q.width.toFixed(3)} = ${s.own.toFixed(3)}`}\u00b0 = ${sig((s.own * Math.PI) / 180, 3)} rad.`,
      `Scherrer\u2019s equation gives the size: L = K\u03bb/(\u03b2 cos \u03b8) = ${o.K} \u00d7 ${(r.first / 10).toFixed(5)}/(${sig((s.own * Math.PI) / 180, 3)} \u00d7 cos ${degrees(theta, 2)}) = ${sig(s.size, 3)} nm.${s.limit ? " The crystals are larger than that, and this peak can\u2019t say by how much." : ""}`,
      `K depends on the shape of the crystals and on what is called their size. 0.9 is the usual choice. With K = 1.07 the result is the diameter of spheres, here ${sig((s.size * 1.07) / o.K, 3)} nm. The \u00b1 only says how well the peak could be fitted. The choice of K, the instrumental broadening and strain can change the size by more than that.`,
      "The size is an average that leans towards the largest crystals. A particle that is made of several crystals counts as several, and strain or faults widen peaks as well, which makes crystals seem smaller than they are.",
    ],
    cautions,
    sources: [CITE.langford, CITE.halder],
    written: {
      result: `The XRD peak of ${name} at 2~{\u03b8} = ${degrees(q.at, 1)} (~{d} = ${sig(q.d, 3)} \u00c5) has a width (FWHM) of ${degrees(q.width, 2)}, which gives a crystallite size of ${floor ? `at least ${least(s.size)}` : sig(s.size, 2)} nm.`,
      method: [{ text: `Crystallite sizes were estimated from the widths (FWHM) ~{B} of peaks in the XRD patterns with the Scherrer equation (~{K} = ${o.K})${s.limit ? `. Where ~{B} is hardly larger than the instrumental broadening of ${o.instrument}\u00b0, the size is a lower limit, calculated without a correction for it` : `, corrected for an instrumental broadening ~{b} of ${o.instrument}\u00b0 as ${italics("\u03b2 = B \u2212 b^{2}/B")}`}.`, cites: [CITE.langford, CITE.halder] }],
    },
  };
}

/* ---------- which crystal ---------- */

export interface Assigned {
  peak: XrdPeak;
  /** The planes that can be behind it, strongest first. */
  by: { crystal: string; hkl: string; at: number; height: number }[];
}

/** A crystal that was chosen, with how well it fits. */
export interface Chosen {
  crystal: Crystal;
  match?: Match;
}

const cellNear = (c: Chosen): number => c.match?.scale ?? 1;

/** Which planes of these crystals are behind each peak. */
export function assign(peaks: XrdPeak[], chosen: Chosen[], r: Radiation, to: number): Assigned[] {
  const lines = chosen.flatMap((c) => linesOf(c.crystal, r, Math.min(175, to + 3), cellNear(c)).map((l) => ({ crystal: c.crystal.name, hkl: planeText(l.hkl), at: toTwoTheta(l.q, r.first), height: l.height })));
  return peaks.map((peak) => {
    const reach = Math.max(0.15, 0.45 * peak.width);
    const near = lines.filter((l) => Math.abs(l.at - peak.at) < reach && l.height > 0.01);
    const top = near.reduce((m, l) => Math.max(m, l.height), 0);
    return { peak, by: near.filter((l) => l.height > 0.15 * top).sort((a, b) => b.height - a.height).slice(0, 4) };
  });
}

const cellText = (scale: number): string => (Math.abs(scale - 1) < 0.0005 ? "the cell as listed" : `a cell ${sig(100 * Math.abs(scale - 1), 2)}% ${scale > 1 ? "larger" : "smaller"} than listed`);

/** `rest` holds how well the crystals that weren't chosen fit. */
export function crystalReport(name: string, chosen: Chosen[], peaks: XrdPeak[], rest: Match[], r: Radiation, range: [number, number]): Report {
  const assigned = assign(peaks, chosen, r, range[1]);
  const cautions: string[] = [];
  const best = Math.max(0, ...chosen.map((c) => c.match?.alike ?? 0));
  if (chosen.length === 1 && chosen[0].match) {
    const equal = rest.filter((m) => m.alike > best - 0.03);
    if (equal.length) cautions.push(`${list(equal.slice(0, 4).map((m) => m.crystal.name))}${equal.length > 4 ? " and others" : ""} would fit about as well. These crystals have nearly the same pattern, so what went into the sample has to tell them apart.`);
    if (best < 0.6) cautions.push("The likeness is low, so this crystal may be the wrong one, or there is more in the sample.");
  }
  for (const c of chosen) if (Math.abs(cellNear(c) - 1) > 0.008) cautions.push(`${c.crystal.name} fits with ${cellText(cellNear(c))}. A mixed crystal can do that, a crystal of something else can too, and so can a sample that lay too high or too low in the diffractometer.`);
  const strange = assigned.filter((a) => !a.by.length && a.peak.share > 0.03);
  const usual = assigned.filter((a) => a.by.length).map((a) => a.peak.width).sort((x, y) => x - y);
  // a hump much wider than the peaks of the sample isn't from a crystal
  const wide = strange.filter((a) => usual.length && a.peak.width > 1.5 * usual[usual.length >> 1] && a.peak.width > 2);
  const other = strange.filter((a) => !wide.includes(a));
  if (other.length) cautions.push(`${other.length === 1 ? "The peak" : "The peaks"} at ${list(other.slice(0, 6).map((a) => degrees(a.peak.at, 1)))} ${other.length === 1 ? "belongs" : "belong"} to none of these. There may be another crystal in the sample, or the holder shows.`);
  if (wide.length) cautions.push(`The wide hump${wide.length > 1 ? "s" : ""} at ${list(wide.slice(0, 4).map((a) => degrees(a.peak.at, 1)))} can come from something without order, such as ligands, solvent or a glass holder.`);
  const missing = chosen.flatMap((c) =>
    linesOf(c.crystal, r, range[1] - 0.5, cellNear(c)).flatMap((l) => {
      const at = toTwoTheta(l.q, r.first);
      return l.height > 0.25 && at > range[0] + 0.5 && !peaks.some((p) => Math.abs(p.at - at) < Math.max(0.3, 0.7 * p.width)) ? [`${planeText(l.hkl)} of ${c.crystal.name} at ${degrees(at, 1)}`] : [];
    }),
  );
  if (missing.length) cautions.push(`No peak was found where strong lines should be: ${list(missing.slice(0, 5))}. Crystals that all lie in the same direction can hide lines.`);
  const widths = peaks.filter((p) => p.share > 0.2).map((p) => p.width).sort((a, b) => a - b);
  if (widths[widths.length >> 1] > 0.8 && chosen.some((c) => /zinc blende|wurtzite/.test(c.crystal.name))) cautions.push("Zinc blende and wurtzite are the same layers in another order. Small crystals often mix the two, and their patterns are then somewhere in between.");
  if (range[1] > farthest(r)) cautions.push(`Only the part below 2\u03b8 = ${degrees(farthest(r), 1)} was compared, which is q = ${FAR} \u00c5^{\u22121} and as far as copper X-rays reach. Beyond it, the lines of most crystals lie too close together to tell them apart.`);
  cautions.push(...warmText(chosen.map((c) => c.crystal)));
  if (r.guessed) cautions.push(guessedText(r));
  const named = assigned.filter((a) => a.by.length).map((a) => `${degrees(a.peak.at, 1)} ${chosen.length > 1 ? a.by.slice(0, 2).map((b) => `${b.hkl} of ${b.crystal}`).join(" or ") : a.by.map((b) => b.hkl).join(" and ")}`);
  const cod = chosen.some((c) => c.crystal.source.startsWith("Crystallography Open Database"));
  const result = `The XRD pattern of ${name} matches the calculated pattern${chosen.length > 1 ? "s" : ""} of ${list(chosen.map((c) => c.crystal.name))} (${list(chosen.map((c) => c.crystal.source))}).`;
  const method: Sentence[] = [{ text: `XRD patterns were compared with those calculated from crystal structures${cod ? " in the Crystallography Open Database" : ""}.`, cites: cod ? [CITE.cod] : [] }];
  return {
    results: chosen.map((c) => ({ name: c.crystal.name, value: c.match ? `${(100 * c.match.alike).toFixed(0)}% alike` : "chosen", note: c.match ? cellText(c.match.scale) : undefined })),
    steps: [
      `The pattern of every crystal was calculated for ${radiationText(r)} from where its atoms are, with lines as wide as those found here, and compared with the whole measured pattern once the background is off. The cell could be up to 2.5% larger or smaller. 100% would be the same pattern.`,
      ...(named.length ? [`Peaks and the planes behind them: ${named.join(", ")}.`] : []),
      ...chosen.map((c) => `${c.crystal.name}: ${c.crystal.source}.`),
      "This finds which crystals can be there. It can\u2019t show that nothing else is: a few percent of another crystal hide easily, and anything without order makes no peaks at all.",
    ],
    cautions,
    sources: cod ? [CITE.cod] : [],
    written: { result, method },
  };
}

/* ---------- the whole pattern ---------- */

const EDGE = ["a", "b", "c", "\u03b1", "\u03b2", "\u03b3"];

/** The lengths and angles of a cell that symmetry leaves open. */
export function cellOf(f: PhaseFit): { name: string; value: string; off: number; error: number }[] {
  const listed = [...f.crystal.cell.slice(0, 3).map((v) => 10 * v), ...f.crystal.cell.slice(3)];
  const system = systemOf(listed);
  const keep = { cubic: [0], tetragonal: [0, 2], hexagonal: [0, 2], rhombohedral: [0, 3], orthorhombic: [0, 1, 2], monoclinic: [0, 1, 2, 3, 4, 5], triclinic: [0, 1, 2, 3, 4, 5] }[system];
  return keep.filter((i) => f.cellErrors[i] > 0).map((i) => ({ name: EDGE[i], value: `${within(f.cell[i], f.cellErrors[i], 5)}${i < 3 ? " \u00c5" : "\u00b0"}`, off: f.cell[i] / listed[i] - 1, error: f.cellErrors[i] / listed[i] }));
}

/** In nm: with K as in Scherrer's equation, or the diameter of spheres. For lines hardly wider than the instrument's, the least that it can be. */
export function sizeOf(f: PhaseFit, K: number): { v: number; error: number } {
  const v = (0.1 * K) / (f.limit ?? f.width.v);
  return { v, error: (v * f.width.error) / f.width.v };
}

/** `free`: the same fit with the height of the sample left free, which shows how much the cell depends on it. */
export function patternReport(name: string, fit: PatternFit, input: PatternInput, o: SizeInput, free?: PatternFit | null): Report {
  const many = fit.phases.length > 1;
  const of = (f: PhaseFit, what: string) => (many ? `${f.crystal.name}: ${what}` : what);
  const cautions: string[] = [];
  const gof = fit.rwp / fit.expected;
  const moved = !(free?.shift && Math.abs(free.shift.v) > 3 * free.shift.error) ? [] : fit.phases.flatMap((f, k) => cellOf(f).flatMap((c) => {
    const then = cellOf(free.phases[k]).find((q) => q.name === c.name);
    return then && Math.abs(then.off - c.off) > 3 * c.error ? [`${c.name}${many ? ` of ${f.crystal.name}` : ""} is ${then.value} and not ${c.value}`] : [];
  }));
  if (moved.length) cautions.push(`If the sample lies too high or too low, ${list(moved)}, and the fit is closer (R_{wp} of ${sig(100 * free!.rwp, 3)} and not ${sig(100 * fit.rwp, 3)}%). Tick \u201cSample displacement\u201d, or mix in a standard whose cell is known, such as silicon.`);
  const unseen = fit.phases.filter((f) => !Number.isFinite(f.width.error) || f.cellErrors.every((e) => !Number.isFinite(e) || e === 0) || (many && f.share.v < 2 * f.share.error));
  if (unseen.length) cautions.push(`${list(unseen.map((f) => f.crystal.name))} ${unseen.length === 1 ? "isn\u2019t" : "aren\u2019t"} clearly there. Take ${unseen.length === 1 ? "it" : "them"} out of the fit.`);
  if (gof > 1.6 && fit.alike > 0.5) cautions.push(`The fit misses the readings by ${sig(gof, 2)} times what noise explains, and in waves. The uncertainties take that into account, but look at the differences under the plot: a wrong or missing crystal, faults in the layers, or crystals that lie in the same direction can be behind it.`);
  for (const f of fit.phases) for (const c of cellOf(f)) if (Math.abs(c.off) > 0.045) cautions.push(`${c.name} of ${f.crystal.name} ended at the most that the fit allows, 5% from the listed value, so this isn\u2019t the right crystal.`);
  const limited = fit.phases.filter((f) => f.limit && !unseen.includes(f));
  if (limited.length) cautions.push(`The lines of ${list(limited.map((f) => f.crystal.name))} are hardly wider than the diffractometer makes them, so ${limited.length === 1 ? "its size is" : "their sizes are"} only a lower limit.`);
  if (!o.known && fit.phases.some((f) => sizeOf(f, o.K).v > 15)) cautions.push(instrumentCaution);
  else {
    const leans = Math.max(0, ...fit.phases.filter((f) => !f.limit && !unseen.includes(f)).map((f) => f.instrument / f.width.v));
    if (leans > 1) cautions.push(leansText(leans));
  }
  cautions.push(...warmText(fit.phases.map((f) => f.crystal)));
  if (fit.radiation.guessed) cautions.push(guessedText(fit.radiation));
  // what the height explains isn't a sign of layers out of order
  if (fit.phases.some((f) => /zinc blende|wurtzite/.test(f.crystal.name) && sizeOf(f, 1).v < 12) && (moved.length ? free!.rwp / free!.expected : gof) > 1.2) cautions.push("Zinc blende and wurtzite are the same layers in another order. Small crystals often have layers out of order, which this fit doesn\u2019t know. The shares and sizes of the two are then only a description.");
  if (many) cautions.push("The shares are of what is crystalline. Ligands, solvent and anything without order aren\u2019t counted.");
  if (!input.loose && (fit.B.v > 5.5 || fit.B.v < 0.02)) cautions.push("How much the atoms move came out at the edge of what is possible. That often makes up for something else, such as a rough surface or a background that isn\u2019t right.");
  const sizes = (f: PhaseFit) => {
    const s = sizeOf(f, o.K);
    return f.limit ? `over ${least(s.v)} nm` : `${within(s.v, s.error, 3)} nm`;
  };
  const spheres = (f: PhaseFit) => sizeOf(f, SPHERE);
  const results = fit.phases.flatMap((f) => [
    ...(many ? [{ name: of(f, "share by weight"), value: `${within(100 * f.share.v, 100 * f.share.error, 3)}%` }] : []),
    ...cellOf(f).map((c) => ({ name: of(f, c.name), value: c.value, note: Math.abs(c.off) < 5e-5 ? "as listed" : `${sig(100 * Math.abs(c.off), 2)}% ${c.off > 0 ? "above" : "below"} the listed value` })),
    { name: of(f, "crystallite size"), value: sizes(f), note: `K = ${o.K}${f.limit ? "" : `; as spheres ${sig(spheres(f).v, 3)} nm across`}` },
    ...(f.strain ? [{ name: of(f, "microstrain, \u0394d/d"), value: `${within(100 * f.strain.v, 100 * f.strain.error, 2)}%` }] : []),
  ]);
  const first = fit.phases[0];
  const from = fit.phases.map((f) => `${f.crystal.name}: ${f.crystal.source}`);
  const cod = from.some((s) => s.includes("Crystallography Open Database"));
  const shifted = fit.shift ? ` The sample was allowed to lie too high or too low, which moves lines by an amount that goes with cos \u03b8: ${within(fit.shift.v, fit.shift.error, 2)}\u00b0 at low angles.` : "";
  const method: Sentence[] = [
    { text: `XRD patterns were fitted by ${input.loose ? "the Pawley method, with freely refined reflection intensities and peak positions from the unit cell" : "Rietveld refinement of crystal structures"} (${from.join("; ")})${input.loose ? "," : ""} over a polynomial background.`, cites: [input.loose ? CITE.pawley : CITE.rietveld, ...(cod ? [CITE.cod] : [])] },
    { text: `${list(["The unit cell", "the peak widths", ...(input.height ? ["the sample height displacement"] : []), ...(input.strain ? ["the microstrain"] : []), ...(input.loose ? [] : ["one overall displacement parameter ~{B}"])])} were refined${input.loose ? "" : ", and the atomic positions were kept fixed"}. Thompson\u2013Cox\u2013Hastings pseudo-Voigt functions were used for the peak shape. Crystallite sizes were calculated from the size broadening with the Scherrer constant ~{K} = ${o.K} and an instrumental broadening of ${o.instrument}\u00b0.`, cites: [CITE.thompson, CITE.langford] },
    ...(many ? [{ text: "Weight fractions were calculated from the scale factors and the masses and volumes of the unit cells.", cites: [CITE.hill] }] : []),
  ];
  return {
    results: [...results, { name: "R_{wp}", value: `${sig(100 * fit.rwp, 3)}%`, note: `${sig(100 * fit.expected, 3)}% would be left by noise alone` }],
    steps: [
      `The pattern of ${list(fit.phases.map((f) => f.crystal.name))} was calculated for ${radiationText(fit.radiation)} from where the atoms are, and fitted to ${fit.x.length} readings from ${degrees(fit.x[0], 1)} to ${degrees(fit.x[fit.x.length - 1], 1)} on a background with ${input.terms} terms. Each reading counts by its uncertainty, which comes from the scatter of the readings themselves.`,
      `${input.loose ? "The cell and the width of the lines" : "The cell, the width of the lines and how much the atoms move"} were changed until the differences were smallest. The atoms stay at their listed places in the cell.${shifted}${input.loose ? " Every line had a strength of its own, for crystals that lie in the same direction." : ""}`,
      first.limit
        ? `The lines of ${first.crystal.name} are hardly wider than the ${o.instrument}\u00b0 that the diffractometer gives. Even if small crystals made all of their width, ${sig(first.limit, 3)} \u00c5^{\u22121} in 1/d, the size would be K over this width = ${o.K}/${sig(first.limit, 3)} \u00c5 = ${sig(sizeOf(first, o.K).v, 3)} nm, so it is larger.`
        : `Small crystals make every line of ${first.crystal.name} ${sig(first.width.v, 3)} \u00c5^{\u22121} wide in 1/d, on top of ${o.instrument}\u00b0 from the diffractometer. Size = K over this width = ${o.K}/${sig(first.width.v, 3)} \u00c5 = ${sig(sizeOf(first, o.K).v, 3)} nm. Lines of spheres that wide belong to a diameter of ${sig(SPHERE, 3)}/${sig(first.width.v, 3)} \u00c5 = ${sig(spheres(first).v, 3)} nm.`,
      input.loose ? `How much the atoms move or are out of place was held at B = ${sig(fit.B.v, 2)} \u00c5^{2}, as free strengths of the lines take its place.` : `The atoms move or are out of place by B = ${within(fit.B.v, fit.B.error, 2)} \u00c5^{2}, one value for all of them.`,
      ...(many ? ["The share of a crystal is its scale factor times the mass and the volume of its cell, over the sum of these for all."] : []),
      "The uncertainties are one standard error of this fit. They don\u2019t include what the model gets wrong, such as crystals of many sizes or shapes." + (input.height ? "" : " Nor do they know of a sample that lies too high or too low, which changes the cell."),
    ],
    cautions,
    sources: [input.loose ? CITE.pawley : CITE.rietveld, CITE.thompson, CITE.langford, ...(many ? [CITE.hill] : []), ...(cod ? [CITE.cod] : [])],
    written: {
      result: `A ${input.loose ? "Pawley fit" : "Rietveld refinement"} of the XRD pattern of ${name} (${degrees(fit.x[0], 0)} to ${degrees(fit.x[fit.x.length - 1], 0)}, ~{R}_{wp} = ${sig(100 * fit.rwp, 3)}%) gives ${list(fit.phases.map((f) => `${many ? `${within(100 * f.share.v, 100 * f.share.error, 3)}% by weight of ` : ""}${f.crystal.name} with ${list(cellOf(f).map((c) => `${italics(c.name)} = ${c.value}`))} and a crystallite size of ${sizes(f)}`))}.`,
      method,
    },
  };
}
