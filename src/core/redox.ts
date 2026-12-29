import { numberFrom } from "../readers/numbers";
import { AMPERES, ampsText, fittingUnit } from "./currents";
import { coefficientText } from "./diffusion";
import { lineFit } from "./fit";
import { italics } from "./ink";
import { CITE } from "./sources";
import { conventionOf, couplesOf, redoxPeaks, type Couple, type RedoxPeak, type Search, type Way } from "./voltammetry";
import { figure, type Report } from "./working";

/* What the peaks of a voltammogram say: potentials, currents and how well a reaction is undone on the way back, with the working for each. */

/** An oxidation with its reduction, or a peak that has no partner. */
export interface RedoxRow {
  cycle: number;
  ox?: RedoxPeak;
  red?: RedoxPeak;
  couple?: Couple;
}

export interface Redox {
  sign: 1 | -1;
  /** Oxidation gives a negative current in these numbers. */
  over: boolean;
  peaks: RedoxPeak[];
  rows: RedoxRow[];
  /** So many more peaks were found and left out. */
  others: number;
}

/** The peaks of a curve in pairs. Only ways that are to be seen give any, but all of them count for the baselines. */
export function redoxOf(ways: Way[], o: Search = {}, seen: (way: number) => boolean = () => true): Redox {
  const said = o.sign ?? conventionOf(ways);
  const sign = said || (ways.length === 1 && ways[0].down !== undefined ? lone(ways[0]) : 1);
  const all = redoxPeaks(ways, sign, o);
  const couples = couplesOf(all, ways, sign);
  const paired = new Set(couples.flatMap((c) => [c.ox, c.red]));
  const rows = [
    ...couples.filter((c) => seen(c.ox.way) || seen(c.red.way)).map((c): RedoxRow => ({ cycle: c.ox.cycle, ox: c.ox, red: c.red, couple: c })),
    ...all.filter((p) => !paired.has(p) && seen(p.way)).map((p): RedoxRow => ({ cycle: p.cycle, ...(p.ox ? { ox: p } : { red: p }) })),
  ];
  const peaks = all.filter((p) => seen(p.way));
  return { sign, over: said < 0, peaks, rows: rows.sort((a, b) => a.cycle - b.cycle || potentialOf(a) - potentialOf(b)), others: peaks.reduce((n, p) => n + (p.others ?? 0), 0) };
}
/** One sweep alone: a current that grows while the potential rises is taken for an oxidation, and the same the other way round. */
function lone(w: Way): 1 | -1 {
  const most = w.y.reduce((m, v) => (Math.abs(v) > Math.abs(m) ? v : m), 0);
  return (w.down ? -most : most) < 0 ? -1 : 1;
}

/** Where a row stands: its half-wave potential, or that of its only peak. */
export const potentialOf = (r: RedoxRow): number => r.couple?.half ?? (r.ox ?? r.red)!.e;

/** How much comes back, and whether that is from Nicholson's formula, which stands in where the second peak has no level current before it. */
export function backOf({ ox, red, first, ratio }: Couple): { value: number; nicholson: boolean } {
  const [one, two] = first === "ox" ? [ox, red] : [red, ox];
  return ratio ? { value: ratio.value, nicholson: true } : { value: two.height / one.height, nicholson: false };
}

/** How the energies of the frontier orbitals are found from a voltammogram. */
export interface Energy {
  /** The half-wave potential of ferrocene on the same scale, in V. */
  ferrocene: number;
  /** How far below the vacuum the level of ferrocene is taken to lie, in eV. */
  below: number;
}
export const LEVELS = [4.8, 5.1, 4.94];

export interface About {
  name: string;
  /** Currents are for each square centimetre. */
  density: boolean;
  /** They have a unit at all. */
  measured: boolean;
  /** As in "100 mV/s". */
  scan?: string;
  against?: string;
  energy?: Energy;
  /** The potentials were corrected for the resistance of the solution. */
  corrected?: boolean;
}

