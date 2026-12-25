import { transfer } from "../../src/core/fret";
import { sphereYield } from "../../src/core/sphere";
import type { Spectrum } from "../../src/core/types";
import { emitted, relativeYield } from "../../src/core/yield";
import { normal, random } from "../../src/example";
import { between, errors, gauss, percent, steps, times, type Row } from "../check";

export const title = "Quantum yields and energy transfer";
export const about = "Emission and absorption made for a known yield, and Förster distances added up here from Avogadro's number.";

const spectrum = (kind: Spectrum["kind"], x: Float64Array, y: Float64Array): Spectrum => ({ name: "a", source: "", kind, x, y, xUnit: "nm", yUnit: "", warnings: [] });

export function run(): Row[] {
  const [pick, noise] = [between(random(2201)), normal(2202)];
  const [relative, two, three, distance]: number[][] = [[], [], [], []];
  const x = steps(380, 800, 841);
  /** The area under a band of height 1. */
  const area = (wide: number) => wide * Math.sqrt(Math.PI / (4 * Math.LN2));

  times(100, () => {
    // light that comes out is the light absorbed, 1 − 10^−A, times the yield, spread over a band, and weaker by n²
    const solution = (phi: number, n: number) => {
      const [absorbance, at, wide] = [pick(0.02, 0.1), pick(520, 620), pick(25, 60)];
      const high = (1e7 * phi * (1 - 10 ** -absorbance)) / area(wide) / n ** 2;
      const emission = spectrum("emission", x, x.map((v) => high * gauss(v, at, wide) + 0.002 * high * noise()));
      return { name: "a", absorbance, area: emitted(emission, undefined, false).area };
    };
    const [phi, n, nRef] = [pick(0.05, 0.95), pick(1.33, 1.5), 1.361];
    const [sample, reference] = [solution(phi, n), solution(0.91, nRef)];
    relative.push(100 * (relativeYield([sample], [reference], n, nRef, 0.91).phi - phi));
  });

  times(100, () => {
    const [phi, beam, around] = [pick(0.05, 0.95), pick(0.1, 0.6), pick(0.05, 0.3)];
    const [laser, glow] = [x.map((v) => gauss(v, 405, 4) / area(4)), x.map((v) => gauss(v, 600, 45) / area(45))];
    const state = (line: number, band: number) => {
      const t = spectrum("emission", x, laser.map((v, i) => {
        const mean = 4e6 * (line * v + band * glow[i]);
        return Math.max(0, mean + Math.sqrt(mean + 4) * noise());
      }));
      return { line: t, band: t };
    };
    const more = { line: [390, 420] as [number, number], band: [480, 760] as [number, number], weaker: 1, power: false, background: true };
    const [blank, beside, sample] = [state(1, 0), state(1 - around, phi * around), state((1 - beam) * (1 - around), phi * (beam + (1 - beam) * around))];
    for (const [list, o] of [[two, { blank, sample, ...more }], [three, { blank, beside, sample, ...more }]] as const) {
      const r = sphereYield(o);
      if (typeof r === "string") throw new Error(r);
      list.push(100 * (r.phi - phi));
    }
  });

  times(60, () => {
    const [d, a, eps, phi, n] = [pick(500, 600), pick(530, 640), 10 ** pick(4.3, 5.2), pick(0.1, 0.9), pick(1.33, 1.5)];
    const at = steps(380, 850, 471);
    const [donor, acceptor] = [spectrum("emission", at, at.map((v) => gauss(v, d, 35))), spectrum("absorption", at, at.map((v) => 0.3 * gauss(v, a, 45)))];
    const r = transfer({ donor, acceptor, epsilon: { value: eps, at: a }, phi, n, kappa: 2 / 3 });
    if (typeof r === "string") throw new Error(r);
    // J in M⁻¹ cm⁻¹ nm⁴, summed in steps of 0.05 nm
    let [top, all] = [0, 0];
    for (let v = 380; v <= 850; v += 0.05) {
      const f = gauss(v, d, 35);
      top += f * eps * gauss(v, a, 45) * v ** 4;
      all += f;
    }
    const six = ((9 * Math.LN10 * 1e17) / (128 * Math.PI ** 5 * 6.02214076e23)) * (((2 / 3) * phi) / n ** 4) * (top / all);
    distance.push(percent(r.r0, six ** (1 / 6)));
  });
  return [
    errors("Yield against a reference dye", "100 pairs of solutions with absorbances of 0.02 to 0.1, noise 0.2%, in percentage points", relative, "", 0.06, 0.4),
    errors("Yield in a sphere, two scans", "100 samples with counting noise, in percentage points", two, "", 0.1, 0.4),
    errors("Yield in a sphere, three scans", "the same", three, "", 0.1, 0.4),
    errors("F\u00f6rster distance", "60 pairs", distance, "%", 0.04, 0.05),
  ];
}
