import { list } from "./labels";
import { CITE, type Source } from "./sources";
import { cumulants, debyeLength, diameterOf, henry, isWeight, meanOf, sampleOf, scattering, sizeBelow, sizePeaks, WATER_INDEX, waterPermittivity, waterViscosity, zetaFrom, type Cumulants, type SizePeak, type Sizing, type Weight } from "./sizing";
import { plusMinus } from "./sizes";
import type { Trace } from "./trace";
import { figure, full, type Report } from "./working";

/* What the tools for light scattering answer: sizes, the fit of a correlogram and zeta potentials, with the working behind them. */

type Curve = Pick<Trace, "name" | "x" | "y" | "kind" | "yUnit" | "sizing" | "recorded">;

const minus = (s: string) => s.replace("-", "\u2212");
/** A size with as many digits as are worth reading. */
export const nm = (v: number): string => (v >= 1e4 ? figure(v, 3) : v >= 999.5 ? v.toFixed(0) : full(v, v >= 100 ? 4 : 3));
export const mv = (v: number): string => minus(v.toFixed(1));
function statsOf(v: number[]): { mean: number; sd: number } {
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  return { mean, sd: Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, v.length - 1)) };
}
/** How the mean and the scatter of repeats are written. */
export const spread = (v: number[]): string => {
  const s = statsOf(v);
  return v.length > 1 && s.sd > 1e-4 * Math.abs(s.mean) ? plusMinus(s.mean, s.sd).replace(/^-/, "\u2212") : figure(s.mean);
};
const finite = (v: (number | undefined)[]): number[] => v.filter((q): q is number => Number.isFinite(q));

/* ---------- size distributions ---------- */

const COUNTED: Record<Weight | "", string> = { intensity: "the light that is scattered", volume: "the volume of the particles", number: "the number of particles", "": "whatever this distribution counts" };
const weightOf = (t: Pick<Curve, "yUnit">): Weight | "" => (isWeight(t.yUnit) ? t.yUnit : "");
const by = (w: Weight | ""): string => (w ? ` by ${w}` : "");
/** A polydispersity index has three decimals by custom. */
export const pd = (v: number): string => minus(v.toFixed(3));
/** In words, how broad a sample is. Even at 0.1, the sizes spread by a third of their mean, counted by the light. */
export const pdiText = (pdi: number): string => (pdi < 0.1 ? "narrow distribution" : pdi < 0.4 ? "moderately broad" : "broad");

/** Above this a sample is too broad for the mean and the distribution to be relied on. */
const BROAD = 0.5;
/** Particles as large as this, in nm, sink while they are measured. */
const SINKS = 3000;

/** The program of the Litesizer counts all of a class as smaller than the size that stands for it, and that of the Zetasizer one half. */
const countsWhole = (t: Curve): boolean => /anton paar|litesizer/i.test(t.recorded?.instrument ?? "");
/** The size below which this share, in %, of a distribution lies, as the program of the instrument finds it. */
export const sizeUnder = (t: Curve, share: number): number => sizeBelow(t, share, countsWhole(t));

/** The peaks that more than half of the runs have at about the same size, the largest of each first. */
export function samePeaks(runs: SizePeak[][]): SizePeak[][] {
  const groups: { of: Set<number>; peaks: SizePeak[] }[] = [];
  for (const { q, i } of runs.flatMap((l, i) => l.map((q) => ({ q, i }))).sort((a, b) => b.q.area - a.q.area)) {
    const near = groups.find((g) => !g.of.has(i) && Math.abs(Math.log(q.mean / g.peaks[0].mean)) < Math.log(1.6));
    if (near) near.of.add(i), near.peaks.push(q);
    else groups.push({ of: new Set([i]), peaks: [q] });
  }
  return groups.filter((g) => g.of.size > runs.length / 2).map((g) => g.peaks);
}