/** A current with the unit that suits the highest of these peaks. */
export function currentsLike(peaks: RedoxPeak[], a: Pick<About, "density" | "measured">): { unit: string; number(v: number): string; text(v: number): string } {
  const highest = Math.max(0, ...peaks.map((p) => Math.max(p.height, Math.abs(p.top))));
  if (!a.measured) return { unit: "", number: (v) => figure(v, 3), text: (v) => figure(v, 3) };
  const u = fittingUnit(highest, a.density);
  const unit = ampsText(u, a.density);
  const number = (v: number) => figure(v / AMPERES[u], 3);
  return { unit, number, text: (v) => `${number(v)} ${unit}` };
}

const volts = (v: number, d = 3): string => v.toFixed(d).replace("-", "\u2212");
const mV = (v: number, d = 0): string => (1000 * v).toFixed(d).replace("-", "\u2212");
/** What one electron gives at 25 \u00b0C, in mV, when it is exchanged fast: 2.303 RT/F for the distance of the peaks, 2.20 RT/F for that to half of the height. */
const FAST = 59;
const HALF = 56.5;

const kindOf = (p: RedoxPeak) => (p.ox ? "anodic" : "cathodic");
const signOf = (p: RedoxPeak) => (p.ox ? "i_{pa}" : "i_{pc}");

/** How a peak was measured from the current before it. */
function heightStep(p: RedoxPeak, say: (v: number) => string): string {
  const [name, base] = [signOf(p), p.base[p.base.length - 1][1]];
  const part = `from ${volts(p.range[0])} to ${volts(p.range[1])} V`;
  const near = `near ${volts((p.range[0] + p.range[1]) / 2)} V`;
  const less = "less what of that already belongs to this peak";
  const from = p.typed ? `The straight line that you put through the current ${part} gives` :
    p.under === "decay" ? `The current of the peak before it goes on falling under this one, as diffusion makes it. ${p.stands === "before" ? "That, on the same level as the peak before it because none is seen between the two, gives" : `That and what else flows ${p.stands === "first" ? `${near}, ${less},` : part} make`}` :
    p.stands === "lowest" ? `No level current is seen before this peak. The lowest current on the way to it, ${near}, gives` :
    p.stands === "first" ? `No level current is seen before this peak. What flows ${near}, ${less}, gives` : `The straight line through the current ${part} gives`;
  return `${from} ${say(base)} at ${volts(p.e)} V, where the curve is at ${say(p.top)}. So ${name} = |${say(p.top).replace(/ .*$/, "")} \u2212 ${base < 0 ? `(${say(base).replace(/ .*$/, "")})` : say(base).replace(/ .*$/, "")}| = ${say(p.height)}.`;
}

/** The peak that came first in a row. */
const leadOf = ({ couple, ox, red }: RedoxRow): RedoxPeak => (couple ? (couple.first === "ox" ? ox! : red!) : (ox ?? red)!);
/** The largest peak of the same kind in the same cycle that lies well before this one, or undefined. What only goes back again doesn't count. */
function beforeIt(r: Redox, p: RedoxPeak): RedoxPeak | undefined {
  const way = p.ox ? 1 : -1;
  return r.rows.map(leadOf).filter((q) => q.ox === p.ox && q.cycle === p.cycle && way * (p.e - q.e) > 0.08).sort((q, s) => s.height - q.height)[0];
}

/** Peaks further apart than this, in V, can be two reactions rather than one that goes both ways. */
const APART = 0.2;
/** Less than this comes back only where some is lost. Slow electrons alone, which move the peaks apart, can make the second one a quarter lower. */
const lossOf = (apart: number): number => (apart > APART ? 0.7 : 0.85);

