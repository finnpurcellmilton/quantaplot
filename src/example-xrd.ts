import { weightOf } from "./core/formula";
import { KNOWN, type Crystal } from "./core/lattice";
import { envelopeOf, gridOf, ofSphere, pattern, powderLines, RADIATION, volume } from "./core/powder";
import type { Spectrum } from "./core/types";
import { random } from "./example";

/* Made-up diffraction patterns of quantum dots, so that the tools can be tried without a file. */

interface Part {
  crystal: string;
  /** Share by weight, diameter in nm, and the cell over that of the database. */
  share: number;
  size: number;
  scale: number;
}

function counted(name: string, parts: Part[], most: number, seed: number): Spectrum {
  const next = random(seed);
  const normal = () => Math.sqrt(-2 * Math.log(next())) * Math.cos(2 * Math.PI * next());
  const x = Float64Array.from({ length: 3501 }, (_, i) => Number((10 + 0.02 * i).toFixed(2)));
  const radiation = { ...RADIATION.Cu };
  const grid = gridOf(x, radiation);
  const y = new Float64Array(x.length);
  for (const { crystal, share, size, scale } of parts) {
    const c: Crystal = KNOWN.find((k) => k.name === crystal)!;
    const cell = [...c.cell.slice(0, 3).map((v) => 10 * v * scale), ...c.cell.slice(3)];
    const mass = c.atoms!.reduce((sum, a) => sum + a.share * weightOf(a.element), 0);
    const envelope = envelopeOf(c, "Cu");
    const lines = powderLines(c, 0.95, "Cu").map((l) => ({ ...l, s: l.s / scale, power: l.power / envelope(l.s) }));
    pattern(lines, grid, ofSphere(10 * size), 0.1, 0.9, grid.s[0].at.map(envelope)).forEach((v, i) => (y[i] += (share * v) / (mass * volume(cell))));
  }
  const top = y.reduce((m, v) => Math.max(m, v), 0);
  return {
    name,
    source: "Example",
    kind: "xrd",
    x,
    // air scatters at low angles, and ligands without order make a hump around 20°
    y: y.map((v, i) => {
      const mean = (most * v) / top + 0.16 * most + 0.3 * most * Math.exp(-(x[i] - 10) / 9) + 0.14 * most * Math.exp(-(((x[i] - 19.5) / 4.5) ** 2));
      return Math.max(0, Math.round(mean + Math.sqrt(mean) * normal()));
    }),
    xUnit: "2theta",
    yUnit: "counts",
    radiation,
    recorded: { simulated: true, interval: "0.02\u00b0" },
    warnings: [],
  };
}

export const exampleXrd = (): Spectrum[] => [
  counted("CdSe dots, 3.5 nm (simulated)", [{ crystal: "CdSe, zinc blende", share: 1, size: 3.5, scale: 0.998 }], 1100, 351),
  counted("CdSe after heating (simulated)", [{ crystal: "CdSe, wurtzite", share: 0.7, size: 9, scale: 1 }, { crystal: "CdSe, zinc blende", share: 0.3, size: 7, scale: 1 }], 2400, 902),
];
