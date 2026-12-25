/** Round tick values covering a range, and the decimals needed to print them. `counted` things have no halves. */
export function ticks(lo: number, hi: number, target: number, counted = false): { major: number[]; minor: number[]; decimals: number; step: number } {
  const span = hi - lo;
  if (!(span > 0)) return { major: [lo], minor: [], decimals: 0, step: 1 };
  const raw = Math.max(span / Math.max(1, target), counted ? 1 : 0);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const m = [1, 2, 2.5, 5, 10].find((k) => k * mag >= raw * 0.999 && !(counted && (k * mag) % 1)) ?? 10;
  const step = m * mag;
  const decimals = Math.max(0, -Math.floor(Math.log10(step) + 1e-9) + (m === 2.5 ? 1 : 0));
  const sub = counted && step < 10 ? step : m === 2 ? 4 : 5;
  const major: number[] = [];
  const minor: number[] = [];
  const small = step / sub;
  const eps = span * 1e-9;
  for (let k = Math.ceil((lo - eps) / small); k * small <= hi + eps; k++) {
    (k % sub === 0 ? major : minor).push(Number((k * small).toPrecision(12)));
  }
  return { major, minor, decimals, step };
}

/** With `few`, an axis that holds fewer than two powers of ten has numbers at 2 and 5 as well, or at all of them. */
export function logTicks(lo: number, hi: number, few = false): { major: number[]; minor: number[] } {
  const major: number[] = [];
  const minor: number[] = [];
  for (let d = Math.floor(Math.log10(lo)); d <= Math.ceil(Math.log10(hi)); d++) {
    for (let k = 1; k < 10; k++) {
      const v = k * 10 ** d;
      if (v >= lo * 0.9999 && v <= hi * 1.0001) (k === 1 ? major : minor).push(v);
    }
  }
  if (few && major.length < 2) {
    const all = [...major, ...minor].sort((a, b) => a - b);
    const digit = (v: number) => Math.round(v / 10 ** Math.floor(Math.log10(v) + 1e-9));
    const some = all.filter((v) => [1, 2, 5].includes(digit(v)));
    // within a small part of a power of ten the steps are nearly even
    if (all.length < 2) {
      const even = ticks(lo, hi, 4);
      return { major: even.major.filter((v) => v > 0), minor: even.minor.filter((v) => v > 0) };
    }
    const chosen = some.length > 1 ? some : all;
    return { major: chosen, minor: all.filter((v) => !chosen.includes(v)) };
  }
  return { major, minor };
}

/**
 * One number alone doesn't say what the scale is, so a small plot gets smaller steps until there are two, as long as they
 * fit: `fits` is told which there would be. Where three or more would touch, every other one is left out.
 */
export function atLeastTwo(lo: number, hi: number, n: number, fits: (t: ReturnType<typeof ticks>) => boolean, whole = false): ReturnType<typeof ticks> {
  const first = ticks(lo, hi, n, whole);
  for (let k = 1; k <= 4 && first.major.length < 2; k++) {
    const more = ticks(lo, hi, n + k, whole);
    if (more.major.length > 1) return fits(more) ? more : first;
  }
  let t = first;
  while (t.major.length > 2 && !fits(t)) {
    // multiples of the doubled step if there are two of them, or else the first, the third and so on
    const even = t.major.filter((v) => Math.round(v / t.step) % 2 === 0);
    const major = even.length > 1 ? even : t.major.filter((_, i) => i % 2 === 0);
    t = { ...t, major, minor: [...t.minor, ...t.major.filter((v) => !major.includes(v))].sort((a, b) => a - b), step: 2 * t.step };
  }
  return t;
}

/** Marks closer together than this, in points, look like a bar. */
export const CLOSE = 1.8;

/** Parts that the space between two numbers is divided into, by the first digits of the step. */
const PARTS: Record<string, number> = { "1": 5, "1.5": 3, "2": 4, "2.5": 5, "3": 3, "4": 4, "5": 5, "6": 3 };

