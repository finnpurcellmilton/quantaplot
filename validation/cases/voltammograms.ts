import { cyclesIn } from "../../src/core/sweeps";
import { prepare, type Preparable } from "../../src/core/prepare";
import { diffusionOf, rateFit, redoxOf, type RatePoint } from "../../src/core/redox";
import type { Way } from "../../src/core/voltammetry";
import { normal, random } from "../../src/example";
import { voltammogram, type Cell } from "../../src/example-cv";
import { between, errors, found, percent, times, type Row } from "../check";

export const title = "Voltammograms";
export const about = "Worked out from Fick's law of diffusion and the equation of Butler and Volmer, and compared with what theory says about them.";

export function run(): Row[] {
  const [pick, noise] = [between(random(701)), normal(702)];
  const [half, apart, high, spread, ohmic]: number[][] = [[], [], [], [], []];
  let [all, seen, extra] = [0, 0, 0];
  times(24, () => {
    const cell: Cell = { half: pick(-0.3, 0.6), D: 10 ** pick(-5.6, -4.8), c: pick(0.5, 3) * 1e-6, area: 0.0707, rate: 0.1, turns: [] };
    const ends = [cell.half - 0.35, cell.half + 0.35, cell.half - 0.35];
    // Randles and Ševčík at 25 °C: 0.4463 F^(3/2) / (RT)^(1/2)
    const theory = (rate: number) => 0.4463 * Math.sqrt(96485.33212 ** 3 / (8.314462618 * 298.15)) * cell.area * Math.sqrt(cell.D * rate) * cell.c;
    const points = [0.05, 0.1, 0.2, 0.4].flatMap((rate): RatePoint[] => {
      const { e, i } = voltammogram({ ...cell, rate, turns: ends, capacitance: 1e-6 });
      const loud = 0.004 * theory(rate);
      const ways: Way[] = cyclesIn(e, i.map((v) => v + loud * noise()))!.sweeps;
      const { rows } = redoxOf(ways);
      all++;
      const row = rows.find((r) => r.couple);
      extra += rows.length - (row ? 1 : 0);
      if (!row?.couple) return [];
      seen++;
      half.push(1000 * (row.couple.half - cell.half));
      apart.push(1000 * row.couple.apart);
      high.push(percent(Math.abs(row.couple.ox.height), theory(rate)));
      return [{ name: String(rate), rate, i: row.couple.ox.height, e: row.couple.ox.e }];
    });
    const fit = rateFit(points);
    const D = fit && diffusionOf(fit, { density: false, ox: true, n: 1, area: cell.area, amount: cell.c * 1e6 });
    if (D) spread.push(percent(D, cell.D));

    // the same cell with a resistance that isn't compensated, which is then taken out again
    const R = pick(500, 2000);
    const { e, i } = voltammogram({ ...cell, turns: ends, resistance: R });
    const right = cyclesIn(e, i)!.sweeps.map((w) => {
      const t = { ...w, kind: "cv", xUnit: "V", yUnit: "A" } as unknown as Preparable;
      return { ...w, ...prepare(t, t, { resistance: R }) };
    });
    const c = redoxOf(right).rows.find((r) => r.couple)?.couple;
    if (c) ohmic.push(1000 * (c.half - cell.half));
  });
  const wide = apart.map((v) => v - 58);
  return [
    found("Redox couples", "24 molecules at four scan rates, noise 0.4%", all, seen, extra, 0.99, 1),
    errors("Half-wave potentials", "the same", half, "mV", 1, 4),
    errors("Distance of the peaks, against 58 mV", "the same, with fast electrons (57 to 59 mV depending on where the scan turns)", wide, "mV", 2, 5),
    errors("Peak currents, against Randles and \u0160ev\u010d\u00edk", "the same", high, "%", 0.8, 2),
    errors("Diffusion coefficients from the scan rates", "the 24 molecules", spread, "%", 2, 5),
    errors("Half-wave potentials once a resistance is taken out", "the same molecules behind 500 to 2000 \u03a9", ohmic, "mV", 1, 1.2),
  ];
}
