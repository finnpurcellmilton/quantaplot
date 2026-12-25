import { findParticles, SEARCH } from "../../src/core/particles";
import { random } from "../../src/example";
import { balls, crowd, type Ball } from "../../tests/make-micrographs";
import { between, errors, found, percent, times, type Row } from "../check";

export const title = "Particles in electron micrographs";
export const about = "Simulated pictures with grain and blur, in which the size of every particle is known.";

export function run(): Row[] {
  const pick = between(random(1801));
  const count = (truth: Ball[], got: { x: number; y: number; size: number }[]) => {
    const real = truth.flatMap((b) => {
      const q = got.filter((p) => Math.hypot(p.x - b.x, p.y - b.y) < b.d / 3);
      return q.length ? [{ is: q[0].size, d: b.d }] : [];
    });
    const wrong = got.filter((p) => !truth.some((b) => Math.hypot(p.x - b.x, p.y - b.y) < 0.6 * b.d)).length;
    return { real, wrong };
  };
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

  const [sizes, means]: number[][] = [[], []];
  let [all, seen, extra] = [0, 0, 0];
  times(10, (k) => {
    const d = pick(24, 44);
    const gap = 1.7 * d;
    const n = Math.floor(600 / gap);
    const list = times(n * n, (i) => ({ x: gap * ((i % n) + 0.5) + pick(-3, 3), y: gap * (Math.floor(i / n) + 0.5) + pick(-3, 3), d: d * pick(0.85, 1.15) }));
    const m = balls(600, 600, list, { seed: 1900 + k, flat: k % 2 === 1 });
    const f = findParticles(m, { x: 0, y: 0, width: 600, height: 600 }, SEARCH);
    const { real, wrong } = count(list, f.particles);
    all += list.length;
    seen += real.length;
    extra += wrong;
    sizes.push(...real.map((r) => percent(r.is, r.d)));
    means.push(percent(mean(real.map((r) => r.is)), mean(real.map((r) => r.d))));
  });

  const crowded: number[] = [];
  let [many, had, false_] = [0, 0, 0];
  times(4, (k) => {
    const d = pick(50, 80);
    const m = crowd(700, d, { count: 60, seed: 2000 + k });
    // those that the edge of the picture cuts off are left out on both sides
    const inside = (b: { x: number; y: number }) => Math.min(b.x, b.y, 700 - b.x, 700 - b.y) > 0.75 * d;
    const f = findParticles(m, { x: 0, y: 0, width: 700, height: 700 }, SEARCH);
    const truth = m.list.filter(inside);
    const { real } = count(truth, f.particles);
    const { wrong } = count(m.list, f.particles);
    many += truth.length;
    had += real.length;
    false_ += wrong;
    crowded.push(percent(mean(real.map((r) => r.is)), mean(real.map((r) => r.d))));
  });
  return [
    found("Particles that lie apart", "10 pictures, half with balls and half with flat ones", all, seen, extra, 0.98, 3),
    errors("The size of each", "the same, 24 to 44 pixels across", sizes, "%", 4, 8),
    errors("The mean size of a picture", "the same", means, "%", 2.5, 4),
    found("Crowded dots with lattice fringes", "4 pictures of roundish dots, 50 to 80 pixels across", many, had, false_, 0.85, 5),
    errors("The mean size of a picture", "the same", crowded, "%", 3, 5),
  ];
}