export function redoxReport(a: About, r: Redox, row: RedoxRow): Report {
  const { ox, red, couple } = row;
  const c = currentsLike(r.peaks, a);
  const vs = a.against ? ` vs ${a.against}` : "";
  const results: Report["results"] = [];
  const steps: string[] = [];
  const cautions: string[] = [];
  // a trace that has only its scan rate as a name doesn't say of what it is
  const bare = a.name === a.scan;
  const at = a.scan && !bare ? ` at ${a.scan}` : "";
  const sources = [CITE.elgrishi];
  const method: Report["written"]["method"] = [];
  let said: string;
  const flat = [ox, red].filter((p) => p !== undefined);

  if (couple && ox && red) {
    const apart = Number(mV(couple.apart));
    results.push(
      { name: "Half-wave potential E_{1/2}", value: `${volts(couple.half)} V${vs}` },
      { name: "Peak separation \u0394E_{p}", value: `${mV(couple.apart)} mV`, note: `${FAST}/n mV for a reversible couple at 25 \u00b0C` },
      { name: "Anodic peak", value: `${volts(ox.e)} V, ${c.text(ox.height)}` },
      { name: "Cathodic peak", value: `${volts(red.e)} V, ${c.text(red.height)}` },
    );
    steps.push(
      `The anodic peak is at E_{pa} = ${volts(ox.e)} V and the cathodic one at E_{pc} = ${volts(red.e)} V, at the tops of parabolas through the readings around them.`,
      `Half-wave potential: E_{1/2} = (E_{pa} + E_{pc})/2 = (${volts(ox.e)} + ${red.e < 0 ? `(${volts(red.e)})` : volts(red.e)})/2 = ${volts(couple.half)} V${vs}. It is close to the formal potential when both forms diffuse equally fast.`,
      `Peak separation: \u0394E_{p} = E_{pa} \u2212 E_{pc} = ${mV(couple.apart)} mV. A reversible couple, whose electrons are exchanged fast, gives 2.303RT/nF = ${FAST}/n mV at 25 \u00b0C.`,
    );
    const [first, second] = couple.first === "ox" ? [ox, red] : [red, ox];
    steps.push(heightStep(first, c.text), heightStep(second, c.text));
    const back = second.height / first.height;
    const best = backOf(couple);
    results.push({
      name: `${signOf(second)}/${signOf(first)}`, value: best.value.toFixed(2),
      note: best.nicholson ? "by Nicholson\u2019s formula, as the baseline of the second peak is uncertain" : "1 when nothing is lost",
    });
    steps.push(`Ratio of the peak currents: ${signOf(second)}/${signOf(first)} = ${c.number(second.height)}/${c.number(first.height)} = ${back.toFixed(2)}. It is 1 when all that was ${couple.first === "ox" ? "oxidised is reduced" : "reduced is oxidised"} again.${couple.apart > APART ? " Slow electrons alone, which move the peaks this far apart, can make it a quarter lower." : ""}`);
    if (couple.ratio) {
      const { there, back: b0, turn, value } = couple.ratio;
      steps.push(`Nicholson\u2019s formula needs no baseline on the reverse scan. With all currents measured from that of the first peak, (${signOf(second)})_{0} = ${c.text(b0)} and the current at the turn is (i_{sp})_{0} = ${c.text(turn)}: ratio = (${signOf(second)})_{0}/${signOf(first)} + 0.485(i_{sp})_{0}/${signOf(first)} + 0.086 = ${(b0 / there).toFixed(3)} + ${((0.485 * turn) / there).toFixed(3)} + 0.086 = ${value.toFixed(2)}.`);
      sources.push(CITE.nicholson66);
    }
    sources.push(CITE.nicholson64, CITE.kissinger);
    if (apart > 70) cautions.push(`The peaks are ${mV(couple.apart)} mV apart, more than the ${FAST} mV of a reversible one-electron couple. Either the electron transfer is slow (quasi-reversible), or the solution has a resistance${a.corrected ? " that wasn\u2019t corrected for fully" : ""}. Ferrocene in the same cell tells which: it is fast, so what it has above ${FAST} mV comes from the resistance.`);
    else if (apart < 50) cautions.push(`The peaks are only ${mV(couple.apart)} mV apart. That is what ${apart > 24 ? "two electrons at once give" : "an adsorbed species gives"}${apart > 24 ? ", or an adsorbed species" : ""}.`);
    if (couple.apart > APART) cautions.push(`So far apart, the two peaks can also belong to two reactions: what the ${couple.first === "ox" ? "oxidation" : "reduction"} made can have turned into something else, which is ${couple.first === "ox" ? "reduced" : "oxidised"} here. Then there is no half-wave potential. Compare with a faster scan: the peaks of a slow couple move further apart, and a product that takes time to form shows less.`);
    if (best.value < lossOf(couple.apart)) cautions.push(`Less comes back than went: the ratio is ${best.value.toFixed(2)}. Some of the product reacts on before it is turned back, or leaves the electrode. A faster scan should bring the ratio closer to 1.`);
    else if (best.value > 1.2) cautions.push("The second peak is larger than the first one. Something else adds to it, or its baseline runs in the wrong place. Look at the lines under the peaks.");
    said = couple.apart > APART ? `shows ${couple.first === "ox" ? "an oxidation" : "a reduction"} at ~{E}_{p} = ${volts(first.e, 2)} V${vs}${at} and, on the reverse scan, ${couple.first === "ox" ? "a reduction" : "an oxidation"} at ${volts(second.e, 2)} V, with a peak separation of ${mV(couple.apart)} mV` : `shows a redox couple at ~{E}_{1/2} = ${volts(couple.half, 2)} V${vs} with a peak separation of ${mV(couple.apart)} mV and ${italics(`${signOf(second)}/${signOf(first)}`)} = ${best.value.toFixed(2)}${best.nicholson ? " (from Nicholson\u2019s formula)" : ""}${at}`;
    method.push({ text: `Half-wave potentials were calculated as the mean of the anodic and cathodic peak potentials, ${italics("E_{1/2} = (E_{pa} + E_{pc})/2")}.`, cites: [CITE.elgrishi] });
  } else {
    const p = (ox ?? red)!;
    const word = p.ox ? "oxidation" : "reduction";
    results.push({ name: `Peak potential ${p.ox ? "E_{pa}" : "E_{pc}"}`, value: `${volts(p.e)} V${vs}` }, { name: `Peak current ${signOf(p)}`, value: c.text(p.height) });
    steps.push(`The ${kindOf(p)} peak is at ${volts(p.e)} V, at the top of a parabola through the readings around it.`, heightStep(p, c.text));
    if (p.half !== undefined) {
      const wide = Math.abs(p.e - p.half);
      results.push({ name: "|E_{p} \u2212 E_{p/2}|", value: `${mV(wide)} mV`, note: `${HALF}/n mV for a reversible couple at 25 \u00b0C` });
      steps.push(`The current is half as high at E_{p/2} = ${volts(p.half)} V, so |E_{p} \u2212 E_{p/2}| = ${mV(wide)} mV. A reversible couple gives 2.20RT/nF = ${HALF}/n mV at 25 \u00b0C.`);
    }
    cautions.push(`No ${p.ox ? "cathodic" : "anodic"} peak belongs to this one, so it has no half-wave potential. The product reacts on, or the scan didn\u2019t come back far enough. A peak without a partner moves with the scan rate, so give the rate with its potential.`);
    sources.push(CITE.nicholson64);
    said = `shows ${p.ox ? "an" : "a"} ${word} at ~{E}_{p} = ${volts(p.e, 2)} V${vs}${at}, without a corresponding ${p.ox ? "cathodic" : "anodic"} peak`;
  }
  const lead = leadOf(row);
  const short = flat.filter((p) => p.short);
  if (short.length) {
    const start = !short.includes(lead) ? "Let the scan go on for at least 0.2 V after the first peak before it turns, or drag" : lead.under === "line" ? "Start the scan at least 0.2 V before the peak, or drag" : "Drag";
    cautions.push(`There is little or no level current before ${short.length > 1 ? "these peaks, so their heights are" : `the ${kindOf(short[0])} peak, so its height is`} uncertain. ${start} across the part where you judge the current to be level.`);
  }
  method.push({
    text: `Peak currents were measured from extrapolated baselines: a straight line through the current before the peak${flat.some((p) => p.under === "decay") ? " or, where another peak came before, the diffusion-controlled decay of the current of that peak" : ""}.`,
    cites: [CITE.kissinger],
  });

  // the first one to happen says how easily an electron is taken or given
  if (lead.onset !== undefined) {
    results.push({ name: `Onset of the ${lead.ox ? "oxidation" : "reduction"}`, value: `${volts(lead.onset)} V${vs}` });
    steps.push(`Onset: the tangent at the steepest rise of the ${kindOf(lead)} peak meets its baseline at ${volts(lead.onset)} V.`);
  }
  const sooner = lead.onset === undefined ? undefined : beforeIt(r, lead);
  const word = lead.ox ? "oxidation" : "reduction";
  // the first electron that goes says where the HOMO is, however large the peaks after it are
  const isFirst = !sooner || sooner.height < 0.1 * lead.height;
  if (a.energy && sooner && !isFirst) cautions.push(`Another ${word} comes before this one, at ${volts(sooner.e)} V. The ${lead.ox ? "HOMO" : "LUMO"} follows from the first ${word} alone, so it isn\u2019t given here. Choose that row in the table for it.`);
  if (a.energy && lead.onset !== undefined && isFirst) {
    if (sooner) cautions.push(`A small ${word} comes before this one, at ${volts(sooner.e)} V and with ${figure((100 * sooner.height) / lead.height, 1)}% of its height. If it belongs to the same substance and not to an impurity, the ${lead.ox ? "HOMO" : "LUMO"} follows from that one.`);
    const { ferrocene, below } = a.energy;
    const name = lead.ox ? "E_{HOMO}" : "E_{LUMO}";
    const level = -(lead.onset - ferrocene + below);
    results.push({ name, value: `${volts(level, 2)} eV`, note: `with ferrocene at \u2212${below} eV` });
    steps.push(`${name} = \u2212(E_{onset} \u2212 E_{1/2}(Fc^{+}/Fc) + ${below}) eV = \u2212(${volts(lead.onset)} \u2212 ${ferrocene < 0 ? `(${volts(ferrocene)})` : volts(ferrocene)} + ${below}) eV = ${volts(level, 2)} eV.`);
    cautions.push(`Papers put ferrocene at \u22124.8 or at \u22125.1 eV, so their energies differ by 0.3 eV. Always say which value was used${below === 4.94 ? "; \u22124.94 \u00b1 0.05 eV is a recent measurement in acetonitrile" : ""}. ${lead.ox ? "" : "The energy from a reduction is that of the added electron, and not the gap of the absorption away from the HOMO. "}`.trim());
    method.push({ text: `The ${lead.ox ? "HOMO" : "LUMO"} energy was estimated from the onset potential of the ${lead.ox ? "oxidation" : "reduction"} as ${italics(name)} = \u2212(~{E}_{onset} \u2212 ~{E}_{1/2}(Fc^{+}/Fc) + ${below}) eV.`, cites: [CITE.baikie] });
    sources.push(CITE.cardona, CITE.baikie);
    said += `, which gives a ${lead.ox ? "HOMO" : "LUMO"} energy of ${volts(level, 2)} eV`;
  }
  return { results, steps, cautions, sources: [...new Set(sources)], written: { result: `${bare ? `At ${a.scan}, [sample]` : a.name} ${said}.`, method } };
}

