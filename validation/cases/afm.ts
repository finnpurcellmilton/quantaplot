import { levelled, roughness, stepOf } from "../../src/core/surface";
import { normal, random } from "../../src/example";
import { between, covered, errors, percent, times, type Row } from "../check";

export const title = "AFM images";
export const about = "Surfaces whose heights are known, tilted and with noise.";

const N = 160;

export function run(): Row[] {
  const [pick, noise] = [between(random(2101)), normal(2102)];
  const [rest, thick, high, sq, sa]: number[][] = [[], [], [], [], []];
  const inside: boolean[] = [];
  times(40, () => {
    const [h, x0, x1, y0, y1] = [pick(0.7, 5), pick(20, 50), pick(90, 140), pick(20, 50), pick(90, 140)];
    const flake = (i: number) => (i % N > x0 && i % N < x1 && Math.floor(i / N) > y0 && Math.floor(i / N) < y1 ? h : 0);
    const [a, b] = [pick(-0.05, 0.05), pick(-0.05, 0.05)];
    const raw = Float32Array.from({ length: N * N }, (_, i) => flake(i) + a * (i % N) + b * Math.floor(i / N) + 300 + 0.05 * noise());
    const { data } = levelled(raw, N, N, { surface: "plane", lines: "none" });
    const off = Float64Array.from(data, (v, i) => v - flake(i));
    const mean = off.reduce((s, v) => s + v, 0) / off.length;
    rest.push(1000 * (Math.sqrt(off.reduce((s, v) => s + (v - mean) ** 2, 0) / off.length) - 0.05));
    let [on, n, under, m] = [0, 0, 0, 0];
    data.forEach((v, i) => (flake(i) ? ((on += v), n++) : ((under += v), m++)));
    thick.push(1000 * (on / n - under / m - h));
  });
  times(200, () => {
    const h = pick(0.5, 5);
    const [from, slope] = [pick(50, 110), pick(-0.01, 0.01)];
    const at = times(N, (i) => i);
    const s = stepOf({ at, value: at.map((v) => (v > from ? h : 0) + slope * v + 0.1 * noise()) });
    if (!s) return void high.push(Infinity);
    high.push(1000 * (Math.abs(s.height) - h));
    inside.push(Math.abs(Math.abs(s.height) - h) < 2 * s.se);
  });
  times(20, () => {
    // whole waves: Sq is the amplitude over √2, and Sa is 2/π of it
    const [A, waves] = [pick(0.5, 20), 1 + Math.floor(pick(0, 5))];
    const r = roughness(Float64Array.from({ length: N * N }, (_, i) => A * Math.sin((2 * Math.PI * waves * ((i % N) + 0.3)) / N)), N, N);
    sq.push(percent(r.Sq, A / Math.SQRT2));
    sa.push(percent(r.Sa, (2 * A) / Math.PI));
  });
  return [
    errors("What levelling leaves of a tilt, beyond the noise", "40 images with a flake on a tilted ground, noise 0.05 nm", rest, "pm", 0.4, 1.2),
    errors("Thickness of the flakes after levelling", "the same, 0.7 to 5 nm", thick, "pm", 1.5, 4),
    errors("Height of a step along a line", "200 lines over steps of 0.5 to 5 nm on a slope, noise 0.1 nm", high, "pm", 60, 200),
    covered("Two error bars", "the same", inside, 0.95, 0.88, 0.99),
    errors("Roughness Sq of a wave", "20 sine waves", sq, "%", 0.00001, 0.00001),
    errors("Roughness Sa of a wave", "the same", sa, "%", 0.04, 0.25),
  ];
}
