import { throughOrigin } from "./fit";
import { scaledTitle } from "./labels";
import { valueAt } from "./process";
import { astray, bend, lineThrough, offZero } from "./relations";
import { ofSample } from "./samples";
import type { Trace } from "./trace";
import { convertX, isPhoton } from "./units";
import { figure, percent, yieldReport, type Cuvette, type Report, type YieldInput } from "./working";
import { emitted, lightFor, relativeYield, STANDARDS, type Solution } from "./yield";

/* From what is chosen and typed in the panel to a relative quantum yield. The panel and the table of many samples both go this way. */

/** One solution: its emission, and the spectrum that its absorbance is read from, or a typed value. */
export interface Dilution {
  emission?: number;
  absorption?: number;
  typed: string;
}

export interface YieldSettings {
  excitation: string;
  from: string;
  to: string;
  background: boolean;
  solvent: string;
  n: string;
  standard: string;
  phi: string;
  nRef: string;
  sample: Dilution[];
  reference: Dilution[];
}

/** The traces that can be chosen. What a trace is can be changed after that, and transmittance is no absorbance. */
export const emissionsIn = (traces: Trace[]): Trace[] => traces.filter((t) => isPhoton(t.xUnit) && t.kind === "emission");
export const absorptionsIn = (traces: Trace[]): Trace[] => traces.filter((t) => isPhoton(t.xUnit) && t.kind === "absorption");

const typed = (v: string) => (v.trim() === "" ? undefined : Number(v));

/** What the yield is worked out from, with the traces behind it, or what is still needed for it. */
export function yieldInput(q: YieldSettings, traces: Trace[]): (YieldInput & { behind: Trace[] }) | string {
  const [emissions, absorptions] = [emissionsIn(traces), absorptionsIn(traces)];
  const excitation = typed(q.excitation);
  const [from, to] = [typed(q.from) ?? -Infinity, typed(q.to) ?? Infinity].sort((a, b) => a - b);
  const missing: string[] = [];
  const behind: Trace[] = [];
  /** Why there is no absorbance, as far as the page can tell. */
  const none = (role: string, emission?: Trace, abs?: Trace, absorbance?: number) => {
    const above = `an absorbance above zero for the ${role}`;
    if (abs) return Number.isFinite(absorbance) ? `${above} (that of ${abs.name} is ${figure(absorbance!)} at ${figure(excitation!)} nm)` : `an excitation wavelength that ${abs.name} covers`;
    const n = emission && absorptions.length ? ofSample(emission.name, absorptions).length : 1;
    return n === 1 ? above : `the absorbance of ${emission!.name}, because ${n ? "several absorption spectra have" : "no absorption spectrum has"} the name of this sample`;
  };
  const solve = (list: Dilution[], role: string) =>
    list.map((d): Cuvette => {
      const emission = emissions.find((t) => t.id === d.emission);
      const abs = absorptions.find((t) => t.id === d.absorption);
      const absorbance = !abs ? typed(d.typed) : excitation === undefined ? undefined : valueAt(abs, convertX(excitation, "nm", abs.xUnit));
      if (!emission) missing.push(`an emission trace for the ${role}`);
      // the page would read a number from a normalised spectrum just as well
      const scaled = abs && scaledTitle(abs);
      if (scaled) missing.push(`a typed absorbance for the ${role}, because ${abs.name} gives \u201c${scaled}\u201d and not an absorbance`);
      else if (abs && excitation === undefined) missing.push("the excitation wavelength");
      else if (!(absorbance! > 0)) missing.push(none(role, emission, abs, absorbance));
      behind.push(...[emission, abs].filter((t) => t !== undefined));
      return { emission: emission!, absorbance: absorbance!, from: abs };
    });
  const [sample, reference] = [solve(q.sample, "sample"), solve(q.reference, "reference")];
  const all = [...sample, ...reference].flatMap((c) => c.emission ?? []);
  const twice = all.find((t, i) => all.indexOf(t) < i);
  if (twice) missing.push(`another emission trace, because ${twice.name} is chosen twice`);
  if (!(typed(q.n)! > 0)) missing.push("the sample's solvent");
  if (!(typed(q.phi)! > 0)) missing.push("the reference and its quantum yield");
  else if (!(typed(q.nRef)! > 0)) missing.push("the refractive index of the reference's solvent");
  if (!(to > from)) missing.push("two different limits for the range");
  else missing.push(...all.filter((t) => Number.isNaN(emitted(t, [from, to], false).area)).map((t) => `a range that ${t.name} covers`));
  if (missing.length) return `Still needed: ${[...new Set(missing)].join("; ")}.`;
  const standard = STANDARDS.find((s) => s.name === q.standard && s.phi === typed(q.phi));
  return { sample, reference, excitation, range: [from, to], background: q.background, n: typed(q.n)!, nRef: typed(q.nRef)!, phiRef: typed(q.phi)!, standard, behind };
}

/** From this change of the yield on, it is worth a word that a series of dilutions isn't on a straight line from zero. */
const MATTERS = 0.02;

