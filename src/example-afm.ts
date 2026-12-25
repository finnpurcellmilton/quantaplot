import { blur, type Micrograph } from "./core/micrograph";
import { random } from "./example";

/* Made-up pictures from an atomic force microscope, with the faults that real ones have, so that the tools can be tried. */

const SHOT = { method: "AFM" as const, mode: "tapping mode", rate: 1, simulated: true };
const bell = (next: () => number) => () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());

/** A surface that is rough by `rms`, with bumps a few pixels wide. */
function rough(width: number, wide: number, rms: number, normal: () => number): Float32Array {
  const v = blur(new Float32Array(width * width).map(normal), width, width, wide);
  const now = Math.sqrt(v.reduce((s, q) => s + q * q, 0) / v.length);
  return v.map((q) => (q * rms) / now);
}

/** Flakes of a layered crystal on oxidised silicon: 0.9 nm for the first layer and 0.7 nm for each one on it. */
function flakes(): Micrograph {
  const [width, pixel] = [512, 6];
  const normal = bell(random(2718));
  const heights = [0, 0.9, 1.6, 2.3];
  // corners in percent of the picture: large flakes with smaller terraces on them
  const shapes: [layer: number, ...corners: [number, number][]][] = [
    [1, [16, 14], [47, 9], [58, 25], [50, 47], [27, 52], [12, 35]],
    [2, [24, 20], [42, 17], [47, 30], [35, 42], [22, 34]],
    [3, [30, 24], [39, 23], [40, 31], [32, 34]],
    [1, [66, 50], [88, 44], [93, 66], [80, 84], [63, 76]],
    [2, [74, 55], [86, 52], [87, 65], [76, 72]],
    [1, [14, 70], [33, 66], [40, 82], [24, 92]],
    [1, [72, 12], [84, 10], [86, 22], [76, 27]],
    [1, [47, 62], [55, 60], [56, 70], [49, 71]],
  ];
  const layer = new Uint8Array(width * width);
  for (const [n, ...corners] of shapes) {
    const at = corners.map(([x, y]) => [(x * width) / 100, (y * width) / 100]);
    for (let y = 0; y < width; y++) for (let x = 0; x < width; x++) {
      // all corners run the same way round, so the inside lies on one side of every edge
      const inside = at.every(([a, b], i) => {
        const [c, d] = at[(i + 1) % at.length];
        return (c - a) * (y - b) - (d - b) * (x - a) >= 0;
      });
      if (inside) layer[y * width + x] = Math.max(layer[y * width + x], n);
    }
  }
  const [oxide, calm] = [rough(width, 2.2, 0.17, normal), rough(width, 3, 0.05, normal)];
  // the tip rounds the edges off
  const steps = blur(Float32Array.from(layer, (n) => heights[n]), width, width, 0.8);
  const data = new Float32Array(width * width);
  const phase = new Float32Array(width * width);
  let line = 0;
  for (let y = 0; y < width; y++) {
    // the height of the scanner wanders from line to line, and now and then it jumps
    line = 0.97 * line + 0.05 * normal() + (y % 97 === 60 ? 0.7 * normal() : 0);
    const jump = line + 0.16 * normal();
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      data[i] = steps[i] + (layer[i] ? 0.4 * oxide[i] + calm[i] : oxide[i]) + 0.05 * normal() + jump + 0.021 * x - 0.012 * y + 412;
      phase[i] = 38 - (layer[i] ? 7.5 + 0.6 * layer[i] : 0) + 4 * oxide[i] + 0.7 * normal();
    }
  }
  return { name: "Flakes on silicon (simulated)", source: "Example", width, height: width, data, pixel, unit: "nm", scaleFrom: "file", recorded: { ...SHOT }, warnings: [], zUnit: "nm", channel: "Height", others: [{ channel: "Phase", zUnit: "\u00b0", width, height: width, pixel, data: blur(phase, width, width, 0.7) }] };
}

/** Balls of 8.0 ± 0.7 nm on mica, felt by a tip with a radius of 10 nm, which makes them look about 20 nm wide. */
function particles(): Micrograph {
  const [width, pixel, tip] = [512, 2, 10];
  const next = random(1618);
  const normal = bell(next);
  const balls: { x: number; y: number; r: number }[] = [];
  for (let tries = 0; balls.length < 130 && tries < 20000; tries++) {
    const [x, y, r] = [next() * width, next() * width, 4 + 0.35 * normal()];
    if (balls.every((b) => Math.hypot(b.x - x, b.y - y) > 15)) balls.push({ x, y, r });
  }
  const mica = rough(width, 1.5, 0.05, normal);
  const data = new Float32Array(width * width);
  for (const { x, y, r } of balls) {
    const reach = Math.ceil((r + tip) / pixel);
    for (let j = Math.max(0, Math.floor(y - reach)); j <= Math.min(width - 1, y + reach); j++) for (let i = Math.max(0, Math.floor(x - reach)); i <= Math.min(width - 1, x + reach); i++) {
      // a round tip on a round ball: as if a point felt a ball with both radii together
      const rest = (r + tip) ** 2 - pixel ** 2 * ((i + 0.5 - x) ** 2 + (j + 0.5 - y) ** 2);
      const high = rest > 0 ? Math.sqrt(rest) - tip + r : 0;
      if (high > data[j * width + i]) data[j * width + i] = high;
    }
  }
  for (let y = 0; y < width; y++) for (let x = 0; x < width; x++) data[y * width + x] += mica[y * width + x] + 0.06 * normal() - 0.008 * x + 0.017 * y + 96;
  return { name: "Particles on mica (simulated)", source: "Example", width, height: width, data, pixel, unit: "nm", scaleFrom: "file", recorded: { ...SHOT }, warnings: [], zUnit: "nm", channel: "Height" };
}

export const exampleAfm = (): Micrograph[] => [flakes(), particles()];
