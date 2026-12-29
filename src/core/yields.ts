import { valueAt } from "./process";
import { ofSample } from "./samples";
import type { Trace } from "./trace";
import { convertX, isPhoton } from "./units";
import { figure, type Cuvette, type YieldInput } from "./working";
import { emitted, STANDARDS } from "./yield";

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
      if (abs && excitation === undefined) missing.push("the excitation wavelength");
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

/** A solution with this emission. Its absorbance is that of the spectrum with the same name, if there is just one. */
export function solutionOf(emission: Trace, traces: Trace[]): Dilution {
  const mine = ofSample(emission.name, absorptionsIn(traces));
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
