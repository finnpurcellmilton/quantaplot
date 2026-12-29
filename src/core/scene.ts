import { areas, lines as linesOf, rings, type Place } from "./contour";
import { along, filledIn, finer, heightAt, thinned, type Grid } from "./grid";
import { axisText, INK, markup, r2, textWidth } from "./ink";
import { coloursOf, drawBar, marksFor, measureBar, shareOf, type Heights, type MapLayer } from "./map";
import { colourAt } from "./scales";
import { ticks } from "./ticks";
import type { Drawn, FigureOptions } from "./figure";

/* Heights in three dimensions, seen from above at an angle and without perspective, so that lengths along an axis can be compared. */

export interface Scene extends Heights {
  /** A surface, or each spectrum as a line that hides what is behind it. */
  style: "surface" | "lines";
  /** How far it is turned round the vertical, in degrees. */
  turn: number;
  /** How far above the horizon it is seen from, in degrees. */
  tilt: number;
  /** Height of the box over its width. */
  tall: number;
  /** Lines on the surface. */
  mesh: boolean;
  /** A map of the same heights, drawn under the surface. */
  under?: Pick<MapLayer, "levels" | "blank">;
  /** The horizontal axis runs from high to low. */
  reverse?: boolean;
  /** Fewer, larger pieces while it is being turned. */
  quick?: boolean;
}

/** A title in two lines of about the same length. */
function halves(title: string): string[] {
  const words = title.split(" ");
  const cuts = words.slice(1).map((_, i) => [words.slice(0, i + 1).join(" "), words.slice(i + 1).join(" ")]);
  return cuts.length ? cuts.reduce((a, b) => (Math.max(...b.map(textWidth)) < Math.max(...a.map(textWidth)) ? b : a)) : [title];
}

const RAD = Math.PI / 180;
/** The depth of the box over its width. */
const DEEP = 0.92;
/** How much of the map under the surface stands clear of it. */
const CLEAR = 0.8;

/** Steps of colour on a surface. */
const SHADES = 64;

