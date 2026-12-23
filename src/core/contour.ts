import { along, type Grid } from "./grid";
import { r2 } from "./ink";

/* Lines of equal height on a grid, by marching squares. */

/**
 * Closed rings around everything at or above a level. A ring is a list of columns and rows, one after the other, which
 * lie between the readings where the height reaches the level. Along the edge of the grid a ring follows the edge.
 */
export function rings(g: Pick<Grid, "z">, nx: number, ny: number, level: number): number[][] {
  // one more row and column on every side, all of it below the level, so that every ring closes
  const [w, h] = [nx + 2, ny + 2];
  const z = (i: number, j: number) => (i < 0 || j < 0 || i >= nx || j >= ny ? -Infinity : g.z[j * nx + i]);
  const inside = (i: number, j: number) => z(i, j) >= level;
  // edges from (i, j) to the next column come first, and then those to the next row
  const across = (i: number, j: number) => (j + 1) * w + i + 1;
  const up = (i: number, j: number) => w * h + across(i, j);
  const next = new Int32Array(2 * w * h).fill(-1);
  for (let j = -1; j < ny; j++) {
    for (let i = -1; i < nx; i++) {
      const c = (inside(i, j) ? 1 : 0) | (inside(i + 1, j) ? 2 : 0) | (inside(i + 1, j + 1) ? 4 : 0) | (inside(i, j + 1) ? 8 : 0);
      if (c === 0 || c === 15) continue;
      const [bottom, right, top, left] = [across(i, j), up(i + 1, j), across(i, j + 1), up(i, j)];
      // what is above the level is on the left of the way that is taken
      if (c === 1) next[bottom] = left;
      else if (c === 2) next[right] = bottom;
      else if (c === 3) next[right] = left;
      else if (c === 4) next[top] = right;
      else if (c === 6) next[top] = bottom;
      else if (c === 7) next[top] = left;
      else if (c === 8) next[left] = top;
      else if (c === 9) next[bottom] = top;
      else if (c === 11) next[right] = top;
      else if (c === 12) next[left] = right;
      else if (c === 13) next[bottom] = right;
      else if (c === 14) next[left] = bottom;
      else {
        // two opposite corners are high: they belong together when the middle is high too
        const joined = (z(i, j) + z(i + 1, j) + z(i + 1, j + 1) + z(i, j + 1)) / 4 >= level;
        if (c === 5) [next[bottom], next[top]] = joined ? [right, left] : [left, right];
        else [next[right], next[left]] = joined ? [top, bottom] : [bottom, top];
      }
    }
  }
  /** Where on an edge the level is reached. */
  const point = (edge: number): [number, number] => {
    const upward = edge >= w * h;
    const k = upward ? edge - w * h : edge;
    const [i, j] = [(k % w) - 1, Math.floor(k / w) - 1];
    const [a, b] = [z(i, j), upward ? z(i, j + 1) : z(i + 1, j)];
    // without a reading on one side, the ring runs along the readings on the other
    const t = Number.isFinite(a) && Number.isFinite(b) ? (a === b ? 0.5 : (level - a) / (b - a)) : Number.isFinite(a) ? 0 : 1;
    return upward ? [i, j + t] : [i + t, j];
  };
  const out: number[][] = [];
  for (let start = 0; start < next.length; start++) {
    if (next[start] < 0) continue;
    const ring: number[] = [];
    for (let e = start; next[e] >= 0; ) {
      ring.push(...point(e));
      const to = next[e];
      next[e] = -1;
      e = to;
    }
    out.push(ring);
  }
  return out;
}

/** From a column and a row to a place in the drawing. */
export type Place = (i: number, j: number) => [number, number];

/** For a drawing whose two axes are the axes of the grid. */
export const flat = (g: Grid, px: (x: number) => number, py: (y: number) => number): Place => (i, j) => [px(along(g.x, i)), py(along(g.y, j))];

/** Points closer than this to the one before are left out, in points. */
const FINE = 0.15;

/** Rings as areas to fill. Holes come out as holes with the rule "evenodd". */
export function areas(list: number[][], place: Place): string {
  let d = "";
  for (const ring of list) {
    let last: [number, number] | null = null;
    let part = "";
    let n = 0;
    for (let k = 0; k < ring.length; k += 2) {
      const p = place(ring[k], ring[k + 1]);
      if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < FINE) continue;
      part += `${last ? "L" : "M"}${r2(p[0])} ${r2(p[1])}`;
      last = p;
      n++;
    }
    if (n > 2) d += `${part}Z`;
  }
  return d;
}

/** The same rings as lines, without the parts that run along the edge of the grid. */
export function lines(list: number[][], nx: number, ny: number, place: Place): string {
  const edge = (i: number, j: number, p: number, q: number) => (i === p && (i <= 0 || i >= nx - 1)) || (j === q && (j <= 0 || j >= ny - 1));
  let d = "";
  for (const ring of list) {
    const n = ring.length / 2;
    let pen = false;
    let last: [number, number] = [NaN, NaN];
    for (let k = 0; k <= n; k++) {
      const [i, j] = [ring[2 * (k % n)], ring[2 * (k % n) + 1]];
      const before = (k + n - 1) % n;
      if (k > 0 && edge(ring[2 * before], ring[2 * before + 1], i, j)) pen = false;
      const p = place(i, j);
      if (pen && k < n && Math.hypot(p[0] - last[0], p[1] - last[1]) < FINE) continue;
      d += `${pen ? "L" : "M"}${r2(p[0])} ${r2(p[1])}`;
      [last, pen] = [p, true];
    }
  }
  // a pen that was put down and lifted again has drawn nothing
  return d.replace(/M[-\d.]+ [-\d.]+(?=M|$)/g, "");
}
