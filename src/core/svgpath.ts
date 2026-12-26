/* The path of an SVG, in the few operators that a PDF has: move, line, curve, close. */

/** A number for a PDF, which knows no exponents. */
export const num = (v: number): string => String(Math.round(v * 1000) / 1000 || 0);

/** How far the handles of a curve reach that stands for a quarter of a circle. */
const QUARTER = 0.5522847498;

/** How many numbers each command takes. */
const TAKES: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

export function pathOps(d: string): string {
  const out: string[] = [];
  let [x, y, x0, y0] = [0, 0, 0, 0];
  /** The last handle, which a smooth curve goes on from. */
  let handle = null as { x: number; y: number; of: "C" | "Q" } | null;
  const curve = (a: number, b: number, c: number, e: number, p: number, q: number) => out.push(`${num(a)} ${num(b)} ${num(c)} ${num(e)} ${num(p)} ${num(q)} c`);
  for (const [, letter, rest] of d.matchAll(/([MLHVCSQTAZ])([^MLHVCSQTAZ]*)/gi)) {
    const name = letter.toUpperCase();
    const relative = letter !== name;
    const v = (rest.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
    const takes = TAKES[name];
    if (name === "Z") {
      out.push("h");
      [x, y, handle] = [x0, y0, null];
      continue;
    }
    for (let i = 0; i + takes <= v.length; i += takes) {
      const [ox, oy] = relative ? [x, y] : [0, 0];
      const a = v.slice(i, i + takes);
      let next = null as typeof handle;
      if (name === "M") {
        [x, y] = [ox + a[0], oy + a[1]];
        // more places after a move are lines
        if (!i) [x0, y0] = [x, y];
        out.push(`${num(x)} ${num(y)} ${i ? "l" : "m"}`);
      } else if (name === "L" || name === "H" || name === "V") {
        [x, y] = name === "L" ? [ox + a[0], oy + a[1]] : name === "H" ? [ox + a[0], y] : [x, oy + a[0]];
        out.push(`${num(x)} ${num(y)} l`);
      } else if (name === "C" || name === "S") {
        const from = name === "C" ? [ox + a[0], oy + a[1]] : handle?.of === "C" ? [2 * x - handle.x, 2 * y - handle.y] : [x, y];
        const [cx, cy, ex, ey] = a.slice(-4).map((q, k) => q + (k % 2 ? oy : ox));
        curve(from[0], from[1], cx, cy, ex, ey);
        next = { x: cx, y: cy, of: "C" };
        [x, y] = [ex, ey];
      } else if (name === "Q" || name === "T") {
        const [qx, qy] = name === "Q" ? [ox + a[0], oy + a[1]] : handle?.of === "Q" ? [2 * x - handle.x, 2 * y - handle.y] : [x, y];
        const [ex, ey] = [ox + a[takes - 2], oy + a[takes - 1]];
        curve(x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), ex + (2 / 3) * (qx - ex), ey + (2 / 3) * (qy - ey), ex, ey);
        next = { x: qx, y: qy, of: "Q" };
        [x, y] = [ex, ey];
      } else {
        const [ex, ey] = [ox + a[5], oy + a[6]];
        const arcs = arc(x, y, a[0], a[1], a[2], a[3] !== 0, a[4] !== 0, ex, ey);
        if (arcs) for (const c of arcs) curve(...c);
        else out.push(`${num(ex)} ${num(ey)} l`);
        [x, y] = [ex, ey];
      }
      handle = next;
    }
  }
  return out.join("\n");
}

type Curve = [number, number, number, number, number, number];

/** An arc as curves of at most a quarter turn (SVG 1.1, appendix F.6), or null for a straight line. */
function arc(x1: number, y1: number, rx: number, ry: number, turn: number, large: boolean, sweep: boolean, x2: number, y2: number): Curve[] | null {
  if (x1 === x2 && y1 === y2) return [];
  [rx, ry] = [Math.abs(rx), Math.abs(ry)];
  if (!rx || !ry) return null;
  const [cos, sin] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
  const [dx, dy] = [(x1 - x2) / 2, (y1 - y2) / 2];
  const [px, py] = [cos * dx + sin * dy, -sin * dx + cos * dy];
  // too small a radius grows until the arc reaches
  const grow = Math.sqrt(Math.max(1, (px / rx) ** 2 + (py / ry) ** 2));
  [rx, ry] = [rx * grow, ry * grow];
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * ry) ** 2 / ((rx * py) ** 2 + (ry * px) ** 2) - 1));
  const [qx, qy] = [(k * rx * py) / ry, (-k * ry * px) / rx];
  const [cx, cy] = [cos * qx - sin * qy + (x1 + x2) / 2, sin * qx + cos * qy + (y1 + y2) / 2];
  const from = Math.atan2((py - qy) / ry, (px - qx) / rx);
  let by = Math.atan2((-py - qy) / ry, (-px - qx) / rx) - from;
  if (sweep && by < 0) by += 2 * Math.PI;
  if (!sweep && by > 0) by -= 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(by) / (Math.PI / 2) - 1e-9));
  const step = by / n;
  const reach = (4 / 3) * Math.tan(step / 4);
  const at = (c: number, s: number): [number, number] => [cx + cos * rx * c - sin * ry * s, cy + sin * rx * c + cos * ry * s];
  return Array.from({ length: n }, (_, i): Curve => {
    const [a, b] = [from + i * step, from + (i + 1) * step];
    return [...at(Math.cos(a) - reach * Math.sin(a), Math.sin(a) + reach * Math.cos(a)), ...at(Math.cos(b) + reach * Math.sin(b), Math.sin(b) - reach * Math.cos(b)), ...(i === n - 1 ? [x2, y2] : at(Math.cos(b), Math.sin(b)))] as Curve;
  });
}

export function ellipseOps(cx: number, cy: number, rx: number, ry: number): string {
  if (!(rx > 0 && ry > 0)) return "";
  const [kx, ky] = [rx * QUARTER, ry * QUARTER];
  const c = (...v: number[]) => `${v.map(num).join(" ")} c`;
  return [`${num(cx + rx)} ${num(cy)} m`, c(cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry), c(cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy), c(cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry), c(cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy), "h"].join("\n");
}
