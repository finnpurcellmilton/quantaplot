import { darkBelow, type Points } from "./process";
import type { XUnit } from "./types";
import { convertX } from "./units";

/* What is said and done about readings of absorption spectra where no light came through. */

type Readings = Parameters<typeof darkBelow>[0];

/** Below which wavelength that is, "284 nm" or "284 to 290 nm" for several spectra, or nothing where all of their readings are fine. */
export function darkness(list: readonly Readings[]): string {
  const from = list.map((t) => darkBelow(t)).filter((v) => v !== undefined).map(Math.round);
  return from.length ? `${[...new Set([Math.min(...from), Math.max(...from)])].join(" to ")} nm` : "";
}

const known = new WeakMap<Float64Array, { unit: XUnit; part: Points }>();

/** The same trace without those readings. It gets the same arrays each time, which shows whoever keeps answers that nothing has changed. */
export function lit<T extends Readings>(s: T): T {
  const from = darkBelow(s);
  if (from === undefined) return s;
  const had = known.get(s.y);
  if (had?.unit === s.xUnit) return { ...s, ...had.part };
  const keep = (_: number, i: number) => convertX(s.x[i], s.xUnit, "nm") > from - 1e-6;
  const part = { x: s.x.filter(keep), y: s.y.filter(keep) };
  known.set(s.y, { unit: s.xUnit, part });
  return { ...s, ...part };
}
