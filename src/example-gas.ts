import { asLiquid, GASES, KELVIN, THICKNESS, type Sorption } from "./core/adsorption";
import type { Spectrum } from "./core/types";
import { normal } from "./example";

/*
 * Nitrogen at 77 K on three solids: a silica with open pores of 8 nm, a carbon with pores narrower than 2 nm, and grains without
 * pores. The carbon also takes up carbon dioxide, at 0 and at 25 \u00b0C.
 */

const LIQUID = asLiquid(GASES.N2)!;
const layer = THICKNESS.harkins.at;

export interface Solid {
  /** In m\u00b2/g, outside of any pores. */
  outside: number;
  /** cm\u00b3/g in pores narrower than 2 nm, and how strongly they hold the gas, in kJ/mol. */
  micro?: { volume: number; energy: number };
  /** cm\u00b3/g in open cylinders with this diameter in nm, and how far their sizes spread, as a share of it. */
  meso?: { volume: number; width: number; spread: number };
  /** How much higher the pressure has to be to fill a pore than to empty it, as a factor on the radius that Kelvin gives. */
  late?: number;
}

/** A bell curve in steps: how many standard deviations from the middle, and the share there. */
const SPREAD = Array.from({ length: 41 }, (_, i) => (i - 20) * 0.15).map((z, _, all) => [z, Math.exp((-z * z) / 2) / all.reduce((sum, q) => sum + Math.exp((-q * q) / 2), 0)]);

/** What a solid takes up in cm\u00b3(STP)/g at this relative pressure. */
export function takesUp(s: Solid, x: number, down = false): number {
  const t = layer(x);
  let liquid = (s.outside * t) / 1000;
  if (s.micro) liquid += s.micro.volume * Math.exp(-(((0.6426 * -Math.log(x)) / s.micro.energy) ** 2));
  if (s.meso) {
    const { volume, width, spread } = s.meso;
    // the liquid in a pore is gone where Kelvin says so, and comes back a little later
    const open = (-KELVIN / Math.log(x)) / (down ? 1 : (s.late ?? 1));
    for (const [off, share] of SPREAD) {
      const radius = (width / 2) * (1 + off * spread);
      liquid += volume * share * (radius - t <= open ? 1 : 1 - ((radius - t) / radius) ** 2);
    }
  }
  return liquid / LIQUID;
}

const upTo = (from: number, to: number, n: number): number[] => Array.from({ length: n }, (_, i) => from + ((to - from) * i) / (n - 1));
/** Relative pressures of a usual measurement: first those for the surface area, then the rest up to saturation and back. */
const UP = [...upTo(0.01, 0.3, 14), ...upTo(0.34, 0.96, 24), 0.975, 0.985, 0.992];
const DOWN = [0.982, 0.97, ...upTo(0.955, 0.3, 26), 0.25, 0.2, 0.15, 0.1];
/** Narrow pores fill long before that. */
const LOW = Array.from({ length: 16 }, (_, i) => 1e-6 * 10 ** (i / 4));

export function isothermOf(s: Solid, { low = false, seed, noise = 0.0008 }: { low?: boolean; seed: number; noise?: number }): Pick<Spectrum, "x" | "y" | "sweeps"> {
  const random = normal(seed);
  const at = (x: number, down: boolean) => ({ x, y: takesUp(s, x, down) * (1 + noise * random()) });
  const up = [...(low ? LOW : []), ...UP].map((x) => at(x, false));
  const down = [up[up.length - 1], ...DOWN.map((x) => at(x, true))].reverse();
  const both = [...up, ...down.slice(0, -1)].sort((a, b) => a.x - b.x);
  const of = (list: { x: number; y: number }[]) => ({ x: Float64Array.from(list, (q) => q.x), y: Float64Array.from(list, (q) => q.y) });
  return { ...of(both), sweeps: [{ ...of(up), down: false }, { ...of(down), down: true }] };
}

export const SILICA: Solid = { outside: 40, meso: { volume: 0.95, width: 8, spread: 0.07 }, late: 1.25 };
export const CARBON: Solid = { outside: 60, micro: { volume: 0.42, energy: 11 } };
export const GRAINS: Solid = { outside: 48 };

export function exampleGas(): Spectrum[] {
  const recorded = { simulated: true };
  const nitrogen: Sorption = { gas: "N2", temperature: 77.3, p0: 101.3 };
  const solids: [string, Solid, number, boolean][] = [["Mesoporous silica", SILICA, 0.0812, false], ["Microporous carbon", CARBON, 0.0634, true], ["Silica without pores", GRAINS, 0.2406, false]];
  const cold = solids.map(([name, solid, mass, low], i): Spectrum => ({ name, source: "Example", kind: "iso", ...isothermOf(solid, { low, seed: 60 + i }), xUnit: "p/p0", yUnit: "cm3/g", gas: { ...nitrogen, mass }, recorded, warnings: [] }));
  const random = normal(71);
  // after Sips: the most that fits, the pressure in kPa at which half of it is in, and how much the places differ
  const warm = ([[273.15, 165, 95, 0.78], [298.15, 142, 240, 0.84]] as const).map(([temperature, most, half, even]): Spectrum => {
    const x = Float64Array.from([0.5, 1, 2, 3.5, 5, 7.5, ...upTo(10, 100, 19)]);
    return { name: `Carbon at ${Math.round(temperature)} K`, source: "Example", kind: "iso", x, y: x.map((p) => ((most * (p / half) ** even) / (1 + (p / half) ** even)) * (1 + 0.002 * random())), xUnit: "kPa", yUnit: "cm3/g", gas: { gas: "CO2", temperature, mass: 0.0634 }, recorded, warnings: [] };
  });
  return [...cold, ...warm];
}
