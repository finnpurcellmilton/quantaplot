import { valueAt } from "./process";
import type { Trace } from "./trace";
import { convertX, isPhoton } from "./units";
import type { YieldInput } from "./working";
import { STANDARDS } from "./yield";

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

const typed = (v: string) => (v.trim() === "" ? undefined : Number(v));

/** What the yield is worked out from, or what is still needed for it. */
export function yieldInput(q: YieldSettings, traces: Trace[]): YieldInput | string {
  const byId = (id: number | undefined) => traces.find((t) => t.id === id);
  const excitation = typed(q.excitation);
  const missing: string[] = [];
  const solve = (list: Dilution[], role: string) =>
    list.map((d) => {
      const emission = byId(d.emission);
      const abs = byId(d.absorption);
      const absorbance = abs ? (excitation === undefined ? undefined : valueAt(abs, isPhoton(abs.xUnit) ? convertX(excitation, "nm", abs.xUnit) : excitation)) : typed(d.typed);
      if (!emission) missing.push(`an emission trace for the ${role}`);
      if (abs && excitation === undefined) missing.push("the excitation wavelength");
      else if (abs && !Number.isFinite(absorbance)) missing.push(`an excitation wavelength that ${abs.name} covers`);
      else if (!(absorbance! > 0)) missing.push(`an absorbance above zero for the ${role}`);
      return { emission: emission!, absorbance: absorbance!, from: abs };
    });
  const [sample, reference] = [solve(q.sample, "sample"), solve(q.reference, "reference")];
  if (!(typed(q.n)! > 0)) missing.push("the sample's solvent");
  if (!(typed(q.phi)! > 0)) missing.push("the reference and its quantum yield");
  else if (!(typed(q.nRef)! > 0)) missing.push("the refractive index of the reference's solvent");
  if (missing.length) return `Still needed: ${[...new Set(missing)].join("; ")}.`;
  const [from, to] = [typed(q.from) ?? -Infinity, typed(q.to) ?? Infinity];
  const standard = STANDARDS.find((s) => s.name === q.standard && s.phi === typed(q.phi));
  return { sample, reference, excitation, range: to > from ? [from, to] : undefined, background: q.background, n: typed(q.n)!, nRef: typed(q.nRef)!, phiRef: typed(q.phi)!, standard };
}
