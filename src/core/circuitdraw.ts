import { DIFFUSE } from "./impeded";
import type { Circuit } from "./impedance";
import { esc, markup, r2 } from "./ink";

/* Draws a circuit as in a textbook: boxes for resistances, two plates for a capacitor, two angles for a constant phase element. */

/** A part with a wire that runs into its left side and out of its right one, at the height 0. */
interface Piece {
  wide: number;
  /** How far it reaches over and under the wire. */
  up: number;
  down: number;
  /** Drawn from this place on. */
  put(x: number, y: number): string;
}

const LINE = 1.1;
const TEXT = 9;
const GAP = 7;
const path = (d: string, fill = "none") => `<path d="${d}" fill="${fill}" stroke="currentColor" stroke-width="${LINE}" stroke-linejoin="round" stroke-linecap="round"/>`;
const wire = (x: number, y: number, to: number) => (to > x ? path(`M${r2(x)} ${r2(y)}H${r2(to)}`) : "");
const name = (text: string, x: number, y: number) => `<text x="${r2(x)}" y="${r2(y)}" text-anchor="middle" font-size="${TEXT}" fill="currentColor" stroke="none">${text.includes("{") ? markup(text, TEXT) : esc(text)}</text>`;

/** An element of the circuit with its name over it. */
function element(text: string, kind: "R" | "C" | "Q" | "W" | "L"): Piece {
  const [wide, high] = [34, 5];
  return {
    wide,
    up: high + 13,
    down: high + 2,
    put(x, y) {
      const [m, end] = [x + wide / 2, x + wide];
      const label = name(text, m, y - high - 5);
      if (kind === "R") return `${wire(x, y, m - 12)}${path(`M${r2(m - 12)} ${r2(y - high)}h24v${2 * high}h-24z`)}${wire(m + 12, y, end)}${label}`;
      if (kind === "C") return `${wire(x, y, m - 2.5)}${path(`M${r2(m - 2.5)} ${r2(y - high - 1.5)}v${2 * high + 3}M${r2(m + 2.5)} ${r2(y - high - 1.5)}v${2 * high + 3}`)}${wire(m + 2.5, y, end)}${label}`;
      if (kind === "Q") return `${wire(x, y, m)}${path(`M${r2(m - 5)} ${r2(y - high - 1)}l5 ${high + 1}l-5 ${high + 1}M${r2(m)} ${r2(y - high - 1)}l5 ${high + 1}l-5 ${high + 1}`)}${wire(m + 5, y, end)}${label}`;
      if (kind === "L") return `${wire(x, y, m - 12)}${path(`M${r2(m - 12)} ${r2(y)}${"a4 4 0 0 1 8 0".repeat(3)}`)}${wire(m + 12, y, end)}${label}`;
      return `${wire(x, y, m - 10)}${path(`M${r2(m - 10)} ${r2(y - high)}h20v${2 * high}h-20z`)}${path(`M${r2(m - 6)} ${r2(y + 3)}l3 -6l3 6l3 -6l3 6`)}${wire(m + 10, y, end)}${label}`;
    },
  };
}

/** One after the other. */
function chain(...all: Piece[]): Piece {
  return {
    wide: all.reduce((sum, p) => sum + p.wide, 0),
    up: Math.max(...all.map((p) => p.up)),
    down: Math.max(...all.map((p) => p.down)),
    put(x, y) {
      let at = x;
      return all.map((p) => {
        const out = p.put(at, y);
        at += p.wide;
        return out;
      }).join("");
    },
  };
}

/** Beside each other, the first one over the other, with wires that branch off at both ends. */
function beside(a: Piece, b: Piece): Piece {
  const wide = Math.max(a.wide, b.wide) + 2 * GAP;
  // the wire comes in halfway between the two
  const apart = a.down + b.up + 2;
  const [over, under] = [-apart / 2, apart / 2];
  return {
    wide: wide + 2 * GAP,
    up: a.up - over,
    down: b.down + under,
    put(x, y) {
      const [l, r] = [x + GAP, x + GAP + wide];
      const row = (p: Piece, h: number) => {
        const from = l + (wide - p.wide) / 2;
        return `${wire(l, y + h, from)}${p.put(from, y + h)}${wire(from + p.wide, y + h, r)}`;
      };
      const dot = (cx: number) => `<circle cx="${r2(cx)}" cy="${r2(y)}" r="1.5" fill="currentColor" stroke="none"/>`;
      return `${wire(x, y, l)}${wire(r, y, r + GAP)}${path(`M${r2(l)} ${r2(y + over)}V${r2(y + under)}M${r2(r)} ${r2(y + over)}V${r2(y + under)}`)}${dot(l)}${dot(r)}${row(a, over)}${row(b, under)}`;
    },
  };
}

/** The circuit as a drawing of its own, in the colour of the text around it. */
export function circuitDrawing(c: Circuit, title: string): string {
  const store = (k: 1 | 2) => element(`${c.cpe ? "Q" : "C"}_{${k}}`, c.cpe ? "Q" : "C");
  const w = c.diffusion === "none" ? [] : [element(DIFFUSE[c.diffusion], "W")];
  const r = (k: 0 | 1 | 2) => element(`R_{${k}}`, "R");
  const rest: Piece[] =
    c.layout === "line" ? (w.length ? w : [store(1)])
    : c.layout === "one" ? [beside(store(1), chain(r(1), ...w))]
    : c.layout === "two" ? [beside(store(1), r(1)), beside(store(2), chain(r(2), ...w))]
    : [beside(store(1), chain(r(1), beside(store(2), chain(r(2), ...w))))];
  const all = chain(...(c.cable ? [element("L", "L")] : []), r(0), ...rest);
  const [width, height] = [all.wide + 12, all.up + all.down + 4];
  const y = all.up + 2;
  const end = (x: number) => `<circle cx="${r2(x)}" cy="${r2(y)}" r="2" fill="none" stroke="currentColor" stroke-width="${LINE}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${r2(width)} ${r2(height)}" width="${r2(1.35 * width)}" height="${r2(1.35 * height)}" role="img" aria-label="${esc(title)}">${end(3.5)}${all.put(6, y)}${end(all.wide + 8.5)}</svg>`;
}
