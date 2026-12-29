import { darkIn, partsOut, type Dark, type Points } from "./process";
import type { XUnit } from "./types";
import { convertX } from "./units";

/* What is said and done about readings of absorption spectra where no light came through. */

type Readings = Parameters<typeof darkIn>[0];

/** Where that is, "below 284 nm", or nothing where all of their readings are fine. For several spectra it is "below 284 to 290 nm", and patches that overlap are one. */
export function darkness(list: readonly Readings[]): string {
  const all = list.map(darkIn);
  const from = all.flatMap((d) => d.from ?? []).map(Math.round);
  const holes: [number, number][] = [];
  for (const [a, b] of all.flatMap((d) => d.holes).sort((p, q) => p[0] - q[0])) {
    const last = holes.at(-1);
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else holes.push([a, b]);
  }
  return partsOut({ holes: holes.reverse(), ...(from.length && { from: [...new Set([Math.min(...from), Math.max(...from)])] }) });
}

/** The parts with light, in nm, from short wavelengths to long ones. The first and the last reading of a hole have none. */
export function litParts({ from = 0, holes }: Dark): [number, number][] {
  const ends = [from, ...[...holes].sort((p, q) => p[0] - q[0]).flatMap(([a, b]) => [a * (1 - 1e-9), b * (1 + 1e-9)]), Infinity];
  return Array.from({ length: ends.length / 2 }, (_, i) => [ends[2 * i], ends[2 * i + 1]]);
}

const known = new WeakMap<Float64Array, { unit: XUnit; part: Points }>();

/**
 * The same trace without those readings. Those of a hole are blank, so that nothing draws a line across it. It gets the same arrays each
 * time, which shows whoever keeps answers that nothing has changed.
 */
export function lit<T extends Readings>(s: T): T {
  const dark = darkIn(s);
  if (dark.from === undefined && !dark.holes.length) return s;
  const had = known.get(s.y);
  if (had?.unit === s.xUnit) return { ...s, ...had.part };
  const nm = s.x.map((v) => convertX(v, s.xUnit, "nm"));
  const keep = (_: number, i: number) => nm[i] > (dark.from ?? 0) - 1e-6;
  const part = { x: s.x.filter(keep), y: s.y.map((v, i) => (dark.holes.some(([a, b]) => nm[i] > a - 1e-6 && nm[i] < b + 1e-6) ? NaN : v)).filter(keep) };
  known.set(s.y, { unit: s.xUnit, part });
  return { ...s, ...part };
}
