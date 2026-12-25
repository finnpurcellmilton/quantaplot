/* What every check gives back, and how errors are summed up. */

export interface Row {
  /** What was measured, and on what. */
  what: string;
  cases: string;
  result: string;
  /** What the result has to stay within, or the check fails. */
  limit: string;
  ok: boolean;
}

/** The value that this share of the errors stays below, whatever their sign. */
export function below(errors: number[], share: number): number {
  const v = errors.map(Math.abs).sort((a, b) => a - b);
  return v.length ? v[Math.min(v.length - 1, Math.ceil(share * v.length) - 1)] : NaN;
}

/** Two figures, without a power of ten. What is smaller than a millionth comes from rounding in the computer. */
const short = (v: number): string => String(Number(Math.max(v, 1e-6).toPrecision(2)).toFixed(6)).replace(/\.?0+$/, "");

/** Half and nineteen in twenty of the errors, which have to stay below these limits. */
export function errors(what: string, cases: string, list: number[], unit: string, half: number, most: number): Row {
  const [a, b] = [below(list, 0.5), below(list, 0.95)];
  const u = unit === "%" || unit === "\u00b0" ? unit : unit && ` ${unit}`;
  return { what, cases, result: `Half within ${short(a)}${u}, 95% within ${short(b)}${u}`, limit: `${short(half)}${u} and ${short(most)}${u}`, ok: a <= half && b <= most };
}

/** How many there should be, how many were found, and how many that aren't there. */
export function found(what: string, cases: string, all: number, seen: number, extra: number, least: number, most: number): Row {
  return { what, cases, result: `${seen} of ${all} found, and ${extra || "none"} that ${extra === 1 ? "wasn't" : "weren't"} there`, limit: `at least ${Math.ceil(least * all)}, and at most ${most} wrong`, ok: seen >= least * all && extra <= most };
}

const whole = (v: number): string => (100 * v).toFixed(0);

/** How often the truth lies inside an error bar or a range that promises to hold it this often. */
export function covered(what: string, cases: string, inside: boolean[], promised: number, from: number, to: number): Row {
  const share = inside.filter(Boolean).length / inside.length;
  return { what, cases, result: `The truth is inside in ${(100 * share).toFixed(1)}%`, limit: `${whole(promised)}% promised, ${whole(from)} to ${whole(to)}% allowed`, ok: share >= from && share <= to };
}

/** A repeatable random number between two others. */
export function between(next: () => number): (from: number, to: number) => number {
  return (from, to) => from + (to - from) * next();
}

/** The same thing done so many times. */
export const times = <T>(n: number, f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i));
export const percent = (is: number, should: number): number => 100 * (is / should - 1);
export const steps = (from: number, to: number, n: number): Float64Array => Float64Array.from({ length: n }, (_, i) => from + ((to - from) * i) / (n - 1));

/** A band of height 1 with this full width at half of it. Written here again, so that the checks don't share it with the program. */
export const gauss = (x: number, at: number, width: number): number => Math.exp(-4 * Math.LN2 * ((x - at) / width) ** 2);
export const lorentz = (x: number, at: number, width: number): number => 1 / (1 + ((2 * (x - at)) / width) ** 2);