export function drawScene(s: Scene, o: FigureOptions): Drawn {
  const W = (o.widthCm * 72) / 2.54;
  const H = (o.heightCm * 72) / 2.54;
  const f = o.fontPt;
  const small = f * 0.92;
  const lw = Math.max(0.5, f / 12);
  const g = s.grid;
  const [nx, ny] = [g.x.length, g.y.length];
  const xRange: [number, number] = [g.x[0], g.x[nx - 1]];
  const yRange: [number, number] = [g.y[0], g.y[ny - 1]];

  /* ---------- the view ---------- */

  const [cos, sin] = [Math.cos(s.turn * RAD), Math.sin(s.turn * RAD)];
  const [flat, high] = [Math.sin(s.tilt * RAD), Math.cos(s.tilt * RAD)];
  const drop = s.under ? Math.min(CLEAR * (Math.abs(sin) + DEEP * Math.abs(cos)) * (flat / high), 1.2) : 0;
  /** From shares of the three axes to a place on the paper, for a box one wide. The paper's y goes down. */
  const seen = (u: number, v: number, w: number): [number, number] => {
    const [a, b] = [u - 0.5, (v - 0.5) * DEEP];
    return [a * cos - b * sin, -((a * sin + b * cos) * flat + w * s.tall * high)];
  };
  const floor = drop ? -drop / s.tall : 0;
  const u = (x: number) => (s.reverse ? xRange[1] - x : x - xRange[0]) / (xRange[1] - xRange[0]);
  const v = (y: number) => (y - yRange[0]) / (yRange[1] - yRange[0]);
  /** The sides that are nearest to the eye. */
  const front = { u: sin >= 0 ? 0 : 1, v: cos >= 0 ? 0 : 1 };
  const back = { u: 1 - front.u, v: 1 - front.v };
  /** The upright axis stands at the corner that is furthest left. */
  const corner = [{ u: front.u, v: back.v }, { u: back.u, v: front.v }].reduce((p, q) => (seen(q.u, q.v, 0)[0] < seen(p.u, p.v, 0)[0] ? q : p));

  /* ---------- how large it can be ---------- */

  const top = f * (o.letter ? 1.9 : 0.7);
  const bar = s.bar ? measureBar({ ...s, label: "" }, (H - top) * 0.62, f, small) : null;
  const room = { left: f * 0.5, right: W - f * 0.5 - (bar ? bar.width + f * 0.6 : 0), top, bottom: H - f * 0.5 };
  const [tick, gap] = [f * 0.4, f * 0.35];

  interface Axis {
    marks: { at: [number, number]; text: string }[];
    /** Away from the box, as a direction of length one. */
    out: [number, number];
    from: [number, number];
    to: [number, number];
    title: string;
    /** Between the axis and its title. */
    far: number;
  }
  interface Label {
    x: number;
    y: number;
    text: string;
    size: number;
    angle: number;
  }

  /** Axes and their writing for a box `k` points wide with its middle at (cx, cy). */
  function axes(k: number): Axis[] {
    const at = (p: [number, number]): [number, number] => [p[0] * k, p[1] * k];
    const away = (a: [number, number], b: [number, number]): [number, number] => {
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
      return [(a[0] - b[0]) / d, (a[1] - b[1]) / d];
    };
    const count = (a: [number, number], b: [number, number]) => Math.max(2, Math.hypot(a[0] - b[0], a[1] - b[1]) / (f * 2.6));
    const one = (from: [number, number], to: [number, number], out: [number, number], range: [number, number], place: (value: number) => [number, number], label: string, typed?: boolean): Axis => {
      const t = ticks(range[0], range[1], count(from, to));
      const { text, title } = axisText(t.major, t, label, typed);
      const marks = t.major.map((value, i) => ({ at: place(value), text: text[i] }));
      const wide = Math.max(0, ...marks.map((m) => textWidth(m.text))) * small;
      return { marks, out, from, to, title, far: tick + gap + Math.abs(out[0]) * wide + Math.abs(out[1]) * small + gap * 1.2 + f * 0.55 };
    };
    const [x0, x1] = [at(seen(0, front.v, floor)), at(seen(1, front.v, floor))];
    const [y0, y1] = [at(seen(front.u, 0, floor)), at(seen(front.u, 1, floor))];
    const [z0, z1] = [at(seen(corner.u, corner.v, 0)), at(seen(corner.u, corner.v, 1))];
    const m = marksFor(s, z0[1] - z1[1], small);
    const zWide = Math.max(0, ...m.text.map(textWidth)) * small;
    return [
      one(x0, x1, away(at(seen(0.5, front.v, floor)), at(seen(0.5, back.v, floor))), xRange, (value) => at(seen(u(value), front.v, floor)), o.xLabel, o.typed?.x),
      one(y0, y1, away(at(seen(front.u, 0.5, floor)), at(seen(back.u, 0.5, floor))), yRange, (value) => at(seen(front.u, v(value), floor)), o.yLabel, o.typed?.y),
      { marks: m.at.map((value, i) => ({ at: at(seen(corner.u, corner.v, shareOf(s, value))), text: m.text[i] })), out: [-1, 0], from: z0, to: z1, title: m.title, far: tick + gap + zWide + gap + f * 0.55 },
    ];
  }

  function writing(all: Axis[]): Label[] {
    return all.flatMap((a, i): Label[] => {
      const list = a.marks.map(({ at, text }): Label => {
        const [w, h] = [textWidth(text) * small, small * 0.72];
        // the middle of a number stands off by as much as half of it reaches back towards the axis
        const off = tick + gap + (Math.abs(a.out[0]) * w + Math.abs(a.out[1]) * h) / 2;
        return { x: at[0] + a.out[0] * off, y: at[1] + a.out[1] * off, text, size: small, angle: 0 };
      });
      if (!a.title) return list;
      let angle = i === 2 ? -90 : Math.atan2(a.to[1] - a.from[1], a.to[0] - a.from[0]) / RAD;
      if (angle > 90) angle -= 180;
      if (angle < -90) angle += 180;
      // straight away from the axis, on the side where its numbers are
      const along: [number, number] = [a.to[0] - a.from[0], a.to[1] - a.from[1]];
      const length = Math.hypot(...along) || 1;
      let normal: [number, number] = [-along[1] / length, along[0] / length];
      if (normal[0] * a.out[0] + normal[1] * a.out[1] < 0) normal = [-normal[0], -normal[1]];
      const far = Math.max(f, a.far * (i === 2 ? 1 : Math.max(0.45, normal[0] * a.out[0] + normal[1] * a.out[1])));
      const [x, y] = [(a.from[0] + a.to[0]) / 2 + normal[0] * far, (a.from[1] + a.to[1]) / 2 + normal[1] * far];
      const title = (text: string, dx = 0, dy = 0): Label => ({ x: x + dx, y: y + dy, text, size: f, angle });
      const over = textWidth(a.title) * f - length;
      if (i === 2) {
        // a title longer than the upright axis would run into those of the others: it takes two lines, and the space above
        const two = over > 0 ? halves(a.title) : [a.title];
        const most = Math.max(...two.map(textWidth)) * f;
        return [...list, ...two.map((t, n) => title(t, (n - two.length + 1) * f * 1.15, Math.min(0, a.from[1] - most / 2 - y)))];
      }
      // the two others would meet at the corner in front, so what is too long goes past the other end
      const corner = (i === 0 ? front.u === (s.reverse ? 1 : 0) : front.v === 0) ? 1 : -1;
      const by = (Math.max(0, over) / 2 / length) * 0.75 * (i === 0 && s.reverse ? -corner : corner);
      return [...list, title(a.title, along[0] * by, along[1] * by)];
    });
  }

  function reach(k: number): { x0: number; x1: number; y0: number; y1: number } {
    const all = axes(k);
    const box = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
    const take = (x: number, y: number) => Object.assign(box, { x0: Math.min(box.x0, x), x1: Math.max(box.x1, x), y0: Math.min(box.y0, y), y1: Math.max(box.y1, y) });
    for (const a of [0, 1]) for (const b of [0, 1]) for (const c of [floor, 1]) take(...(seen(a, b, c).map((q) => q * k) as [number, number]));
    for (const l of writing(all)) {
      const [w, h] = [(textWidth(l.text) * l.size) / 2, l.size * 0.5];
      const [c, d] = [Math.abs(Math.cos(l.angle * RAD)), Math.abs(Math.sin(l.angle * RAD))];
      const [p, q] = [c * w + d * h, d * w + c * h];
      take(l.x - p, l.y - q);
      take(l.x + p, l.y + q);
    }
    return box;
  }

  let k = W;
  for (let i = 0; i < 12; i++) {
    const b = reach(k);
    const by = Math.min((room.right - room.left) / (b.x1 - b.x0), (room.bottom - room.top) / (b.y1 - b.y0));
    k *= by;
    if (Math.abs(by - 1) < 0.002) break;
  }
  k = Math.max(k, f);
  const b = reach(k);
  const [cx, cy] = [(room.left + room.right - b.x0 - b.x1) / 2, (room.top + room.bottom - b.y0 - b.y1) / 2];
  const project = (a: number, c: number, w: number): [number, number] => {
    const p = seen(a, c, w);
    return [cx + p[0] * k, cy + p[1] * k];
  };
  const spot = (p: [number, number]) => `${r2(p[0])} ${r2(p[1])}`;
  const out: string[] = [];

  /* ---------- the box ---------- */

  const all = axes(k);
  const grid: string[] = [];
  const walls: string[] = [];
  const line = (...p: [number, number][]) => `M${p.map(spot).join("L")}`;
  for (const m of tickValues(all[0], xRange)) grid.push(line(project(u(m), front.v, floor), project(u(m), back.v, floor), ...(drop ? [] : [project(u(m), back.v, 1)])));
  for (const m of tickValues(all[1], yRange)) grid.push(line(project(front.u, v(m), floor), project(back.u, v(m), floor), ...(drop ? [] : [project(back.u, v(m), 1)])));
  for (const value of marksFor(s, k * s.tall * high, small).at) {
    const w = shareOf(s, value);
    grid.push(line(project(front.u, back.v, w), project(back.u, back.v, w), project(back.u, front.v, w)));
  }
  walls.push(`${line(project(front.u, front.v, floor), project(back.u, front.v, floor), project(back.u, back.v, floor), project(front.u, back.v, floor))}Z`);
  walls.push(line(project(front.u, back.v, 0), project(front.u, back.v, 1), project(back.u, back.v, 1), project(back.u, front.v, 1), project(back.u, front.v, 0)));
  walls.push(line(project(back.u, back.v, floor), project(back.u, back.v, 1)));
  if (drop) walls.push(line(project(front.u, back.v, 0), project(back.u, back.v, 0), project(back.u, front.v, 0)));
  if (!s.under) out.push(`<path d="${grid.join("")}" fill="none" stroke="#d4d4d4" stroke-width="${r2(lw * 0.7)}"/>`);
  else {
    out.push(floorMap());
    out.push(`<path d="${grid.slice(-marksFor(s, k * s.tall * high, small).at.length).join("")}" fill="none" stroke="#d4d4d4" stroke-width="${r2(lw * 0.7)}"/>`);
  }
  out.push(`<path d="${walls.join("")}" fill="none" stroke="#8f8f8f" stroke-width="${r2(lw * 0.8)}" stroke-linejoin="round"/>`);

  function tickValues(a: Axis, range: [number, number]): number[] {
    const n = Math.max(2, Math.hypot(a.from[0] - a.to[0], a.from[1] - a.to[1]) / (f * 2.6));
    return ticks(range[0], range[1], n).major;
  }

  /** The map on the floor, seen at the same angle. */
  function floorMap(): string {
    const whole = thinned(g, s.quick ? 60 : 160, s.quick ? 40 : 120);
    const full = filledIn(whole);
    const [mx, my] = [full.x.length, full.y.length];
    const heights: Grid = s.log ? { ...full, z: full.z.map((q) => Math.log(Math.max(q, s.range[0]))) } : full;
    const place: Place = (i, j) => project(u(along(full.x, i)), v(along(full.y, j)), floor);
    const levels = s.under!.levels;
    const colours = coloursOf({ scale: s.scale, levels });
    const parts = [`<path d="${line(project(0, 0, floor), project(1, 0, floor), project(1, 1, floor), project(0, 1, floor))}Z" fill="${colours[0]}"/>`];
    levels.forEach((value, i) => {
      const d = areas(rings(heights, mx, my, s.log ? Math.log(value) : value), place);
      if (d) parts.push(`<path d="${d}" fill="${colours[i + 1]}" fill-rule="evenodd" stroke="${colours[i + 1]}" stroke-width="0.2"/>`);
    });
    if (levels.length < 30) parts.push(`<path d="${levels.map((value) => linesOf(rings(heights, mx, my, s.log ? Math.log(value) : value), mx, my, place)).join("")}" fill="none" stroke="${INK}" stroke-opacity="0.45" stroke-width="${r2(small * 0.04)}"/>`);
    const inside = (range: [number, number], q: number) => Math.min(Math.max(q, range[0]), range[1]);
    const white = s.under!.blank.map((c) => `M${c.map(([x, y]) => spot(project(u(inside(xRange, x)), v(inside(yRange, y)), floor))).join("L")}Z`).join("");
    if (white) parts.push(`<path d="${white}" fill="#ffffff"/>`);
    return parts.join("");
  }

  /* ---------- what stands in it ---------- */

  const near = (n: number, first: boolean) => Array.from({ length: n }, (_, i) => (first ? n - 1 - i : i)); // from the back to the front
  if (s.style === "surface") {
    const m = finer(thinned(g, s.quick ? 56 : 130, s.quick ? 36 : 90), s.quick ? 40 : 90, s.quick ? 30 : 64);
    const [mx, my] = [m.x.length, m.y.length];
    const share = m.z.map((q) => (Number.isFinite(q) ? shareOf(s, q) : NaN));
    const [us, vs] = [Array.from(m.x, u), Array.from(m.y, v)];
    const points = Array.from(share, (w, q) => (Number.isFinite(w) ? project(us[q % mx], vs[Math.floor(q / mx)], w) : null));
    const shades = Array.from({ length: SHADES }, (_, i) => colourAt(s.scale, i / (SHADES - 1)));
    // columns go from the back to the front too
    const forward = (sin >= 0) === !s.reverse;
    const columns = near(mx - 1, forward);
    const every = Math.max(1, Math.round((my - 1) / 28));
    const rib = Math.max(1, Math.round((mx - 1) / 32));
    const ribs: string[] = [];
    for (const j of near(my - 1, cos >= 0)) {
      let run: { from: number; to: number; shade: number } | null = null;
      const flush = () => {
        if (!run) return;
        const [a, c] = [Math.min(run.from, run.to), Math.max(run.from, run.to) + 1];
        const edge: string[] = [];
        for (let i = a; i <= c; i++) edge.push(spot(points[j * mx + i]!));
        for (let i = c; i >= a; i--) edge.push(spot(points[(j + 1) * mx + i]!));
        const fill = shades[run.shade];
        out.push(`<path d="M${edge.join("L")}Z" fill="${fill}" stroke="${fill}" stroke-width="0.35" stroke-linejoin="round"/>`);
        run = null;
      };
      for (const i of columns) {
        const four = [j * mx + i, j * mx + i + 1, (j + 1) * mx + i, (j + 1) * mx + i + 1];
        const mean = four.reduce((t, q) => t + share[q], 0) / 4;
        if (!Number.isFinite(mean)) {
          flush();
          continue;
        }
        const shade = Math.round(mean * (SHADES - 1));
        if (run && run.shade === shade && Math.abs(run.to - i) === 1) run.to = i;
        else {
          flush();
          run = { from: i, to: i, shade };
        }
      }
      flush();
      if (!s.mesh || s.quick) continue;
      // each row's own lines go on before the next row covers what it hides
      const nearest = cos >= 0 ? j : j + 1;
      ribs.length = 0;
      for (let i = 0; i < mx; i += rib) {
        const [p, q] = [points[j * mx + i], points[(j + 1) * mx + i]];
        if (p && q) ribs.push(line(p, q));
      }
      if (nearest % every === 0) {
        let pen = false;
        let d = "";
        for (let i = 0; i < mx; i++) {
          const p = points[nearest * mx + i];
          if (p) d += `${pen ? "L" : "M"}${spot(p)}`;
          pen = p !== null;
        }
        ribs.push(d);
      }
      out.push(`<path d="${ribs.join("")}" fill="none" stroke="${INK}" stroke-opacity="0.38" stroke-width="${r2(small * 0.035)}" stroke-linejoin="round"/>`);
    }
    // the two sides in front are closed, as if the surface were the top of a block
    const wall = (list: number[]) => {
      let part: number[] = [];
      const close = () => {
        if (part.length > 1) {
          const at = (q: number, w: number) => project(us[q % mx], vs[Math.floor(q / mx)], w);
          out.push(`<path d="${line(at(part[0], 0), ...part.map((q) => points[q]!), at(part[part.length - 1], 0))}Z" fill="#eef0f3" stroke="${INK}" stroke-width="${r2(small * 0.05)}" stroke-linejoin="round"/>`);
        }
        part = [];
      };
      for (const q of list) {
        if (points[q]) part.push(q);
        else close();
      }
      close();
    };
    const [i0, j0] = [front.u === (s.reverse ? 1 : 0) ? 0 : mx - 1, front.v === 0 ? 0 : my - 1];
    wall(Array.from({ length: mx }, (_, i) => j0 * mx + i));
    wall(Array.from({ length: my }, (_, j) => j * mx + i0));
  } else {
    const most = s.quick ? 24 : 60;
    const m = thinned(g, s.quick ? 80 : 400, Infinity);
    const mx = m.x.length;
    const step = Math.max(1, Math.ceil(ny / most));
    // counted from the last, so that the highest wavelength is always there
    const rows = near(ny, cos >= 0).filter((j) => (ny - 1 - j) % step === 0);
    for (const j of rows) {
      const colour = colourAt(s.scale, ny > 1 ? 0.86 * (j / (ny - 1)) : 0.5);
      const parts: [number, number][][] = [];
      let now: [number, number][] | null = null;
      for (let i = 0; i < mx; i++) {
        const q = m.z[j * mx + i];
        if (!Number.isFinite(q)) {
          now = null;
          continue;
        }
        if (!now) parts.push((now = []));
        now.push([u(m.x[i]), shareOf(s, q)]);
      }
      for (const p of parts) {
        const at = v(g.y[j]);
        const curve = p.map(([a, w]) => project(a, at, w));
        out.push(`<path d="${line(project(p[0][0], at, 0), ...curve, project(p[p.length - 1][0], at, 0))}Z" fill="#ffffff" fill-opacity="0.82"/><path d="${line(...curve)}" fill="none" stroke="${colour}" stroke-width="${r2(Math.min(o.linePt, rows.length > 30 ? 0.6 : o.linePt))}" stroke-linejoin="round" stroke-linecap="round"/>`);
      }
    }
  }

  /* ---------- names, axes and the bar ---------- */

  const taken: { x: number; y: number; w: number }[] = [];
  for (const q of s.spots) {
    const z = heightAt(filledIn(g), q.x, q.y);
    const p = project(u(q.x), v(q.y), shareOf(s, z));
    const w = textWidth(q.text) * small;
    const x = Math.min(Math.max(p[0], w / 2 + 2), W - w / 2 - 2);
    let y = Math.max(p[1] - f * 0.9, small);
    while (taken.some((t) => Math.abs(t.y - y) < small * 1.15 && Math.abs(t.x - x) < (t.w + w) / 2 + 2) && y > small) y -= small * 0.4;
    taken.push({ x, y, w });
    const text = (more: string) => `<text x="${r2(x)}" y="${r2(y)}" text-anchor="middle" font-size="${r2(small)}"${more}>${markup(q.text, small)}</text>`;
    out.push(`<path d="${line([p[0], p[1] - f * 0.1], [x, y + small * 0.2])}" stroke="${INK}" stroke-width="${r2(lw * 0.7)}" fill="none"/>${text(` stroke="#ffffff" stroke-width="${r2(small * 0.3)}" stroke-linejoin="round"`)}${text("")}`);
  }

  const shifted = all.map((a) => ({ ...a, from: [a.from[0] + cx, a.from[1] + cy], to: [a.to[0] + cx, a.to[1] + cy] }));
  let edges = shifted.map((a) => `M${r2(a.from[0])} ${r2(a.from[1])}L${r2(a.to[0])} ${r2(a.to[1])}`).join("");
  for (const a of all) for (const m of a.marks) edges += `M${r2(m.at[0] + cx)} ${r2(m.at[1] + cy)}l${r2(a.out[0] * tick)} ${r2(a.out[1] * tick)}`;
  out.push(`<path d="${edges}" fill="none" stroke="${INK}" stroke-width="${r2(lw)}" stroke-linecap="round"/>`);
  // the number at the end of an axis on the floor can meet the lowest one of the upright axis, which stays
  const words = writing(all);
  const [low] = all[2].marks.map((m) => words.find((l) => l.text === m.text && Math.abs(l.y - m.at[1]) < 0.01)).filter((l) => l !== undefined).sort((a, b) => b.y - a.y);
  const meets = (l: Label) => low && l !== low && l.angle === 0 && l.size === small && Math.abs(l.y - low.y) < small * 0.85 && Math.abs(l.x - low.x) < ((textWidth(l.text) + textWidth(low.text)) * small) / 2 + small * 0.2;
  for (const l of words) {
    if (meets(l)) continue;
    const [x, y] = [l.x + cx, l.y + cy];
    out.push(`<text transform="translate(${r2(x)} ${r2(y)})${l.angle ? ` rotate(${r2(l.angle)})` : ""}" y="${r2(l.size * 0.35)}" text-anchor="middle" font-size="${r2(l.size)}">${markup(l.text, l.size)}</text>`);
  }
  if (bar) {
    const height = (room.bottom - room.top) * 0.62;
    const middle = (room.top + room.bottom) / 2;
    out.push(drawBar({ ...s, label: "" }, bar, room.right, middle - height / 2, middle + height / 2, f, small));
  }

  const drawings = (o.drawings ?? []).map((d) => {
    const [width, height] = [Math.max(d.width, d.name ? textWidth(d.name) * small : 0), d.height + (d.name ? small * 1.35 : 0)];
    const inside = (q: number, lo: number, hi: number) => (hi < lo ? (lo + hi) / 2 : Math.min(Math.max(q, lo), hi));
    // the corners over the box are the part of the paper that is most often free
    const [p, q] = d.at ?? [0.98, 0.02];
    const box = { width, height, x: inside(p * W - width / 2, f * 0.5, W - f * 0.5 - width), y: inside(top + q * (H - top) - height / 2, top, H - height) };
    const name = d.name ? `<text x="${r2(width / 2)}" y="${r2(height - small * 0.22)}" text-anchor="middle" font-size="${r2(small)}">${markup(d.name, small)}</text>` : "";
    out.push(`<g class="drawing" transform="translate(${r2(box.x)} ${r2(box.y)})"><g transform="translate(${r2((width - d.width) / 2)} 0)">${d.svg}</g>${name}</g>`);
    return box;
  });
  if (o.letter) out.push(`<text x="${r2(f * 0.4)}" y="${r2(f * 1.15)}" font-size="${r2(f * 1.15)}" font-weight="bold">${markup(o.letter, f)}</text>`);
  // the whole paper stands in for the frame of an ordinary plot
  const px = (x: number) => u(x) * W;
  return { body: out.join(""), geometry: { width: W, height: H, left: 0, right: W, top, bottom: H, xRange, yRange, px, toX: (p: number) => xRange[0] + (s.reverse ? 1 - p / W : p / W) * (xRange[1] - xRange[0]), py: (y: number) => top + (1 - v(y)) * (H - top), drawings, omitted: [], solid: true } };
}
