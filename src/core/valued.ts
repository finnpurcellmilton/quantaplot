import { withError } from "./lifetime";
import { figure } from "./working";

/* Values with their errors and ranges, as text. */

/** A value with its standard error, as (1.23 ± 0.04) × 10^5 when large or small. */
export function pm(v: number, error: number): string {
  if (!(error > 1e-6 * Math.abs(v)) || !Number.isFinite(error)) return figure(v, 4);
  const size = Math.max(Math.abs(v), error);
  if (error >= 100 && size < 1e5) {
    // 84200 ± 500: figures that the error swallows are left out
    const last = 10 ** (Math.floor(Math.log10(error)) - (error / 10 ** Math.floor(Math.log10(error)) < 2 ? 1 : 0));
    return `${Math.round(v / last) * last} \u00b1 ${Math.round(error / last) * last}`.replace("-", "\u2212");
  }
  if (size < 1e5 && size >= 1e-3) return withError(v, error);
  const power = Math.floor(Math.log10(size));
  return `(${withError(v / 10 ** power, error / 10 ** power)}) \u00d7 10^{${String(power).replace("-", "\u2212")}}`;
}

/** A constant that can't be below zero. Once its error is as large as itself, "4 ± 9" would say nothing. */
export const about = (v: number, error: number): string => (error < Math.abs(v) ? pm(v, error) : `about ${figure(v, 2)}`);

/** The range that holds the truth 95 times in 100. */
export function between([lo, hi]: [number, number], unit = ""): string {
  const u = unit && ` ${unit}`;
  if (!Number.isFinite(hi) && !(lo > 0)) return "the points don't set it";
  if (!Number.isFinite(hi)) return `95%: above ${figure(lo, 3)}${u}`;
  if (lo === 0 || lo === -Infinity) return `95%: below ${figure(hi, 3)}${u}`;
  // a narrow range needs more figures, or both ends read the same
  const digits = hi > lo ? Math.min(10, Math.max(3, Math.ceil(Math.log10(Math.max(Math.abs(lo), Math.abs(hi)) / (hi - lo))) + 1)) : 3;
  return `95%: ${figure(lo, digits)} to ${figure(hi, digits)}${u}`;
}

export const RANGE = "The range in which the truth lies 95 times in 100 is where the misfit has risen by a set amount (Student's t). It needn't be even on both sides.";