export function sizesReport(t: Curve, mates: Curve[] = [t]): Report {
  const w = weightOf(t);
  const said: Sizing = t.sizing ?? {};
  const peaks = sizePeaks(t);
  const [d10, d50, d90] = [10, 50, 90].map((q) => sizeUnder(t, q));
  const out: Report = { results: [], steps: [], cautions: [], sources: [], written: { result: "", method: [] } };
  if (said.mean !== undefined) out.results.push({ name: "Z-average", value: `${nm(said.mean)} nm`, note: "from the file" });
  if (said.pdi !== undefined) out.results.push({ name: "Polydispersity index", value: pd(said.pdi), note: pdiText(said.pdi) });
  peaks.slice(0, 4).forEach((p, i) => out.results.push({ name: peaks.length > 1 ? `Peak ${i + 1}${by(w)}` : `Peak${by(w)}`, value: `${nm(p.mean)} nm`, note: `${p.sd > 0 ? `standard deviation ${nm(p.sd)} nm` : "in a single class"}, ${p.area.toFixed(1)}%` }));
  if (Number.isFinite(d50)) out.results.push({ name: "D10, D50 and D90", value: `${nm(d10)}, ${nm(d50)} and ${nm(d90)} nm`, ...(w && { note: `by ${w}` }) });
  const repeats = mates.length > 1 ? mates : [];
  const means = finite(repeats.map((q) => q.sizing?.mean));
  const pdis = finite(repeats.map((q) => q.sizing?.pdi));
  const mains = finite(repeats.map((q) => sizePeaks(q)[0]?.mean));
  if (means.length > 1) out.results.push({ name: `Z-average of ${means.length} repeats`, value: `${spread(means)} nm`, note: "mean and standard deviation" });
  if (pdis.length > 1) out.results.push({ name: `Polydispersity index of ${pdis.length} repeats`, value: spread(pdis) });
  if (mains.length > 1 && means.length < 2) out.results.push({ name: `Largest peak of ${mains.length} repeats`, value: `${spread(mains)} nm`, note: "mean and standard deviation" });

  out.steps.push(`The distribution gives a share I to each of ${t.x.length} classes of size, weighted by ${COUNTED[w]}. A peak ends where the shares reach zero or in the valley beside it.`);
  const p = peaks[0];
  if (p) out.steps.push(...peakSteps(t, p, peaks.length > 1 ? "The largest peak" : "The peak"));
  if (Number.isFinite(d50)) out.steps.push(`D50 is the diameter below which half of the distribution lies. Adding up the shares from the smallest size reaches 50% at ${nm(d50)} nm, 10% at ${nm(d10)} nm and 90% at ${nm(d90)} nm. Within a class, the share is taken to be even over the logarithm of the size. ${countsWhole(t) ? "The size that the file gives for a class is its upper end, as in the program of the Litesizer." : "The size that the file gives for a class is its middle, as in the program of the Zetasizer."}`);
  if (said.mean !== undefined) out.steps.push(`The Z-average is no mean of this distribution. The program finds it from the first part of the correlogram with one fit (cumulants), and it is the most repeatable number that light scattering gives. It counts particles by the light they scatter.`);
  if (said.mean !== undefined && said.pdi !== undefined && said.pdi > 0) out.steps.push(`The polydispersity index is the square of the relative width. For sizes in one peak, ${pd(said.pdi)} means a standard deviation of about (${pd(said.pdi)})^{(1/2)} \u00d7 ${nm(said.mean)} nm = ${nm(Math.sqrt(said.pdi) * said.mean)} nm.`);
  out.steps.push("Light scattering sees a particle with its shell of ligands and the liquid that moves with it. Small particles scatter with the sixth power of their size, so a few large ones outweigh many small ones. Both make these sizes larger than those from an electron microscope.");

  if (w === "volume" || w === "number") out.cautions.push(`The distribution by ${w} isn\u2019t measured. The program calculates it from the one by intensity, with the refractive index and absorption that were typed for the particles${said.material ? ` (${said.material})` : ""}. Small errors at small sizes grow a great deal on the way. Show the distribution by intensity too.`);
  if (said.pdi !== undefined && said.pdi > BROAD) out.cautions.push(`With a polydispersity index of ${pd(said.pdi)}, the sample is too broad for light scattering. Its mean size and the peaks depend on how the program fits, so take them as a rough guide.`);
  const big = peaks.filter((q) => q.mean > SINKS);
  if (big.length && w !== "number") out.cautions.push(`There is a peak at ${nm(big[0].mean)} nm${big[0].area < 20 ? `, with ${big[0].area.toFixed(1)}% of the distribution` : ""}. Dust, bubbles and clumps give such peaks, and particles this large sink while they are measured. Filter the sample or let it stand, and measure again.`);
  if (peaks.length > 1 && peaks.some((q, i) => peaks.some((o, j) => j > i && Math.max(q.mean, o.mean) < 3 * Math.min(q.mean, o.mean)))) out.cautions.push("Two of the peaks are less than a factor of three apart. Light scattering can\u2019t tell such sizes apart reliably, so check them in another way.");
  if (repeats.length > 1 && means.length > 2) {
    const s = statsOf(means);
    if (s.sd > 0.1 * s.mean) out.cautions.push(`The repeats differ by ${((100 * s.sd) / s.mean).toFixed(0)}%. The sample may be clumping or settling. Look whether the sizes rise from one run to the next.`);
  }
  out.sources.push(CITE.iso22412, CITE.bhattacharjee);
  // where runs are put together, all numbers are their means, under the name of the sample
  const several = Math.max(means.length, mains.length) > 1;
  const one = said.mean !== undefined ? `a Z-average diameter of ${nm(said.mean)} nm${said.pdi !== undefined ? ` and a polydispersity index of ${pd(said.pdi)}` : ""}` : "";
  const mean = !several ? one : means.length > 1 ? `a Z-average diameter of ${spread(means)} nm${pdis.length > 1 ? ` and a polydispersity index of ${spread(pdis)}` : ""}` : "";
  const heads = several ? samePeaks(repeats.map((q) => sizePeaks(q))).map((g) => ({ at: spread(g.map((q) => q.mean)), area: statsOf(g.map((q) => q.area)).mean })) : peaks.map((q) => ({ at: nm(q.mean), area: q.area }));
  const tops = heads.length ? `${heads.length > 1 ? "peaks" : "a peak"}${by(w)} at ${list(heads.slice(0, 3).map((q) => `${q.at} nm (${q.area.toFixed(0)}%)`))}` : "";
  const found = [mean, tops].filter(Boolean).join(", with ") || "no peaks";
  out.written = {
    result: `${several ? `${sampleOf(t.name)} (means \u00b1 standard deviations, ~{n} = ${Math.max(means.length, mains.length)})` : t.name}: ${found}.`,
    method: [{ text: `Peak sizes are ${w ? `${w}-weighted ` : "weighted "}means over the size classes of each peak.`, ...(w === "intensity" && { cites: [CITE.iso22412] }) }, ...(several ? [REPEATS] : [])],
  };
  return out;
}

