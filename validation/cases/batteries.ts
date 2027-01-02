import { batteryReport, cyclesOf, efficiencyOf, firstOf, halvesIn, keptIn, passedIn, steadyOnes } from "../../src/core/battery";
import { random } from "../../src/example";
import { cellTest } from "../../src/example-battery";
import { between, errors, found, percent, times, type Row } from "../check";

export const title = "Batteries";
export const about = "Cells that are charged and discharged at a constant current between two voltages, two or three times slowly and then faster. They fade, and a part of each charge never comes back.";

export function run(): Row[] {
  const pick = between(random(901));
  const [counted, summed, loose, over, lost, kept]: number[][] = [[], [], [], [], [], []];
  let [all, seen, extra] = [0, 0, 0];
  times(60, (k) => {
    const [holds, mass, slow, side] = [pick(90, 220), 10 ** pick(0, 1.5), 2 + (k % 2), pick(0.0005, 0.01)];
    const currents = [...times(slow, () => holds / 10), ...times(6, () => holds * pick(0.3, 1))];
    currents.fill(currents[slow], slow);
    // every other file has no capacity in it, and half of those have no reading where the current is switched
    const [own, plain] = [k % 4 > 1, k % 8 < 2];
    const made = cellTest({ name: "", mass, holds, fades: pick(0, 0.02), lost: [pick(0.02, 0.25), side], currents, every: Math.round(pick(5, 60)) * 4, plain, noise: 10 ** pick(-4, -3) });
    const [x, amps, y] = [made.t, made.amps.map((a) => a * (1 + 1e-4 * pick(-1, 1))), made.v].map((v) => Float64Array.from(v));
    const c = { x, y, cycling: { amps, ...passedIn(x, amps, own ? [Float64Array.from(made.passed)] : []) } };
    const result = halvesIn(c);
    const cycles = cyclesOf(result.halves, firstOf(result.halves).first);
    all += currents.length;
    seen += Math.min(cycles.length, currents.length);
    extra += Math.max(0, cycles.length - currents.length);
    if (cycles.length !== currents.length) return;
    const off = cycles.map((q, n) => percent(q.out.amount, made.truth[n].out));
    (own ? counted : plain ? loose : summed).push(...off);
    if (plain) {
      const r = batteryReport(c, result, { name: "", per: "cell", first: "charge" });
      const said = typeof r === "string" ? undefined : /out by up to ([\d.]+)%/.exec(r.cautions.join(" "))?.[1];
      over.push(Math.max(0, Math.max(...off.map(Math.abs)) - Number(said ?? 0.2)));
    }
    if (own) lost.push(...steadyOnes(cycles).map((q) => 100 * (efficiencyOf(q) - (1 - side))));
    const { base, end, kept: share } = keptIn(cycles, {});
    if (!plain) kept.push(100 * (share! - made.truth[end.n - 1].out / made.truth[base.n - 1].out));
  });
  return [
    found("Cycles", "60 cells with 8 or 9 each", all, seen, extra, 1, 0),
    errors("Capacities that the instrument counted", "30 of them", counted, "%", 0.001, 0.01),
    errors("Capacities from the current and the time", "14 others, with a reading every 20 to 240 s, and one wherever the current is switched", summed, "%", 0.05, 0.2),
    errors("The same, without a reading where the current is switched", "the other 16", loose, "%", 2, 6),
    errors("By how much these are further out than the page says", "the same", over, "%", 0.05, 0.06),
    errors("Coulombic efficiencies, where the current stays the same", "the 30 that the instrument counted", lost, "%", 0.05, 0.2),
    errors("Capacity retention", "the 44 with such readings", kept, "%", 0.02, 0.1),
  ];
}
