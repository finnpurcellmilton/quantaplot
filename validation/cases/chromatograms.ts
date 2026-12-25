import { runPeaks } from "../../src/core/chromatogram";
import { random } from "../../src/example";
import { run as made } from "../../tests/make-runs";
import { between, errors, found, percent, times, type Row } from "../check";

export const title = "Chromatograms";
export const about = "Simulated runs of 10 minutes with four to seven peaks, some of them tailing, on a baseline that drifts.";

export function run(): Row[] {
  const pick = between(random(501));
  const [alone, close, at, plates]: number[][] = [[], [], [], []];
  let [all, seen, extra] = [0, 0, 0];
  times(120, (k) => {
    let t = pick(1, 1.6);
    const peaks = times(4 + (k % 4), () => {
      const sigma = 0.025 + 0.004 * t;
      const p = { t, sigma, area: 60 * sigma * Math.sqrt(2 * Math.PI) * 10 ** pick(1, 2.7), tail: k % 3 ? 0 : 0.4 * sigma };
      t += pick(5.5, 30) * sigma;
      return p;
    }).filter((p) => p.t < 9);
    const drift = pick(-0.5, 0.5);
    const got = runPeaks(made(peaks, { noise: 0.05, under: (x) => 5 + drift * x, seed: 600 + k }), { parting: "suit", least: 1 });
    all += peaks.length;
    extra += got.filter((q) => !peaks.some((p) => Math.abs(p.t - q.t) < 2.5 * p.sigma)).length;
    peaks.forEach((p, i) => {
      const q = got.find((g) => Math.abs(g.t - p.t - p.tail) < 2 * p.sigma);
      if (!q) return;
      seen++;
      // the space to a neighbour, in standard deviations, and how much taller it is
      const beside = [peaks[i - 1], peaks[i + 1]].filter(Boolean);
      const free = Math.min(...beside.map((b) => Math.abs(b.t - p.t) / p.sigma));
      if (free > 12) alone.push(percent(q.area, p.area));
      else if (beside.every((b) => b.area < 10 * p.area)) close.push(percent(q.area, p.area));
      if (!p.tail) at.push(60 * (q.t - p.t));
      if (!p.tail && free > 12 && q.half) plates.push(percent(8 * Math.LN2 * (q.t / q.half) ** 2, (p.t / p.sigma) ** 2));
    });
  });
  return [
    found("Peaks", "120 runs, 10 to 500 mAU high, noise 0.05 mAU", all, seen, extra, 0.98, 2),
    errors("Areas of peaks that stand apart", "those with 12 standard deviations or more to a neighbour", alone, "%", 0.8, 2.5),
    errors("Areas of close neighbours", "the others, unless a neighbour is ten times as large", close, "%", 0.6, 2.5),
    errors("Retention times", "all peaks without a tail", at, "s", 0.004, 0.02),
    errors("Plate numbers", "peaks that stand apart, without a tail", plates, "%", 1, 2.5),
  ];
}
