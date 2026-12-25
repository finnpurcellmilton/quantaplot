import { KNOWN } from "../../src/core/lattice";
import { linesOf, RADIATION } from "../../src/core/powder";
import { toTwoTheta } from "../../src/core/units";
import { scherrer, xrdPeaks } from "../../src/core/xrdpeaks";
import { normal, random } from "../../src/example";
import { between, covered, errors, found, percent, steps, times, type Row } from "../check";

export const title = "Powder diffraction";
export const about = "Patterns with lines where Bragg's law puts them and as wide as Scherrer's equation says, from copper with both of its K\u03b1 lines, spread by an instrument of 0.1\u00b0, and counted.";

const [K1, K2] = [1.5405929, 1.5444274];
const RAD = Math.PI / 180;

export function run(): Row[] {
  const [pick, noise] = [between(random(1501)), normal(1502)];
  const [at, size, places]: number[][] = [[], [], []];
  const inside: boolean[] = [];
  let [all, seen, extra] = [0, 0, 0];
  // gold, whose lines stand apart: h² + k² + l², and roughly how strong each is
  const cell = 4.0782;
  const lines = [[3, 1], [4, 0.52], [8, 0.32], [11, 0.36]];
  times(30, () => {
    const [nm, top] = [pick(6, 30), 10 ** pick(3, 4)];
    const x = steps(30, 85, 2751);
    const mean = x.map(() => 100);
    const angle = (n: number, wave: number) => (2 / RAD) * Math.asin((wave * Math.sqrt(n)) / (2 * cell));
    const spread = times(25, (i) => (i - 12) / 4);
    const whole = spread.reduce((s, z) => s + Math.exp((-z * z) / 2), 0);
    for (const [n, high] of lines) for (const [wave, part] of [[K1, 1], [K2, 0.5]]) {
      const two = angle(n, wave);
      const width = (0.09 * wave) / (nm * Math.cos((two / 2) * RAD)) / RAD;
      // an integral of 1 for each line, so that all have the same area whatever their width
      x.forEach((v, i) => {
        for (const z of spread) mean[i] += (((top * high * part * Math.exp((-z * z) / 2)) / whole) * 0.3) / width / (1 + ((2 * (v - two - (z * 0.1) / 2.3548)) / width) ** 2);
      });
    }
    const y = mean.map((m) => Math.max(0, Math.round(m + Math.sqrt(m) * noise())));
    const { peaks } = xrdPeaks({ x, y, xUnit: "2theta", radiation: { ...RADIATION.Cu } });
    all += lines.length;
    extra += peaks.filter((p) => !lines.some(([n]) => Math.abs(p.at - angle(n, K1)) < 1.5)).length;
    for (const [n] of lines) {
      const p = peaks.filter((q) => Math.abs(q.at - angle(n, K1)) < 0.3).sort((a, b) => b.area - a.area)[0];
      if (!p) continue;
      seen++;
      at.push(p.at - angle(n, K1));
      const s = scherrer(p, K1, 0.1, 0.9);
      size.push(percent(s.size, nm));
      if (Number.isFinite(s.error)) inside.push(Math.abs(s.size - nm) < 2 * s.error);
    }
  });

  // where the lines of cubic crystals in the list belong, from Bragg's law and their cells
  for (const c of KNOWN.filter((k) => k.atoms && k.cell[0] === k.cell[1] && k.cell[1] === k.cell[2] && k.cell.slice(3).every((v) => v === 90))) for (const l of linesOf(c, RADIATION.Cu, 90)) {
    const n = l.hkl.reduce((s, v) => s + v * v, 0);
    places.push(toTwoTheta(l.q, K1) - (2 / RAD) * Math.asin((K1 * Math.sqrt(n)) / (20 * c.cell[0])));
  }
  return [
    found("Peaks", "30 patterns of gold crystals, 6 to 30 nm", all, seen, extra, 0.98, 2),
    errors("Angles", "the same", at, "\u00b0", 0.003, 0.025),
    errors("Sizes of the crystals", "the same, from each peak", size, "%", 4, 15),
    covered("Two error bars", "the same", inside, 0.95, 0.88, 1),
    errors("Lines of the cubic crystals in the list", `${places.length} lines, against Bragg's law`, places, "\u00b0", 0.00001, 0.00001),
  ];
}