/** What the \u00b1 of repeats is, for the methods. */
const REPEATS = { text: "Values are given as mean \u00b1 standard deviation of repeated measurements." };

function peakSteps(t: Curve, p: SizePeak, name: string): string[] {
  let [sum, first] = [0, 0];
  for (let i = 0; i < t.x.length; i++) {
    if (t.x[i] < p.from || t.x[i] > p.to) continue;
    const v = Math.max(0, t.y[i] || 0);
    [sum, first] = [sum + v, first + v * t.x[i]];
  }
  if (!(p.sd > 0)) return [`${name} is a single class of size at ${nm(p.mean)} nm. It holds ${p.area.toFixed(1)}% of the whole.`];
  return [`${name} runs from ${nm(p.from)} to ${nm(p.to)} nm. Its mean is \u03a3(I \u00d7 d) / \u03a3I = ${figure(first, 5)} / ${figure(sum, 5)} = ${nm(p.mean)} nm, and its standard deviation, (\u03a3I(d \u2212 mean)^{2} / \u03a3I)^{(1/2)}, is ${nm(p.sd)} nm. It holds ${p.area.toFixed(1)}% of the whole.`];
}

/* ---------- the fit of a correlogram ---------- */

/** What the diffusion is turned into a size with. */
export interface Optics {
  temperature: number;
  viscosity: number;
  index: number;
  angle: number;
  wavelength: number;
}

export type Typed = Partial<Record<keyof Optics, number>>;

export const isWater = (liquid: string | undefined): boolean => liquid === undefined || /^\s*(water|h2o|aqueous)\b/i.test(liquid);

/** What was typed, or else what the file says. Water has a known viscosity at each temperature. */
export function opticsOf(t: Curve, typed: Typed = {}): Partial<Optics> & { water: boolean } {
  const s: Sizing = t.sizing ?? {};
  const temperature = typed.temperature ?? s.temperature;
  // a liquid whose viscosity was given belongs to the temperature in the file
  const water = typed.viscosity === undefined && isWater(s.liquid) && temperature !== undefined && (s.viscosity === undefined || typed.temperature !== undefined);
  return {
    temperature,
    viscosity: typed.viscosity ?? (water ? waterViscosity(temperature!) : s.viscosity),
    index: typed.index ?? s.index ?? (isWater(s.liquid) ? WATER_INDEX : undefined),
    angle: typed.angle ?? s.angle,
    wavelength: typed.wavelength ?? s.wavelength,
    water,
  };
}