/**
 * What a series of dilutions says of itself: the more light a solution takes, the more it has to give, along a straight
 * line from zero. `off` is what too little light does to the yield, and `then` puts the yield into words if the slope is
 * so many times as steep.
 */
function dilutionDoubt(list: Solution[], whose: string, off: "low" | "high", then: (times: number) => string): string | undefined {
  const [x, y] = [list.map(lightFor), list.map((s) => s.area)];
  const [line, free] = y.every((v) => v > 0) ? [lineThrough(x, y, true), lineThrough(x, y)] : [];
  if (!line || !free) return undefined;
  const slope = line.scale[0].value;
  const without = (i: number) => throughOrigin(...([x, y].map((q) => q.filter((_, k) => k !== i)) as [number[], number[]])).slope / slope;

  // a bad one can look like a bend or like a line that misses zero, but hardly ever the other way round
  const stray = astray(x, y, line);
  if (stray) {
    const [s, share] = [list[stray.i], stray.above / (y[stray.i] - stray.above)];
    return `${s.name} (A = ${figure(s.absorbance, 3)}) gives ${figure(100 * Math.abs(share), 2)}% ${share < 0 ? "less" : "more"} light than the line through the other dilutions says, which is far more than they scatter. Check its absorbance and how it was made. Without it, the yield is ${then(without(stray.i))}. Leave it out only if you find a reason, and say so.`;
  }
  const bent = bend(x, y, free);
  const weaker = without(x.indexOf(Math.max(...x)));
  if (bent && Math.abs(weaker - 1) > MATTERS) {
    const says = `The dilutions of the ${whose} bend away from a straight line, more than chance would explain (p = ${figure(bent.p, 2)}).`;
    return bent.levels
      ? `${says} The stronger ones give too little light for what they absorb, as they do when they take some of it back. That makes the yield too ${off}. Without the strongest, it is ${then(weaker)}. Measure weaker ones.`
      : `${says} The weaker ones give too little light for what they absorb. Check their absorbances, and whether the ${whose} changes when it is diluted.`;
  }
  const miss = offZero(free);
  const steeper = free.scale[0].value / slope;
  if (!miss || !(Math.abs(steeper - 1) > MATTERS)) return undefined;
  const cut = free.scale[1].value;
  return `The line through the dilutions of the ${whose} misses zero: ${
    cut > 0
      ? `where nothing is absorbed, there would still be ${figure((100 * cut) / Math.max(...y), 2)}% of the light of the strongest. The solvent may give light too, or the absorbances may be too low`
      : `no light would come until the absorbance is above ${figure(-cut / free.scale[0].value / Math.LN10, 2)}. The absorbances may be too high, from scattered light or an offset`
  }. Correct that under \u201cPrepare the data\u201d. With a line that may miss zero, the yield is ${then(steeper)}.`;
}

/** A quantum yield with its working, and with what a series of dilutions says of itself. */
export function yieldFrom(o: YieldInput): Report {
  const { solutions, ...out } = yieldReport(o);
  const { phi } = relativeYield(...solutions, o.n, o.nRef, o.phiRef);
  const [sample, reference] = [
    dilutionDoubt(solutions[0], "sample", "low", (times) => percent(phi * times)),
    // as a factor, which is the same for all samples in a table
    dilutionDoubt(solutions[1], "reference", "high", (times) => `${figure(1 / times, 2)} times as high`),
  ];
  out.cautions.unshift(...[sample, reference].filter((d) => d !== undefined));
  return out;
}

/** A solution with this emission. Its absorbance is that of the spectrum with the same name, if there is just one, not counting normalised ones beside it. */
export function solutionOf(emission: Trace, traces: Trace[]): Dilution {
  const all = ofSample(emission.name, absorptionsIn(traces));
  const plain = all.filter((t) => !scaledTitle(t));
  const mine = plain.length ? plain : all;
  return { emission: emission.id, absorption: mine.length === 1 ? mine[0].id : undefined, typed: "" };
}

/** The settings for another sample. What was chosen by hand for this one stays. */
export const yieldOf = (q: YieldSettings, emission: Trace, traces: Trace[]): YieldSettings => (q.sample[0]?.emission === emission.id ? q : { ...q, sample: [solutionOf(emission, traces)] });

/** The settings without a typed value that a chosen spectrum took the place of, so that two that are alike can be known by it. */
export function tidy(q: YieldSettings): YieldSettings {
  const plain = ({ emission, absorption, typed }: Dilution): Dilution => ({ emission, absorption, typed: absorption === undefined ? typed : "" });
  return { ...q, sample: q.sample.map(plain), reference: q.reference.map(plain) };
}

/** Ids of the emission spectra that are no samples of their own: those of the reference, and further dilutions of a sample. */
export const notSamples = (q: YieldSettings): number[] => [...q.reference, ...q.sample.slice(1)].flatMap((d) => d.emission ?? []);

/** Saved settings may have been edited by hand. */
export const isYield = (v: object): boolean => ["sample", "reference"].every((k) => {
  const list = (v as Record<string, unknown>)[k];
  return Array.isArray(list) && list.length > 0 && list.every((d) => typeof d === "object" && d !== null && typeof d.typed === "string");
});
