import { betIn, betRange, bjh, GASES, STP, THICKNESS, tPlot } from "../../src/core/adsorption";
import { normal, random } from "../../src/example";
import { isothermOf } from "../../src/example-gas";
import { between, errors, percent, steps, times, type Row } from "../check";

export const title = "Gas adsorption";
export const about = "Isotherms of nitrogen at 77 K: from the BET equation itself, and from solids whose pores are cylinders that empty where Kelvin's equation says so.";

const MOLECULE = 0.162;
/** m² that one cm³(STP) of nitrogen covers. */
const AREA = (6.02214076e23 * MOLECULE * 1e-18) / 22414;

export function run(): Row[] {
  const [pick, noise] = [between(random(1301)), normal(1302)];
  const [exact, chosen, c]: number[][] = [[], [], []];
  times(100, () => {
    const [area, C] = [10 ** pick(0.7, 3), pick(50, 200)];
    const x = steps(0.01, 0.5, 40);
    const y = (loud: number) => x.map((v) => ((((area / AREA) * C * v) / ((1 - v) * (1 + (C - 1) * v))) * (1 + loud * noise())));
    const f = betIn({ x, y: y(0) }, [0.05, 0.3], MOLECULE)!;
    exact.push(percent(f.area, area));
    c.push(percent(f.c, C));
    const p = { x, y: y(0.002) };
    chosen.push(percent(betIn(p, betRange(p, MOLECULE)!, MOLECULE)!.area, area));
  });

  const [micro, outside, wide, volume]: number[][] = [[], [], [], []];
  times(60, (k) => {
    // narrow pores that are full from the start, and a surface outside of them
    const [v, s] = [pick(0.1, 0.45), pick(20, 100)];
    const x = steps(0.05, 0.7, 40);
    const n2 = GASES.N2;
    const f = tPlot({ x, y: x.map((q) => (((v + (s * THICKNESS.harkins.at(q)) / 1000) * n2.density! * STP) / n2.mass) * (1 + 0.001 * noise())) }, "harkins")!;
    micro.push(percent(f.micro, v));
    outside.push(percent(f.external, s));
    const w = pick(4, 25);
    const p = pick(0.4, 1.2);
    const pores = bjh(isothermOf({ outside: 0, meso: { volume: p, width: w, spread: 0.07 } }, { seed: 1400 + k }).sweeps![1], "harkins")!;
    wide.push(percent(pores.mode, w));
    volume.push(percent(pores.volume, p));
  });
  return [
    errors("Surface area (BET), in the usual range", "100 exact isotherms of 5 to 1000 m\u00b2/g", exact, "%", 0.00001, 0.00001),
    errors("The constant C", "the same", c, "%", 0.00001, 0.00001),
    errors("Surface area, in the range that Quantaplot chooses", "the same, with noise of 0.2%", chosen, "%", 0.2, 0.6),
    errors("Volume of micropores (t-plot)", "60 solids, noise 0.1%", micro, "%", 0.8, 2),
    errors("The surface outside of them", "the same", outside, "%", 5, 20),
    errors("Width of pores (BJH)", "60 solids with pores of 4 to 25 nm", wide, "%", 8, 15),
    errors("Their volume", "the same", volume, "%", 1.5, 3),
  ];
}