const NAMES: Record<keyof Optics, string> = { temperature: "the temperature", viscosity: "the viscosity of the liquid", index: "its refractive index", angle: "the scattering angle", wavelength: "the wavelength of the laser" };
export const missingIn = (o: Partial<Optics>): string[] => (Object.keys(NAMES) as (keyof Optics)[]).filter((k) => !(o[k]! > (k === "temperature" ? -273 : 0))).map((k) => NAMES[k]);

export interface Fitted extends Cumulants {
  /** In m\u00b2/s, and the diameter in nm. */
  diffusion?: number;
  diameter?: number;
}

/** The fit of a correlogram, and the size where everything that it needs is known. `until` ends it, in \u03bcs. */
export function sizeFrom(t: Curve, typed: Typed = {}, until?: number): Fitted | null {
  const c = cumulants(t, until);
  if (!c) return null;
  const o = opticsOf(t, typed);
  if (missingIn(o).length) return c;
  const { temperature, viscosity, index, angle, wavelength } = o as Optics;
  const diffusion = c.rate / scattering(index, wavelength, angle) ** 2;
  return { ...c, diffusion, diameter: diameterOf(diffusion, temperature, viscosity) };
}

const lag = (us: number): string => (us >= 1e4 ? `${figure(us / 1000, 3)} ms` : `${figure(us, 3)} \u03bcs`);

