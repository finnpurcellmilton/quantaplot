import { slot } from "../core/palette";
import type { Spectrum } from "../core/types";
import { isWide } from "../core/units";

/* A small picture of some traces, each scaled to its own height, for the windows that ask what to take from a file. */

export interface Sketched {
  s: Spectrum;
  /** The others are, when one of them is pointed at. */
  dim?: boolean;
  bold?: boolean;
}

/** The lines of a picture that is 600 by 140 units large, or bars. It is made of numbers only. */
export function sketch(all: Sketched[], bars = false): string {
  const traces = all.filter(({ s }) => s.x.length > 1);
  // sizes and delays run over several powers of ten
  const wide = traces.length > 0 && traces.every(({ s }) => isWide(s.xUnit));
  const along = wide ? Math.log : (v: number) => v;
  const first = (x: ArrayLike<number>) => along(wide ? (Array.from(x).find((v) => v > 0) ?? 1) : x[0]);
  const [lo, hi] = [Math.min(...traces.map(({ s }) => first(s.x))), Math.max(...traces.map(({ s }) => along(s.x[s.x.length - 1])))];
  const lines = traces.map(({ s, dim, bold }, i) => {
    let [low, high] = [Infinity, -Infinity];
    for (const v of s.y) if (Number.isFinite(v)) [low, high] = [Math.min(low, v), Math.max(high, v)];
    if (bars) {
      const [floor, top] = [Math.min(0, low), Math.max(0, high)];
      const at = (v: number) => 136 - (132 * (v - floor)) / (top - floor || 1);
      const each = 600 / s.x.length;
      return Array.from(s.y, (v, k) => (Number.isFinite(v) ? `<rect x="${(each * (k + 0.15 + (0.7 * i) / traces.length)).toFixed(1)}" y="${Math.min(at(v), at(0)).toFixed(1)}" width="${((each * 0.65) / traces.length).toFixed(1)}" height="${Math.abs(at(v) - at(0)).toFixed(1)}" fill="${slot(i).color}" opacity="${dim ? 0.25 : 1}"/>` : "")).join("");
    }
    // of many readings, the lowest and the highest in each piece are drawn, so that no narrow line is lost
    const step = Math.max(1, Math.floor(s.x.length / 500));
    const points: string[] = [];
    const add = (k: number) => {
      const x = (600 * (along(s.x[k]) - lo)) / (hi - lo || 1);
      points.push(`${(s.xUnit === "ppm" ? 600 - x : x).toFixed(1)},${(136 - (132 * (s.y[k] - low)) / (high - low || 1)).toFixed(1)}`);
    };
    for (let k = 0; k < s.x.length; k += step) {
      let [a, b] = [-1, -1];
      for (let j = k; j < Math.min(k + step, s.x.length); j++) {
        if (!Number.isFinite(s.y[j]) || (wide && !(s.x[j] > 0))) continue;
        if (a < 0 || s.y[j] < s.y[a]) a = j;
        if (b < 0 || s.y[j] > s.y[b]) b = j;
      }
      if (a >= 0) for (const j of a === b ? [a] : [Math.min(a, b), Math.max(a, b)]) add(j);
    }
    return `<polyline points="${points.join(" ")}" fill="none" stroke="${slot(i).color}" stroke-width="${bold ? 2.5 : 1.5}" opacity="${dim ? 0.25 : 1}" vector-effect="non-scaling-stroke"/>`;
  });
  return `<svg viewBox="0 0 600 140" preserveAspectRatio="none" aria-hidden="true">${lines.join("")}</svg>`;
}