/** The same with a step that the user chose, or null where that gives no or far too many numbers. */
export function stepped(lo: number, hi: number, step: number): ReturnType<typeof ticks> | null {
  const eps = (hi - lo) * 1e-9;
  if (!(step > 0) || !((hi - lo) / step <= 100) || Math.ceil((lo - eps) / step) * step > hi + eps) return null;
  const mantissa = step / 10 ** Math.floor(Math.log10(step) + 1e-9);
  const sub = PARTS[String(Number(mantissa.toPrecision(3)))] ?? 2;
  let decimals = 0;
  while (decimals < 8 && Math.abs(Number(step.toFixed(decimals)) - step) > step * 1e-6) decimals++;
  const major: number[] = [];
  const minor: number[] = [];
  const small = step / sub;
  for (let k = Math.ceil((lo - eps) / small); k * small <= hi + eps; k++) (k % sub === 0 ? major : minor).push(Number((k * small).toPrecision(12)));
  return { major, minor, decimals, step };
}

/**
 * Round numbers on a scale that isn't even, such as energies over an axis of wavelengths. Those of the largest steps
 * come first, and those of smaller steps go between them as long as there is space. `place` says where a number stands, and
 * `needs` how much space it takes.
 */
export function uneven(lo: number, hi: number, place: (v: number) => number, needs: (text: string) => number): { major: { v: number; at: number; text: string }[]; minor: number[] } {
  const top = Math.floor(Math.log10(hi - lo));
  /** All numbers get as many decimals as the one with the most, and need the space for them. */
  const pick = (decimals: number) => {
    const out: { v: number; at: number; half: number }[] = [];
    const [a, b] = [place(lo), place(hi)].sort((p, q) => p - q);
    /** The longest stretch without a number, as a share of the axis. */
    const bare = () => {
      const all = [a, ...out.map((t) => t.at).sort((p, q) => p - q), b];
      return Math.max(...all.slice(1).map((p, i) => p - all[i])) / (b - a);
    };
    // smaller steps need more decimals, so they are only for an axis that would be empty without them
    for (let e = top; e >= top - 2 && (e > top - 1 || out.length < 4 || bare() > 0.3); e--) {
      for (const m of [5, 2, 1]) {
        const step = m * 10 ** e;
        for (let k = Math.ceil(lo / step - 1e-9); k * step <= hi * (1 + 1e-9); k++) {
          const v = Number((k * step).toPrecision(9));
          const at = place(v);
          const half = needs(v.toFixed(Math.max(decimals, places(v)))) / 2;
          if (Number.isFinite(at) && out.every((t) => Math.abs(t.at - at) >= t.half + half)) out.push({ v, at, half });
        }
      }
    }
    return out;
  };
  const places = (v: number) => String(v).split(".")[1]?.length ?? 0;
  const most = (all: { v: number }[]) => Math.max(0, ...all.map((t) => places(t.v)));
  let out = pick(0);
  for (let d = 0; most(out) > d; ) out = pick((d = most(out)));
  const decimals = most(out);
  const major = out.sort((a, b) => a.v - b.v).map(({ v, at }) => ({ v, at, text: v.toFixed(decimals) }));
  // the finest step that all of them are multiples of, and whose marks don't run together
  for (let e = top - 3; e <= top; e++) {
    for (const m of [1, 2, 5]) {
      const step = m * 10 ** e;
      if ((hi - lo) / step > 400 || !major.every(({ v }) => Math.abs(v / step - Math.round(v / step)) < 1e-6)) continue;
      const minor: number[] = [];
      for (let k = Math.ceil(lo / step - 1e-9); k * step <= hi * (1 + 1e-9); k++) minor.push(place(Number((k * step).toPrecision(9))));
      if (minor.every((p, i) => i === 0 || !(Math.abs(p - minor[i - 1]) < CLOSE))) return { major, minor: minor.filter((p) => Number.isFinite(p) && !major.some((t) => t.at === p)) };
    }
  }
  return { major, minor: [] };
}
