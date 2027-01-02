import { weightOf } from "./core/formula";
import { KNOWN, type Crystal } from "./core/lattice";
import { envelopeOf, gridOf, ofSphere, pattern, powderLines, RADIATION, volume } from "./core/powder";
import type { Spectrum } from "./core/types";
import { random } from "./example";

/* Made-up diffraction patterns, so that the tools can be tried without a file. */

interface Part {
  crystal: string;
  /** Share by weight, diameter in nm, and the cell over that of the database. */
  share: number;
  size: number;
  scale: number;
}

/** What a diffractometer would count, with `most` at the highest point, for spheres of these crystals. */
export function counted(name: string, parts: Part[], most: number, seed: number): Spectrum {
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
    // air scatters at low angles, and the glass of the holder makes a hump around 20°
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

/** Titania as it was made, which is all anatase, and out of the furnace, where most of it has become rutile. */
export const exampleXrd = (): Spectrum[] => [
  counted("Titania, 6 nm (simulated)", [{ crystal: "TiO_{2}, anatase", share: 1, size: 6, scale: 1.001 }], 1100, 351),
  counted("Titania after heating (simulated)", [{ crystal: "TiO_{2}, rutile", share: 0.7, size: 16, scale: 1 }, { crystal: "TiO_{2}, anatase", share: 0.3, size: 11, scale: 1 }], 2400, 902),
];