/* ---------- several scan rates ---------- */

/** "100 mV/s", "0.1 V/s", "1,000 mV/s" and "20 mV s-1" in V/s. In "1,250 V/s" the comma can stand between thousands or before decimals, so nobody knows that one. */
export function rateOf(text: string | undefined): number | undefined {
  const m = /(\d+(?:[.,'\u2019\u00a0\u2009\u202f]\d+)*)[\s_]*(m)?V[\s_/.\u00b7]*(?:s\b|s(?=[-\u2212^\u207b{_])|sec|per s)/i.exec(text ?? "");
  if (!m || (!m[2] && /^[1-9]\d{0,2},\d{3}$/.test(m[1]))) return undefined;
  const v = (numberFrom(m[1], ".") || numberFrom(m[1], ",")) * (m[2] ? 1e-3 : 1);
  return v > 0 ? v : undefined;
}

export interface RatePoint {
  name: string;
  /** In V/s. */
  rate: number;
  /** A peak current as a height, in A or A/cm\u00b2. */
  i: number;
  e: number;
  /** There was too little level current before the peak for a sure height. */
  short?: boolean;
  /** How far it is from its partner on the way back, and from where it has half its height, both in V and as recorded. */
  apart?: number;
  wide?: number;
}

/** A peak among those at other scan rates. A resistance in \u03a9 that was taken out has moved the peaks together, but the currents are still as small as it made them, so it counts here. */
export function ratePoint(name: string, rate: number, p: RedoxPeak, couple?: Couple, ohms = 0): RatePoint {
  return {
    name, rate, i: p.height, e: p.e,
    ...(p.short && { short: true }),
    ...(couple && { apart: couple.apart + ohms * (Math.abs(couple.ox.top) + Math.abs(couple.red.top)) }),
    ...(p.half !== undefined && { wide: Math.abs(p.e - p.half) + (ohms * p.height) / 2 }),
  };
}

export interface RateFit {
  /** Of the peak current against the square root of the scan rate, in A (V/s)^-1/2. */
  slope: number;
  slopeSE?: number;
  intercept: number;
  r2: number;
  /** The power of the scan rate with which the current grows: 0.5 for diffusion, and 1 for what sticks to the electrode. */
  power: number;
  powerSE?: number;
}

export function rateFit(points: RatePoint[]): RateFit | null {
  if (new Set(points.map((p) => p.rate)).size < 3) return null;
  const sorted = [...points].sort((a, b) => a.rate - b.rate);
  const line = (x: number[], y: number[]) => {
    const l = lineFit({ x: Float64Array.from(x), y: Float64Array.from(y) }, x[0], x[x.length - 1]);
    const mean = x.reduce((s, v) => s + v, 0) / x.length;
    return l && { ...l, slopeSE: l.scatter / Math.sqrt(x.reduce((s, v) => s + (v - mean) ** 2, 0)) };
  };
  const [root, i] = [sorted.map((p) => Math.sqrt(p.rate)), sorted.map((p) => p.i)];
  const [l, g] = [line(root, i), line(sorted.map((p) => Math.log10(p.rate)), i.map(Math.log10))];
  if (!l || !g) return null;
  const mean = i.reduce((s, v) => s + v, 0) / i.length;
  const [left, all] = i.reduce(([p, q], v, k) => [p + (v - l.intercept - l.slope * root[k]) ** 2, q + (v - mean) ** 2], [0, 0]);
  return { slope: l.slope, slopeSE: l.slopeSE, intercept: l.intercept, r2: 1 - left / all, power: g.slope, powerSE: g.slopeSE };
}

/** 0.4463 F (F/RT)^1/2 at 25 \u00b0C, for currents in A, areas in cm\u00b2, amounts in mol/cm\u00b3 and D in cm\u00b2/s. */
export const RANDLES = 2.69e5;

export interface RateAbout {
  density: boolean;
  ox: boolean;
  /** Electrons, the concentration in mmol/L and the area in cm\u00b2. */
  n: number;
  amount?: number;
  area?: number;
}

/** The diffusion coefficient in cm\u00b2/s, after Randles and \u0160ev\u010d\u00edk. */
export function diffusionOf(f: RateFit, a: RateAbout): number | null {
  const area = a.density ? 1 : a.area;
  if (!a.amount || !area) return null;
  return (f.slope / (RANDLES * a.n ** 1.5 * area * (a.amount * 1e-6))) ** 2;
}

/**
 * What the distances of the peaks say about the electrons, or how steeply the peaks rise where one has no partner. The
 * limits, in mV for one electron, and how much of D is lost in per cent, are from simulated curves of slow electrons and of
 * solutions that resist: at the limit it is 8 to 15%.
 */
function paceOf(points: RatePoint[], n: number): { is: "slow" | "fast" | "close"; paired: boolean; said: string; written: string; lost: number } | null {
  const paired = points.every((p) => p.apart !== undefined);
  const all = points.map((p) => 1000 * ((paired ? p.apart : p.wide) ?? NaN));
  const [low, high] = [Math.min(...all), Math.max(...all)];
  if (!(high > 0)) return null;
  const [close, slow] = paired ? [50, 70] : [40, 64];
  const range = `${low.toFixed(0)}${low.toFixed(0) === high.toFixed(0) ? "" : ` to ${high.toFixed(0)}`} mV`;
  const fast = `${((paired ? FAST : HALF) / n).toFixed(0)} mV`;
  return {
    is: high > slow / n ? "slow" : high < close / n ? "close" : "fast", paired,
    said: `${paired ? `the peaks were recorded ${range} apart` : `the peaks rise from half their height to the top within ${range}`}, where electrons that are exchanged fast give ${fast}`,
    written: paired ? `peak separations of up to ${high.toFixed(0)} mV exceed the ${fast} of a reversible couple` : `peak and half-peak potentials are up to ${high.toFixed(0)} mV apart, more than the ${fast} of a reversible couple`,
    lost: !paired || high > 120 / n ? 40 : high > 90 / n ? 30 : 20,
  };
}

/** D as it is given: with one standard error from the line or, where the currents are too small, as the least that it can be. */
export function coefficientOf(f: RateFit, a: RateAbout, points: RatePoint[]): { least: boolean; value: string } | null {
  const D = diffusionOf(f, a);
  if (D === null) return null;
  const least = paceOf(points, a.n)?.is === "slow";
  // 2.69 itself is known to three digits, so no error is smaller than half a per cent
  const error = D * Math.max(0.005, (2 * (f.slopeSE ?? 0)) / Math.abs(f.slope));
  return { least, value: `${least ? figure(D, 2) : coefficientText(D, error)} cm^{2}/s` };
}

const capital = (s: string): string => s[0].toUpperCase() + s.slice(1);

export function rateReport(points: RatePoint[], a: RateAbout): Report | null {
  const f = rateFit(points);
  if (!f) return null;
  const u = fittingUnit(Math.max(...points.map((p) => p.i)), a.density);
  const unit = ampsText(u, a.density);
  const by = (v: number) => figure(v / AMPERES[u], 4);
  const name = a.ox ? "i_{pa}" : "i_{pc}";
  const rates = points.map((p) => p.rate).sort((p, q) => p - q);
  const range = `${figure(1000 * rates[0], 3)} to ${figure(1000 * rates[rates.length - 1], 3)} mV/s`;
  const power = `${f.power.toFixed(2)}${f.powerSE ? ` \u00b1 ${Math.max(f.powerSE, 0.01).toFixed(2)}` : ""}`;
  const D = diffusionOf(f, a);
  const given = coefficientOf(f, a, points);
  const pace = paceOf(points, a.n);
  const results: Report["results"] = [
    { name: "Power of the scan rate", value: power, note: "\u00b1 is one standard error. 0.5 for diffusion, 1 for an adsorbed species" },
    { name: "Slope against \u221av", value: `${by(f.slope)} ${unit} (V/s)^{\u22121/2}`, note: `R^{2} = ${f.r2.toFixed(4)}` },
  ];
  const steps = [
    `The ${a.ox ? "anodic" : "cathodic"} peak currents at ${points.length} scan rates from ${range} were plotted against the square root of the rate. The straight line of least squares is ${name} = ${by(f.slope)} \u221av ${f.intercept < 0 ? "\u2212" : "+"} ${by(Math.abs(f.intercept))} ${unit}, with v in V/s and R^{2} = ${f.r2.toFixed(4)}.`,
    `Power of the scan rate: the slope of log ${name} against log v is ${power}.`,
  ];
  const cautions: string[] = [];
  const short = points.filter((p) => p.short).length;
  if (short) cautions.push(`There is little or no level current before ${short === points.length ? "these peaks" : `${short} of these ${points.length} peaks`}, so their heights are uncertain and most likely too small. ${D === null ? "The slope is then too small as well" : "The diffusion coefficient goes with the square of them, so it can be too small by a factor of two or more"}. Start the scans at least 0.2 V before the peak.`);
  const zero = Math.abs(f.intercept) / Math.max(...points.map((p) => p.i));
  if (zero > 0.08) cautions.push(`The line doesn\u2019t pass through zero: it is off by ${(100 * zero).toFixed(0)}% of the highest current. That points to a baseline that runs in the wrong place, or to an adsorbed species.`);
  if (f.power > 0.65) cautions.push("The current grows faster than with the square root of the scan rate. Some or all of the substance is adsorbed on the electrode, and then the diffusion coefficient below means nothing.");
  else if (f.power < 0.4) cautions.push("The current grows more slowly than with the square root of the scan rate. That happens with a small electrode or a stirred solution, or when the resistance of the solution holds the current back at high rates.");
  const sources = [CITE.nicholson64, CITE.elgrishi];
  const method: Report["written"]["method"] = [];
  if (D !== null && given) {
    results.unshift({ name: "Diffusion coefficient D", value: `${given.least ? "at least " : ""}${given.value}`, note: `for n = ${a.n}${given.least ? "" : ", \u00b1 is one standard error"}` });
    const area = a.density ? "" : ` \u00d7 ${figure(a.area!)}`;
    steps.push(
      `Randles\u2013\u0160ev\u010d\u00edk equation, for a reversible couple at 25 \u00b0C: ${name}${a.density ? "/A" : ""} = 2.69 \u00d7 10^{5} n^{3/2} ${a.density ? "" : "A "}D^{1/2} C v^{1/2}, with ${a.density ? "" : "A in cm^{2}, "}D in cm^{2}/s and C in mol/cm^{3}.`,
      `D = [slope/(2.69 \u00d7 10^{5} n^{3/2} ${a.density ? "" : "A "}C)]^{2} = [${figure(f.slope)}/(2.69 \u00d7 10^{5} \u00d7 ${figure(a.n ** 1.5, 3)}${area} \u00d7 ${figure(a.amount! * 1e-6)})]^{2} = ${figure(D, 3)} cm^{2}/s.`,
    );
    if (!given.least) steps.push("The standard error of D is twice that of the slope, in per cent. It says how far the points scatter around the line. The errors of the area and the concentration come on top.");
    if (!pace) cautions.push("Nothing here shows whether the electrons are exchanged fast. If they are slow, D is too small by up to about 40%.");
    else if (pace.is === "slow") cautions.push(`${capital(pace.said)}. So they are slow here, or the solution resists. Either makes the currents too small, and D with them by up to about ${pace.lost}%${pace.lost < 40 ? "" : ", or by more where the solution resists much"}. Slower scans and more salt help.${a.n > 1 ? ` Fewer electrons at once than ${figure(a.n)} would explain it as well, so check n.` : ""}`);
    else if (pace.is === "close") cautions.push(`${capital(pace.said)}. More of them at once give less, and so does an adsorbed species. Check n, as D goes with its third power.`);
    else if (pace.paired) steps.push(`${capital(pace.said)}. So they are fast enough for this equation.`);
    else cautions.push("These peaks have no partner on the reverse scan. If the product reacts on at once, they are up to 11% higher than this equation says, and D is up to 23% too large.");
    cautions.push("This holds for a flat electrode in a still solution.");
    method.push({ text: `Diffusion coefficients were calculated with the Randles\u2013\u0160ev\u010d\u00edk equation for a reversible couple at 25 \u00b0C from the peak currents at ${points.length} scan rates, for ${a.n === 1 ? "one electron" : `${a.n} electrons`}${a.density ? " and" : ","} a concentration of ${figure(a.amount!)} mmol/L${a.density ? "" : ` and an electrode area of ${figure(a.area!)} cm^{2}`}.`, cites: [CITE.nicholson64] });
    if (D > 1e-4 || D < 1e-8) cautions.push(`Small molecules in water or acetonitrile have about 0.5 to 3 \u00d7 10^{\u22125} cm^{2}/s, far from this. Check the area, the concentration and the number of electrons.`);
  }
  return {
    results, steps, cautions, sources,
    written: {
      result: `The ${a.ox ? "anodic" : "cathodic"} peak current increases with the scan rate ~{v} as ~{v}^~{b}, with ~{b} = ${power} from ${range}.${given ? ` Its slope against ~{v}^{1/2} gives a ${given.least ? `lower limit of ${given.value} for the diffusion coefficient, because ${pace!.written}` : `diffusion coefficient of ${given.value}`}.` : ""}`,
      method: [...method, { text: "Uncertainties (\u00b1) are standard errors of the linear fits." }],
      ...(D !== null && !a.density && { electrode: a.area }),
    },
  };
}
