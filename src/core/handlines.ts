import type { Particle } from "./particles";

/* Outlines of particles held against lines that somebody drew across the same ones. */

type Stretch = { a: [number, number]; b: [number, number] };

export interface ByHand {
  /** Particles that have both. */
  n: number;
  /** By how much the outlines are larger than the lines, as a share. */
  larger: number;
  /** The standard error of that. */
  se: number;
  /** How far a single outline is from its line, beyond that: a standard deviation, as a share. */
  scatter: number;
}

/** With fewer particles than this, chance decides too much. */
export const ENOUGH_BY_HAND = 8;

/** Where a straight line enters an outline and where it leaves it, with 0 at `a` and 1 at `b`. */
function across(outline: number[], { a, b }: Stretch): [number, number] | null {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const long = dx * dx + dy * dy;
  if (!long) return null;
  // how far a point is along the line, and how far beside it
  const place = (k: number) => {
    const [x, y] = [outline[k] - a[0], outline[k + 1] - a[1]];
    return [(x * dx + y * dy) / long, (y * dx - x * dy) / long];
  };
  const at: number[] = [];
  for (let k = 0; k < outline.length; k += 2) {
    const [p, q] = [place(k), place((k + 2) % outline.length)];
    if (p[1] > 0 !== q[1] > 0) at.push(p[0] + ((q[0] - p[0]) * p[1]) / (p[1] - q[1]));
  }
  return at.length ? [Math.min(...at), Math.max(...at)] : null;
}

/**
 * How the outlines compare with lines drawn across them. Each line is held against the width of the outline in the same
 * direction. A line counts when its middle lies near that of an outline and it is about as long, as others were drawn to
 * measure something else.
 */
export function heldAgainst(pictures: { particles: Particle[]; lines: Stretch[] }[]): ByHand | null {
  const ratios: number[] = [];
  for (const { particles, lines } of pictures) {
    const by = new Map<Particle, number[]>();
    for (const l of lines) {
      for (const p of particles) {
        const [x, y] = [(l.a[0] + l.b[0]) / 2 - p.x, (l.a[1] + l.b[1]) / 2 - p.y];
        if (Math.hypot(x, y) > 0.35 * p.size) continue;
        const t = across(p.outline, l);
        if (!t || t[1] - t[0] < 0.5 || t[1] - t[0] > 2) continue;
        by.set(p, [...(by.get(p) ?? []), Math.log(t[1] - t[0])]);
        break;
      }
    }
    // two lines across one particle say something about one outline
    for (const v of by.values()) ratios.push(v.reduce((s, q) => s + q, 0) / v.length);
  }
  if (ratios.length < ENOUGH_BY_HAND) return null;
  const mean = ratios.reduce((s, q) => s + q, 0) / ratios.length;
  const scatter = Math.sqrt(ratios.reduce((s, q) => s + (q - mean) ** 2, 0) / (ratios.length - 1));
  return { n: ratios.length, larger: Math.exp(mean) - 1, se: scatter / Math.sqrt(ratios.length), scatter };
}