export function cumulantReport(t: Curve, typed: Typed = {}, until?: number): Report | null {
  const f = sizeFrom(t, typed, until);
  if (!f) return null;
  const o = opticsOf(t, typed);
  const s: Sizing = t.sizing ?? {};
  const out: Report = { results: [], steps: [], cautions: [], sources: [CITE.iso22412, CITE.koppel], written: { result: "", method: [] } };
  const rate = Number(f.rate.toPrecision(5));
  if (f.diameter !== undefined) out.results.push({ name: "Hydrodynamic diameter", value: `${nm(f.diameter)} nm`, note: s.mean === undefined ? "the Z-average" : `the program gives ${nm(s.mean)} nm` });
  out.results.push({ name: "Polydispersity index", value: pd(f.pdi), note: s.pdi === undefined ? (f.pdi >= 0 ? pdiText(f.pdi) : "below zero, from noise") : `the program gives ${pd(s.pdi)}` });
  if (f.diffusion !== undefined) out.results.push({ name: "Diffusion coefficient", value: `${figure(f.diffusion, 4)} m^{2}/s` });
  out.results.push({ name: "Decay rate \u0393", value: `${figure(f.rate, 4)} s^{\u22121}` }, { name: "Intercept", value: figure(f.intercept, 3), note: "g_{2} \u2212 1 at no delay" });

  const curve = f.pdi * (rate * 1e-6) ** 2;
  out.steps.push(
    `The correlogram falls as the particles move: g_{2} \u2212 1 = \u03b2|g_{1}|^{2}. For sizes that lie close together, ln (g_{2} \u2212 1)^{(1/2)} = ln \u03b2^{(1/2)} \u2212 \u0393t + \u03bc_{2}t^{2}/2, where \u0393 is the mean decay rate and \u03bc_{2} its variance. This is the method of cumulants.`,
    `A parabola is fitted to the ${f.count} readings from ${lag(f.from)} to ${lag(f.to)} by least squares, each weighted by (g_{2} \u2212 1)^{2}. ${until !== undefined ? "You set where the fit ends." : "The fit ends where g_{1} has fallen to a tenth, or before, so that the parabola still falls at its end."}`,
    `Best fit: \u0393 = ${figure(rate, 5)} s^{\u22121}, \u03bc_{2} = ${figure(curve * 1e12, 4)} s^{\u22122}, \u03b2 = ${figure(f.intercept, 4)}.`,
    `Polydispersity index: \u03bc_{2}/\u0393^{2} = ${figure(curve * 1e12, 4)} / (${figure(rate, 5)})^{2} = ${pd(f.pdi)}.`,
  );
  const missing = missingIn(o);
  if (f.diffusion !== undefined && f.diameter !== undefined) {
    const { temperature, viscosity, index, angle, wavelength } = o as Optics;
    const q = scattering(index, wavelength, angle);
    out.steps.push(
      `Scattering vector: q = (4\u03c0n/\u03bb) sin(\u03b8/2) = (4\u03c0 \u00d7 ${figure(index)} / ${figure(wavelength)} nm) \u00d7 sin(${figure(angle / 2)}\u00b0) = ${figure(q, 5)} m^{\u22121}.`,
      `D = \u0393/q^{2} = ${figure(rate, 5)} / (${figure(q, 5)})^{2} = ${figure(f.diffusion, 5)} m^{2}/s.`,
      `Stokes\u2013Einstein equation: d = k_{B}T/(3\u03c0\u03b7D) = 1.38065 \u00d7 10^{\u221223} J/K \u00d7 ${(temperature + 273.15).toFixed(2)} K / (3\u03c0 \u00d7 ${figure(viscosity)} mPa\u00b7s \u00d7 ${figure(f.diffusion, 5)} m^{2}/s) = ${nm(f.diameter)} nm.${o.water ? ` The viscosity is that of water at ${figure(temperature, 3)} \u00b0C.` : ""} It is the size of a ball that diffuses as fast.`,
    );
    if (o.water) out.sources.push(CITE.kestin);
  } else out.cautions.push(`The file doesn\u2019t say ${list(missing)}, so there is no size yet. Type ${missing.length > 1 ? "them" : "it"} above.`);

  if (f.pdi > BROAD) out.cautions.push(`With a polydispersity index of ${pd(f.pdi)}, one parabola describes the curve poorly, and the size depends on where the fit ends. Take it as a rough guide.`);
  if (s.mean !== undefined && f.diameter !== undefined && Math.abs(f.diameter / s.mean - 1) > 0.05) out.cautions.push(`This is ${Math.abs(100 * (f.diameter / s.mean - 1)).toFixed(0)}% ${f.diameter > s.mean ? "more" : "less"} than the program of the instrument gives. ${Object.values(typed).some((v) => v !== undefined) ? "You changed what the size is calculated with. " : ""}For broad samples the two differ because they fit another part of the curve. Give the one from the program, unless you know why it is wrong.`);
  const [slow, end] = [slowShare(t, f), tail(t)];
  const high = end > 0.04 * f.intercept && f.intercept > 0.05 ? `The curve ends at ${figure(end, 2)} and not at zero. ` : "";
  if (slow) out.cautions.push(`${high}About ${(100 * slow).toFixed(0)}% of the light comes from something that moves much more slowly than the rest, such as dust, clumps or a few large particles. Without it, the size would come out ${slow < 0.35 ? "smaller by about as much" : "much smaller"}. Filter the sample or let it stand, and measure again.`);
  else if (high) out.cautions.push(`${high}Clumps or dust that move slowly do that.`);
  if (f.intercept < 0.2) out.cautions.push(`The intercept is only ${figure(f.intercept, 2)}. Too little light from the particles, light that is scattered more than once, or fluorescence lowers it. Try another concentration.`);
  if (f.intercept > 1.05) out.cautions.push(`The intercept is ${figure(f.intercept, 3)}, and it can\u2019t be above 1. This can be g_{2} and not g_{2} \u2212 1, or there was dust in the light.`);
  out.written = {
    result: `${t.name}: ${f.diameter !== undefined ? `a hydrodynamic diameter (Z-average) of ${nm(f.diameter)} nm` : `a mean decay rate of ${figure(f.rate, 4)} s^{\u22121}`} with a polydispersity index of ${pd(f.pdi)}, from a cumulant analysis of the correlogram.`,
    method: [
      { text: `${f.diameter !== undefined ? "Hydrodynamic diameters (Z-average)" : "Mean decay rates"} and polydispersity indices were obtained by the method of cumulants, from a second-order polynomial fitted to the logarithm of the field correlation function ~{g}_{1} with weights of (~{g}_{2} \u2212 1)^{2}${until !== undefined ? "" : ", truncated where ~{g}_{1} had decayed to a tenth of its initial value or earlier"}.`, cites: [CITE.koppel, CITE.iso22412] },
      ...(f.diameter !== undefined ? [{ text: "Diffusion coefficients were converted to hydrodynamic diameters with the Stokes\u2013Einstein equation." }] : []),
    ],
  };
  return out;
}

/** From this share of the light on, what moves slowly is worth a word: it makes the size as much larger. */
const DUST = 0.06;
/**
 * The share of the light from dust and clumps: what is left of g\u2081 at 8 to 16 times the delay of its decay. Samples without
 * them leave about 1% there, even with a polydispersity index of 0.4. Dust has mostly moved on by the end of a long
 * correlogram, so that says nothing. Nothing is found where it can be the scatter of the readings.
 */
function slowShare({ x, y }: Pick<Curve, "x" | "y">, f: Cumulants): number | undefined {
  const v = [...y].filter((_, i) => x[i] * f.rate >= 8e6 && x[i] * f.rate <= 16e6);
  if (v.length < 4 || !(f.intercept > 0.05)) return undefined;
  const { mean, sd } = statsOf(v);
  return mean - (2 * sd) / Math.sqrt(v.length) > DUST ** 2 * f.intercept ? Math.sqrt(mean / f.intercept) : undefined;
}

