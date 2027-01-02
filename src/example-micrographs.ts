import { blur, type Micrograph } from "./core/micrograph";
import type { Spectrum } from "./core/types";
import { linesOf, peakWidth } from "./core/xrays";
import { random } from "./example";

/* Made-up micrographs of quantum dots and the X-rays from them, so that the tools can be tried without a file. */

const SHOT = { method: "TEM" as const, voltage: 200, simulated: true };

/** Normally distributed numbers. */
const bell = (next: () => number) => () => Math.sqrt(-2 * Math.log(next())) * Math.cos(2 * Math.PI * next());

/** Counts of electrons behind a sample, where `thick` says how much each place takes out. */
function exposed(thick: Float32Array, width: number, electrons: number, slope: number, normal: () => number): Uint16Array {
  const film = blur(Float32Array.from(thick, () => normal()), width, width, 1.4);
  return Uint16Array.from(thick, (t, i) => {
    const [x, y] = [(i % width) / width - 0.5, Math.floor(i / width) / width - 0.5];
    const light = 2400 * (1 + slope * x - 0.7 * slope * y) * Math.exp(-t - 0.16 * film[i]);
    return Math.max(0, light * (1 + normal() / Math.sqrt(electrons)));
  });
}

/** Dots of 5.6 ± 0.5 nm on a carbon film, some of which touch. */
function overview(): Micrograph {
  const [width, pixel] = [1024, 0.12];
  const next = random(5600);
  const normal = bell(next);
  const dots: { x: number; y: number; r: number }[] = [];
  for (let tries = 0; dots.length < 150 && tries < 20000; tries++) {
    const [x, y, r] = [next() * width, next() * width, (2.8 + 0.25 * normal()) / pixel];
    if (dots.every((d) => Math.hypot(d.x - x, d.y - y) > d.r + r + (tries % 9 ? 7 : 0))) dots.push({ x, y, r });
  }
  const thick = new Float32Array(width * width);
  for (const d of dots) {
    // dots that lie along a crystal axis look darker than others
    const dark = 0.075 * (1 + 0.35 * next()) * pixel;
    for (let y = Math.max(0, Math.ceil(d.y - d.r)); y < Math.min(width, d.y + d.r); y++) {
      for (let x = Math.max(0, Math.ceil(d.x - d.r)); x < Math.min(width, d.x + d.r); x++) {
        const rest = d.r ** 2 - (x - d.x) ** 2 - (y - d.y) ** 2;
        if (rest > 0) thick[y * width + x] += 2 * dark * Math.sqrt(rest);
      }
    }
  }
  return { name: "Nanoparticles (simulated)", source: "Example", width, height: width, data: exposed(blur(thick, width, width, 1.2), width, 60, 0.18, normal), pixel, unit: "nm", scaleFrom: "file", recorded: { ...SHOT, magnification: 100000 }, warnings: [] };
}

/** One dot of cubic CdSe seen along [110], with the planes that show in that direction. */
function lattice(): Micrograph {
  const [width, pixel] = [512, 0.0215];
  const normal = bell(random(3512));
  const a = 0.6077;
  const turn = (17 * Math.PI) / 180;
  // two families of (111) planes stand 54.7° to either side of the (002) planes when they are seen along [110]
  const waves = [[Math.sqrt(3) / a, 54.7356, 0.05], [Math.sqrt(3) / a, 125.2644, 0.05], [2 / a, 0, 0.022], [Math.sqrt(8) / a, 90, 0.02]].map(([k, degrees, height]) => {
    const angle = turn + (degrees * Math.PI) / 180;
    return { x: 2 * Math.PI * k * Math.cos(angle) * pixel, y: 2 * Math.PI * k * Math.sin(angle) * pixel, height };
  });
  const thick = new Float32Array(width * width);
  const [cx, cy, long, short] = [268, 246, 3.3 / pixel, 2.9 / pixel];
  for (let y = 0; y < width; y++) {
    for (let x = 0; x < width; x++) {
      const [u, v] = [(x - cx) * Math.cos(turn) + (y - cy) * Math.sin(turn), (y - cy) * Math.cos(turn) - (x - cx) * Math.sin(turn)];
      const rest = 1 - (u / long) ** 2 - (v / short) ** 2;
      if (rest <= 0) continue;
      const deep = Math.sqrt(rest);
      thick[y * width + x] = 0.16 * deep + Math.min(1, 2 * deep) * waves.reduce((s, w) => s + w.height * Math.cos(w.x * (x - cx) + w.y * (y - cy)), 0);
    }
  }
  return { name: "One particle, high resolution (simulated)", source: "Example", width, height: width, data: exposed(blur(thick, width, width, 1), width, 160, 0.06, normal), pixel, unit: "nm", scaleFrom: "file", recorded: { ...SHOT, magnification: 600000 }, warnings: [] };
}

export const exampleMicrographs = (): Micrograph[] => [overview(), lattice()];

/** X-rays from CdSe dots on a copper grid with a carbon film. */
export function exampleXrays(): Spectrum[] {
  const next = random(8040);
  const normal = bell(next);
  const step = 0.01;
  const x = Float64Array.from({ length: 2000 }, (_, i) => i * step);
  const strength: [element: string, K: number, L: number][] = [["C", 5200, 0], ["O", 900, 0], ["Cu", 5200, 1500], ["Cd", 0, 2600], ["Se", 1500, 1500]];
  const mean = x.map((e) => (e < 0.08 ? 0 : 26 * Math.exp(-e / 5) * (1 - Math.exp(-((e / 0.7) ** 2))) + 1));
  for (const [element, K, L] of strength) {
    for (const line of linesOf(element, 0.2, 19.9)) {
      const family = line.name[0] === "K" ? K : line.name[0] === "L" ? L : 0;
      const area = family * ({ "K\u03b2": 0.14, "L\u03b2": 0.55, "L\u03b2\u2082": 0.16, "L\u03b3": 0.08 }[line.name] ?? 1);
      const s = peakWidth(line.at) / 2.3548;
      x.forEach((e, i) => (mean[i] += ((area * step) / (s * Math.sqrt(2 * Math.PI))) * Math.exp(-0.5 * ((e - line.at) / s) ** 2)));
    }
  }
  const y = mean.map((m) => Math.max(0, Math.round(m + Math.sqrt(m) * normal())));
  return [{ name: "EDX of the particles (simulated)", source: "Example", kind: "edx", x, y, xUnit: "keV", yUnit: "counts", recorded: { simulated: true }, warnings: [] }];
}
