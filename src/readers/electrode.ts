/*
 * What a potentiostat writes: a column each for the time, the potential, the current and more. Which of them to plot
 * depends on what was done. Where the potential was swept it is the current against the potential, and where it was held
 * the current against the time.
 */

import { ampsIn, voltsIn } from "../core/currents";
import { rateIn } from "../core/sweeps";

type Role = "time" | "potential" | "current" | "count" | "extra";

/** What a column of such a table holds, or null for one that doesn't belong there. */
function roleOf(title: string): Role | null {
  const t = title.trim();
  if (/^(index|scan|cycle( number)?|segment|pt|points?|no\.?|#|ns|half cycle)$/i.test(t)) return "count";
  if (/^(corrected |elapsed )?time\b|^t\s*[([/]\s*(s|ms|min|h)\b|^t$/i.test(t)) return "time";
  if (/\bpotential\b|\bvoltage\b|^(e|ewe|vf|v|u)\s*[([/]|^<?ewe>?\b|^(e|ewe|vf)$/i.test(t)) return "potential";
  if (/\bcurrent\b|^<?(i|im|j)>?\s*[([/]|^(i|im)$/i.test(t)) return "current";
  if (/\bcharge\b|^\(?q\b|\bpower\b|^p\s*[([/]|\bresistance\b|\btemperature\b|^(temp|sig|ach|ierange|over|vu)\b|\bdq\b|\bderivative\b/i.test(t)) return "extra";
  return voltsIn(t) ? "potential" : ampsIn(t) ? "current" : null;
}

/** Titles such as "Time (s)" that were cut at their blanks are put together again, if that gives one for each column. */
export function mended(titles: string[], columns: number): string[] {
  const cells = titles.map((t) => t.trim()).filter(Boolean);
  if (cells.length <= columns) return titles;
  const out: string[] = [];
  let words: string[] = [];
  for (const c of cells) {
    if (/^[([].*[)\]]$/.test(c) && words.length) {
      out.push([...words, c].join(" "));
      words = [];
    } else words.push(c);
  }
  out.push(...words);
  return out.length === columns ? out : titles;
}

const finite = (v: ArrayLike<number>): number[] => Array.from(v).filter(Number.isFinite);
const widthOf = (v: number[]): number => v.reduce((a, b) => Math.max(a, b), -Infinity) - v.reduce((a, b) => Math.min(a, b), Infinity);

/** Did this change all the time, and not only in a step or two or by its noise? `least` is what counts as a change. */
export function isSwept(values: ArrayLike<number>, least: number): boolean {
  const v = finite(values);
  if (v.length < 5) return false;
  const by = Math.max(1, Math.floor(v.length / 100));
  const means: number[] = [];
  for (let i = 0; i + by <= v.length; i += by) means.push(v.slice(i, i + by).reduce((a, b) => a + b, 0) / by);
  if (widthOf(means) < least) return false;
  const moves = means.slice(1).map((m, i) => Math.abs(m - means[i])).sort((a, b) => a - b);
  return moves[moves.length >> 1] > 0.3 * (moves.reduce((a, b) => a + b, 0) / moves.length);
}

/** Did this change by the same amount in each second nearly all of the time, as a potential does while it is swept? */
export function isEven(times: ArrayLike<number>, values: ArrayLike<number>): boolean {
  const at = Array.from(times, (t, i) => [t, values[i]]).filter(([t, v]) => Number.isFinite(t) && Number.isFinite(v));
  if (at.length < 10) return false;
  const by = Math.max(1, Math.floor(at.length / 200));
  const slopes: number[] = [];
  for (let i = 0; i + by < at.length; i += by) if (at[i + by][0] > at[i][0]) slopes.push(Math.abs((at[i + by][1] - at[i][1]) / (at[i + by][0] - at[i][0])));
  const middle = [...slopes].sort((a, b) => a - b)[slopes.length >> 1];
  return middle > 0 && slopes.filter((s) => Math.abs(s - middle) < 0.25 * middle).length > 0.75 * slopes.length;
}

/** Was this within a share of its middle value, or within `least` of it, nearly all of the time? */
export function isHeld(values: ArrayLike<number>, share: number, least = 0): boolean {
  const v = finite(values).sort((a, b) => a - b);
  const middle = v[v.length >> 1];
  const wide = Math.max(share * Math.abs(middle), least);
  return v.length > 1 && v.filter((q) => Math.abs(q - middle) <= wide).length > 0.8 * v.length;
}

/**
 * Which columns to plot against which, by their places, or null where this isn't such a table. A table that begins with
 * its potential and has nothing but currents beside it needs no help.
 */
export function electrodePairs(titles: string[], columns: ArrayLike<number>[]): { x: number; y: number; rate?: number }[] | null {
  const roles = titles.map(roleOf);
  const of = (r: Role) => roles.flatMap((q, i) => (q === r && finite(columns[i] ?? []).length > 2 ? [i] : []));
  if (roles.some((r, i) => r === null && finite(columns[i] ?? []).length > 2)) return null;
  const [times, potentials, flowing] = [of("time"), of("potential"), of("current")];
  // a current that was asked for says less than the one that was measured
  const measured = flowing.filter((i) => !/\bapplied\b/i.test(titles[i]));
  const currents = measured.length ? measured : flowing;
  if (!potentials.length || !currents.length || roles.length === potentials.length + currents.length) return null;
  // several measurements beside one another have the same titles again
  if (new Set(titles.map((t) => t.trim().toLowerCase())).size < titles.length) return null;
  // what was asked for is smoother than what was measured
  const x = potentials.find((i) => /\bapplied\b/i.test(titles[i]) && isSwept(columns[i], 0.01)) ?? potentials.find((i) => !/\bapplied\b/i.test(titles[i])) ?? potentials[0];
  const scale = /\(\s*mv\b|\[\s*mv\b|\/\s*mv\b/i.test(titles[x]) ? 1000 : 1;
  const time = times[0];
  if (isSwept(columns[x], 0.01 * scale) || time === undefined) {
    // a current that was held while the potential went its own way
    const [i] = currents;
    const held = finite(columns[i]);
    const mean = held.reduce((a, b) => a + b, 0) / held.length;
    if (time !== undefined && mean !== 0 && widthOf(held) < 0.02 * Math.abs(mean)) return [{ x: time, y: x }];
    const second = time === undefined ? 0 : /[([/]\s*ms\b/i.test(titles[time]) ? 1000 : /[([/]\s*min/i.test(titles[time]) ? 1 / 60 : 1;
    const rate = second ? (rateIn(columns[time!], columns[x]) ?? 0) * (second / scale) : 0;
    return currents.map((y) => ({ x, y, ...(rate > 0 && { rate }) }));
  }
  return currents.map((y) => ({ x: time, y }));
}