/** Where the last tenth of a correlogram lies, which should be zero. */
function tail({ y }: Pick<Curve, "y">): number {
  const v = [...y.slice(-Math.max(5, Math.floor(y.length / 10)))].sort((a, b) => a - b);
  return v[Math.floor(v.length / 2)];
}

/* ---------- zeta potentials ---------- */

export type Model = "file" | "smoluchowski" | "huckel" | "henry";

export interface ZetaTyped {
  model: Model;
  temperature?: number;
  viscosity?: number;
  permittivity?: number;
  /** For Henry\u2019s equation: the diameter in nm and the concentration of a salt with single charges in mM. */
  diameter?: number;
  salt?: number;
}

export interface ZetaValue {
  zeta: number;
  /** Of the distribution, in mV. */
  sd: number;
  from: "file" | "curve" | "mobility";
  /** Henry\u2019s factor, the radius over the Debye length, and the Debye length in nm. */
  factor?: number;
  ka?: number;
  debye?: number;
  viscosity?: number;
  permittivity?: number;
  temperature?: number;
}

/** The zeta potential of a trace as the user wants it, or why there is none. */
export function zetaOf(t: Curve, o: ZetaTyped): ZetaValue | string {
  const s: Sizing = t.sizing ?? {};
  const curve = meanOf(t);
  if (o.model === "file") return s.zeta !== undefined ? { zeta: s.zeta, sd: s.spread ?? curve.sd, from: "file" } : { zeta: curve.mean, sd: curve.sd, from: "curve" };
  if (s.mobility === undefined) return "The file has no mobility, which another equation needs.";
  const temperature = o.temperature ?? s.temperature;
  if (temperature === undefined) return "The file doesn\u2019t say the temperature. Type it above.";
  const water = isWater(s.liquid);
  // the viscosity in the file belongs to the temperature in the file
  const moved = s.viscosity !== undefined && o.temperature !== undefined && o.temperature !== s.temperature;
  const viscosity = o.viscosity ?? (water && (moved || s.viscosity === undefined) ? waterViscosity(temperature) : s.viscosity);
  const permittivity = o.permittivity ?? (water ? waterPermittivity(temperature) : undefined);
  if (viscosity === undefined) return "Type the viscosity of the liquid.";
  if (permittivity === undefined) return `Type the relative permittivity of ${s.liquid ?? "the liquid"}.`;
  let [factor, ka, debye]: [number, number | undefined, number | undefined] = [o.model === "huckel" ? 1 : 1.5, undefined, undefined];
  if (o.model === "henry") {
    if (!(o.diameter! > 0) || !(o.salt! > 0)) return "Henry\u2019s equation needs the diameter of the particles and the concentration of the salt.";
    debye = debyeLength(o.salt!, temperature, permittivity);
    ka = o.diameter! / 2 / debye;
    factor = henry(ka);
  }
  const zeta = zetaFrom(s.mobility, viscosity, permittivity, factor);
  return { zeta, sd: Math.abs(s.zeta ? ((s.spread ?? curve.sd) * zeta) / s.zeta : curve.sd), from: "mobility", factor, ka, debye, viscosity, permittivity, temperature };
}

const MODEL_NAME: Record<Exclude<Model, "file">, string> = { smoluchowski: "Smoluchowski\u2019s equation", huckel: "H\u00fcckel\u2019s equation", henry: "Henry\u2019s equation" };

/** How the sentence begins that says with which equation zeta potentials were calculated. */
export const ZETA = "Zeta potentials were calculated ";
export const theirZeta = (equation: string) => ({ text: `${ZETA}by the instrument software from the electrophoretic mobility with the ${equation} equation.`, cites: [CITE.delgado] as Source[] });

/** The equation behind the value in a file: as it says, or as that value and the mobility show. */
export function equationIn({ sizing: s }: Pick<Curve, "sizing">): string | undefined {
  const v = zetaOf({ x: new Float64Array(), y: new Float64Array(), sizing: s } as Curve, { model: "smoluchowski" });
  if (s?.model || typeof v === "string" || !s?.zeta) return s?.model;
  const factor = (1.5 * v.zeta) / s.zeta;
  return Math.abs(factor - 1.5) < 0.05 ? "Smoluchowski" : Math.abs(factor - 1) < 0.03 ? "H\u00fcckel" : undefined;
}

/** So many mM of a salt with single charges conduct about 1 mS/cm. */
const SALT = 7.5;
/** How far Smoluchowski\u2019s equation is off for small particles in this liquid. */
function smallOnes(s: Sizing): string {
  const reach = debyeLength(s.conductivity ? SALT * s.conductivity : 1, s.temperature ?? 25);
  const times = list([5, 50, 500].map((d) => (1.5 / henry(d / 2 / reach)).toFixed(1)));
  return `Smoluchowski\u2019s equation is for particles much larger than the reach of the charges around them, which is about ${reach.toFixed(reach < 2 ? 1 : 0)} nm ${s.conductivity ? "here, going by the conductivity" : "in 1 mM of salt"}. For diameters of 5, 50 and 500 nm, the true value is about ${times} times this one.${s.mobility === undefined ? "" : " Henry\u2019s equation calculates it from the diameter and the salt."}`;
}

export function zetaReport(t: Curve, o: ZetaTyped, mates: Curve[] = [t]): Report | string {
  const v = zetaOf(t, o);
  if (typeof v === "string") return v;
  const s: Sizing = t.sizing ?? {};
  const curve = meanOf(t);
  const out: Report = { results: [], steps: [], cautions: [], sources: [CITE.delgado, CITE.bhattacharjee], written: { result: "", method: [] } };
  const named = o.model === "file" ? "" : MODEL_NAME[o.model];
  const theirs = v.from === "file" ? equationIn(t) : undefined;
  out.results.push({ name: "Zeta potential", value: `${mv(v.zeta)} mV`, note: v.from === "file" ? "from the file" : v.from === "curve" ? "the mean of the curve" : `with ${named}` });
  if (v.from === "mobility" && s.zeta !== undefined) out.results.push({ name: "In the file", value: `${mv(s.zeta)} mV` });
  if (Number.isFinite(v.sd)) out.results.push({ name: "Width of the distribution", value: `${mv(v.sd)} mV`, note: "standard deviation" });
  if (s.mobility !== undefined) out.results.push({ name: "Mobility", value: `${full(s.mobility, 3)} \u03bcm\u00b7cm/(V\u00b7s)` });
  if (s.conductivity !== undefined) out.results.push({ name: "Conductivity", value: `${figure(s.conductivity, 3)} mS/cm` });
  const all = mates.length > 1 ? finite(mates.map((q) => { const w = zetaOf(q, o); return typeof w === "string" ? undefined : w.zeta; })) : [];
  if (all.length > 1) out.results.push({ name: `Mean of ${all.length} repeats`, value: `${spread(all)} mV`, note: "with their standard deviation" });

  out.steps.push(`The curve gives how much of the scattered light comes from particles with each zeta potential. Its mean is \u03a3(I \u00d7 \u03b6)/\u03a3I = ${mv(curve.mean)} mV and its standard deviation ${mv(curve.sd)} mV.`);
  const moved = s.viscosity !== undefined && o.viscosity === undefined && o.temperature !== undefined && o.temperature !== s.temperature;
  if (v.from === "mobility") {
    const f = Number(v.factor!.toPrecision(4));
    out.steps.push(`The particles move with a mobility of \u03bc = ${full(s.mobility!, 4)} \u03bcm\u00b7cm/(V\u00b7s) = ${full(s.mobility!, 4)} \u00d7 10^{\u22128} m^{2}/(V\u00b7s).`);
    if (v.ka !== undefined) out.steps.push(`Charges in the solution reach 1/\u03ba = (\u03b5_{r}\u03b5_{0}k_{B}T/(2N_{A}e^{2}c))^{(1/2)} = ${figure(v.debye!, 3)} nm at ${figure(o.salt!)} mM of a salt with single charges. With a radius of a = ${figure(o.diameter! / 2)} nm, \u03baa = ${figure(v.ka, 3)}. Ohshima\u2019s form of Henry\u2019s function gives f(\u03baa) = 1 + \u00bd[1 + 2.5/(\u03baa(1 + 2e^{\u2212\u03baa}))]^{\u22123} = ${figure(f)}.`);
    else out.steps.push(o.model === "huckel" ? "H\u00fcckel\u2019s equation is for particles much smaller than the reach of the charges around them, as in liquids that hardly conduct. There Henry\u2019s factor f is 1." : "Smoluchowski\u2019s equation is for particles much larger than the reach of the charges around them, as in water with some salt. There Henry\u2019s factor f is 1.5.");
    out.steps.push(`\u03b6 = 3\u03b7\u03bc/(2\u03b5_{r}\u03b5_{0}f) = 3 \u00d7 ${figure(v.viscosity!)} mPa\u00b7s \u00d7 ${full(s.mobility!, 4)} \u00d7 10^{\u22128} / (2 \u00d7 ${figure(v.permittivity!)} \u00d7 8.8542 \u00d7 10^{\u221212} \u00d7 ${figure(f)}) = ${mv(v.zeta)} mV.`);
    if (isWater(s.liquid) && o.permittivity === undefined) {
      out.steps.push(`The relative permittivity is that of water at ${figure(v.temperature!, 3)} \u00b0C.`);
      out.sources.push(CITE.malmberg);
    }
    if (moved && isWater(s.liquid)) out.steps.push(`So is the viscosity. The ${figure(s.viscosity!)} mPa\u00b7s in the file ${s.temperature === undefined ? "belong to another temperature" : `belong to ${figure(s.temperature, 3)} \u00b0C`}.`);
    else if (moved) out.cautions.push(`The viscosity is still the one in the file${s.temperature === undefined ? "" : `, for ${figure(s.temperature, 3)} \u00b0C`}. Type that of ${s.liquid ?? "the liquid"} at ${figure(v.temperature!, 3)} \u00b0C.`);
    if (o.model === "henry") out.sources.push(CITE.ohshima);
  } else if (v.from === "file") out.steps.push(`The program of the instrument measured how fast the particles move in the field${theirs ? ` and turned that into \u03b6 with ${theirs}\u2019s equation` : ""}. ${Math.abs(curve.mean - v.zeta) > 1 ? "It takes its mean from the phase of the light, which can differ from the mean of the curve." : ""}`.trim());
  out.steps.push("As a rule of thumb, charge alone keeps particles in water apart when \u03b6 is above about +30 mV or below about \u221230 mV. Particles with long ligands or polymers on them can be stable at zero. A zeta potential belongs to one pH and one concentration of salt, so give both with it.");

  if (o.model === "file" || o.model === "smoluchowski") {
    if (isWater(s.liquid) || /nacl|kcl|pbs|buffer|saline|water/i.test(s.liquid!)) {
      if (o.model === "smoluchowski" || theirs === "Smoluchowski") out.cautions.push(smallOnes(s));
    } else out.cautions.push(`The liquid is ${s.liquid}. In liquids with a low permittivity, charges reach far, and H\u00fcckel\u2019s equation suits better than Smoluchowski\u2019s.`);
  }
  if (v.ka !== undefined && Math.abs(v.zeta) > 50) out.cautions.push("Henry\u2019s equation is for zeta potentials below about 50 mV. Above that, the cloud of charges lags behind the particle, and the true value is larger.");
  if ((s.conductivity ?? 0) > 5) out.cautions.push(`The conductivity is ${figure(s.conductivity!, 3)} mS/cm. In so much salt the current heats the sample and wears the electrodes. Look whether the values drift from run to run.`);
  let highest = 0;
  for (const q of t.y) if (q > highest) highest = q;
  if (highest > 0 && Math.max(t.y[0], t.y[t.y.length - 1]) > 0.05 * highest) out.cautions.push("The distribution runs out of the range that was measured, so its mean and width are off.");
  if (all.length > 2 && statsOf(all).sd > 5) out.cautions.push(`The repeats scatter by ${mv(statsOf(all).sd)} mV. Bubbles on the electrodes, particles that settle and a pH that drifts do that.`);
  out.written = {
    result: `${all.length > 1 ? sampleOf(t.name) : t.name}: a zeta potential of ${all.length > 1 ? `${spread(all)} mV (~{n} = ${all.length})` : `${mv(v.zeta)} mV`}${s.mobility !== undefined && all.length < 2 ? `, from an electrophoretic mobility of ${full(s.mobility, 3)} \u00d7 10^{\u22128} m^{2} V^{\u22121} s^{\u22121}` : ""}.`,
    method: [
      ...(v.from === "mobility" ? [{ text: `${ZETA}from the electrophoretic mobility with ${named}${v.ka !== undefined ? `, with ~{f}(~{\u03baa}) = ${figure(v.factor!, 3)} for a diameter of ${figure(o.diameter!)} nm and an ionic strength of ${figure(o.salt!)} mM` : ""}.`, cites: [o.model === "henry" ? CITE.ohshima : CITE.delgado] as Source[] }] : theirs ? [theirZeta(theirs)] : []),
      ...(all.length > 1 ? [REPEATS] : []),
    ],
  };
  return out;
}
